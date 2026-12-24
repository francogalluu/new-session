import { VACIO_THERMAL } from '../config/cuts';
import { QUEBRACHO } from '../config/fuels';
import { FIREBOX, GRILL } from '../config/layout';
import { AMBIENT_C, SIM_HZ, TIME_SCALE } from '../config/tuning';
import {
  EMBER_STRIDE, SKIN_H, SKIN_W, VOX_X, VOX_Y, type MeatPose, type SimEvent, type SimPreset, type Snapshot, type ToWorker, type VoxAnswer,
} from '../shared/protocol';
import { clamp, Rng } from '../shared/rng';
import { COLS } from './cutgrid';
import { EMBER_CAP, EmberBed, SIGMA } from './embers';
import { Brasero } from './fire';
import { Flares } from './flares';
import { Meat, type MeatEnv } from './meat';
import { HEAT_N, Radiosity } from './radiosity';

/** Pose used by every preset with the cut on the grill. */
export const PRESET_POSE = { x: 0.08, z: 0, yaw: 0.08 } as const;
/** Sub-systems take turns, at most one per tick, so no tick is much heavier than another. Each integrates its own elapsed time. */
const Sub = { fire: 0, heat: 1, under: 2, fat: 3, conduct: 4, upper: 5, biology: 6 } as const;
const SUBS = 7;
/** 24-tick rota (0.4 s): what changes fast on screen gets more turns. At 1x each tick is 1/6 simulated second. */
const TURNS = [
  Sub.under, Sub.fire, Sub.fat, Sub.conduct, Sub.heat, -1, -1, Sub.upper, Sub.fat, -1, Sub.biology, -1,
  Sub.under, Sub.fire, Sub.fat, Sub.conduct, Sub.heat, -1, -1, -1, Sub.fat, -1, -1, -1,
] as const;
/** Slow sub-systems, updated every other step when running headless at speed. */
const SLOW = [Sub.fire, Sub.heat, Sub.upper, Sub.biology] as const, FAST = [Sub.under, Sub.fat, Sub.conduct] as const;
const DROP_KG = 2.4e-4;
const DT_FAST = 5;                      // simulated seconds per update when running headless at speed
const LV = 2.26e6;

/** The whole simulation. Pure: no worker or DOM APIs. Same seed + same messages = same result. */
export class SimWorld {
  tick = 0; simTime = 0; speed = 1;
  grillH: number = GRILL.startH;
  bed!: EmberBed; fire!: Brasero; flares!: Flares;
  readonly rad = new Radiosity();
  readonly meat = new Meat(VACIO_THERMAL);
  readonly barT = new Float32Array(HEAT_N).fill(AMBIENT_C);
  private rng!: Rng;
  private events: SimEvent[] = [];
  private acc = new Float64Array(SUBS);      // simulated time owed to each sub-system
  private rates = { evap: 0, drip: 0, smoke: 0, sizzle: 0 };
  private dripRate = 0; private sear = 0;
  private slowDt = 0; private fastDt = DT_FAST;
  private quiet = false;                       // no events while a preset is being cooked
  private pool: Snapshot[] = [];
  private p2 = { x: 0, z: 0 };
  private env: MeatEnv = { rad: this.rad, barT: this.barT, grillH: GRILL.startH, flares: [] };

  constructor(public seed = 1, preset: SimPreset = 'inicio') { this.start(seed); if (preset !== 'inicio') this.runPreset(preset); }

  private start(seed: number): void {
    this.seed = seed; this.tick = 0; this.simTime = 0; this.grillH = GRILL.startH; this.speed = 1;
    this.rng = new Rng(Math.imul(seed, 0x9e3779b1) + 17);
    this.bed = new EmberBed(QUEBRACHO, this.rng); this.fire = new Brasero(QUEBRACHO, this.rng, this.bed); this.flares = new Flares(this.rng, this.rad);
    this.env.flares = this.flares.list;
    const ev = (type: SimEvent['type'], x: number, y: number, z: number, s: number) => { if (!this.quiet && this.events.length < 64) this.events.push({ type, x, y, z, s }); };
    this.bed.onEvent = ev; this.fire.onEvent = ev; this.flares.onEvent = (t, x, z, s) => ev(t, x, FIREBOX.floorY + 0.04, z, s);
    this.bed.seedBed();
    this.fire.addLog(0.5); this.fire.addLog(0.25); this.fire.addLog();
    this.meat.reset(); this.meat.setPose({ x: 0, z: 0, yaw: 0, flipped: false, place: 'tabla' });
    this.events.length = 0; this.acc.fill(0); this.dripRate = 0; this.sear = 0; this.rates = { evap: 0, drip: 0, smoke: 0, sizzle: 0 };
    this.fire.step(0.01); this.bed.burn(0.5, this.fire.flame); this.rad.emit(this.bed); this.rad.solve(this.grillH, this.fire.source);
    for (let c = 0; c < HEAT_N; c++) this.barT[c] = this.barEquilibrium(c);
  }

  // -------------------------------------------------------------------------------------------- input

  handle(m: ToWorker): void {
    switch (m.t) {
      case 'init': this.start(m.seed); if (m.preset && m.preset !== 'inicio') this.runPreset(m.preset); break;
      case 'preset': this.start(this.seed); if (m.preset !== 'inicio') this.runPreset(m.preset); break;
      case 'step': this.step(m.ticks); break;
      case 'speed': this.speed = clamp(m.scale, 0, 4); break;
      case 'grill': this.grillH = clamp(m.h, GRILL.minH, GRILL.maxH); break;
      case 'pose': this.setPose(m.pose); break;
      case 'salt': this.meat.salt(m.u, m.v, m.face, m.amount); break;
      case 'rake': this.bed.rake(m.x, m.z, m.dx, m.dz, m.width); break;
      case 'blow': this.bed.blow(m.x, m.z, m.strength); break;
      case 'log': this.fire.addLog(); break;
      case 'voxels': break;                    // answered by the owner through vox()
    }
  }

  private setPose(p: MeatPose): void {
    if (this.meat.setPose(p) !== 'land') return;
    const f = this.meat.face[this.meat.downFace], bar = this.rad.sample(this.barT, p.x, p.z);
    const s = clamp((bar - 80) / 160) * (0.55 + 0.45 * clamp(1 - f.meanBrown));
    this.sear = Math.max(this.sear, s);
    if (!this.quiet) this.events.push({ type: 'sear', x: p.x, y: FIREBOX.floorY + this.grillH, z: p.z, s });
  }

  // -------------------------------------------------------------------------------------------- time

  step(ticks: number): void {
    const dt = TIME_SCALE * this.speed / SIM_HZ;
    for (let k = 0; k < ticks; k++) {
      this.tick++; this.simTime += dt;
      this.bed.mech(1 / SIM_HZ);
      for (let p = 0; p < SUBS; p++) this.acc[p]! += dt;
      const p = TURNS[this.tick % TURNS.length]!;
      if (p < 0) continue;
      const h = this.acc[p]!; this.acc[p] = 0;
      if (h > 0) this.phase(p, h);
    }
  }

  /** Headless fast-forward: every sub-system with a larger, still accurate step. */
  private advance(seconds: number): void {
    const n = Math.max(1, Math.ceil(seconds / this.fastDt)), dt = seconds / n;
    for (let k = 0; k < n; k++) {
      this.simTime += dt; this.tick += Math.round(dt * SIM_HZ / TIME_SCALE);
      for (let q = 0; q < 2; q++) this.bed.mech(1 / SIM_HZ);
      this.slowDt += dt;
      if (this.slowDt >= 1.5 * this.fastDt || seconds < this.fastDt) { for (const p of SLOW) this.phase(p, this.slowDt); this.slowDt = 0; }
      for (const p of FAST) this.phase(p, dt);
    }
  }

  private phase(p: number, dt: number): void {
    const { meat, env } = this;
    env.grillH = this.grillH;
    switch (p) {
      case Sub.fire: this.fire.step(dt); this.bed.burn(dt, this.fire.flame); break;
      case Sub.heat: this.rad.emit(this.bed); this.rad.solve(this.grillH, this.fire.source); this.stepBars(dt); break;
      case Sub.under: meat.stepSkin(meat.downFace, dt, env); break;
      case Sub.fat: this.drips(dt); this.flares.step(dt, this.grillH); this.updateRates(dt); break;
      case Sub.upper: meat.stepSkin(meat.downFace ? 0 : 1, dt, env); break;
      case Sub.conduct: meat.conduct(dt); break;
      case Sub.biology: meat.biology(dt); break;
    }
  }

  // -------------------------------------------------------------------------------------------- bars, drips, rates

  /** Steady temperature of a bar: radiation from below against losses of both sides. */
  private barEquilibrium(c: number): number {
    const q = 0.82 * this.rad.rad[c]!, g = this.rad.gas[c]!, T4a = (AMBIENT_C + 273) ** 4;
    let T = 200;
    for (let i = 0; i < 4; i++) {
      const K = T + 273, r = q + 24 * (g - T) - 1.5 * SIGMA * (K * K * K * K - T4a);
      T += r / (24 + 6 * SIGMA * K * K * K);
    }
    return Math.max(AMBIENT_C, T);
  }
  private stepBars(dt: number): void {
    const k = 1 - Math.exp(-dt / 210);
    for (let c = 0; c < HEAT_N; c++) this.barT[c]! += (this.barEquilibrium(c) - this.barT[c]!) * k;
  }

  private drips(dt: number): void {
    const m = this.meat;
    let fell = 0;
    while (m.dripPending >= DROP_KG && fell < 12) {
      // pick a column with probability proportional to what hangs under it
      let r = this.rng.next() * m.dripPending, col = -1;
      for (let c = 0; c < COLS; c++) { const w = m.dripFat[c]! + m.dripJuice[c]!; if (w <= 0) continue; col = c; r -= w; if (r <= 0) break; }
      if (col < 0) { m.dripPending = 0; break; }
      const cx = col % VOX_X, cy = Math.floor(col / VOX_X);
      m.toWorld((cx + this.rng.next()) / VOX_X, (cy + this.rng.next()) / VOX_Y, this.p2);
      // a drop gathers what hangs in the neighbourhood
      let fat = 0, all = 0; const size = DROP_KG * (0.6 + 0.9 * this.rng.next());
      for (let ring = 0; ring < 5 && all < size; ring++) for (let b = -ring; b <= ring; b++) for (let a = -ring; a <= ring; a++) {
        if (Math.max(Math.abs(a), Math.abs(b)) !== ring || cx + a < 0 || cx + a >= VOX_X || cy + b < 0 || cy + b >= VOX_Y) continue;
        const c = cx + a + VOX_X * (cy + b), f = m.dripFat[c]!, j = m.dripJuice[c]!, t = f + j; if (t <= 0 || all >= size) continue;
        const k = Math.min(1, (size - all) / t); fat += f * k; all += t * k; m.dripFat[c] = f * (1 - k); m.dripJuice[c] = j * (1 - k);
      }
      if (all <= 0) break;
      m.dripPending -= all; fell++;
      this.dripRate += all / 8;
      if (m.pose.place !== 'parrilla') continue;
      this.flares.drop(this.p2.x, this.p2.z, fat);
      if (!this.quiet && this.events.length < 64) this.events.push({ type: 'drip', x: this.p2.x, y: FIREBOX.floorY + 0.03, z: this.p2.z, s: clamp(all / (DROP_KG * 1.5) * (0.35 + 0.65 * fat / all)) });
    }
    this.dripRate *= Math.exp(-dt / 8);
  }

  private updateRates(dt: number): void {
    const m = this.meat, r = this.rates, on = m.pose.place === 'parrilla' ? 1 : 0;
    this.sear *= Math.exp(-dt / 14);
    r.evap = clamp(on * m.evapW / LV / 2.5e-4);
    r.drip = clamp(this.dripRate / 1.6e-4);
    r.smoke = clamp(this.flares.smoke / 1.6e-4 + 0.25 * on * m.face[m.downFace].meanChar + 0.10 * r.evap + 0.12 * this.fire.flame);
    r.sizzle = clamp(on * (0.75 * m.crackle + 0.25 * r.evap + 0.15 * r.drip) + 0.6 * this.sear * on);
  }

  // -------------------------------------------------------------------------------------------- presets

  private cookUntil(maxS: number, done: () => boolean): void { const t0 = this.simTime; while (this.simTime - t0 < maxS && !done()) this.advance(this.fastDt); }
  private place(flipped: boolean): void { this.meat.setPose({ ...PRESET_POSE, flipped, place: 'parrilla' }); }
  /** A cook's handful: ~120 g/m² in many pinches. */
  saltFace(face: 0 | 1): void {
    const n = 30, grams = 120 * this.meat.g.areaM2;
    for (let k = 0; k < n; k++) this.meat.salt(this.rng.range(0.08, 0.92), this.rng.range(0.12, 0.88), face, grams / n * this.rng.range(0.5, 1.5));
  }

  /** What a good asador does every few minutes: drags fresh embers from the brasero to under the meat. */
  private tend(strokes = 3): void {
    for (let k = 0; k < strokes; k++) this.bed.rake(-0.93, [0.11, -0.13, -0.01][k]!, 0.80, 0.02, 0.17);
    for (let k = 0; k < 40 && this.bed.awakeCount > 0; k++) this.bed.mech(1 / SIM_HZ);
  }

  private runPreset(p: SimPreset): void {
    this.quiet = this.bed.instant = true; this.fastDt = DT_FAST; this.slowDt = 0;
    const S = this.meat.stats, first = () => {                                     // a careful cook: a stroke of fresh embers half way through the side
      this.cookUntil(840, () => false); this.tend(1);
      this.cookUntil(2400, () => S.coreC > 42.5 && S.brown[0] > 0.55);
    };
    if (p !== 'inicio') { this.saltFace(0); this.saltFace(1); }
    this.place(false);
    switch (p) {
      case 'inicio': break;
      case 'crudo': this.advance(2); break;
      case 'mitad': first(); this.place(true); this.advance(12); break;
      case 'listo': first(); this.place(true); this.tend(); this.cookUntil(2400, () => S.coreC > 58.6); break;
      case 'llamarada':
        this.cookUntil(1500, () => S.brown[0] > 0.45);
        this.place(true); this.grillH = GRILL.minH;
        this.cookUntil(1500, () => this.flares.list.length >= 2 && this.flares.list.reduce((a, f) => a + f.s, 0) > 0.9);
        break;
      case 'quemado': {
        let fanned = 0; this.fastDt = 6.5;
        this.grillH = GRILL.minH; this.fire.addLog(); this.fire.addLog();
        this.tend();
        // someone keeps feeding and fanning the coals, turns the meat now and then and forgets to take it off
        const fan = () => { if (this.simTime - fanned > 80) { fanned = this.simTime; for (const x of [-0.12, 0.08, 0.28]) this.bed.blow(x, 0, 0.7); } };
        this.cookUntil(1200, () => { fan(); return S.char[0] > 0.72; });
        for (let k = 0; k < 6 && !(S.coreC > 81 && Math.min(S.char[0], S.char[1]) > 0.7); k++) {
          this.place(k % 2 === 0); this.tend(2);
          this.cookUntil(660, () => { fan(); return S.coreC > 81.5 && Math.min(S.char[0], S.char[1]) > 0.7; });
        }
        break;
      }
    }
    this.quiet = this.bed.instant = false; this.events.length = 0;
  }

  // -------------------------------------------------------------------------------------------- output

  /** Fresh or recycled buffers; hand old snapshots back with recycle() to avoid allocations. */
  snapshot(): Snapshot {
    const { bed, meat, rad, fire } = this, S = meat.stats, used = bed.n * EMBER_STRIDE;
    const s: Snapshot = this.pool.pop() ?? {
      t: 'snap', tick: 0, simTime: 0, embers: new Float32Array(EMBER_CAP * EMBER_STRIDE), emberCount: 0, heat: new Float32Array(HEAT_N),
      skinA: new Uint8Array(SKIN_W * SKIN_H * 8), skinB: new Uint8Array(SKIN_W * SKIN_H * 8), flares: [], events: [], meat: { ...S }, pose: { ...meat.pose }, grillH: 0,
      bed: { massUnderGrill: 0, massTotal: 0, meanTempC: 0, logsBurning: 0, flame: 0 }, rates: { evap: 0, drip: 0, smoke: 0, sizzle: 0 }, gridFlux: new Float32Array(HEAT_N),
    };
    s.tick = this.tick; s.simTime = this.simTime; s.emberCount = bed.n;
    bed.write(s.embers); if (used < s.embers.length) s.embers.fill(0, used);
    s.heat.set(rad.heat); s.gridFlux.set(rad.gridFlux); s.skinA.set(meat.skinA); s.skinB.set(meat.skinB);
    s.flares = this.flares.list.map(f => ({ ...f })); s.events = this.events.length ? this.events.splice(0) : [];
    s.meat = { ...S, surfC: [S.surfC[0], S.surfC[1]], brown: [S.brown[0], S.brown[1]], char: [S.char[0], S.char[1]], charArea: [S.charArea[0], S.charArea[1]] };
    s.pose = { ...meat.pose }; s.grillH = this.grillH; s.rates = { ...this.rates };
    s.bed = { massUnderGrill: bed.mass(GRILL.x0), massTotal: bed.mass(), meanTempC: bed.meanTemp(), logsBurning: fire.logs.length, flame: fire.flame };
    return s;
  }
  recycle(s: Snapshot): void { if (s.embers.byteLength > 0 && this.pool.length < 4) this.pool.push(s); }

  vox(): VoxAnswer { return this.meat.vox(); }
}
