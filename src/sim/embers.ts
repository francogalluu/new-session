import { BRASERO, FIREBOX, GRILL } from '../config/layout';
import type { FuelSpec } from '../config/fuels';
import { EMBER_STRIDE } from '../shared/protocol';
import { clamp, fbm3, lerp, smooth, type Rng } from '../shared/rng';

export const EMBER_CAP = 1800;
export const SIGMA = 5.670374e-8;
/** Irregular lumps bed into each other a little: contact happens at the sum of radii minus this share of the smaller one. */
export const PACK = 0.13;
const contactDist = (a: number, b: number) => a + b - PACK * (a < b ? a : b);
const FLOOR = FIREBOX.floorY;
const HC = 0.05, HX = Math.ceil((FIREBOX.x1 - FIREBOX.x0) / HC), HZ = Math.ceil((FIREBOX.z1 - FIREBOX.z0) / HC);
/** Fine grid used to couple neighbours radiatively. */
const BX = 64, BZ = 28, BN = BX * BZ, BDX = (FIREBOX.x1 - FIREBOX.x0) / BX, BDZ = (FIREBOX.z1 - FIREBOX.z0) / BZ;
const SLEEP_TICKS = 10, G = 9.81, BLADE_TOP = 0.085, BLADE_BACK = 0.02;
const T_AIR = 60;

export type EmberEvent = (type: 'spark' | 'collapse' | 'pop', x: number, y: number, z: number, s: number) => void;

export class EmberBed {
  n = 0;                                   // slots in use; dead embers stay as ash lumps until a slot is needed
  readonly x = new Float32Array(EMBER_CAP); readonly y = new Float32Array(EMBER_CAP); readonly z = new Float32Array(EMBER_CAP);
  readonly vx = new Float32Array(EMBER_CAP); readonly vy = new Float32Array(EMBER_CAP); readonly vz = new Float32Array(EMBER_CAP);
  readonly r = new Float32Array(EMBER_CAP); readonly r0 = new Float32Array(EMBER_CAP);
  readonly m = new Float32Array(EMBER_CAP); readonly m0 = new Float32Array(EMBER_CAP);
  readonly temp = new Float32Array(EMBER_CAP); readonly ash = new Float32Array(EMBER_CAP); readonly air = new Float32Array(EMBER_CAP);
  readonly moist = new Float32Array(EMBER_CAP); readonly id = new Float32Array(EMBER_CAP);
  /** Share of the upper hemisphere that is open, 1 on top of the pile, 0 buried. */
  readonly expo = new Float32Array(EMBER_CAP);
  readonly dead = new Uint8Array(EMBER_CAP);
  readonly awake = new Uint8Array(EMBER_CAP);   // >0 awake (countdown to sleep)
  awakeCount = 0;
  /** Headless mode: embers go straight to where they would come to rest instead of being animated there. */
  instant = false;
  onEvent: EmberEvent = () => {};

  private px = new Float32Array(EMBER_CAP); private py = new Float32Array(EMBER_CAP); private pz = new Float32Array(EMBER_CAP);
  private touch = new Uint8Array(EMBER_CAP);
  private cellStart = new Int32Array(HX * HZ + 1); private cellItem = new Int32Array(EMBER_CAP); private cellOf = new Int32Array(EMBER_CAP);
  private list = new Int32Array(EMBER_CAP); private nb = new Int32Array(EMBER_CAP * 24); private nbStart = new Int32Array(EMBER_CAP + 1);
  private bA = new Float32Array(BN); private bQ = new Float32Array(BN); private bTop = new Float32Array(BN);
  private sA = new Float32Array(BN); private sQ = new Float32Array(BN);
  private phase = 0;
  private blade = { on: 0, x: 0, z: 0, nx: 1, nz: 0, hw: 0.1 };

  constructor(readonly fuel: FuelSpec, private rng: Rng) {}

  // ------------------------------------------------------------------ creation

  private radius(big = false): number {
    const { rMin, rMax } = this.fuel.ember;
    const k = this.rng.next();
    return rMin + (rMax - rMin) * (big ? Math.pow(k, 1.3) : Math.pow(k, 2.1));  // many small, few big
  }

  private put(i: number, x: number, y: number, z: number, r: number, T: number, ash: number): void {
    this.x[i] = x; this.y[i] = y; this.z[i] = z; this.vx[i] = this.vy[i] = this.vz[i] = 0;
    this.r[i] = this.r0[i] = r;
    this.m[i] = this.m0[i] = this.fuel.ember.density * 4.18879 * r * r * r * 0.9;
    this.temp[i] = T; this.ash[i] = ash; this.air[i] = 0; this.moist[i] = 0.02 + 0.05 * this.rng.next(); this.id[i] = this.rng.next();
    this.dead[i] = 0; this.expo[i] = 1;
  }

  /** Adds a hot ember (from a log). Reuses the coldest dead slot, or the most spent ember when the bed is full. */
  add(x: number, y: number, z: number, T: number): number {
    let i = -1;
    if (this.n < EMBER_CAP) i = this.n++;
    else {
      let best = 1e9;
      for (let k = 0; k < this.n; k++) { const s = this.dead[k] ? this.r[k]! : 1 + this.m[k]! + 0.02 * this.expo[k]!;   // a buried crumb is the least missed
        if (s < best) { best = s; i = k; } }
      if (!this.instant) this.wakeAround(this.x[i]!, this.z[i]!, 0.05);
    }
    this.put(i, x, y, z, this.radius(true), T, 0.08);
    if (this.instant) this.settle(i); else this.wake(i);
    return i;
  }

  /** Lays the starting bed: every ember is dropped into the lowest nearby pocket, so nothing floats or overlaps. */
  seedBed(count = 1500, underGrill = 0.6): void {
    this.n = 0;
    const nG = Math.round(count * underGrill), rng = this.rng, off = rng.range(0, 40);
    for (let k = 0; k < count; k++) {
      const g = k < nG;
      let x = 0, z = 0;
      for (let t = 0; t < 60; t++) {
        if (g) {
          x = rng.range(GRILL.x0 - 0.09, GRILL.x1 - 0.02); z = rng.range(GRILL.z0 + 0.0, GRILL.z1);
          if (rng.next() < bedDensity(x, z, off)) break;
        } else {
          x = rng.range(BRASERO.x0 + 0.01, BRASERO.x1 + 0.03); z = rng.range(BRASERO.z0, BRASERO.z1);
          const dx = (x - (BRASERO.x0 + BRASERO.x1) / 2) / 0.21, dz = (z - (BRASERO.z0 + BRASERO.z1) / 2) / 0.23;
          if (rng.next() < 1.05 - Math.pow(dx * dx + dz * dz, 1.5) * 0.7) break;
        }
      }
      const r = g ? Math.max(this.fuel.ember.rMin, this.radius() * 0.89) : this.radius();        // spent embers are smaller
      this.pocket(x, z, r);
      for (let t = 0; t < 45 && this.bestY > FLOOR + (g ? 0.050 : 0.072); t++) {  // no towers: roll off to somewhere lower
        const a = rng.next() * 6.283, d = 0.02 + 0.006 * t;
        this.pocket(clamp(x + Math.cos(a) * d, FIREBOX.x0, g ? GRILL.x1 : BRASERO.x1 + 0.04), clamp(z + Math.sin(a) * d, FIREBOX.z0, FIREBOX.z1), r);
      }
      const i = this.n++;
      const age = rng.next();
      this.put(i, this.bestX, this.bestY, this.bestZ, r, g ? rng.range(588, 672) : rng.range(700, 830), g ? 0.45 + 0.4 * age : 0.2 + 0.35 * age);
      // embers under the grill have been burning for a while: glowing, but with a good part of their charcoal gone, so a
      // neglected fire fades before the second side is done; the ones in the brasero are fresh
      const used = g ? 0.34 + 0.34 * rng.next() : 0.12 * rng.next(), full = r / shell(1 - used);
      this.r0[i] = full; this.m0[i] = this.m0[i]! * (full / r) ** 3; this.m[i] = this.m0[i]! * (1 - used);
      this.insert(i);
    }
    this.hash();
    for (let i = 0; i < this.n; i++) this.awake[i] = SLEEP_TICKS;
    for (let k = 0; k < 24; k++) this.mech(1 / 60);
    for (let i = 0; i < this.n; i++) { this.awake[i] = 0; this.vx[i] = this.vy[i] = this.vz[i] = 0; }
    this.settleSweep();
    this.awakeCount = 0;
  }

  // Linked-list buckets used only while seeding (cheap insertion).
  private head = new Int32Array(HX * HZ).fill(-1); private next = new Int32Array(EMBER_CAP);
  private insert(i: number): void {
    if (i === 0) this.head.fill(-1);
    const c = cellIndex(this.x[i]!, this.z[i]!);
    this.next[i] = this.head[c]!; this.head[c] = i;
  }
  private bestX = 0; private bestY = 0; private bestZ = 0;
  private pocket(x: number, z: number, r: number): void {
    let best = 1e9;
    if (this.n === 0) this.head.fill(-1);
    for (let k = 0; k < 14; k++) {
      const a = k * 2.39996, d = k === 0 ? 0 : 0.0045 * Math.sqrt(k) * (1 + r * 40);
      const cx = clamp(x + Math.cos(a) * d, FIREBOX.x0 + r, FIREBOX.x1 - r), cz = clamp(z + Math.sin(a) * d, FIREBOX.z0 + r, FIREBOX.z1 - r);
      let y = FLOOR + r, gap = 0.03;
      const ix = Math.floor((cx - FIREBOX.x0) / HC), iz = Math.floor((cz - FIREBOX.z0) / HC);
      for (let b = Math.max(0, iz - 1); b <= Math.min(HZ - 1, iz + 1); b++) for (let q = Math.max(0, ix - 1); q <= Math.min(HX - 1, ix + 1); q++) {
        for (let j = this.head[q + HX * b]!; j >= 0; j = this.next[j]!) {
          const s = contactDist(r, this.r[j]!), dx = cx - this.x[j]!, dz = cz - this.z[j]!, h2 = dx * dx + dz * dz;
          if (h2 < s * s) { const t = this.y[j]! + Math.sqrt(s * s - h2); if (t > y) y = t; }
          gap = Math.min(gap, Math.abs(Math.sqrt(h2) - s));
        }
      }
      const score = y + 0.25 * gap + 0.02 * d;                         // low pockets first, then touching a neighbour
      if (score < best) { best = score; this.bestX = cx; this.bestY = y; this.bestZ = cz; }
    }
  }

  // ------------------------------------------------------------------ mechanics (position-based, only awake embers)

  wake(i: number): void { this.awake[i] = SLEEP_TICKS; if (this.awakeCount === 0) this.awakeCount = 1; }
  wakeAround(x: number, z: number, rad: number): void {
    for (let i = 0; i < this.n; i++) { const dx = this.x[i]! - x, dz = this.z[i]! - z; if (dx * dx + dz * dz < rad * rad) this.wake(i); }
  }

  private hash(): void {
    const s = this.cellStart; s.fill(0);
    for (let i = 0; i < this.n; i++) { const c = cellIndex(this.x[i]!, this.z[i]!); this.cellOf[i] = c; s[c + 1]!++; }
    for (let c = 0; c < HX * HZ; c++) s[c + 1]! += s[c]!;
    for (let i = this.n - 1; i >= 0; i--) { const c = this.cellOf[i]!; this.cellItem[--s[c + 1]!] = i; }
    // after the backward fill s[c+1] holds the start of cell c; shift back
    for (let c = 0; c < HX * HZ; c++) s[c] = s[c + 1]!;
    s[HX * HZ] = this.n;
  }

  /** One mechanics tick in REAL seconds (falling and rolling look right at 1x whatever the cooking time scale). */
  mech(dt: number): void {
    if (this.awakeCount === 0 && !this.blade.on) return;
    this.hash();
    let na = 0;
    const { x, y, z, r, px, py, pz, list, touch } = this;
    for (let i = 0; i < this.n; i++) if (this.awake[i]) list[na++] = i;
    for (let k = 0; k < na; k++) {
      const i = list[k]!;
      px[i] = x[i]!; py[i] = y[i]!; pz[i] = z[i]!; touch[i] = 0;
      this.vy[i] = Math.max(-0.75, this.vy[i]! - G * dt);
      x[i]! += this.vx[i]! * dt; y[i]! += this.vy[i]! * dt; z[i]! += this.vz[i]! * dt;
    }
    this.gather(na);
    for (let it = 0; it < 5; it++) {
      for (let k = 0; k < na; k++) {
        const i = list[k]!;
        this.collide(k);
        this.walls(i);
      }
    }
    let still = 0;
    for (let k = 0; k < na; k++) {
      const i = list[k]!;
      const dx = x[i]! - px[i]!, dy = y[i]! - py[i]!, dz = z[i]! - pz[i]!;
      const f = touch[i] ? 0.45 : 0.98;
      this.vx[i] = clamp(dx / dt * f, -1, 1); this.vz[i] = clamp(dz / dt * f, -1, 1);
      this.vy[i] = touch[i] ? clamp(dy / dt * 0.6, -0.75, 0.1) : dy / dt;
      const mv = dx * dx + dy * dy + dz * dz;
      if (touch[i] && mv < 1.6e-7) { this.awake[i]!--; if (!this.awake[i]) this.sleep(i, k); }
      else if (mv > 1e-6) {
        this.awake[i] = SLEEP_TICKS;
        for (let q = this.nbStart[k]!; q < this.nbStart[k + 1]!; q++) { const j = this.nb[q]!; if (!this.awake[j] && y[j]! > y[i]!) this.awake[j] = SLEEP_TICKS; }   // whatever it carried
      }
    }
    for (let i = 0; i < this.n; i++) if (this.awake[i]) still++;
    this.awakeCount = still;
    if (this.blade.on) this.blade.on--;
  }

  /** Candidate pairs of the awake embers, gathered once per tick with a small margin. */
  private gather(na: number): void {
    const { x, y, z, r, nb, nbStart, list } = this;
    let w = 0;
    for (let k = 0; k < na; k++) {
      nbStart[k] = w;
      const i = list[k]!, X = x[i]!, Y = y[i]!, Z = z[i]!, ri = r[i]! + 0.012;
      const ix = clamp(Math.floor((X - FIREBOX.x0) / HC), 0, HX - 1), iz = clamp(Math.floor((Z - FIREBOX.z0) / HC), 0, HZ - 1);
      const x0 = Math.max(0, ix - 1), x1 = Math.min(HX - 1, ix + 1), z1 = Math.min(HZ - 1, iz + 1);
      for (let b = Math.max(0, iz - 1); b <= z1; b++) {
        const s1 = this.cellStart[x1 + HX * b + 1]!;
        for (let q = this.cellStart[x0 + HX * b]!; q < s1; q++) {
          const j = this.cellItem[q]!, s = ri + r[j]!, dx = X - x[j]!, dy = Y - y[j]!, dz = Z - z[j]!;
          if (dx * dx + dy * dy + dz * dz < s * s && j !== i && w < nb.length) nb[w++] = j;
        }
      }
    }
    nbStart[na] = w;
  }

  private collide(k: number): void {
    const { x, y, z, r, nb } = this, i = this.list[k]!, ri = r[i]!, e = this.nbStart[k + 1]!;
    for (let q = this.nbStart[k]!; q < e; q++) {
      const j = nb[q]!;
      const s = contactDist(ri, r[j]!), dx = x[i]! - x[j]!, dy = y[i]! - y[j]!, dz = z[i]! - z[j]!;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= s * s) continue;
      const d = Math.sqrt(d2) + 1e-7, pen = s - d;
      this.touch[i] = 1;
      let nx = dx / d, ny = dy / d, nz = dz / d;
      if (d < 1e-5) { nx = 0; ny = 1; nz = 0; }
      let wi = 1, wj = 0;
      if (this.awake[j]) { wi = dy > 0 ? 0.72 : 0.28; wj = 1 - wi; this.touch[j] = 1; }
      else if (pen > 0.10 * Math.min(ri, r[j]!)) {                   // hard shove: the neighbour joins from the next tick on
        this.awake[j] = SLEEP_TICKS; this.px[j] = x[j]!; this.py[j] = y[j]!; this.pz[j] = z[j]!; wi = 0.6; wj = 0.4;
      }
      x[i]! += nx * pen * wi; y[i]! += ny * pen * wi; z[i]! += nz * pen * wi;
      if (wj) { x[j]! -= nx * pen * wj; y[j]! -= ny * pen * wj; z[j]! -= nz * pen * wj; this.walls(j); }
    }
  }

  private walls(i: number): void {
    const r = this.r[i]!;
    const b = this.blade;
    if (b.on && this.y[i]! < FLOOR + BLADE_TOP) {
      const ex = this.x[i]! - b.x, ez = this.z[i]! - b.z, s = ex * b.nx + ez * b.nz, t = -ex * b.nz + ez * b.nx;
      if (Math.abs(t) < b.hw && s > -BLADE_BACK && s < r) { const q = r - s; this.x[i]! += b.nx * q; this.z[i]! += b.nz * q; this.touch[i] = 1; }
    }
    if (this.y[i]! < FLOOR + r) { this.y[i] = FLOOR + r; this.touch[i] = 1; }
    if (this.x[i]! < FIREBOX.x0 + r) this.x[i] = FIREBOX.x0 + r; else if (this.x[i]! > FIREBOX.x1 - r) this.x[i] = FIREBOX.x1 - r;
    if (this.z[i]! < FIREBOX.z0 + r) this.z[i] = FIREBOX.z0 + r; else if (this.z[i]! > FIREBOX.z1 - r) this.z[i] = FIREBOX.z1 - r;
  }

  /** Puts an ember to rest, unless it only leans on its neighbours: then it keeps sinking until something carries it. */
  private sleep(i: number, k: number): void {
    this.vx[i] = this.vy[i] = this.vz[i] = 0;
    const g = this.supportGap(i);
    if (g > 0.1 * this.r[i]!) { this.y[i]! -= Math.min(g, 0.003); this.awake[i] = 2; return; }
    for (let q = this.nbStart[k]!; q < this.nbStart[k + 1]!; q++) {          // it may have crept away from under others
      const j = this.nb[q]!;
      if (!this.awake[j] && this.y[j]! > this.y[i]! && this.supportGap(j) > 0.1 * this.r[j]!) this.awake[j] = SLEEP_TICKS;
    }
  }

  /** Drops ember i into the lowest spot near its x,z. */
  private settle(i: number): void {
    this.awake[i] = 0; this.hash();
    const x = this.x[i]!, z = this.z[i]!, top = this.y[i]!, r = this.r[i]!; let bx = x, bz = z, by = 9;
    for (let k = 0; k < 24; k++) {
      const a = k * 2.39996, d = 0.011 * Math.sqrt(k);
      this.x[i] = clamp(x + Math.cos(a) * d, FIREBOX.x0 + r, FIREBOX.x1 - r); this.z[i] = clamp(z + Math.sin(a) * d, FIREBOX.z0 + r, FIREBOX.z1 - r); this.y[i] = top + 0.1;
      const y = this.y[i]! - this.supportGap(i);
      if (y < by - 1e-4) { by = y; bx = this.x[i]!; bz = this.z[i]!; }
    }
    this.x[i] = bx; this.y[i] = by; this.z[i] = bz;
  }

  /** Vertical distance ember i could still fall before touching something. */
  supportGap(i: number): number {
    const { x, y, z, r } = this, ri = r[i]!;
    let rest = FLOOR + ri;
    const ix = Math.floor((x[i]! - FIREBOX.x0) / HC), iz = Math.floor((z[i]! - FIREBOX.z0) / HC);
    for (let b = Math.max(0, iz - 1); b <= Math.min(HZ - 1, iz + 1); b++) {
      const s1 = this.cellStart[Math.min(HX - 1, ix + 1) + HX * b + 1]!;
      for (let k = this.cellStart[Math.max(0, ix - 1) + HX * b]!; k < s1; k++) {
        const j = this.cellItem[k]!; if (j === i || y[j]! > y[i]!) continue;
        const s = contactDist(ri, r[j]!), dx = x[i]! - x[j]!, dz = z[i]! - z[j]!, h2 = dx * dx + dz * dz;
        if (h2 < s * s) { const t = y[j]! + Math.sqrt(s * s - h2); if (t > rest) rest = t; }
      }
    }
    return y[i]! - rest;
  }

  /** Drops every slightly unsupported ember onto its support, lowest first. */
  private settleSweep(): void {
    this.hash();
    const order = Array.from({ length: this.n }, (_, i) => i).sort((a, b) => this.y[a]! - this.y[b]!);
    for (const i of order) { const g = this.supportGap(i); if (g > 0) this.y[i]! -= g; }
  }

  // ------------------------------------------------------------------ tools

  /** Shovel blade pushed from (x,z) by (dx,dz). The blade is a vertical wall `width` wide, perpendicular to the motion. */
  rake(x: number, z: number, dx: number, dz: number, width: number): number {
    const len = Math.hypot(dx, dz);
    if (len < 1e-5) return 0;
    const steps = Math.min(120, Math.ceil(len / (this.instant ? 0.011 : 0.007))), b = this.blade;
    b.nx = dx / len; b.nz = dz / len; b.hw = width / 2;
    let moved = 0;
    for (let k = 1; k <= steps; k++) {
      b.x = x + dx * k / steps; b.z = z + dz * k / steps; b.on = 2;
      for (let i = 0; i < this.n; i++) {
        const ex = this.x[i]! - b.x, ez = this.z[i]! - b.z, s = ex * b.nx + ez * b.nz, t = -ex * b.nz + ez * b.nx, r = this.r[i]!;
        if (Math.abs(t) < b.hw && s > -BLADE_BACK && s < r && this.y[i]! < FLOOR + BLADE_TOP) {
          const q = r - s;
          this.wake(i); moved++;
          this.stir(i, q * 28);
          if (this.rng.next() < 0.004) this.onEvent('spark', this.x[i]!, this.y[i]! + r, this.z[i]!, 0.3 + 0.7 * this.rng.next());
        } else if (this.awake[i]) this.stir(i, 0.02);
      }
      this.mech(1 / 60);
    }
    b.on = 2;                                                           // keep the wall up until the next message or two ticks
    if (moved > 0 && this.rng.next() < 0.25) this.onEvent('collapse', b.x, FLOOR + 0.03, b.z, clamp(moved / (steps * 25)));
    return moved;
  }

  /** Breaking the ash coat exposes live charcoal and lets air in. */
  private stir(i: number, amount: number): void {
    const a = clamp(amount, 0, 0.5);
    this.ash[i]! *= 1 - a;
    this.air[i] = Math.min(1, this.air[i]! + a * 0.95);
  }

  /** Drizzle, 0..1. Light rain takes roughly 1.5 kW per square metre from coals open to the sky, as water heated and boiled off. */
  wet = 0;
  blow(x: number, z: number, strength: number): void {
    for (let i = 0; i < this.n; i++) {
      if (this.dead[i]) continue;
      const dx = this.x[i]! - x, dz = this.z[i]! - z, k = Math.exp(-(dx * dx + dz * dz) / (2 * 0.11 * 0.11)) * strength;
      if (k < 0.01) continue;
      const e = 0.35 + 0.65 * this.expo[i]!;
      this.air[i] = Math.min(1, this.air[i]! + 0.55 * k * e);
      this.ash[i]! *= 1 - Math.min(0.6, 0.30 * k * e);
      if (this.temp[i]! > 520 && this.rng.next() < 0.006 * k) this.onEvent('spark', this.x[i]!, this.y[i]!, this.z[i]!, 0.3 + 0.7 * this.rng.next());
    }
  }

  // ------------------------------------------------------------------ combustion

  /** Advances the fire chemistry by dt simulated seconds. `flame` 0..1 bathes the brasero footprint in heat. */
  burn(dt: number, flame: number): void {
    const E = this.fuel.ember, { bA, bQ, bTop, sA, sQ, x, y, z, r, temp } = this;
    bA.fill(0); bQ.fill(0); bTop.fill(0);
    for (let i = 0; i < this.n; i++) {
      const c = fineIndex(x[i]!, z[i]!), a = 3.1416 * r[i]! * r[i]!, T = temp[i]! + 273, t = y[i]! + r[i]! - FLOOR;
      bA[c]! += a; bQ[c]! += a * T * T * T * T;
      if (t > bTop[c]!) bTop[c] = t;
    }
    for (let j = 0; j < BZ; j++) for (let i = 0; i < BX; i++) {
      let a = 0, q = 0;
      for (let b = Math.max(0, j - 1); b <= Math.min(BZ - 1, j + 1); b++) for (let k = Math.max(0, i - 1); k <= Math.min(BX - 1, i + 1); k++) { a += bA[k + BX * b]!; q += bQ[k + BX * b]!; }
      sA[i + BX * j] = a; sQ[i + BX * j] = q;
    }
    const Ta4 = (T_AIR + 273) ** 4, inv = 1 / (9 * BDX * BDZ), airDecay = Math.exp(-dt / 70);
    this.phase = (this.phase + 1) & 31;
    if (this.awakeCount === 0) this.hash();
    for (let i = 0; i < this.n; i++) {
      const c = fineIndex(x[i]!, z[i]!), ri = r[i]!;
      const T = temp[i]!, Tk = T + 273, T4 = Tk * Tk * Tk * Tk;
      const cov = Math.min(1, sA[c]! * inv * 1.15), nb4 = sQ[c]! / (sA[c]! + 1e-9);
      const ex = clamp(1 - (bTop[c]! + FLOOR - y[i]! - ri) / (2.2 * ri));
      this.expo[i] = ex;
      this.air[i]! *= airDecay;
      const ash = this.ash[i]!;
      const inB = x[i]! < BRASERO.x1 + 0.02 && z[i]! > BRASERO.z0 - 0.03 && z[i]! < BRASERO.z1 + 0.03 ? flame : 0;
      let rate = 0;
      if (!this.dead[i]) {
        const hot = smooth(260, 500, T);
        const ox = 0.34 + 0.42 * ex + 1.25 * this.air[i]! + 0.25 * inB;
        rate = E.burnRate * ox * hot / (1 + 1.3 * ash);
        if (this.moist[i]! > 0) { this.moist[i] = Math.max(0, this.moist[i]! - dt * 2e-4 * hot); rate *= 1 - 2 * this.moist[i]!; }
      }
      const open = 0.20 + 0.28 * ex + 0.5 * (1 - cov);                 // share of the surface that sees cold surroundings
      const eps = E.emissivity * (1 - E.ashMask * ash) * SIGMA, h = 11 + 14 * this.air[i]!;
      const net = rate * E.heatValue + inB * 9000 - this.wet * 1500 * ex * smooth(60, 160, T) - eps * (T4 - Ta4) * open - eps * (T4 - nb4) * 0.5 * cov - h * (T - T_AIR) * open;
      const dn = 4 * eps * Tk * Tk * Tk * (open + 0.5 * cov) + h * open;
      const capA = (this.m[i]! + 0.08 * this.m0[i]!) * E.specificHeat / (12.566 * ri * ri);
      temp[i] = clamp(T + net / (capA / dt + dn), 20, 1050);
      if (this.dead[i]) { if (ri > 0.3 * this.r0[i]!) r[i] = ri * (1 - dt * 6e-4); continue; }
      const burnt = rate * dt;
      this.m[i]! -= burnt * 12.566 * ri * ri;
      const ashMax = 0.60 + 0.38 * this.id[i]!;                          // some coats keep flaking off, some build up thick
      this.ash[i] = ash + burnt * E.ashGrowth * Math.max(-0.5, ashMax - ash) * (1.15 - 0.6 * this.air[i]!);
      const mf = Math.max(0, this.m[i]! / this.m0[i]!);
      r[i] = this.r0[i]! * shell(mf);
      if (mf < 0.03 || (temp[i]! < 330 && T <= 330)) { this.dead[i] = 1; this.ash[i] = 1; this.m[i] = Math.min(this.m[i]!, 0.03 * this.m0[i]!); }
      // shrinking neighbours leave gaps: check the support of a slice of the bed each time
      if ((i & 31) === this.phase && !this.awake[i] && this.awakeCount < 200) {
        const g = this.supportGap(i);
        if (!this.instant && (g > 0.0025 || (g > 0.3 * ri && g > 0.0012))) { this.wake(i); if (ri > 0.013 && this.rng.next() < 0.15) this.onEvent('collapse', x[i]!, y[i]!, z[i]!, 0.15 + 8 * ri); }
        else if (g > 0.0002) y[i]! -= g;                               // a millimetre of sag needs no dynamics
      }
    }
  }

  /** Mass of live charcoal, optionally only in x > xMin. */
  /** Embers lying on the floor short of `xMax`, where the shovel reaches them: what "drag them under the grill" can move now. Those still in the brasero's basket have to fall first. */
  loose(xMax: number): number { let s = 0; for (let i = 0; i < this.n; i++) if (!this.dead[i] && this.x[i]! < xMax && this.y[i]! < FLOOR + BLADE_TOP) s += this.m[i]!; return s; }
  mass(xMin = -9): number { let s = 0; for (let i = 0; i < this.n; i++) if (!this.dead[i] && this.x[i]! > xMin) s += this.m[i]!; return s; }
  /** Whether anything in the bed still glows visibly. */
  glowing(): boolean { for (let i = 0; i < this.n; i++) if (!this.dead[i] && this.temp[i]! > 480) return true; return false; }
  meanTemp(): number { let s = 0, w = 0; for (let i = 0; i < this.n; i++) if (!this.dead[i]) { s += this.temp[i]! * this.m[i]!; w += this.m[i]!; } return w > 0 ? s / w : T_AIR; }

  write(out: Float32Array): void {
    for (let i = 0, o = 0; i < this.n; i++, o += EMBER_STRIDE) {
      out[o] = this.x[i]!; out[o + 1] = this.y[i]!; out[o + 2] = this.z[i]!; out[o + 3] = this.r[i]!;
      out[o + 4] = this.temp[i]!; out[o + 5] = this.ash[i]!; out[o + 6] = this.air[i]!; out[o + 7] = this.id[i]!;
    }
  }
}

/** Radius of an ember with a fraction m of its charcoal left; the ash skeleton keeps some volume. */
const shell = (m: number) => 0.32 + 0.68 * Math.cbrt(m);

/** Relative density of the starting bed: deep in the middle-left, thinning into a cooler zone on the right. */
function bedDensity(x: number, z: number, off: number): number {
  const u = (x - GRILL.x0) / (GRILL.x1 - GRILL.x0);
  const along = smooth(-0.10, 0.10, u) * lerp(1, 0.13, smooth(0.60, 0.97, u)) * (u > 0.96 ? 0.4 : 1);
  const across = 1 - smooth(0.62, 1.05, Math.abs(z) / 0.30) * 0.85;
  const lumps = 0.55 + 0.9 * fbm3(x * 6 + off, 0, z * 6, 3, 5);
  return clamp(along * across * lumps * 0.9);
}
function cellIndex(x: number, z: number): number {
  const ix = Math.min(HX - 1, Math.max(0, Math.floor((x - FIREBOX.x0) / HC))), iz = Math.min(HZ - 1, Math.max(0, Math.floor((z - FIREBOX.z0) / HC)));
  return ix + HX * iz;
}
function fineIndex(x: number, z: number): number {
  const ix = Math.min(BX - 1, Math.max(0, Math.floor((x - FIREBOX.x0) / BDX))), iz = Math.min(BZ - 1, Math.max(0, Math.floor((z - FIREBOX.z0) / BDZ)));
  return ix + BX * iz;
}
