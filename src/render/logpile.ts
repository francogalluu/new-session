import * as THREE from 'three/webgpu';
import { BRASERO, FIREBOX } from '../config/layout';
import type { FireSnap } from '../shared/protocol';
import { hash3, smooth } from '../shared/rng';
import { Pile, cutHull, hullOf, type Body, type Hull } from './settle';

export interface LogHearth { x: number; y: number; z: number; yaw: number; half: number; level: number; size: number; }
interface Slot {
  key: string | null; mesh: THREE.Mesh; hull: Hull; cuts: number[]; bits: { mesh: THREE.Mesh; hull: Hull }[]; bodies: Body[]; broken: boolean; burnt: number;
  /** size at the last wake, seconds since it broke, seconds since the sim let go of it (-1 = still burning) */ woke: number; age: number; dying: number; at: number;
}
/** Where a log may be aimed, from the middle of the basket: x, z, yaw. The lowest place wins. */
const AIM = [[0, 0.115, 0.10], [-0.005, -0.125, -0.12], [0.02, 0.0, 0.62], [-0.02, 0.0, -0.80], [0, -0.005, 0.12], [0.085, 0.0, 1.38], [-0.085, 0.005, 1.62], [0, -0.05, -0.38]] as const;
const CX = (BRASERO.x0 + BRASERO.x1) / 2, CZ = (BRASERO.z0 + BRASERO.z1) / 2, BAR = 0.0066, BROKEN = 0.96, DYING = 5;
const _q = new THREE.Quaternion(), _q0 = new THREE.Quaternion(), _p = new THREE.Vector3(), _e = new THREE.Euler();

/** The logs of the basket as the picture has them. The sim says how many there are and how burnt; how they lie, fall, slump and break is decided here. */
export class LogPile {
  readonly group = new THREE.Group(); readonly hearths: LogHearth[] = []; readonly pile = new Pile({ x0: BRASERO.x0 + BAR, x1: BRASERO.x1 - BAR, z0: BRASERO.z0 + BAR, z1: BRASERO.z1 - BAR, floor: BRASERO.barsY + BAR, pit: FIREBOX.floorY + 0.035, rim: BRASERO.barsY + 0.195 });
  private slots: Slot[] = []; private thrown = 0; private woke = 0;
  /** Something landed or gave way at (x, y, z), strength 0..1: sparks, dust, a thud. `kind`: a thrown log landing, a knock, a log breaking, a crumb falling into the embers. */
  onImpact: ((x: number, y: number, z: number, strength: number, kind: 'cae' | 'golpe' | 'quiebra' | 'miga') => void) | null = null;

  /** `shapes`: logs lying along x, one per place in the basket. */
  constructor(shapes: THREE.BufferGeometry[], mat: THREE.Material) {
    shapes.forEach((g, i) => {
      g.computeBoundingBox(); const b = g.boundingBox!, L = b.max.x - b.min.x, m = (b.max.x + b.min.x) / 2, c1 = m - L * (0.13 + 0.09 * hash3(i, 1, 77)), c2 = m + L * (0.13 + 0.09 * hash3(i, 2, 77)), hull = hullOf(g.attributes.position!.array, [b.min.x + 0.006, c1, c2, b.max.x - 0.006]);
      const make = (geo: THREE.BufferGeometry) => { const o = new THREE.Mesh(geo, mat); o.castShadow = o.receiveShadow = true; o.visible = false; o.userData.id = i + 1; o.userData.burnt = 1; this.group.add(o); return o; };
      const ends = i % 3 === 1 ? [[0, 2], [2, 3]] as const : [[0, 1], [1, 2], [2, 3]] as const, at = [-1e9, c1, c2, 1e9];
      const s: Slot = { key: null, mesh: make(g), hull, cuts: [c1, c2], bits: ends.map(([a, z]) => ({ mesh: make(snapped(g, at[a]!, at[z]!, i * 7 + a)), hull: cutHull(hull, a, z) })), bodies: [], broken: false, burnt: 0, woke: 1, age: 0, dying: -1, at: 0 };
      for (let k = 0; k <= s.bits.length; k++) { const q = this.pile.add(); q.hull = k ? s.bits[k - 1]!.hull : hull; s.bodies.push(q); }
      this.slots.push(s); this.hearths.push({ x: CX, y: BRASERO.barsY, z: CZ, yaw: 0, half: L * 0.36, level: 0, size: 1 });
    });
    this.pile.onHit = (x, y, z, k, first) => { if (y > BRASERO.barsY - 0.02) this.onImpact?.(x, y, z, k, first ? 'cae' : 'golpe'); };
  }

  /** The basket as the sim has it. */
  set(f: FireSnap): void {
    const S = this.slots, keys = f.logs.map((l) => l.x.toFixed(4) + l.z.toFixed(4)), gone = S.filter((s) => s.key && !keys.includes(s.key)), swap = gone.length > 2 || gone.some((s) => s.burnt < 0.9), ahead: [Slot, number, number][] = [];
    for (const s of gone) if (swap) this.clear(s); else { s.key = null; s.dying = 0; if (!s.broken) this.snap(s); }   // another fire altogether, or a log that has burnt out
    // tinder holds the logs up until it burns away
    const lift = BRASERO.barsY + BAR + 0.030 * Math.max(Math.min(1, f.kindling), 0.8 * Math.min(1, f.paper)); if (Math.abs(lift - this.pile.box.floor) > 0.0012) { this.pile.box.floor = lift; this.pile.wake(); }
    const fresh = f.logs.filter((_, i) => !S.some((s) => s.key === keys[i]));
    f.logs.forEach((l, i) => {
      let s = S.find((q) => q.key === keys[i]); const isNew = !s;
      if (!s) { s = S.find((q) => !q.key && q.dying < 0) ?? S.filter((q) => !q.key).sort((a, b) => b.dying - a.dying)[0]; if (!s) return; this.clear(s); s.key = keys[i]!; }
      const jump = !isNew && l.burnt - s.burnt > 0.12, old = isNew && (l.burnt > 0.001 || l.flame > 0.02 || fresh.length > 2); this.hearths[S.indexOf(s)]!.level = l.flame; const b = Math.min(1, l.burnt * 1.6 + l.flame * 0.35); s.mesh.userData.burnt = b; for (const q of s.bits) q.mesh.userData.burnt = b;
      if (old || jump) { ahead.push([s, isNew ? 0 : s.burnt, l.burnt]); if (isNew) s.burnt = 0; } else s.burnt = l.burnt;
      this.size(s); if (isNew) { this.throwIn(s, old); if (old) this.pile.settle(1.5); } else if (!jump) this.tire(s);
    });
    // a fire that was going before we looked: stack it as fresh wood, then let it burn down to where it is
    if (ahead.length) { const N = 6; for (let k = 1; k <= N; k++) { for (const [s, a, b] of ahead) { s.burnt = a + (b - a) * k / N; this.size(s); this.tire(s); if (s.broken) s.age = Math.max(s.age, 0.36); } this.pile.wake(); this.pile.settle(k < N ? 0.7 : 5); } this.follow(1); }
    if (ahead.length || swap) this.draw(1);
  }
  /** Every frame, with the real time gone by. */
  update(dt: number): void {
    const P = this.pile; for (const s of this.slots) {
      if (s.broken && s.key) { s.age += dt; this.size(s); }
      if (s.dying < 0) continue; s.dying += dt; this.size(s);
      const bits = s.bodies.slice(1), t = s.dying / DYING; bits.forEach((b, k) => { if (b.on && !b.loose && t > 0.35 + 0.18 * k) { b.loose = true; b.hit = false; P.wake(); } if (b.on && b.loose && !b.hit && b.p[1]! < FIREBOX.floorY + 0.06) { b.hit = true; this.onImpact?.(b.p[0]!, b.p[1]!, b.p[2]!, 0.35, 'miga'); } if (b.on && b.loose && t > 0.72 + 0.09 * k) b.on = false; }); if (t >= 1) this.clear(s);
    }
    if (P.asleep && !this.woke) return; this.woke = P.asleep ? 0 : 1; const a = P.advance(dt); this.follow(1 - Math.exp(-dt * 9)); this.draw(a);
  }
  /** A shovel knocking at the bars or a gust at (x, z), pushing along (dx, dz) in metres: whole logs only stir, broken ones shift. */
  nudge(x: number, z: number, dx: number, dz: number): void {
    const D = Math.hypot(dx, dz); if (D < 1e-4 || x > BRASERO.x1 + 0.12) return; let any = false; dx /= D; dz /= D;
    for (const s of this.slots) for (const b of s.bodies) if (b.on) { const k = Math.max(0, 1 - Math.hypot(b.p[0]! - x, b.p[2]! - z) / (0.07 + b.hull.half)) * Math.min(1, b.im * 0.25), v = Math.min(0.40, D * 9) * k - b.v[0]! * dx - b.v[2]! * dz; if (k < 0.05 || v < 0.01) continue; b.v[0]! += dx * v; b.v[2]! += dz * v; b.v[1]! += v * 0.4; b.w[1]! += (hash3(this.pile.steps, 1, 3) - 0.5) * 6 * v; any = true; }
    if (any) this.pile.wake();
  }

  /** Breaks once there is little left of it. */
  private tire(s: Slot): void { if (!s.broken && s.burnt > BROKEN - 0.05 * hash3(s.mesh.userData.id as number, 5, 77)) this.snap(s); }
  private clear(s: Slot): void { s.key = null; s.dying = -1; s.broken = false; s.age = 0; s.burnt = 0; for (const b of s.bodies) if (b.on) { b.on = false; this.pile.wake(); } this.hearths[this.slots.indexOf(s)]!.level = 0; this.woke = 1; }
  /** Fire eats it across much more than along. */
  private size(s: Slot): void {
    const b = s.burnt, t = s.dying < 0 ? 0 : smooth(0, 1, s.dying / DYING), thin = (1 - 0.40 * b ** 1.4) * (1 - 0.28 * (1 - Math.exp(-s.age / 90))) * (1 - 0.62 * t), long = (1 - 0.10 * b) * (1 - 0.45 * t), P = this.pile;
    const c = s.broken ? smooth(0, 0.35, s.age) : 0;
    s.bodies.forEach((q, k) => { const mid = k && s.bits.length > 2 && k === 2 ? 1 : 0; q.thin = k ? thin * (1 - (mid ? 0.26 : 0.08) * c) : thin; q.long = k ? long * (1 - (mid ? 0.20 : 0.11) * c) : long; /* crumbs fall out of the break, most of them from the middle */ q.density = 1 - 0.72 * b; if (q.on) P.weigh(q); }); if (c > 0 && c < 1) P.wake(); else if (Math.abs(thin - s.woke) > 0.02) { s.woke = thin; P.wake(); }
  }
  /** The place where it would come to lie lowest, across its neighbours. */
  private aim(s: Slot): readonly [number, number, number, number] {
    let best = 1e9, at = 0, y = 0; AIM.forEach(([x, z, a], k) => { const c = Math.cos(a), n = Math.sin(a); let hi = 0, sum = 0; for (let i = -3; i <= 3; i++) { const h = this.pile.heightAt(CX + x + c * i * 0.045, CZ + z - n * i * 0.045); hi = Math.max(hi, h); sum += h / 7; } const turn = this.slots.reduce((m, o) => { const q = o.bodies[0]!; if (!q.on || o === s) return m; const w = 0.045 * Math.abs(q.ax[0]! * c - q.ax[2]! * n) ** 3 * Math.max(0, 1 - Math.hypot(q.p[0]! - CX - x, q.p[2]! - CZ - z) / 0.16); return Math.max(m, w); }, 0), v = 0.6 * hi + 0.4 * sum + k * 0.0012 + turn;   /* crossed, not side by side: air has to get through */  if (v < best) { best = v; at = k; y = hi; } });
    s.at = at; const p = AIM[at]!; return [CX + p[0], CZ + p[1], p[2], y];
  }
  /** `lay`: put down where it will rest, for logs that were there before us. Otherwise it comes over the front rail in a short toss, one end first. */
  private throwIn(s: Slot, lay: boolean): void {
    const [x, z, a, y] = this.aim(s), b = s.bodies[0]!, n = ++this.thrown % 97, r = (k: number) => hash3(n, k, 41) - 0.5, up = s.hull.thick * 1.5, roll = r(1) * 1.2, i = this.slots.indexOf(s);
    b.on = true; b.loose = false; b.hit = false; this.pile.weigh(b); b.v.fill(0); b.w.fill(0); s.woke = b.thin;
    if (lay) { b.p.set([x, y + up, z]); b.hit = true; b.flight = -1; _e.set(roll, a + r(2) * 0.1, 0, 'YXZ'); }
    else {
      const T = 0.30, dip = (r(3) > 0 ? 1 : -1) * (0.26 + 0.2 * Math.abs(r(4))), ya = a + r(5) * 0.35, h = Math.max(0.40, BRASERO.barsY + 0.50 - y); b.flight = 0; b.p.set([x + r(6) * 0.05, y + up + h, z + 0.17]); b.v.set([(x - b.p[0]!) / T, -(h - 4.9 * T * T) / T, -0.17 / T]);
      _e.set(roll - 0.5, ya, dip, 'YXZ'); b.w.set([1.4, (a - ya) / T, -dip * 0.8]);
    }
    _q.setFromEuler(_e); b.q.set([_q.x, _q.y, _q.z, _q.w]); b.p0.set(b.p); b.q0.set(b.q); this.pile.wake(); this.woke = 1; const H = this.hearths[i]!; H.x = x; H.z = z; H.y = y; H.yaw = a; this.follow(1, i);
  }
  /** Burnt through: two or three pieces go on from where the log was. */
  private snap(s: Slot): void {
    const w = s.bodies[0]!; s.broken = true; s.age = 0; this.size(s); if (!w.on) return; _q.set(w.q[0]!, w.q[1]!, w.q[2]!, w.q[3]!); w.on = false;
    s.bits.forEach((bit, k) => {
      const b = s.bodies[k + 1]!, c = bit.hull.com, o = s.hull.com, dx = c[0] - o[0]; _p.set(dx * w.long, (c[1] - o[1]) * w.thin, (c[2] - o[2]) * w.thin).applyQuaternion(_q); b.on = true; b.loose = false; b.hit = true; b.flight = -1; b.p.set([w.p[0]! + _p.x, w.p[1]! + _p.y, w.p[2]! + _p.z]); b.q.set(w.q); b.p0.set(b.p); b.q0.set(b.q);
      // the break opens downwards: the middle drops first and the halves turn towards it
      const e = Math.sign(dx) * Math.min(1, Math.abs(dx) / 0.06); b.v.set(w.v); b.v[1]! += 0.22 * Math.abs(e); b.w.set(w.w); b.sag = 0.007; _p.set((hash3(k, s.mesh.userData.id as number, 6) - 0.5) * 7, 0, e * 1.6).applyQuaternion(_q); _p.y += (hash3(k, s.mesh.userData.id as number, 8) - 0.5) * 5; for (let j = 0; j < 3; j++) b.w[j]! += _p.getComponent(j); this.pile.weigh(b);
    });
    this.pile.wake(); this.woke = 1; this.onImpact?.(w.p[0]!, w.p[1]!, w.p[2]!, 0.55, 'quiebra');
  }

  /** The flames ride on the wood. */
  private follow(k: number, only = -1): void {
    this.slots.forEach((s, i) => {
      if (only >= 0 && i !== only) return; const H = this.hearths[i]!, on = s.bodies.filter((b) => b.on); if (!on.length) return; const b = on.length > 1 ? on.reduce((a, c) => (c.hull.half > a.hull.half ? c : a)) : on[0]!;
      _q.set(b.q[0]!, b.q[1]!, b.q[2]!, b.q[3]!); _p.set(1, 0, 0).applyQuaternion(_q); if (_p.x * Math.cos(H.yaw) - _p.z * Math.sin(H.yaw) < 0) _p.negate(); const flat = Math.hypot(_p.x, _p.z), yaw = Math.atan2(-_p.z, _p.x), d = Math.atan2(Math.sin(yaw - H.yaw), Math.cos(yaw - H.yaw));
      H.x += (b.p[0]! - H.x) * k; H.y += (b.p[1]! + b.hull.thick * b.thin * 0.75 - H.y) * k; H.z += (b.p[2]! - H.z) * k; H.yaw += d * k; H.half += (b.hull.half * b.long * 0.72 * Math.max(0.3, flat) - H.half) * k; H.size = 1;
    });
  }
  private draw(a: number): void {
    for (const s of this.slots) for (let k = 0; k < s.bodies.length; k++) {
      const b = s.bodies[k]!, o = k ? s.bits[k - 1]!.mesh : s.mesh, c = b.hull.com; o.visible = b.on; if (!b.on) continue;
      _q0.set(b.q0[0]!, b.q0[1]!, b.q0[2]!, b.q0[3]!); _q.set(b.q[0]!, b.q[1]!, b.q[2]!, b.q[3]!); o.quaternion.copy(_q0).slerp(_q, a); o.scale.set(b.long, b.thin, b.thin);
      _p.set(c[0] * b.long, c[1] * b.thin, c[2] * b.thin).applyQuaternion(o.quaternion); o.position.set(b.p0[0]! + (b.p[0]! - b.p0[0]!) * a - _p.x, b.p0[1]! + (b.p[1]! - b.p0[1]!) * a - _p.y, b.p0[2]! + (b.p[2]! - b.p0[2]!) * a - _p.z);
    }
  }
}

/** The stretch of a log between x = a and x = b, snapped off: what lies beyond the break folds in and becomes its burnt, splintered end. */
function snapped(g: THREE.BufferGeometry, a: number, b: number, seed: number): THREE.BufferGeometry {
  const o = g.clone(), P = o.attributes.position as THREE.BufferAttribute, U = o.attributes.uv as THREE.BufferAttribute | undefined, F = o.attributes.burn as THREE.BufferAttribute | undefined, n = P.count, ref = g.attributes.position as THREE.BufferAttribute; let cy = 0, cz = 0; for (let i = 0; i < n; i++) { cy += ref.getY(i) / n; cz += ref.getZ(i) / n; }
  for (let i = 0; i < n; i++) {
    const x = ref.getX(i), y = ref.getY(i), z = ref.getZ(i), end = x < a + 0.03 ? -1 : x > b - 0.03 ? 1 : 0; if (!end) continue; const seedE = seed * 3 + end, lean = (hash3(seedE, 1, 9) - 0.5) * 1.1, lean2 = (hash3(seedE, 2, 9) - 0.5) * 1.1, jag = (hash3(Math.round(y * 160), Math.round(z * 160), seedE) - 0.5) * 0.016;
    const cut = (end < 0 ? a : b) + (y - cy) * lean + (z - cz) * lean2 + jag, over = (x - cut) * end; if (over <= 0) { if (F) F.setX(i, Math.max(F.getX(i), 0.9 * (1 + over / 0.05))); continue; }
    const t = Math.min(1, over / 0.045), s = Math.sqrt(1 - t); P.setXYZ(i, cut + end * 0.007 * t - end * 0.5 * jag * t, cy + (y - cy) * s, cz + (z - cz) * s); if (U) U.setX(i, U.getX(i) - (over - (1 - s) * 0.03) * (Math.sign(U.getX(i) * x) || 1)); if (F) F.setX(i, 1);
  }
  o.computeVertexNormals(); return o;
}
