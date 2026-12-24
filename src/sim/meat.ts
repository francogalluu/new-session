import type { Casing, CutThermal } from '../config/cuts';
import { barContact, FIREBOX, GRILL } from '../config/layout';
import { AMBIENT_C, DONENESS } from '../config/tuning';
import { HEAT_H, HEAT_W, type Flare, type MeatPose, type MeatStats, type VoxAnswer } from '../shared/protocol';
import { clamp, hash3, smooth } from '../shared/rng';
import { cutGrid, fillCols, upsample, type CutGrid } from './cutgrid';
import { SIGMA } from './embers';
import { HDX, HDZ, type Radiosity } from './radiosity';

const LV = 2.26e6, FAT_KG_M3 = 920;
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

/** 0 raw .. 1 fully contracted proteins, by the maximum temperature. */
const denat = (m: number) => (m < 45 ? 0 : m > 92 ? 1 : (m - 45) * (1 / 47));

/** What the outside world does to the meat during one update. */
export interface MeatEnv {
  rad: Radiosity; barT: Float32Array; grillH: number; flares: readonly Flare[];
  /** 0..1: tongues of the basket fire licking the near end of the grill; the bigger the fire, the further they reach. */
  lick: number;
}


class Face {
  constructor(CELLS: number) {
    const a = () => new Float32Array(CELLS);
    this.T = a(); this.Tmax = a(); this.water = a(); this.crust = a(); this.brown = a(); this.char = a(); this.fat = a(); this.oil = a(); this.bubble = a(); this.dose = a(); this.salt = a(); this.contact = a();
  }
  readonly T: Float32Array;        // surface temperature
  readonly Tmax: Float32Array;     // hottest it has ever been
  readonly water: Float32Array;    // kg/m²
  readonly crust: Float32Array;    // dry layer thickness, m
  readonly brown: Float32Array; readonly char: Float32Array;
  readonly fat: Float32Array;      // unrendered fraction of the superficial fat
  readonly oil: Float32Array;      // liquid fat, kg/m²
  readonly bubble: Float32Array; readonly dose: Float32Array; readonly salt: Float32Array;
  readonly contact: Float32Array;  // current bar contact 0..1
  meanT = 0; meanBrown = 0; meanChar = 0; charArea = 0;
}

export class Meat {
  readonly g: CutGrid; readonly lut: Luts;
  readonly pose: MeatPose = { x: 0, z: 0, yaw: 0, flipped: false, place: 'tabla' };
  readonly face: [Face, Face];
  /** Grid sizes of this piece: voxels, columns, skin cells. */
  readonly VX: number; readonly VY: number; readonly VZ: number; readonly SW: number; readonly SH: number; readonly COLS: number; readonly CELLS: number;
  // voxels, index z + VZ*(x + VX*y): z contiguous because the stiff direction is through the thickness
  readonly T: Float32Array; readonly Tm: Float32Array; readonly juice: Float32Array;
  readonly fatLeft: Float32Array; readonly coll: Float32Array;
  readonly rhoC: Float32Array; readonly k: Float32Array;
  private gx: Float32Array; private gy: Float32Array; private gz: Float32Array;   // W/K per m² of column, to the +x,+y,+z neighbour
  private inv: Float32Array;                                                    // 1/(rho c dz)
  private colDt: Float32Array;                                                // stable vertical step
  private dT: Float32Array;
  /** Heat handed over by the skin and not yet absorbed by the voxels, J/m² per column, per face. */
  readonly pend: [Float32Array, Float32Array];
  /** Liquid fat and juice pushed out of the volume, kg/m²/s per column, per face. */
  private fatOut: [Float32Array, Float32Array];
  private juiceOut: [Float32Array, Float32Array];
  /** Fat and juice waiting to fall, kg per column; world.ts turns them into drops. */
  readonly dripFat: Float32Array; readonly dripJuice: Float32Array; dripPending = 0;
  evapW = 0; renderRate = 0; crackle = 0;
  saltG = 0; restedS = 0; private curlBody = 0; private shrinkPlaced = 1;
  readonly stats: MeatStats;
  // per-column environment and skin-resolution scratch
  private cq: Float32Array; private cgas: Float32Array; private cbar: Float32Array; private cfl: Float32Array; private ctv: Float32Array;
  private sq: Float32Array; private sgas: Float32Array; private sbar: Float32Array; private sfl: Float32Array; private stv: Float32Array;
  private sfo: Float32Array; private sjo: Float32Array; private sj: Float32Array; private cj: Float32Array;
  private hi: Int32Array; private hx: Float32Array; private hz: Float32Array; private over: Float32Array;
  private wx: Float32Array; private wz: Float32Array; private locShrink = 1;
  private rv: [Float32Array, Float32Array];   // half-voxel resistance
  private edge: Float32Array;                                                            // 1 at the rounded rim, 0 inside
  private gcap: [Float32Array, Float32Array];  // heat one skin update may pass, W s/(m² K)
  private share: Float32Array;                                                 // 1 / skin cells per column
  private sj2: Float32Array;
  private contactDirty = true;
  private dirty = 3; private changed = true;
  private readonly loss: number; private readonly tm0: number; private readonly cap0: number; private readonly den0: number;
  private heated = false;
  /** Steam trapped under the casing, kg/m²; temperature of the cast-iron dish, °C. */
  steam = 0; dishT = 0;
  /** Share of the split already announced with a 'pop'. */
  popped = 0;
  private W0 = 0; private F0 = 0;                                                        // initial juice and fat, for the stats
  private interior: Int32Array;
  private bytes: { A: Uint8Array; B: Uint8Array };

  constructor(readonly cut: CutThermal, geometry: CutGrid = cutGrid(cut.spec), readonly id = 0) {
    const g = this.g = geometry; this.lut = makeLuts(cut);
    const { vx: VX, vy: VY, vz: VZ, sw: SW, sh: SH } = g.spec.res, COLS = VX * VY, CELLS = SW * SH, N = COLS * VZ;
    this.VX = VX; this.VY = VY; this.VZ = VZ; this.SW = SW; this.SH = SH; this.COLS = COLS; this.CELLS = CELLS;
    const f32 = (n: number) => new Float32Array(n), two = (n: number): [Float32Array, Float32Array] => [f32(n), f32(n)];
    this.face = [new Face(CELLS), new Face(CELLS)]; this.bytes = { A: new Uint8Array(CELLS * 8), B: new Uint8Array(CELLS * 8) };
    this.pend = two(COLS); this.fatOut = two(COLS); this.juiceOut = two(COLS); this.gcap = two(COLS);
    this.rv = two(CELLS);
    this.T = f32(N); this.Tm = f32(N); this.juice = f32(N); this.fatLeft = f32(N); this.coll = f32(N); this.rhoC = f32(N); this.k = f32(N); this.gx = f32(N); this.gy = f32(N); this.gz = f32(N); this.inv = f32(N); this.dT = f32(N);
    this.colDt = f32(COLS); this.dripFat = f32(COLS); this.dripJuice = f32(COLS); this.cq = f32(COLS); this.cgas = f32(COLS); this.cbar = f32(COLS); this.cfl = f32(COLS); this.ctv = f32(COLS); this.cj = f32(COLS); this.hx = f32(COLS); this.hz = f32(COLS); this.over = f32(COLS); this.wx = f32(COLS); this.wz = f32(COLS); this.share = f32(COLS);
    this.sq = f32(CELLS); this.sgas = f32(CELLS); this.sbar = f32(CELLS); this.sfl = f32(CELLS); this.stv = f32(CELLS); this.sfo = f32(CELLS); this.sjo = f32(CELLS); this.sj = f32(CELLS); this.sj2 = f32(CELLS);
    this.hi = new Int32Array(COLS);
    const kM = cut.muscle.alpha * cut.muscle.rhoC, kF = cut.fat.alpha * cut.fat.rhoC;
    const dx = cut.spec.length / VX, dy = cut.spec.width / VY;
    for (const c of g.cols) for (let z = 0; z < VZ; z++) {
      const i = z + VZ * c, f = g.fat[i]!, b = g.bone[i]!;
      this.rhoC[i] = cut.muscle.rhoC + (cut.fat.rhoC - cut.muscle.rhoC) * f; this.k[i] = kM + (kF - kM) * f;
      if (b > 0 && cut.bone) { this.rhoC[i]! += (cut.bone.rhoC - this.rhoC[i]!) * b; this.k[i]! += (cut.bone.alpha * cut.bone.rhoC - this.k[i]!) * b; }
    }
    const hm = (a: number, b: number) => 2 * a * b / (a + b);
    const interior: number[] = [];
    for (const c of g.cols) {
      const dz = g.thick[c]! / VZ, x = c % VX, y = Math.floor(c / VX);
      const cx = x < VX - 1 && g.active[c + 1] ? c + 1 : -1, cy = y < VY - 1 && g.active[c + VX] ? c + VX : -1;
      for (let z = 0; z < VZ; z++) {
        const i = z + VZ * c;
        this.inv[i] = 1 / (this.rhoC[i]! * dz);
        if (z < VZ - 1) this.gz[i] = hm(this.k[i]!, this.k[i + 1]!) / dz;
        if (cx >= 0) this.gx[i] = cut.grainRatio * hm(this.k[i]!, this.k[z + VZ * cx]!) * Math.min(dz, g.thick[cx]! / VZ) / (dx * dx);
        if (cy >= 0) this.gy[i] = hm(this.k[i]!, this.k[z + VZ * cy]!) * Math.min(dz, g.thick[cy]! / VZ) / (dy * dy);
      }
      let worst = 0;
      for (let z = 0; z < VZ; z++) { const i = z + VZ * c; worst = Math.max(worst, (this.gz[i]! + (z ? this.gz[i - 1]! : 0)) * this.inv[i]!); }
      this.colDt[c] = STABILITY / worst;
      if (g.thick[c]! > cut.spec.thickness * 0.8) interior.push(c);
    }
    // small and lumpy pieces: at least their thickest eighth
    const least = Math.ceil(g.cols.length / 8);
    this.interior = interior.length >= least ? Int32Array.from(interior) : Int32Array.from(Array.from(g.cols).sort((a, b) => g.thick[b]! - g.thick[a]! || a - b).slice(0, least)).sort();
    for (const c of g.cols) { this.share[c] = 1 / g.colCells[c]!; this.gcap[0][c] = 0.3 / this.inv[VZ * c]!; this.gcap[1][c] = 0.3 / this.inv[VZ * c + VZ - 1]!; }
    this.edge = g.rim.map(o => smooth(g.rimWidth, 0, o));
    const t = new Float32Array(COLS);
    for (let f = 0; f < 2; f++) {
      for (const c of g.cols) { const i = VZ * c + (f ? VZ - 1 : 0); t[c] = g.thick[c]! / VZ / (2 * this.k[i]!); }
      fillCols(g, t); upsample(g, t, this.rv[f as 0 | 1]);
    }
    for (const c of g.cols) for (let z = 0; z < VZ; z++) { const i = z + VZ * c, dz = g.thick[c]!; this.W0 += (1 - g.fat[i]! - g.bone[i]!) * dz; this.F0 += g.fat[i]! * dz; }
    this.stats = {
      coreC: 0, surfC: [0, 0], brown: [0, 0], char: [0, 0], charArea: [0, 0], moisture: 1, fatLeft: 1, shrink: 1, plump: 1, curl: 0, collagen: 1,
      fracRaw: 1, fracJugoso: 0, fracPunto: 0, fracCocido: 0, saltG: 0, restedS: 0, melt: 0, burst: 0,
    };
    this.loss = cut.juiceLoss ?? 1; this.tm0 = Math.max(cut.startC, cut.precookedC ?? 0); this.cap0 = juiceCap(this.tm0); this.den0 = denat(this.tm0);
    this.reset();
  }

  reset(): void {
    const { CELLS } = this, t0 = this.cut.startC;
    this.T.fill(t0); this.Tm.fill(this.tm0); this.juice.fill(1); this.fatLeft.fill(1); this.coll.fill(1);
    for (let f = 0 as 0 | 1; f < 2; f = (f + 1) as 0 | 1) {
      const s = this.face[f], sf = this.g.surfFat[f];
      s.T.fill(t0); s.Tmax.fill(t0); s.crust.fill(0); s.brown.fill(0); s.char.fill(0); s.oil.fill(0); s.bubble.fill(0); s.dose.fill(0); s.salt.fill(0); s.contact.fill(0); s.fat.fill(1);
      for (let i = 0; i < CELLS; i++) s.water[i] = this.cut.waterFilm * (1 - 0.7 * sf[i]!);
      this.pend[f].fill(0); this.fatOut[f].fill(0); this.juiceOut[f].fill(0);
    }
    this.dripFat.fill(0); this.dripJuice.fill(0); this.dripPending = 0;
    this.saltG = 0; this.restedS = 0; this.curlBody = 0; this.shrinkPlaced = 1; this.evapW = 0; this.contactDirty = true;
    for (const f of this.face) { f.meanT = t0; f.meanBrown = f.meanChar = f.charArea = 0; }
    this.stats.shrink = 1; this.stats.burst = this.stats.melt = 0; this.renderRate = 0; this.crackle = 0; this.steam = 0; this.dishT = t0; this.heated = false; this.popped = 0;
    this.updateStats(); this.dirty = 3;
  }

  /** Face that looks down in the current pose. */
  get downFace(): 0 | 1 { return this.pose.flipped ? 1 : 0; }

  /** Nothing is happening inside: raw and never over the fire, or served long ago and cold again. */
  get idle(): boolean { return this.pose.place === 'tabla' && (!this.heated || (this.stats.coreC < AMBIENT_C + 6 && Math.max(this.stats.surfC[0], this.stats.surfC[1]) < AMBIENT_C + 6 && this.dishT < AMBIENT_C + 10)); }
  /** Returns 'land' when the meat newly touches the grill (placed or flipped onto it). */
  setPose(p: MeatPose): 'land' | null {
    const o = this.pose, moved = Math.abs(p.x - o.x) + Math.abs(p.z - o.z) > 5e-4 || Math.abs(p.yaw - o.yaw) > 2e-3;
    const land = p.place === 'parrilla' && (o.place !== 'parrilla' || o.flipped !== p.flipped);
    if (moved || land || p.place !== o.place || p.flipped !== o.flipped) this.contactDirty = true;
    o.x = p.x; o.z = p.z; o.yaw = p.yaw; o.flipped = p.flipped; o.place = p.place;
    if (this.contactDirty) this.locate();
    if (p.place !== 'tabla') this.heated = true;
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
    if (this.cut.dish) { for (const i of g.cells) dst[i] = 0.7 + 0.3 * press[i]!; return; }                // the dish goes wherever the cheese goes
    if (p.place !== 'parrilla') { dst.fill(0); return; }
    const { SW, SH } = this;
    const s = this.shrinkPlaced, L = this.cut.spec.length * s, W = this.cut.spec.width * s * (p.flipped ? -1 : 1), co = Math.cos(p.yaw), si = Math.sin(p.yaw);
    const du = L / SW * co / 3;
    for (const i of g.cells) {
      const lx = ((i % SW + 0.5) / SW - 0.5) * L, lz = ((Math.floor(i / SW) + 0.5) / SH - 0.5) * W;
      const wx = p.x + lx * co + lz * si, wz = p.z - lx * si + lz * co;
      if (wz < GRILL.z0 || wz > GRILL.z1) { dst[i] = 0; continue; }
      dst[i] = (barContact(wx - du) + barContact(wx) + barContact(wx + du)) / 3 * press[i]!;
    }
  }

  /** Grams of coarse salt sprinkled around (u,v). Returns the grams that landed on the meat. */
  salt(u: number, v: number, face: 0 | 1, grams: number): number {
    const { g, SW, SH } = this, L = this.cut.spec.length, W = this.cut.spec.width, sg = 0.026, dst = this.face[face].salt;
    const cu = u * SW, cv = v * SH, ru = 3 * sg / L * SW, rv = 3 * sg / W * SH, da = L / SW * W / SH;
    let landed = 0;
    for (let y = Math.max(0, Math.floor(cv - rv)); y < Math.min(SH, cv + rv); y++) for (let x = Math.max(0, Math.floor(cu - ru)); x < Math.min(SW, cu + ru); x++) {
      const i = x + SW * y; if (!g.inside[i]) continue;
      const dx = (x + 0.5 - cu) * L / SW, dz = (y + 0.5 - cv) * W / SH;
      const grain = hash3(x, y, face * 3 + 1, 991), clump = grain > 0.72 ? 3.0 : 0.22;        // coarse crystals land on some cells only
      const q = grams / (6.2832 * sg * sg) * Math.exp(-(dx * dx + dz * dz) / (2 * sg * sg)) * clump;   // g/m²
      dst[i]! += q; landed += q * da;
    }
    this.saltG += landed; this.stats.saltG = this.saltG; this.dirty |= 1 << face;
    return landed;
  }

  // ------------------------------------------------------------------------------------------------ skin

  /** Bilinear footprint of every column on the heat grid; only changes when the cut moves. */
  private locate(): void {
    const { VX, VY, COLS } = this, p = this.pose, s = this.stats.shrink, L = this.cut.spec.length * s, W = this.cut.spec.width * s * (p.flipped ? -1 : 1), co = Math.cos(p.yaw), si = Math.sin(p.yaw);
    this.locShrink = s;
    for (let c = 0; c < COLS; c++) {
      const lx = ((c % VX + 0.5) / VX - 0.5) * L, lz = ((Math.floor(c / VX) + 0.5) / VY - 0.5) * W;
      const x = p.x + lx * co + lz * si, z = p.z - lx * si + lz * co;
      this.wx[c] = x; this.wz[c] = z;
      this.over[c] = x > FIREBOX.x0 && x < FIREBOX.x1 && Math.abs(z) < 0.36 ? (p.place === 'aire' ? 0.4 : 1) : 0;      // held in the tongs, above the heat
      const a = clamp((x - FIREBOX.x0) / HDX - 0.5, 0, HEAT_W - 1.001), b = clamp((z - FIREBOX.z0) / HDZ - 0.5, 0, HEAT_H - 1.001);
      this.hi[c] = Math.floor(a) + HEAT_W * Math.floor(b); this.hx[c] = a - Math.floor(a); this.hz[c] = b - Math.floor(b);
    }
  }

  private columnEnv(env: MeatEnv, down: boolean): void {
    const { g, COLS, cq, cgas, cbar, cfl, hi, hx, hz, over, wx, wz } = this, lick = env.lick, lickX = GRILL.x0 + 0.04 + 0.23 * lick, rad = env.rad.rad, gasF = env.rad.gas, bar = env.barT, flares = env.flares, nf = flares.length;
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
        if (lick > 0.02 && wx[c]! < lickX) fl += o * lick * smooth(lickX, lickX - 0.15, wx[c]!);
        if (down) {
          cq[c] = o * (rad[k]! * w0 + rad[k + 1]! * w1 + rad[k2]! * w2 + rad[k2 + 1]! * w3) + 21000 * fl;
          cgas[c] = AMBIENT_C + 1.35 * gas + 420 * Math.min(1, fl);                                // trapped under the cut
          cbar[c] = bar[k]! * w0 + bar[k + 1]! * w1 + bar[k2]! * w2 + bar[k2 + 1]! * w3;
        } else { cq[c] = 540 * fl; cgas[c] = AMBIENT_C + 0.30 * (gas + 420 * Math.min(1, fl)); }     // the plume wraps around the edges of the cut
        cfl[c] = fl;
      }
    }
    upsample(g, cq, this.sq); upsample(g, cgas, this.sgas); upsample(g, cfl, this.sfl); if (down) upsample(g, cbar, this.sbar);
  }

  /** Energy, water, browning and fat balance of one face over dt simulated seconds. */
  stepSkin(f: 0 | 1, dt: number, env: MeatEnv): void {
    if (this.contactDirty) this.updateContact();
    const { g, cut, SW, VZ, CELLS } = this, s = this.face[f], down = f === this.downFace, dish = down ? cut.dish : undefined, place = this.pose.place, close = smooth(0.24, 0.12, env.grillH), onGrill = place === 'parrilla', board = place === 'tabla' && down && !dish, falls = onGrill && !dish;
    const { T, Tmax, water, crust, brown, char, fat, oil, bubble, dose, salt, contact } = s;
    const { rad, drad, ev, dev, brown: bl, char: cl, render, mark, fry } = this.lut;
    const { sq, sgas, sbar, sfl, stv, sfo, sjo, sj, ctv, cj } = this;
    this.columnEnv(env, down);
    let dishIn = 0;
    if (dish) {                                                                                 // the iron takes the fire's heat and hands it to the whole face
      const { cq, cgas, cbar } = this, nc = g.cols.length, Td = this.dishT; let q = 0, a = 0, b = 0;
      for (const c of g.cols) { q += cq[c]!; a += cgas[c]!; b += cbar[c]!; }
      dishIn = dish.absorb * q / nc + 20 * (a / nc - Td) + (onGrill ? dish.hBar : place === 'tabla' ? 8 : 0) * (b / nc - Td) - 1.1 * SIGMA * ((Td + 273) ** 4 - (AMBIENT_C + 273) ** 4);
      sq.fill(0); sgas.fill(Td); sbar.fill(Td); sfl.fill(0);
    }
    const zi = f ? VZ - 1 : 0, zj = f ? VZ - 2 : 1;
    for (const c of g.cols) { const o = VZ * c; ctv[c] = this.T[o + zi]!; cj[c] = 0.6 * this.juice[o + zi]! + 0.4 * this.juice[o + zj]!; if (g.hasBone) cj[c]! *= 1 - g.bone[o + zi]!; }
    fillCols(g, ctv); upsample(g, ctv, stv); fillCols(g, cj); upsample(g, cj, sj);
    fillCols(g, this.fatOut[f]); upsample(g, this.fatOut[f], sfo); fillCols(g, this.juiceOut[f]); upsample(g, this.juiceOut[f], sjo);
    const rv = this.rv[f], sf = g.surfFat[f], tex = g.tex[f], pend = this.pend[f], cellCol = g.cellCol, edgeOf = this.edge;
    const radAmb = 0.93 * SIGMA * ((dish ? this.dishT : AMBIENT_C) + 273) ** 4, swell = cut.bulge ?? 1, osmK = cut.casing ? 0.7e-4 : 2.2e-4;
    const evK = dish ? 0.4 : board ? 0.04 : down ? 0.8 : 0.32, hBase = dish || board ? 1 : down ? 14 + 8 * close : 8, hC = dish ? dish.hFood : board ? 45 : 135, CdT = cut.skinHeatCap / dt;
    const cellA = g.areaM2 / g.cells.length, saltN = 1 / cut.saltGPerM2, ikc = 1 / cut.crustK, wf = cut.waterFilm;
    const oilMax = dish ? 0.10 : down ? 0.028 : 0.16, oilRun = 1 - Math.exp(-dt / (down ? 14 : 260)), beadMax = dish ? 0.10 : down ? 0.05 : 0.30;
    const bubK = 1 - Math.exp(-dt / 4), saltK2 = 0.5 + 0.5 * Math.exp(-dt / 4200), side = down && falls ? 1 : 0;
    const gcap = this.gcap[f], share = this.share, idt = 1 / dt, dtLV = dt / LV, kFront = dt / (LV * cut.waterKgM3 * 0.6);
    let evap = 0, sumT = 0, sumB = 0, sumC = 0, area = 0, rend = 0, crackle = 0, sumFront = 0, taken = 0;
    const cells = g.cells, inside = g.inside;
    // lateral conduction inside the crust (thin: only softens the bar marks a little)
    const kl = Math.min(0.2, 4.5e-8 * dt / (cut.spec.length / SW) ** 2);
    const lat = this.sj2; if (down) for (let q = 0; q < cells.length; q++) {
      const i = cells[q]!, t = T[i]!, x = i % SW;
      const a = x > 0 && inside[i - 1] ? T[i - 1]! : t, b = x < SW - 1 && inside[i + 1] ? T[i + 1]! : t;
      const c = i >= SW && inside[i - SW] ? T[i - SW]! : t, d = i < CELLS - SW && inside[i + SW] ? T[i + SW]! : t;
      lat[i] = kl * (a + b + c + d - 4 * t);
    }
    for (let q = 0; q < cells.length; q++) {
      const i = cells[q]!, sF = sf[i]!, T0 = T[i]! + (down ? lat[i]! : 0), Tv = stv[i]!, col = cellCol[i]!;
      let w = water[i]!; const K = crust[i]!, c = board ? 0.6 : contact[i]!;
      const wet = w >= 0.045 ? 1 : w * 22.2222;
      const edge = side * edgeOf[i]!;                                         // the rounded rim faces outward and sees more gas
      let G = 1 / (K * ikc + rv[i]!);
      const gMax = gcap[col]! * idt; if (G > gMax) G = gMax;
      const absorb = (0.90 + 0.06 * char[i]! + 0.04 * brown[i]!) * (1 - 0.62 * c) * (0.93 + 0.07 * tex[i]!) * (1 - 0.22 * edge) * swell;
      const hg = hBase * (1 + 0.8 * edge) * swell, hc = c * hC;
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
      const osm = sN > 0 && w < 0.12 && K < 4e-4 ? osmK * Math.min(1.5, sN) * (1 - K * 2500) : 0;  // salt pulls juice out until a crust forms
      const cap = down ? wf * 0.9 : wf;
      let sup = w < cap ? cut.waterSupply * (1 - 0.88 * sF) * jv * jv * open * open * (1 - w / cap) : 0;
      const pushed = sjo[i]! * (1 - 0.7 * sF);                                                  // juice squeezed out of the volume
      if (down) {                                                                               // hangs in beads: little spreads as a film, some falls, the rest boils off in the pores
        sup += pushed * 0.12 * open * open + osm;
        if (falls) { const kg = pushed * 0.35 * dt * cellA; this.dripJuice[col]! += kg; this.dripPending += kg; }
      } else sup += pushed + osm;
      w += sup * dt - m;
      if (w > beadMax) { const d = w - beadMax; w = beadMax; if (falls) { const kg = d * cellA; this.dripJuice[col]! += kg; this.dripPending += kg; } }
      water[i] = w;
      // heat into the volume; part of it boils water at the receding dry front
      let Q = G * (Tn - Tv), front = 0;
      if (Tn > 101) {
        front = cut.frontShare * G * (Tn - 101) * (1 - wet) * jv;
        crust[i] = K + front * (1 - 0.5 * sF) * kFront;                    // that layer has already lost part of its juice
        Q -= front; sumFront += front;
      }
      if (dish) taken += hc * (sbar[i]! - Tn);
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
      if (o > oilMax) { const d = (o - oilMax) * oilRun; o -= d; if (falls) { const kg = d * cellA; this.dripFat[col]! += kg; this.dripPending += kg; } }
      if (Tn > 200) o *= 1 - Math.min(0.5, (Tn - 200) * 2e-4 * dt);                              // burns off
      oil[i] = o;
      if (c > 0.02 && !board && !dish && Tn > 80) { const d0 = dose[i]!; dose[i] = d0 + (1 - d0) * Math.min(0.5, c * dt * mark[k]!); }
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
    if (cut.casing) this.steam += sumFront / n * dtLV;
    if (dish) this.dishT = clamp(this.dishT + (dishIn - taken / n) * dt / dish.heatCap, AMBIENT_C - 12, T_MAX);
    if (down) { this.evapW = evap * cellA; this.renderRate = rend * cellA / dt; this.crackle = place === 'tabla' ? 0 : crackle / n; }
  }

  // ------------------------------------------------------------------------------------------------ volume

  /** Largest single explicit step that is stable for column c (the sweep subdivides to respect it). */
  stableDt(c: number): number { return this.colDt[c]!; }

  /** Conduction over dt: explicit lateral exchange once, explicit vertical sweep with per-column substeps. */
  conduct(dt: number): void {
    const { T, dT, gx, gy, gz, inv, g, VX, VZ } = this, cols = g.cols, sx = VZ, sy = VZ * VX;
    dT.fill(0);
    for (let q = 0; q < cols.length; q++) {
      const o = VZ * cols[q]!;
      for (let i = o; i < o + VZ; i++) {
        const t = T[i]!, a = gx[i]!, b = gy[i]!;
        if (a > 0) { const fx = a * (T[i + sx]! - t); dT[i]! += fx; dT[i + sx]! -= fx; }
        if (b > 0) { const fy = b * (T[i + sy]! - t); dT[i]! += fy; dT[i + sy]! -= fy; }
      }
    }
    for (let q = 0; q < cols.length; q++) {
      const c = cols[q]!, o = VZ * c, n = Math.ceil(dt / this.colDt[c]!), h = dt / n, e = o + VZ - 1;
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
    const { T, Tm, juice, fatLeft, coll, g, lut, VZ, cut, loss, cap0, stats: S } = this, bone = g.bone, cols = g.cols, down = this.downFace, resting = this.pose.place === 'tabla' && S.surfC[0] + S.surfC[1] > 70;
    if (this.pose.place === 'tabla' && S.brown[0] + S.brown[1] > 0.05) this.restedS += dt; else if (this.pose.place === 'parrilla') this.restedS = 0;
    const casing = cut.casing, melt = cut.melt, tender = cut.tender;
    // a whole casing keeps juice and fat in; a split one lets them pour out
    const leak = casing ? casing.leak + (1 - casing.leak) * S.burst : 1, pour = casing ? leak * (1 + 7 * S.burst) : 1, keep = 1 - 0.45 * S.burst;
    const latent = cut.waterKgM3 * LV, kSq = (1 - Math.exp(-dt / (S.burst > 0 ? 150 - 110 * S.burst : 150))) * leak, kCo = dt / 5200, kd = Math.min(0.2, dt / (resting ? 420 : 2600));
    let rend = 0, boiled = 0;
    for (let q = 0; q < cols.length; q++) {
      const c = cols[q]!, o = VZ * c, dz = g.thick[c]! / VZ;
      let sq0 = 0, sq1 = 0, f0 = 0, f1 = 0;
      const hotBelow = down ? T[o + VZ - 1]! : T[o]!;
      const lift = 0.30 + 0.35 * smooth(60, 98, hotBelow);                                          // steam below pushes juice up
      for (let z = 0; z < VZ; z++) {
        const i = o + z, F = g.fat[i]!, M = 1 - F - bone[i]!; let t = T[i]!, j = juice[i]!;
        if (t > 100 && j > 0.02 && M > 0.05) {                                                     // latent heat holds wet meat at 100 °C
          let dj = (t - 100) * this.rhoC[i]! / (latent * M); if (dj > j - 0.02) dj = j - 0.02;
          j -= dj; t -= dj * latent * M / this.rhoC[i]!; T[i] = t; if (casing) boiled += dj * M * dz;
        }
        if (t > Tm[i]!) Tm[i] = t;
        let cap = juiceCap(Tm[i]!); if (loss !== 1 || cap0 !== 1 || keep !== 1) cap = Math.max(0.05, 1 - loss * (1 - cap / cap0)) * keep;
        if (j > cap) {
          const d = (j - cap) * kSq; j -= d;
          const kg = d * M * cut.waterKgM3 * dz, depth = down ? z : VZ - 1 - z;              // depth from the top face, in voxels
          const top = lift * (0.35 + 0.65 * (1 - depth / (VZ - 1)));
          if (down) { sq0 += kg * top; sq1 += kg * (1 - top); } else { sq1 += kg * top; sq0 += kg * (1 - top); }
        }
        juice[i] = j;
        if (melt) { if (t > melt.fromC) coll[i] = Math.max(0, coll[i]! - dt / melt.tauS * smooth(melt.fromC, melt.toC, t)); }
        else if (tender) { if (t > tender.onsetC) coll[i]! *= 1 - Math.min(1, dt / tender.tauS * smooth(tender.onsetC, tender.fullC, t)); }
        else if (t > 55 && coll[i]! > 0) coll[i] = Math.max(0, coll[i]! - kCo * smooth(55, 88, t) * 1.6 * coll[i]!);
        if (F > 0.03 && t > 48 && fatLeft[i]! > 0) {
          let d = fatLeft[i]! * lut.render[lutIndex(t)]! * dt * 0.55 * pour; if (d > fatLeft[i]!) d = fatLeft[i]!;
          fatLeft[i]! -= d;
          const kg = d * F * FAT_KG_M3 * dz * 0.7; rend += kg;
          if (z >= VZ - 3) { if (down) f1 += kg; else { f1 += kg * 0.55; f0 += kg * 0.1; } }        // the cap melts onto its own face
          else if (z <= 2) f0 += kg; else { f0 += down ? 0 : kg * 0.5; f1 += down ? kg * 0.5 : 0; }
        }
      }
      // juice migrates towards drained layers; much faster while resting off the fire
      for (let z = 0; z < VZ - 1; z++) {
        const i = o + z, a = g.fat[i]! + bone[i]!, b = g.fat[i + 1]! + bone[i + 1]!; if (a > 0.6 || b > 0.6) continue;
        const d = (juice[i]! - juice[i + 1]!) * kd * 0.5;
        juice[i]! -= d * (1 - b); juice[i + 1]! += d * (1 - a);
      }
      this.juiceOut[0][c] = sq0 / dt; this.juiceOut[1][c] = sq1 / dt; this.fatOut[0][c] = f0 / dt; this.fatOut[1][c] = f1 / dt;
    }
    if (casing) this.stepCasing(casing, dt, boiled * cut.waterKgM3 / cols.length);
    if (melt && S.melt > 0.88 && this.pose.place === 'parrilla') {                               // a puddle climbs over the rim of the dish
      const kg = (S.melt - 0.88) * 6e-3 * dt * g.areaM2, each = kg / cols.length; for (const c of cols) this.dripFat[c]! += each; this.dripPending += kg;
    }
    this.updateStats(dt);
  }

  /** Steam that cannot get out fast enough splits the skin; charred skin holds much less. */
  private stepCasing(c: Casing, dt: number, boiled: number): void {
    const S = this.stats, black = Math.max(this.face[0].charArea, this.face[1].charArea), hold = c.holdKgM2 * (1 - c.charWeak * smooth(0.05, 0.6, black));
    this.steam = (this.steam + boiled) * Math.exp(-dt / c.ventS * (1 + 12 * S.burst));
    const over = this.steam / hold - 1;
    if (over > 0) S.burst = Math.min(1, S.burst + dt * 0.05 * (0.35 + Math.min(2, over * 2)));
  }

  // ------------------------------------------------------------------------------------------------ stats

  updateStats(dt = 0): void {
    const { T, Tm, g, stats: S, VZ, cut, den0 } = this, bone = g.bone, cols = g.cols, mid = VZ >> 1;
    let lo = 1e9;
    const at = (c: number) => (T[VZ * c + mid - 1]! + T[VZ * c + mid]!) * 0.5;
    for (let q = 0; q < this.interior.length; q++) { const t = at(this.interior[q]!); if (t < lo) lo = t; }
    let a = 0, b = 0;
    for (let q = 0; q < this.interior.length; q++) { const t = at(this.interior[q]!), w = Math.max(0, 1 - (t - lo) / 5); a += t * w; b += w; }
    S.coreC = a / b;
    let V = 0, W = 0, F = 0, r = 0, j = 0, p = 0, k = 0, co = 0, den = 0, d0 = 0, d1 = 0, h = 0;
    for (let q = 0; q < cols.length; q++) {
      const c = cols[q]!, o = VZ * c, th = g.thick[c]!;
      for (let z = 0; z < VZ; z++) {
        const i = o + z, m = Tm[i]!, f = g.fat[i]!, t = th * (1 - bone[i]!);
        V += t; W += this.juice[i]! * (1 - f - bone[i]!) * th; F += this.fatLeft[i]! * f * th; co += this.coll[i]! * t;
        if (m < DONENESS.jugoso) r += t; else if (m < DONENESS.aPunto) j += t; else if (m < DONENESS.cocido) p += t; else k += t;
        const dn = denat(m); den += dn * t;
        if (z < 4) { d0 += dn * t; h += t; } else if (z >= VZ - 4) d1 += dn * t;
      }
    }
    S.fracRaw = r / V; S.fracJugoso = j / V; S.fracPunto = p / V; S.fracCocido = k / V;
    S.moisture = W / this.W0; S.fatLeft = F / this.F0; S.collagen = co / V;
    den /= V; if (den0 > 0) den = Math.max(0, (den - den0) / (1 - den0));
    if (cut.melt) S.melt = clamp(1 - S.collagen);
    S.shrink = Math.min(S.shrink, 1 - (cut.shrinkK ?? 0.19) * den);
    S.plump = cut.melt ? 1 - 0.45 * S.melt : 1 + 0.10 * smooth(0.03, 0.4, den) - 0.26 * (1 - S.moisture) - 0.05 * smooth(0.5, 1, den) - 0.16 * S.burst;
    // the more contracted face becomes the inner side of the bend; body frame: + = rim towards face 1
    const bend = (cut.curlK ?? 0.011) * (d1 - d0) / h;
    this.curlBody += (bend - this.curlBody) * (dt > 0 ? 1 - Math.exp(-dt / 60) : 0);
    const cw = this.pose.flipped ? -this.curlBody : this.curlBody;
    S.curl = cw > 0 ? cw : cw * 0.35;                                                             // drooping rims are stopped by the bars and the weight
    for (let f = 0; f < 2; f++) { const s = this.face[f as 0 | 1]; S.surfC[f as 0 | 1] = s.meanT; S.brown[f as 0 | 1] = s.meanBrown; S.char[f as 0 | 1] = s.meanChar; S.charArea[f as 0 | 1] = s.charArea; }
    S.saltG = this.saltG; S.restedS = this.restedS;
  }

  /** Heat stored in the volume above 0 °C, J (sensible only). */
  energy(): number {
    const { VX, VY, VZ } = this, A = this.cut.spec.length / VX * this.cut.spec.width / VY; let e = 0;
    for (const c of this.g.cols) for (let z = 0; z < VZ; z++) { const i = z + VZ * c; e += this.T[i]! / this.inv[i]!; }
    return e * A;
  }

  // ------------------------------------------------------------------------------------------------ output

  /** Whether the surface maps changed since the last call. */
  takeChanged(): boolean { this.flush(); const c = this.changed; this.changed = false; return c; }
  private flush(): void { if (this.dirty) this.changed = true; if (this.dirty & 1) this.encode(0); if (this.dirty & 2) this.encode(1); this.dirty = 0; }
  /** Encodes one face into the RGBA8 maps (skinA/skinB layout of the protocol). */
  private encode(f: 0 | 1): void {
    const { g, CELLS } = this, s = this.face[f], { A, B } = this.bytes, base = f * CELLS * 4, iw = 1 / 0.14, isl = 1 / this.cut.saltGPerM2;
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
    const { VX, VY, VZ, COLS } = this, n = VX * VY * VZ, maxTemp = new Uint8Array(n), temp = new Uint8Array(n), juice = new Uint8Array(n);
    for (let c = 0; c < COLS; c++) {
      const s = VZ * this.g.nearCol[c]!;
      for (let z = 0; z < VZ; z++) {
        const o = c + COLS * z;
        maxTemp[o] = clamp(this.Tm[s + z]! + 0.5, 0, 255); temp[o] = clamp(this.T[s + z]! + 0.5, 0, 255); juice[o] = clamp(this.juice[s + z]! * 255 + 0.5, 0, 255);
      }
    }
    return { t: 'vox', id: this.id, dims: [VX, VY, VZ], maxTemp, temp, juice };
  }
}
