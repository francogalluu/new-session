import type { CutThermal } from '../config/cuts';
import { barContact, FIREBOX, GRILL } from '../config/layout';
import { AMBIENT_C, DONENESS } from '../config/tuning';
import { HEAT_H, HEAT_W, SKIN_H, SKIN_W, VOX_X, VOX_Y, VOX_Z, type Flare, type MeatPose, type MeatStats, type VoxAnswer } from '../shared/protocol';
import { clamp, hash3, smooth } from '../shared/rng';
import { CELLS, COLS, cutGrid, fillCols, upsample, type CutGrid } from './cutgrid';
import { SIGMA } from './embers';
import { HDX, HDZ, type Radiosity } from './radiosity';

const N = COLS * VOX_Z, LV = 2.26e6, FAT_KG_M3 = 920;
const T_MAX = 620;
/** Share of the explicit stability limit the vertical sweep may use. */
export const STABILITY = 0.8;

// ---------------------------------------------------------------------------------------------- tables over temperature
const LN = (T_MAX + 1) * 2;
const lutIndex = (T: number) => (T <= 0 ? 0 : T >= T_MAX ? LN - 1 : (T * 2 + 0.5) | 0);
interface Luts { rad: Float32Array; drad: Float32Array; ev: Float32Array; dev: Float32Array; brown: Float32Array; char: Float32Array; render: Float32Array; mark: Float32Array; fry: Float32Array; }
function makeLuts(c: CutThermal): Luts {
  const mk = (f: (T: number) => number) => Float32Array.from({ length: LN }, (_, i) => f(i / 2));
  // vapour pressure (Buck) in atm; surface evaporation is mass transfer below 100 °C and boiling above
  const pv = (T: number) => 0.0061121 * Math.exp((18.678 - T / 234.5) * (T / (257.14 + T))) / 1.01325;
  const ev = (T: number) => 5200 * Math.min(pv(Math.min(T, 100)), 1) + (T > 97 ? 900 * (T - 97) : 0);
  const E = c.brown.Ea / 8.314, R0 = 1 / (c.brown.refC + 273);
  return {
    rad: mk(T => 0.93 * SIGMA * (T + 273) ** 4), drad: mk(T => 4 * 0.93 * SIGMA * (T + 273) ** 3),
    ev: mk(ev), dev: mk(T => (ev(T + 0.5) - ev(Math.max(0, T - 0.5)))),
    brown: mk(T => c.brown.rate * Math.min(6, Math.exp(-E * (1 / (T + 273) - R0))) * smooth(c.brown.onsetC - 13, c.brown.onsetC + 13, T)),
    char: mk(T => (T < c.char.onsetC - 8 ? 0 : c.char.rate * Math.min(12, Math.exp((T - c.char.refC) / c.char.widthC)))),
    mark: mk(T => smooth(85, 185, T) / 480), fry: mk(T => 0.8 * smooth(92, 150, T)),
    render: mk(T => 1 / 1700 * smooth(48, 95, T) + 1 / 900 * smooth(110, 170, T) + 1 / 90 * smooth(170, 240, T)),
  };
}
/** Fraction of its juice a voxel can still hold after having reached Tm. */
export const juiceCap = (Tm: number) => 1 - 0.07 * smooth(42, 56, Tm) - 0.21 * smooth(54, 80, Tm) - 0.17 * smooth(76, 100, Tm);

/** What the outside world does to the meat during one update. */
export interface MeatEnv { rad: Radiosity; barT: Float32Array; grillH: number; flares: readonly Flare[]; }

class Face {
  readonly T = new Float32Array(CELLS);        // surface temperature
  readonly Tmax = new Float32Array(CELLS);     // hottest it has ever been
  readonly water = new Float32Array(CELLS);    // kg/m²
  readonly crust = new Float32Array(CELLS);    // dry layer thickness, m
  readonly brown = new Float32Array(CELLS); readonly char = new Float32Array(CELLS);
  readonly fat = new Float32Array(CELLS);      // unrendered fraction of the superficial fat
  readonly oil = new Float32Array(CELLS);      // liquid fat, kg/m²
  readonly bubble = new Float32Array(CELLS); readonly dose = new Float32Array(CELLS); readonly salt = new Float32Array(CELLS);
  readonly contact = new Float32Array(CELLS);  // current bar contact 0..1
  meanT = 0; meanBrown = 0; meanChar = 0; charArea = 0;
}

export class Meat {
  readonly g: CutGrid; readonly lut: Luts;
  readonly pose: MeatPose = { x: 0, z: 0, yaw: 0, flipped: false, place: 'tabla' };
  readonly face: [Face, Face] = [new Face(), new Face()];
  // voxels, index z + VOX_Z*(x + VOX_X*y): z contiguous because the stiff direction is through the thickness
  readonly T = new Float32Array(N); readonly Tm = new Float32Array(N); readonly juice = new Float32Array(N);
  readonly fatLeft = new Float32Array(N); readonly coll = new Float32Array(N);
  readonly rhoC = new Float32Array(N); readonly k = new Float32Array(N);
  private gx = new Float32Array(N); private gy = new Float32Array(N); private gz = new Float32Array(N);   // W/K per m² of column, to the +x,+y,+z neighbour
  private inv = new Float32Array(N);                                                    // 1/(rho c dz)
  private colDt = new Float32Array(COLS);                                                // stable vertical step
  private dT = new Float32Array(N);
  /** Heat handed over by the skin and not yet absorbed by the voxels, J/m² per column, per face. */
  readonly pend: [Float32Array, Float32Array] = [new Float32Array(COLS), new Float32Array(COLS)];
  /** Liquid fat and juice pushed out of the volume, kg/m²/s per column, per face. */
  private fatOut: [Float32Array, Float32Array] = [new Float32Array(COLS), new Float32Array(COLS)];
  private juiceOut: [Float32Array, Float32Array] = [new Float32Array(COLS), new Float32Array(COLS)];
  /** Fat and juice waiting to fall, kg per column; world.ts turns them into drops. */
  readonly dripFat = new Float32Array(COLS); readonly dripJuice = new Float32Array(COLS); dripPending = 0;
  evapW = 0; renderRate = 0; crackle = 0;
  saltG = 0; restedS = 0; private curlBody = 0; private shrinkPlaced = 1;
  readonly stats: MeatStats;
  // per-column environment and skin-resolution scratch
  private cq = new Float32Array(COLS); private cgas = new Float32Array(COLS); private cbar = new Float32Array(COLS); private cfl = new Float32Array(COLS); private ctv = new Float32Array(COLS);
  private sq = new Float32Array(CELLS); private sgas = new Float32Array(CELLS); private sbar = new Float32Array(CELLS); private sfl = new Float32Array(CELLS); private stv = new Float32Array(CELLS);
  private sfo = new Float32Array(CELLS); private sjo = new Float32Array(CELLS); private sj = new Float32Array(CELLS); private cj = new Float32Array(COLS);
  private hi = new Int32Array(COLS); private hx = new Float32Array(COLS); private hz = new Float32Array(COLS); private over = new Float32Array(COLS);
  private wx = new Float32Array(COLS); private wz = new Float32Array(COLS); private locShrink = 1;
  private rv: [Float32Array, Float32Array] = [new Float32Array(CELLS), new Float32Array(CELLS)];   // half-voxel resistance
  private edge: Float32Array;                                                            // 1 at the rounded rim, 0 inside
  private gcap: [Float32Array, Float32Array] = [new Float32Array(COLS), new Float32Array(COLS)];  // heat one skin update may pass, W s/(m² K)
  private share = new Float32Array(COLS);                                                 // 1 / skin cells per column
  private sj2 = new Float32Array(CELLS);
  private contactDirty = true;
  private dirty = 3;
  private W0 = 0; private F0 = 0;                                                        // initial juice and fat, for the stats
  private interior: Int32Array;
  private bytes = { A: new Uint8Array(CELLS * 8), B: new Uint8Array(CELLS * 8) };

  constructor(readonly cut: CutThermal, geometry: CutGrid = cutGrid(cut.spec)) {
    const g = this.g = geometry; this.lut = makeLuts(cut);
    const kM = cut.muscle.alpha * cut.muscle.rhoC, kF = cut.fat.alpha * cut.fat.rhoC;
    const dx = cut.spec.length / VOX_X, dy = cut.spec.width / VOX_Y;
    for (const c of g.cols) for (let z = 0; z < VOX_Z; z++) {
      const i = z + VOX_Z * c, f = g.fat[i]!;
      this.rhoC[i] = cut.muscle.rhoC + (cut.fat.rhoC - cut.muscle.rhoC) * f; this.k[i] = kM + (kF - kM) * f;
    }
    const hm = (a: number, b: number) => 2 * a * b / (a + b);
    const interior: number[] = [];
    for (const c of g.cols) {
      const dz = g.thick[c]! / VOX_Z, x = c % VOX_X, y = Math.floor(c / VOX_X);
      const cx = x < VOX_X - 1 && g.active[c + 1] ? c + 1 : -1, cy = y < VOX_Y - 1 && g.active[c + VOX_X] ? c + VOX_X : -1;
      for (let z = 0; z < VOX_Z; z++) {
        const i = z + VOX_Z * c;
        this.inv[i] = 1 / (this.rhoC[i]! * dz);
        if (z < VOX_Z - 1) this.gz[i] = hm(this.k[i]!, this.k[i + 1]!) / dz;
        if (cx >= 0) this.gx[i] = cut.grainRatio * hm(this.k[i]!, this.k[z + VOX_Z * cx]!) * Math.min(dz, g.thick[cx]! / VOX_Z) / (dx * dx);
        if (cy >= 0) this.gy[i] = hm(this.k[i]!, this.k[z + VOX_Z * cy]!) * Math.min(dz, g.thick[cy]! / VOX_Z) / (dy * dy);
      }
      let worst = 0;
      for (let z = 0; z < VOX_Z; z++) { const i = z + VOX_Z * c; worst = Math.max(worst, (this.gz[i]! + (z ? this.gz[i - 1]! : 0)) * this.inv[i]!); }
      this.colDt[c] = STABILITY / worst;
      if (g.thick[c]! > cut.spec.thickness * 0.8) interior.push(c);
    }
    this.interior = Int32Array.from(interior);
    for (const c of g.cols) { this.share[c] = 1 / g.colCells[c]!; this.gcap[0][c] = 0.3 / this.inv[VOX_Z * c]!; this.gcap[1][c] = 0.3 / this.inv[VOX_Z * c + VOX_Z - 1]!; }
    this.edge = g.rim.map(o => smooth(0.12, 0, o));
    const t = new Float32Array(COLS);
    for (let f = 0; f < 2; f++) {
      for (const c of g.cols) { const i = VOX_Z * c + (f ? VOX_Z - 1 : 0); t[c] = g.thick[c]! / VOX_Z / (2 * this.k[i]!); }
      fillCols(g, t); upsample(t, this.rv[f as 0 | 1]);
    }
    for (const c of g.cols) for (let z = 0; z < VOX_Z; z++) { const i = z + VOX_Z * c, dz = g.thick[c]!; this.W0 += (1 - g.fat[i]!) * dz; this.F0 += g.fat[i]! * dz; }
    this.stats = {
      coreC: 0, surfC: [0, 0], brown: [0, 0], char: [0, 0], charArea: [0, 0], moisture: 1, fatLeft: 1, shrink: 1, plump: 1, curl: 0, collagen: 1,
      fracRaw: 1, fracJugoso: 0, fracPunto: 0, fracCocido: 0, saltG: 0, restedS: 0,
    };
    this.reset();
  }

  reset(): void {
    const t0 = this.cut.startC;
    this.T.fill(t0); this.Tm.fill(t0); this.juice.fill(1); this.fatLeft.fill(1); this.coll.fill(1);
    for (let f = 0 as 0 | 1; f < 2; f = (f + 1) as 0 | 1) {
      const s = this.face[f], sf = this.g.surfFat[f];
      s.T.fill(t0); s.Tmax.fill(t0); s.crust.fill(0); s.brown.fill(0); s.char.fill(0); s.oil.fill(0); s.bubble.fill(0); s.dose.fill(0); s.salt.fill(0); s.contact.fill(0); s.fat.fill(1);
      for (let i = 0; i < CELLS; i++) s.water[i] = this.cut.waterFilm * (1 - 0.7 * sf[i]!);
      this.pend[f].fill(0); this.fatOut[f].fill(0); this.juiceOut[f].fill(0);
    }
    this.dripFat.fill(0); this.dripJuice.fill(0); this.dripPending = 0;
    this.saltG = 0; this.restedS = 0; this.curlBody = 0; this.shrinkPlaced = 1; this.evapW = 0; this.contactDirty = true;
    for (const f of this.face) { f.meanT = t0; f.meanBrown = f.meanChar = f.charArea = 0; }
    this.stats.shrink = 1; this.renderRate = 0; this.crackle = 0;
    this.updateStats(); this.dirty = 3;
  }

  /** Face that looks down in the current pose. */
  get downFace(): 0 | 1 { return this.pose.flipped ? 1 : 0; }

  /** Returns 'land' when the meat newly touches the grill (placed or flipped onto it). */
  setPose(p: MeatPose): 'land' | null {
    const o = this.pose, moved = Math.abs(p.x - o.x) + Math.abs(p.z - o.z) > 5e-4 || Math.abs(p.yaw - o.yaw) > 2e-3;
    const land = p.place === 'parrilla' && (o.place !== 'parrilla' || o.flipped !== p.flipped);
    if (moved || land || p.place !== o.place || p.flipped !== o.flipped) this.contactDirty = true;
    o.x = p.x; o.z = p.z; o.yaw = p.yaw; o.flipped = p.flipped; o.place = p.place;
    if (this.contactDirty) this.locate();
    if (land) this.shrinkPlaced = this.stats.shrink;                    // from here on the lips stay stuck to the same fibres
    return land ? 'land' : null;
  }

  /** Meat-local (u,v) to world x,z with three.js rotation.y convention. */
  toWorld(u: number, v: number, out: { x: number; z: number }): void {
    const p = this.pose, s = this.stats.shrink, lx = (u - 0.5) * this.cut.spec.length * s, lz = (v - 0.5) * this.cut.spec.width * s * (p.flipped ? -1 : 1);
    const c = Math.cos(p.yaw), q = Math.sin(p.yaw);
    out.x = p.x + lx * c + lz * q; out.z = p.z - lx * q + lz * c;
  }

  private updateContact(): void {
    this.contactDirty = false;
    const g = this.g, p = this.pose, f = this.downFace, dst = this.face[f].contact, press = g.press[f];
    this.face[f ? 0 : 1].contact.fill(0);
    if (p.place !== 'parrilla') { dst.fill(0); return; }
    const s = this.shrinkPlaced, L = this.cut.spec.length * s, W = this.cut.spec.width * s * (p.flipped ? -1 : 1), co = Math.cos(p.yaw), si = Math.sin(p.yaw);
    const du = L / SKIN_W * co / 3;
    for (const i of g.cells) {
      const lx = ((i % SKIN_W + 0.5) / SKIN_W - 0.5) * L, lz = ((Math.floor(i / SKIN_W) + 0.5) / SKIN_H - 0.5) * W;
      const wx = p.x + lx * co + lz * si, wz = p.z - lx * si + lz * co;
      if (wz < GRILL.z0 || wz > GRILL.z1) { dst[i] = 0; continue; }
      dst[i] = (barContact(wx - du) + barContact(wx) + barContact(wx + du)) / 3 * press[i]!;
    }
  }

  /** Grams of coarse salt sprinkled around (u,v). Returns the grams that landed on the meat. */
  salt(u: number, v: number, face: 0 | 1, grams: number): number {
    const g = this.g, L = this.cut.spec.length, W = this.cut.spec.width, sg = 0.026, dst = this.face[face].salt;
    const cu = u * SKIN_W, cv = v * SKIN_H, ru = 3 * sg / L * SKIN_W, rv = 3 * sg / W * SKIN_H, da = L / SKIN_W * W / SKIN_H;
    let landed = 0;
    for (let y = Math.max(0, Math.floor(cv - rv)); y < Math.min(SKIN_H, cv + rv); y++) for (let x = Math.max(0, Math.floor(cu - ru)); x < Math.min(SKIN_W, cu + ru); x++) {
      const i = x + SKIN_W * y; if (!g.inside[i]) continue;
      const dx = (x + 0.5 - cu) * L / SKIN_W, dz = (y + 0.5 - cv) * W / SKIN_H;
      const grain = hash3(x, y, face * 3 + 1, 991), clump = grain > 0.72 ? 3.0 : 0.22;        // coarse crystals land on some cells only
      const q = grams / (6.2832 * sg * sg) * Math.exp(-(dx * dx + dz * dz) / (2 * sg * sg)) * clump;   // g/m²
      dst[i]! += q; landed += q * da;
    }
    this.saltG += landed;
    return landed;
  }

  // ------------------------------------------------------------------------------------------------ skin

  /** Bilinear footprint of every column on the heat grid; only changes when the cut moves. */
  private locate(): void {
    const p = this.pose, s = this.stats.shrink, L = this.cut.spec.length * s, W = this.cut.spec.width * s * (p.flipped ? -1 : 1), co = Math.cos(p.yaw), si = Math.sin(p.yaw);
    this.locShrink = s;
    for (let c = 0; c < COLS; c++) {
      const lx = ((c % VOX_X + 0.5) / VOX_X - 0.5) * L, lz = ((Math.floor(c / VOX_X) + 0.5) / VOX_Y - 0.5) * W;
      const x = p.x + lx * co + lz * si, z = p.z - lx * si + lz * co;
      this.wx[c] = x; this.wz[c] = z;
      this.over[c] = x > FIREBOX.x0 && x < FIREBOX.x1 && Math.abs(z) < 0.36 ? (p.place === 'aire' ? 0.4 : 1) : 0;      // held in the tongs, above the heat
      const a = clamp((x - FIREBOX.x0) / HDX - 0.5, 0, HEAT_W - 1.001), b = clamp((z - FIREBOX.z0) / HDZ - 0.5, 0, HEAT_H - 1.001);
      this.hi[c] = Math.floor(a) + HEAT_W * Math.floor(b); this.hx[c] = a - Math.floor(a); this.hz[c] = b - Math.floor(b);
    }
  }

  private columnEnv(env: MeatEnv, down: boolean): void {
    const { cq, cgas, cbar, cfl, hi, hx, hz, over, wx, wz } = this, rad = env.rad.rad, gasF = env.rad.gas, bar = env.barT, flares = env.flares, nf = flares.length;
    if (this.pose.place === 'tabla') { cq.fill(0); cgas.fill(AMBIENT_C); cbar.fill(AMBIENT_C + 6); cfl.fill(0); }
    else {
      if (Math.abs(this.locShrink - this.stats.shrink) > 2e-3) this.locate();
      const reach = 0.25 + 0.75 * smooth(0.36, 0.13, env.grillH);
      for (let c = 0; c < COLS; c++) {
        const k = hi[c]!, fx = hx[c]!, fz = hz[c]!, k2 = k + HEAT_W, w0 = (1 - fx) * (1 - fz), w1 = fx * (1 - fz), w2 = (1 - fx) * fz, w3 = fx * fz, o = over[c]!;
        let gas = o * (gasF[k]! * w0 + gasF[k + 1]! * w1 + gasF[k2]! * w2 + gasF[k2 + 1]! * w3 - AMBIENT_C), fl = 0;
        for (let q = 0; q < nf; q++) {
          const f = flares[q]!, dx = wx[c]! - f.x, dz = wz[c]! - f.z, r2 = dx * dx + dz * dz;
          if (r2 < 0.03) fl += f.s * Math.exp(-r2 / (2 * 0.042 * 0.042));
        }
        fl *= o * reach;
        if (down) {
          cq[c] = o * (rad[k]! * w0 + rad[k + 1]! * w1 + rad[k2]! * w2 + rad[k2 + 1]! * w3) + 21000 * fl;
          cgas[c] = AMBIENT_C + 1.35 * gas + 420 * Math.min(1, fl);                                // trapped under the cut
          cbar[c] = bar[k]! * w0 + bar[k + 1]! * w1 + bar[k2]! * w2 + bar[k2 + 1]! * w3;
        } else { cq[c] = 540 * fl; cgas[c] = AMBIENT_C + 0.30 * (gas + 420 * Math.min(1, fl)); }     // the plume wraps around the edges of the cut
        cfl[c] = fl;
      }
    }
    upsample(cq, this.sq); upsample(cgas, this.sgas); upsample(cfl, this.sfl); if (down) upsample(cbar, this.sbar);
  }

  /** Energy, water, browning and fat balance of one face over dt simulated seconds. */
  stepSkin(f: 0 | 1, dt: number, env: MeatEnv): void {
    if (this.contactDirty) this.updateContact();
    const g = this.g, cut = this.cut, s = this.face[f], down = f === this.downFace, place = this.pose.place, close = smooth(0.24, 0.12, env.grillH), onGrill = place === 'parrilla', board = place === 'tabla' && down;
    const { T, Tmax, water, crust, brown, char, fat, oil, bubble, dose, salt, contact } = s;
    const { rad, drad, ev, dev, brown: bl, char: cl, render, mark, fry } = this.lut;
    const { sq, sgas, sbar, sfl, stv, sfo, sjo, sj, ctv, cj } = this;
    this.columnEnv(env, down);
    const zi = f ? VOX_Z - 1 : 0, zj = f ? VOX_Z - 2 : 1;
    for (const c of g.cols) { const o = VOX_Z * c; ctv[c] = this.T[o + zi]!; cj[c] = 0.6 * this.juice[o + zi]! + 0.4 * this.juice[o + zj]!; }
    fillCols(g, ctv); upsample(ctv, stv); fillCols(g, cj); upsample(cj, sj);
    fillCols(g, this.fatOut[f]); upsample(this.fatOut[f], sfo); fillCols(g, this.juiceOut[f]); upsample(this.juiceOut[f], sjo);
    const rv = this.rv[f], sf = g.surfFat[f], tex = g.tex[f], pend = this.pend[f], cellCol = g.cellCol, edgeOf = this.edge;
    const radAmb = 0.93 * SIGMA * (AMBIENT_C + 273) ** 4;
    const evK = board ? 0.04 : down ? 0.8 : 0.32, hBase = board ? 1 : down ? 14 + 8 * close : 8, hC = board ? 45 : 135, CdT = cut.skinHeatCap / dt;
    const cellA = g.areaM2 / g.cells.length, saltN = 1 / cut.saltGPerM2, ikc = 1 / cut.crustK, wf = cut.waterFilm;
    const oilMax = down ? 0.028 : 0.16, oilRun = 1 - Math.exp(-dt / (down ? 14 : 260)), beadMax = down ? 0.05 : 0.30;
    const bubK = 1 - Math.exp(-dt / 4), saltK2 = 0.5 + 0.5 * Math.exp(-dt / 4200), side = down && onGrill ? 1 : 0;
    const gcap = this.gcap[f], share = this.share, idt = 1 / dt, dtLV = dt / LV, kFront = dt / (LV * cut.waterKgM3 * 0.6);
    let evap = 0, sumT = 0, sumB = 0, sumC = 0, area = 0, rend = 0, crackle = 0;
    const cells = g.cells, inside = g.inside, near = g.near;
    // lateral conduction inside the crust (thin: only softens the bar marks a little)
    const kl = Math.min(0.2, 4.5e-8 * dt / (cut.spec.length / SKIN_W) ** 2);
    const lat = this.sj2; if (down) for (let q = 0; q < cells.length; q++) {
      const i = cells[q]!, t = T[i]!, x = i % SKIN_W;
      const a = x > 0 && inside[i - 1] ? T[i - 1]! : t, b = x < SKIN_W - 1 && inside[i + 1] ? T[i + 1]! : t;
      const c = i >= SKIN_W && inside[i - SKIN_W] ? T[i - SKIN_W]! : t, d = i < CELLS - SKIN_W && inside[i + SKIN_W] ? T[i + SKIN_W]! : t;
      lat[i] = kl * (a + b + c + d - 4 * t);
    }
    for (let q = 0; q < cells.length; q++) {
      const i = cells[q]!, sF = sf[i]!, T0 = T[i]! + (down ? lat[i]! : 0), Tv = stv[i]!, col = cellCol[i]!;
      let w = water[i]!; const K = crust[i]!, c = board ? 0.6 : contact[i]!;
      const wet = w >= 0.045 ? 1 : w * 22.2222;
      const edge = side * edgeOf[i]!;                                         // the rounded rim faces outward and sees more gas
      let G = 1 / (K * ikc + rv[i]!);
      const gMax = gcap[col]! * idt; if (G > gMax) G = gMax;
      const absorb = (0.90 + 0.06 * char[i]! + 0.04 * brown[i]!) * (1 - 0.62 * c) * (0.93 + 0.07 * tex[i]!) * (1 - 0.22 * edge);
      const hg = hBase * (1 + 0.8 * edge), hc = c * hC;
      const gain = absorb * sq[i]! + radAmb + hg * sgas[i]! + (hc > 0 ? hc * sbar[i]! : 0) + G * Tv + CdT * T0, lin = CdT + hg + hc + G, we = wet * evK;
      let Tn = T0, k = lutIndex(Tn);
      for (let it = 0; it < 3; it++) {                                                          // implicit step, Newton on radiation + evaporation
        const r = rad[k]!, res = gain - lin * Tn - r - we * ev[k]!, step = res / (lin + drad[k]! + we * dev[k]!);
        Tn += step; if (Tn > T_MAX) Tn = T_MAX; k = lutIndex(Tn);
        if (step < 6 && step > -6) break;
      }
      T[i] = Tn; if (Tn > Tmax[i]!) Tmax[i] = Tn;
      // water
      let m = we * ev[k]! * dtLV; if (m > w) m = w;
      const jv = sj[i]!, open = K < 2.4e-3 ? 1 - K * 416.7 : 0, sN = salt[i]! * saltN;
      const osm = sN > 0 && w < 0.12 && K < 4e-4 ? 2.2e-4 * Math.min(1.5, sN) * (1 - K * 2500) : 0;  // salt pulls juice out until a crust forms
      const cap = down ? wf * 0.9 : wf;
      let sup = w < cap ? cut.waterSupply * (1 - 0.88 * sF) * jv * jv * open * open * (1 - w / cap) : 0;
      const pushed = sjo[i]! * (1 - 0.7 * sF);                                                  // juice squeezed out of the volume
      if (down) {                                                                               // hangs in beads: little spreads as a film, some falls, the rest boils off in the pores
        sup += pushed * 0.12 * open * open + osm;
        if (onGrill) { const kg = pushed * 0.35 * dt * cellA; this.dripJuice[col]! += kg; this.dripPending += kg; }
      } else sup += pushed + osm;
      w += sup * dt - m;
      if (w > beadMax) { const d = w - beadMax; w = beadMax; if (onGrill) { const kg = d * cellA; this.dripJuice[col]! += kg; this.dripPending += kg; } }
      water[i] = w;
      // heat into the volume; part of it boils water at the receding dry front
      let Q = G * (Tn - Tv), front = 0;
      if (Tn > 101) {
        front = cut.frontShare * G * (Tn - 101) * (1 - wet) * jv;
        crust[i] = K + front * (1 - 0.5 * sF) * kFront;                    // that layer has already lost part of its juice
        Q -= front;
      }
      pend[col]! += Q * dt * share[col]!;
      const eW = m * idt * LV + front; evap += eW;
      // browning: only once dry; sugar/protein patchiness, salt and a film of hot fat help
      const dry = 1 - wet, ox = oil[i]!;
      const b0 = brown[i]!, rB = bl[k]! * dry * tex[i]! * (1 + 0.25 * Math.min(1, sN)) * (1 + 3 * Math.min(0.05, ox)) * (1 + 0.15 * sF);
      const fl = sfl[i]!;
      let db = rB * dt + (fl > 0.02 && Tn > 130 ? fl * dt * 0.004 : 0); if (db > 0.5) db = 0.5;
      brown[i] = b0 + (1 - b0) * (1 - 0.6 * b0) * db;                                           // the last pigments come slowly
      const rc = cl[k]! + (fl > 0.05 && down ? fl * 0.0035 * smooth(120, 190, Tn) : 0);              // soot from a licking flame
      if (rc > 0) { let dc = rc * dt * (0.6 + 0.4 * tex[i]!); if (dc > 0.5) dc = 0.5; char[i] = char[i]! + (1 - char[i]!) * dc; }
      // superficial fat melts, runs and drips
      const fr = fat[i]!;
      let o = ox + sfo[i]! * dt;
      if (sF > 0.02 && fr > 0) { let df = fr * render[k]! * dt; if (df > fr) df = fr; fat[i] = fr - df; o += df * sF * 0.75; rend += df * sF * 0.75; }
      if (o > oilMax) { const d = (o - oilMax) * oilRun; o -= d; if (onGrill) { const kg = d * cellA; this.dripFat[col]! += kg; this.dripPending += kg; } }
      if (Tn > 200) o *= 1 - Math.min(0.5, (Tn - 200) * 2e-4 * dt);                              // burns off
      oil[i] = o;
      if (c > 0.02 && !board && Tn > 80) { const d0 = dose[i]!; dose[i] = d0 + (1 - d0) * Math.min(0.5, c * dt * mark[k]!); }
      if (sN > 0) salt[i]! *= saltK2;
      // liveliness of the surface: boiling film below, simmering fat or oozing juice above
      let act = eW * (1 / 9000) + (Tn > 92 && o > 0.004 ? Math.min(1, o * 14) * fry[k]! : 0);
      if (!down && w > 0.12) act += smooth(0.12, 0.30, w) * smooth(48, 72, Tn) * 0.8;
      if (act > 1) act = 1;
      crackle += act;
      bubble[i]! += (act - bubble[i]!) * bubK;
      sumT += Tn; sumB += brown[i]!; sumC += char[i]!; if (char[i]! > 0.5) area++;
    }
    this.dirty |= 1 << f;
    const n = cells.length;
    s.meanT = sumT / n; s.meanBrown = sumB / n; s.meanChar = sumC / n; s.charArea = area / n;
    if (down) { this.evapW = evap * cellA; this.renderRate = rend * cellA / dt; this.crackle = place === 'tabla' ? 0 : crackle / n; }
  }

  // ------------------------------------------------------------------------------------------------ volume

  /** Largest single explicit step that is stable for column c (the sweep subdivides to respect it). */
  stableDt(c: number): number { return this.colDt[c]!; }

  /** Conduction over dt: explicit lateral exchange once, explicit vertical sweep with per-column substeps. */
  conduct(dt: number): void {
    const { T, dT, gx, gy, gz, inv, g } = this, cols = g.cols, sx = VOX_Z, sy = VOX_Z * VOX_X;
    dT.fill(0);
    for (let q = 0; q < cols.length; q++) {
      const o = VOX_Z * cols[q]!;
      for (let i = o; i < o + VOX_Z; i++) {
        const t = T[i]!, a = gx[i]!, b = gy[i]!;
        if (a > 0) { const fx = a * (T[i + sx]! - t); dT[i]! += fx; dT[i + sx]! -= fx; }
        if (b > 0) { const fy = b * (T[i + sy]! - t); dT[i]! += fy; dT[i + sy]! -= fy; }
      }
    }
    for (let q = 0; q < cols.length; q++) {
      const c = cols[q]!, o = VOX_Z * c, n = Math.ceil(dt / this.colDt[c]!), h = dt / n, e = o + VOX_Z - 1;
      for (let i = o; i <= e; i++) T[i]! += dT[i]! * inv[i]! * dt;
      const q0 = this.pend[0][c]! / dt, q1 = this.pend[1][c]! / dt;
      for (let s = 0; s < n; s++) {
        let up = q0;                                                                             // flux entering from below
        for (let i = o; i < e; i++) { const f = gz[i]! * (T[i]! - T[i + 1]!); T[i]! += h * inv[i]! * (up - f); up = f; }
        T[e]! += h * inv[e]! * (up + q1);
      }
      this.pend[0][c] = 0; this.pend[1][c] = 0;
    }
  }

  /** Boiling clamp, maximum temperature, juice, collagen and fat rendering in the volume. */
  biology(dt: number): void {
    const { T, Tm, juice, fatLeft, coll, g, lut } = this, cols = g.cols, down = this.downFace, resting = this.pose.place === 'tabla' && this.stats.surfC[0] + this.stats.surfC[1] > 70;
    if (this.pose.place === 'tabla' && this.stats.brown[0] + this.stats.brown[1] > 0.05) this.restedS += dt; else if (this.pose.place === 'parrilla') this.restedS = 0;
    const latent = this.cut.waterKgM3 * LV, kSq = 1 - Math.exp(-dt / 150), kCo = dt / 5200, kd = Math.min(0.2, dt / (resting ? 420 : 2600));
    let rend = 0;
    for (let q = 0; q < cols.length; q++) {
      const c = cols[q]!, o = VOX_Z * c, dz = g.thick[c]! / VOX_Z;
      let sq0 = 0, sq1 = 0, f0 = 0, f1 = 0;
      const hotBelow = down ? T[o + VOX_Z - 1]! : T[o]!;
      const lift = 0.30 + 0.35 * smooth(60, 98, hotBelow);                                          // steam below pushes juice up
      for (let z = 0; z < VOX_Z; z++) {
        const i = o + z, F = g.fat[i]!, M = 1 - F; let t = T[i]!, j = juice[i]!;
        if (t > 100 && j > 0.02 && M > 0.05) {                                                     // latent heat holds wet meat at 100 °C
          let dj = (t - 100) * this.rhoC[i]! / (latent * M); if (dj > j - 0.02) dj = j - 0.02;
          j -= dj; t -= dj * latent * M / this.rhoC[i]!; T[i] = t;
        }
        if (t > Tm[i]!) Tm[i] = t;
        const cap = juiceCap(Tm[i]!);
        if (j > cap) {
          const d = (j - cap) * kSq; j -= d;
          const kg = d * M * this.cut.waterKgM3 * dz, depth = down ? z : VOX_Z - 1 - z;              // depth from the top face, in voxels
          const top = lift * (0.35 + 0.65 * (1 - depth / (VOX_Z - 1)));
          if (down) { sq0 += kg * top; sq1 += kg * (1 - top); } else { sq1 += kg * top; sq0 += kg * (1 - top); }
        }
        juice[i] = j;
        if (t > 55 && coll[i]! > 0) coll[i] = Math.max(0, coll[i]! - kCo * smooth(55, 88, t) * 1.6 * coll[i]!);
        if (F > 0.03 && t > 48 && fatLeft[i]! > 0) {
          let d = fatLeft[i]! * lut.render[lutIndex(t)]! * dt * 0.55; if (d > fatLeft[i]!) d = fatLeft[i]!;
          fatLeft[i]! -= d;
          const kg = d * F * FAT_KG_M3 * dz * 0.7; rend += kg;
          if (z >= VOX_Z - 3) { if (down) f1 += kg; else { f1 += kg * 0.55; f0 += kg * 0.1; } }        // the cap melts onto its own face
          else if (z <= 2) f0 += kg; else { f0 += down ? 0 : kg * 0.5; f1 += down ? kg * 0.5 : 0; }
        }
      }
      // juice migrates towards drained layers; much faster while resting off the fire
      for (let z = 0; z < VOX_Z - 1; z++) {
        const i = o + z, a = g.fat[i]!, b = g.fat[i + 1]!; if (a > 0.6 || b > 0.6) continue;
        const d = (juice[i]! - juice[i + 1]!) * kd * 0.5;
        juice[i]! -= d * (1 - b); juice[i + 1]! += d * (1 - a);
      }
      this.juiceOut[0][c] = sq0 / dt; this.juiceOut[1][c] = sq1 / dt; this.fatOut[0][c] = f0 / dt; this.fatOut[1][c] = f1 / dt;
    }
    this.updateStats(dt);
  }

  // ------------------------------------------------------------------------------------------------ stats

  updateStats(dt = 0): void {
    const { T, Tm, g, stats: S } = this, cols = g.cols, mid = VOX_Z >> 1;
    let lo = 1e9;
    const at = (c: number) => (T[VOX_Z * c + mid - 1]! + T[VOX_Z * c + mid]!) * 0.5;
    for (let q = 0; q < this.interior.length; q++) { const t = at(this.interior[q]!); if (t < lo) lo = t; }
    let a = 0, b = 0;
    for (let q = 0; q < this.interior.length; q++) { const t = at(this.interior[q]!), w = Math.max(0, 1 - (t - lo) / 5); a += t * w; b += w; }
    S.coreC = a / b;
    let V = 0, W = 0, F = 0, r = 0, j = 0, p = 0, k = 0, co = 0, den = 0, d0 = 0, d1 = 0, h = 0;
    for (let q = 0; q < cols.length; q++) {
      const c = cols[q]!, o = VOX_Z * c, t = g.thick[c]!;
      for (let z = 0; z < VOX_Z; z++) {
        const i = o + z, m = Tm[i]!, f = g.fat[i]!;
        V += t; W += this.juice[i]! * (1 - f) * t; F += this.fatLeft[i]! * f * t; co += this.coll[i]! * t;
        if (m < DONENESS.jugoso) r += t; else if (m < DONENESS.aPunto) j += t; else if (m < DONENESS.cocido) p += t; else k += t;
        const dn = m < 45 ? 0 : m > 92 ? 1 : (m - 45) * (1 / 47); den += dn * t;
        if (z < 4) { d0 += dn * t; h += t; } else if (z >= VOX_Z - 4) d1 += dn * t;
      }
    }
    S.fracRaw = r / V; S.fracJugoso = j / V; S.fracPunto = p / V; S.fracCocido = k / V;
    S.moisture = W / this.W0; S.fatLeft = F / this.F0; S.collagen = co / V;
    den /= V;
    S.shrink = Math.min(S.shrink, 1 - 0.19 * den);
    S.plump = 1 + 0.10 * smooth(0.03, 0.4, den) - 0.26 * (1 - S.moisture) - 0.05 * smooth(0.5, 1, den);
    // the more contracted face becomes the inner side of the bend; body frame: + = rim towards face 1
    const bend = 0.011 * (d1 - d0) / h;
    this.curlBody += (bend - this.curlBody) * (dt > 0 ? 1 - Math.exp(-dt / 60) : 0);
    const cw = this.pose.flipped ? -this.curlBody : this.curlBody;
    S.curl = cw > 0 ? cw : cw * 0.35;                                                             // drooping rims are stopped by the bars and the weight
    for (let f = 0; f < 2; f++) { const s = this.face[f as 0 | 1]; S.surfC[f as 0 | 1] = s.meanT; S.brown[f as 0 | 1] = s.meanBrown; S.char[f as 0 | 1] = s.meanChar; S.charArea[f as 0 | 1] = s.charArea; }
    S.saltG = this.saltG; S.restedS = this.restedS;
  }

  /** Heat stored in the volume above 0 °C, J (sensible only). */
  energy(): number {
    const A = this.cut.spec.length / VOX_X * this.cut.spec.width / VOX_Y; let e = 0;
    for (const c of this.g.cols) for (let z = 0; z < VOX_Z; z++) { const i = z + VOX_Z * c; e += this.T[i]! / this.inv[i]!; }
    return e * A;
  }

  // ------------------------------------------------------------------------------------------------ output

  private flush(): void { if (this.dirty & 1) this.encode(0); if (this.dirty & 2) this.encode(1); this.dirty = 0; }
  /** Encodes one face into the RGBA8 maps (skinA/skinB layout of the protocol). */
  private encode(f: 0 | 1): void {
    const s = this.face[f], g = this.g, { A, B } = this.bytes, base = f * CELLS * 4, iw = 1 / 0.14, isl = 1 / this.cut.saltGPerM2;
    const b = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0);
    for (let q = 0; q < g.cells.length; q++) {
      const i = g.cells[q]!, o = base + i * 4, t = s.Tmax[i]! * 0.5 + 0.5, w = s.water[i]!;
      A[o] = t > 255 ? 255 : t; A[o + 1] = b(w * iw + 0.35 * Math.min(1, s.oil[i]! * 12)); A[o + 2] = b(s.brown[i]!); A[o + 3] = b(s.char[i]!);
      B[o] = b(s.oil[i]! * (1 / 0.12)); B[o + 1] = b(s.bubble[i]!); B[o + 2] = b(s.dose[i]!); B[o + 3] = b(s.salt[i]! * isl);
    }
    for (let q = 0; q < g.out.length; q++) {
      const i = g.out[q]!, o = base + i * 4, n = base + g.near[i]! * 4;
      A[o] = A[n]!; A[o + 1] = A[n + 1]!; A[o + 2] = A[n + 2]!; A[o + 3] = A[n + 3]!;
      B[o] = B[n]!; B[o + 1] = B[n + 1]!; B[o + 2] = B[n + 2]!; B[o + 3] = B[n + 3]!;
    }
  }
  get skinA(): Uint8Array { this.flush(); return this.bytes.A; }
  get skinB(): Uint8Array { this.flush(); return this.bytes.B; }

  vox(): VoxAnswer {
    const n = VOX_X * VOX_Y * VOX_Z, maxTemp = new Uint8Array(n), temp = new Uint8Array(n), juice = new Uint8Array(n);
    for (let c = 0; c < COLS; c++) {
      const s = VOX_Z * this.g.nearCol[c]!;
      for (let z = 0; z < VOX_Z; z++) {
        const o = c + COLS * z;
        maxTemp[o] = clamp(this.Tm[s + z]! + 0.5, 0, 255); temp[o] = clamp(this.T[s + z]! + 0.5, 0, 255); juice[o] = clamp(this.juice[s + z]! * 255 + 0.5, 0, 255);
      }
    }
    return { t: 'vox', maxTemp, temp, juice };
  }
}
