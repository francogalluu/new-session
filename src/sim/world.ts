import { thermalOf, VACIO_THERMAL } from '../config/cuts';
import { DEFAULT_FUEL, QUEBRACHO, WOODS } from '../config/fuels';
import { FIREBOX, GRILL } from '../config/layout';
import { AMBIENT_C, SIM_HZ, TIME_SCALE } from '../config/tuning';
import type { FuelLoad, Piece } from '../shared/cuts';
import {
  EMBER_STRIDE, type MeatPose, type MeatSnap, type MeatStats, type SimEvent, type SimPreset, type Snapshot, type ToWorker, type VoxAnswer,
} from '../shared/protocol';
import { clamp, Rng, smooth } from '../shared/rng';
import { cutGrid } from './cutgrid';
import { EMBER_CAP, EmberBed, SIGMA } from './embers';
import { Brasero } from './fire';
import { Flares } from './flares';
import { Meat, type MeatEnv } from './meat';
import { HEAT_N, Radiosity } from './radiosity';

/** Pose used by every preset with the cut on the grill. */
export const PRESET_POSE = { x: 0.08, z: 0, yaw: 0.08 } as const;
/** Sub-systems take turns, so no tick is much heavier than another. Each integrates its own elapsed time. The first four belong to a piece. */
const Sub = { under: 0, upper: 1, conduct: 2, biology: 3, fire: 4, heat: 5, fat: 6 } as const;
const OWN = 4;
/** 24-tick rota (0.4 s) of a single piece: what changes fast on screen gets more turns. At 1x each tick is 1/6 simulated second. */
const TURNS = [
  Sub.under, Sub.fire, Sub.fat, Sub.conduct, Sub.heat, -1, -1, Sub.upper, Sub.fat, -1, Sub.biology, -1,
  Sub.under, Sub.fire, Sub.fat, Sub.conduct, Sub.heat, -1, -1, -1, Sub.fat, -1, -1, -1,
] as const;
const ROTA = TURNS.length;
/** Rough cost of one turn, microseconds: per skin cell or per voxel for a piece, flat for the rest. Only used to spread the work. */
const COST = [0.13, 0.11, 0.022, 0.045, 400, 350, 60] as const;
/** Slow sub-systems, updated every other step when running headless at speed. */
const SLOW = [Sub.fire, Sub.heat, Sub.upper, Sub.biology] as const, FAST = [Sub.under, Sub.fat, Sub.conduct] as const;
const DROP_KG = 2.4e-4;
const DT_FAST = 5;                      // simulated seconds per update when running headless at speed
const LV = 2.26e6;

export interface Setup { pieces?: Piece[]; fuel?: FuelLoad; lit?: boolean; /** somebody lit it early: a settled bed of embers under the grill and one log finishing */ ready?: boolean; }
interface Rates { evap: number; drip: number; smoke: number; sizzle: number; }
/** One piece and what the world keeps track of for it. */
interface Unit { id: number; meat: Meat; acc: Float64Array; active: boolean; rates: Rates; evap: number; dripRate: number; sear: number; size: number; }

/** The whole simulation. Pure: no worker or DOM APIs. Same seed + same messages = same result. */
export class SimWorld {
  tick = 0; simTime = 0; speed = 1;
  grillH: number = GRILL.startH;
  bed!: EmberBed; fire!: Brasero; flares!: Flares;
  readonly rad = new Radiosity();
  readonly barT = new Float32Array(HEAT_N).fill(AMBIENT_C);
  units: Unit[] = [];
  private setup: Setup = {};
  private rng!: Rng;
  private events: SimEvent[] = [];
  private acc = new Float64Array(8);         // simulated time owed to fire, heat and fat
  private rota: number[][] = [];              // per tick: 8 * unit + sub-system
  private rates: Rates = { evap: 0, drip: 0, smoke: 0, sizzle: 0 };
  private slowDt = 0; private fastDt = DT_FAST;
  private quiet = false;                       // no events while a preset is being cooked
  private pool: Snapshot[] = [];
  private skins = new Map<number, Uint8Array[]>();   // spare surface maps by size
  private p2 = { x: 0, z: 0 };
  private env: MeatEnv = { rad: this.rad, barT: this.barT, grillH: GRILL.startH, flares: [], lick: 0 };

  constructor(public seed = 1, preset: SimPreset = 'inicio', setup: Setup = {}) { this.setup = setup; this.start(seed, preset); }

  /** The first piece. */
  get meat(): Meat { return this.units[0]!.meat; }
  /** A piece by id; the first one when omitted. */
  unit(id?: number): Unit | undefined { return id === undefined ? this.units[0] : this.units.find(u => u.id === id); }

  private start(seed: number, preset: SimPreset = 'inicio', pieces = this.setup.pieces): void {
    const S = this.setup, lit = preset !== 'inicio' || S.lit !== false, load = S.fuel ?? (lit ? null : DEFAULT_FUEL), fuel = load ? WOODS[load.wood] : QUEBRACHO;
    this.seed = seed; this.tick = 0; this.simTime = 0; this.grillH = GRILL.startH; this.speed = 1;
    this.rng = new Rng(Math.imul(seed, 0x9e3779b1) + 17);
    this.bed = new EmberBed(fuel, this.rng); this.fire = new Brasero(fuel, this.rng, this.bed, load); this.flares = new Flares(this.rng, this.rad);
    this.env.flares = this.flares.list;
    const ev = (type: SimEvent['type'], x: number, y: number, z: number, s: number, id?: number) => { if (!this.quiet && this.events.length < 64) this.events.push(id === undefined ? { type, x, y, z, s } : { type, x, y, z, s, id }); };
    this.bed.onEvent = ev; this.fire.onEvent = ev; this.flares.onEvent = (t, x, z, s) => ev(t, x, FIREBOX.floorY + 0.04, z, s, this.over(x, z));
    if (lit && S.ready) { this.bed.seedBed(1350, 0.66); this.fire.addLog(0.6); if (load) this.fire.addLog(0.05); }
    else if (lit) { this.bed.seedBed(); this.fire.addLog(0.5); this.fire.addLog(0.25); this.fire.addLog(load ? 0.05 : 0); }
    const list = pieces?.length ? pieces : null;
    if (!this.units.length || list !== this.cooked) {
      this.cooked = list;
      this.units = (list ?? [{ id: 0, spec: VACIO_THERMAL.spec }]).map(p => {
        const cut = list ? thermalOf(p.spec) : VACIO_THERMAL, meat = new Meat(cut, cutGrid(cut.spec), p.id);
        return { id: p.id, meat, acc: new Float64Array(OWN), active: true, rates: { evap: 0, drip: 0, smoke: 0, sizzle: 0 }, evap: 0, dripRate: 0, sear: 0, size: Math.min(1, meat.g.areaM2 / 0.075) };
      });
    }
    this.flares.max = this.units.length > 1 ? 9 : 6;
    for (const u of this.units) {
      u.meat.reset(); u.meat.setPose({ x: 0, z: 0, yaw: 0, flipped: false, place: 'tabla' });
      u.acc.fill(0); u.dripRate = u.sear = u.evap = 0; u.rates = { evap: 0, drip: 0, smoke: 0, sizzle: 0 };
    }
    this.events.length = 0; this.acc.fill(0); this.rates = { evap: 0, drip: 0, smoke: 0, sizzle: 0 };
    this.fire.step(0.01); this.bed.burn(0.5, this.fire.blaze); this.rad.emit(this.bed); this.rad.solve(this.grillH, this.fire.source);
    for (let c = 0; c < HEAT_N; c++) this.barT[c] = this.barEquilibrium(c);
    this.plan();
    if (preset !== 'inicio') this.runPreset(preset);
  }
  private cooked: Piece[] | null = null;

  /** Piece on the grill above (x,z), if any. */
  private over(x: number, z: number): number | undefined {
    let best = 1.15, id: number | undefined;
    for (const u of this.units) {
      const p = u.meat.pose, c = u.meat.cut.spec; if (p.place !== 'parrilla') continue;
      const dx = x - p.x, dz = z - p.z, co = Math.cos(p.yaw), si = Math.sin(p.yaw), a = (dx * co - dz * si) / (c.length / 2), b = (dx * si + dz * co) / (c.width / 2), d = Math.hypot(a, b);
      if (d < best) { best = d; id = u.id; }
    }
    return id;
  }

  /** Lays the turns of every busy piece out over the rota, heaviest first, always on the emptiest tick. */
  private plan(): void {
    const U = this.units, rota: number[][] = Array.from({ length: ROTA }, () => []);
    this.rota = rota;
    if (U.length === 1) { U[0]!.active = true; TURNS.forEach((s, k) => { if (s >= 0) rota[k]!.push(s); }); return; }
    const jobs: { code: number; cost: number; every: number }[] = [
      { code: Sub.fire, cost: COST[Sub.fire], every: 12 }, { code: Sub.heat, cost: COST[Sub.heat], every: 12 }, { code: Sub.fat, cost: COST[Sub.fat], every: 6 }];
    U.forEach((u, k) => {
      u.active = !u.meat.idle; if (!u.active) { u.acc.fill(0); return; }
      const cells = u.meat.g.cells.length, vox = u.meat.g.cols.length * u.meat.VZ, often = u.meat.pose.place === 'tabla' ? ROTA : ROTA / 2;
      for (const s of [Sub.under, Sub.upper, Sub.conduct, Sub.biology]) jobs.push({ code: 8 * k + s, cost: COST[s] * (s === Sub.under || s === Sub.upper ? cells : vox), every: s === Sub.under || s === Sub.conduct ? often : ROTA });
    });
    const load = new Float64Array(ROTA);
    for (const j of jobs.sort((a, b) => b.cost - a.cost || a.code - b.code)) {
      let at = 0, low = Infinity;
      for (let k = 0; k < j.every; k++) { let m = 0; for (let q = k; q < ROTA; q += j.every) m = Math.max(m, load[q]!); if (m < low - 1e-9) { low = m; at = k; } }
      for (let q = at; q < ROTA; q += j.every) { load[q]! += j.cost; rota[q]!.push(j.code); }
    }
  }

  // -------------------------------------------------------------------------------------------- input

  handle(m: ToWorker): void {
    switch (m.t) {
      case 'init': this.setup = { pieces: m.pieces, fuel: m.fuel, lit: m.lit, ready: m.ready }; this.start(m.seed, m.preset); break;
      case 'preset': this.start(this.seed, m.preset); break;
      case 'step': this.step(m.ticks); break;
      case 'speed': this.speed = clamp(m.scale, 0, 4); break;
      case 'grill': this.grillH = clamp(m.h, GRILL.minH, GRILL.maxH); break;
      case 'pose': { const u = this.unit(m.id); if (u) this.setPose(u, m.pose); break; }
      case 'salt': this.unit(m.id)?.meat.salt(m.u, m.v, m.face, m.amount); break;
      case 'rake': this.bed.rake(m.x, m.z, m.dx, m.dz, m.width); break;
      case 'blow': this.bed.blow(m.x, m.z, m.strength); this.fire.blow(m.x, m.z, m.strength); break;
      case 'rain': this.bed.wet = clamp(m.k, 0, 1); break;
      case 'log': this.fire.addLog(); break;
      case 'paper': this.fire.addPaper(); break;
      case 'kindling': this.fire.addKindling(); break;
      case 'match': this.fire.match(); break;
      case 'fuel': this.fire.pile.paper += m.paper; this.fire.pile.kindling += m.kindling; this.fire.pile.logs += m.logs; break;
      case 'voxels': break;                    // answered by the owner through vox()
    }
  }

  private setPose(u: Unit, p: MeatPose): void {
    const m = u.meat, was = m.pose.place, land = m.setPose(p) === 'land';
    if (this.units.length > 1 && was !== p.place) this.plan();
    if (!land) return;
    const f = m.face[m.downFace], bar = this.rad.sample(this.barT, p.x, p.z);
    const s = clamp((bar - 80) / 160) * (0.55 + 0.45 * clamp(1 - f.meanBrown)) * (m.cut.dish ? 0.3 : 1);
    u.sear = Math.max(u.sear, s);
    if (!this.quiet) this.events.push({ type: 'sear', x: p.x, y: FIREBOX.floorY + this.grillH, z: p.z, s, id: u.id });
  }

  // -------------------------------------------------------------------------------------------- time

  step(ticks: number): void {
    const dt = TIME_SCALE * this.speed / SIM_HZ, U = this.units;
    for (let k = 0; k < ticks; k++) {
      this.tick++; this.simTime += dt;
      this.bed.mech(1 / SIM_HZ);
      for (let p = OWN; p < 7; p++) this.acc[p]! += dt;
      for (let q = 0; q < U.length; q++) { const u = U[q]!; if (u.active) for (let p = 0; p < OWN; p++) u.acc[p]! += dt; }
      const slot = this.tick % ROTA;
      if (slot === 0 && U.length > 1) for (const u of U) if (u.active === u.meat.idle) { this.plan(); break; }      // something went cold
      const jobs = this.rota[slot]!;
      for (let q = 0; q < jobs.length; q++) {
        const code = jobs[q]!, p = code & 7, u = p < OWN ? U[code >> 3]! : null, acc = u ? u.acc : this.acc, h = acc[p]!; acc[p] = 0;
        if (h <= 0) continue;
        if (u) this.turn(u, p, h); else this.phase(p, h);
      }
    }
  }

  /** Headless fast-forward: every sub-system with a larger, still accurate step. */
  private advance(seconds: number): void {
    const n = Math.max(1, Math.ceil(seconds / this.fastDt)), dt = seconds / n;
    const run = (p: number, h: number) => { if (p < OWN) { for (const u of this.units) if (u.active) this.turn(u, p, h); } else this.phase(p, h); };
    for (let k = 0; k < n; k++) {
      this.simTime += dt; this.tick += Math.round(dt * SIM_HZ / TIME_SCALE);
      for (let q = 0; q < 2; q++) this.bed.mech(1 / SIM_HZ);
      this.slowDt += dt;
      if (this.slowDt >= 1.5 * this.fastDt || seconds < this.fastDt) { for (const p of SLOW) run(p, this.slowDt); this.slowDt = 0; }
      for (const p of FAST) run(p, dt);
    }
  }

  /** World-wide sub-systems. */
  private phase(p: number, dt: number): void {
    switch (p) {
      case Sub.fire: this.fire.step(dt); this.bed.burn(dt, this.fire.blaze); this.env.lick = 0.9 * smooth(0.55, 1, this.fire.blaze); break;
      case Sub.heat: this.rad.emit(this.bed); this.rad.solve(this.grillH, this.fire.source); this.stepBars(dt); break;
      case Sub.fat: for (const u of this.units) this.drips(u, dt); this.flares.step(dt, this.grillH); this.updateRates(dt); break;
    }
  }
  /** Sub-systems of one piece. */
  private turn(u: Unit, p: number, dt: number): void {
    const { env } = this, m = u.meat;
    env.grillH = this.grillH;
    switch (p) {
      case Sub.under: m.stepSkin(m.downFace, dt, env); break;
      case Sub.upper: m.stepSkin(m.downFace ? 0 : 1, dt, env); break;
      case Sub.conduct: m.conduct(dt); break;
      case Sub.biology: m.biology(dt); if (m.stats.burst > m.popped + 0.12) this.pop(u); break;
    }
  }
  /** The casing gives way (again): a spurt of fat and juice. */
  private pop(u: Unit): void {
    const m = u.meat, d = m.stats.burst - m.popped; m.popped = m.stats.burst + (m.stats.burst > 0.5 ? 0.25 : 0.1);
    if (!this.quiet) this.events.push({ type: 'pop', x: m.pose.x, y: FIREBOX.floorY + this.grillH + 0.02, z: m.pose.z, s: clamp(0.55 + 2 * d), id: u.id });
    if (m.pose.place !== 'parrilla') return;
    for (let k = 0; k < 4; k++) { m.toWorld(this.rng.range(0.2, 0.8), this.rng.range(0.1, 0.9), this.p2); this.flares.drop(this.p2.x, this.p2.z, 4e-4 * (0.6 + m.cut.spec.marbling)); }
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

  private drips(u: Unit, dt: number): void {
    const m = u.meat, { VX, VY, COLS } = m, most = this.units.length > 1 ? 3 : 12;
    let fell = 0;
    while (m.dripPending >= DROP_KG && fell < most) {
      // pick a column with probability proportional to what hangs under it
      let r = this.rng.next() * m.dripPending, col = -1;
      for (let c = 0; c < COLS; c++) { const w = m.dripFat[c]! + m.dripJuice[c]!; if (w <= 0) continue; col = c; r -= w; if (r <= 0) break; }
      if (col < 0) { m.dripPending = 0; break; }
      const cx = col % VX, cy = Math.floor(col / VX);
      m.toWorld((cx + this.rng.next()) / VX, (cy + this.rng.next()) / VY, this.p2);
      // a drop gathers what hangs in the neighbourhood
      let fat = 0, all = 0; const size = DROP_KG * (0.6 + 0.9 * this.rng.next());
      for (let ring = 0; ring < 5 && all < size; ring++) for (let b = -ring; b <= ring; b++) for (let a = -ring; a <= ring; a++) {
        if (Math.max(Math.abs(a), Math.abs(b)) !== ring || cx + a < 0 || cx + a >= VX || cy + b < 0 || cy + b >= VY) continue;
        const c = cx + a + VX * (cy + b), f = m.dripFat[c]!, j = m.dripJuice[c]!, t = f + j; if (t <= 0 || all >= size) continue;
        const k = Math.min(1, (size - all) / t); fat += f * k; all += t * k; m.dripFat[c] = f * (1 - k); m.dripJuice[c] = j * (1 - k);
      }
      if (all <= 0) break;
      m.dripPending -= all; fell++;
      u.dripRate += all / 8;
      if (m.pose.place !== 'parrilla') continue;
      this.flares.drop(this.p2.x, this.p2.z, fat);
      if (!this.quiet && this.events.length < 64) this.events.push({ type: 'drip', x: this.p2.x, y: FIREBOX.floorY + 0.03, z: this.p2.z, s: clamp(all / (DROP_KG * 1.5) * (0.35 + 0.65 * fat / all)), id: u.id });
    }
    u.dripRate *= Math.exp(-dt / 8);
  }

  private updateRates(dt: number): void {
    const R = this.rates; let evap = 0, drip = 0, smoke = 0, quietness = 1;
    for (const u of this.units) {
      const m = u.meat, r = u.rates, on = m.pose.place === 'parrilla' ? 1 : 0;
      u.sear *= Math.exp(-dt / 14);
      if (!on && !u.active) { r.evap = r.drip = r.smoke = r.sizzle = 0; continue; }
      const e = on * m.evapW / LV / 2.5e-4;
      r.evap = clamp(e); r.drip = clamp(u.dripRate / 1.6e-4);
      r.smoke = clamp(u.size * 0.25 * on * m.face[m.downFace].meanChar + 0.10 * r.evap);
      r.sizzle = clamp(Math.sqrt(u.size) * on * (0.75 * m.crackle + 0.25 * r.evap + 0.15 * r.drip) + 0.6 * u.sear * on);
      evap += e; drip += u.dripRate; smoke += r.smoke; quietness *= 1 - r.sizzle;
    }
    R.evap = clamp(evap); R.drip = clamp(drip / 1.6e-4); R.sizzle = this.units.length === 1 ? this.units[0]!.rates.sizzle : 1 - quietness;
    R.smoke = clamp(this.flares.smoke / 1.6e-4 + smoke + this.fire.smoke);
  }

  // -------------------------------------------------------------------------------------------- presets

  private cookUntil(maxS: number, done: () => boolean): void { const t0 = this.simTime; while (this.simTime - t0 < maxS && !done()) this.advance(this.fastDt); }
  private place(flipped: boolean): void { this.meat.setPose({ ...PRESET_POSE, flipped, place: 'parrilla' }); if (this.units.length > 1) this.plan(); }
  /** A cook's handful: ~120 g/m² in many pinches. */
  saltFace(face: 0 | 1, id?: number): void {
    const m = this.unit(id)!.meat, n = 30, grams = 120 * m.g.areaM2;
    for (let k = 0; k < n; k++) m.salt(this.rng.range(0.08, 0.92), this.rng.range(0.12, 0.88), face, grams / n * this.rng.range(0.5, 1.5));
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
    const { bed, meat, rad, fire } = this, used = bed.n * EMBER_STRIDE, bytes = meat.CELLS * 8;
    const s: Snapshot = this.pool.pop() ?? {
      t: 'snap', tick: 0, simTime: 0, embers: new Float32Array(EMBER_CAP * EMBER_STRIDE), emberCount: 0, heat: new Float32Array(HEAT_N),
      skinA: new Uint8Array(bytes), skinB: new Uint8Array(bytes), flares: [], events: [], meat: copyStats(meat.stats), pose: { ...meat.pose }, grillH: 0,
      bed: { massUnderGrill: 0, massTotal: 0, meanTempC: 0, logsBurning: 0, flame: 0 }, rates: { evap: 0, drip: 0, smoke: 0, sizzle: 0 }, gridFlux: new Float32Array(HEAT_N), meats: [], fire: fire.snap(),
    };
    if (s.skinA.length !== bytes) { s.skinA = new Uint8Array(bytes); s.skinB = new Uint8Array(bytes); }       // recycled from a run with other cuts
    s.tick = this.tick; s.simTime = this.simTime; s.emberCount = bed.n;
    bed.write(s.embers); if (used < s.embers.length) s.embers.fill(0, used);
    s.heat.set(rad.heat); s.gridFlux.set(rad.gridFlux); s.skinA.set(meat.skinA); s.skinB.set(meat.skinB);
    s.flares = this.flares.list.map(f => ({ ...f })); s.events = this.events.length ? this.events.splice(0) : [];
    s.meats = this.units.map((u): MeatSnap => {
      const m = u.meat, fresh = m.takeChanged();
      return { id: u.id, stats: copyStats(m.stats), pose: { ...m.pose }, rates: { ...u.rates }, skinA: fresh ? this.spare(m.skinA) : null, skinB: fresh ? this.spare(m.skinB) : null };
    });
    s.meat = copyStats(meat.stats); s.pose = { ...meat.pose }; s.grillH = this.grillH; s.rates = { ...this.rates }; s.fire = fire.snap();
    s.bed = { massUnderGrill: bed.mass(GRILL.x0), massTotal: bed.mass(), massLoose: bed.loose(GRILL.x0), meanTempC: bed.meanTemp(), logsBurning: this.setup.fuel || this.setup.lit === false ? fire.logs.filter(l => l.stage !== 'cold').length : fire.logs.length, flame: fire.flame };
    return s;
  }
  /** A copy of a surface map in a recycled buffer. */
  private spare(src: Uint8Array): Uint8Array { const a = this.skins.get(src.length)?.pop() ?? new Uint8Array(src.length); a.set(src); return a; }
  recycle(s: Snapshot): void {
    if (s.embers.byteLength === 0) return;
    for (const m of s.meats) for (const a of [m.skinA, m.skinB]) if (a && a.length > 0) { let l = this.skins.get(a.length); if (!l) this.skins.set(a.length, l = []); if (l.length < 24) l.push(a); }
    s.meats = []; if (this.pool.length < 4) this.pool.push(s);
  }

  vox(id?: number): VoxAnswer { return (this.unit(id) ?? this.units[0]!).meat.vox(); }
}
const copyStats = (S: MeatStats): MeatStats => ({ ...S, surfC: [S.surfC[0], S.surfC[1]], brown: [S.brown[0], S.brown[1]], char: [S.char[0], S.char[1]], charArea: [S.charArea[0], S.charArea[1]] });
