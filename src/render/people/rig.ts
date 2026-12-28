import * as THREE from 'three/webgpu';
import { fbm3 } from '../../shared/rng';
import { GAP } from './head';
import { HOLD } from './hand';
import type { Layout } from './build';
import { B, elbow } from './figure';
import { D, DOG_P } from './dog';
import type { V } from './sdf';

/** What the guests can perceive, in table axes. */
export interface Scene { speaking: string | null; plates: Partial<Record<string, number>>; look: THREE.Vector3; mood: Partial<Record<string, number>>; heads: Record<string, THREE.Vector3>; clap?: number; /** 0..1 just after a line: whoever finds it funny laughs a little */ laugh?: number; }
const Q = () => new THREE.Quaternion(), W3 = () => new THREE.Vector3(), clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x), ease = (x: number) => { const t = clamp(x, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
/** Slow wandering value in -1..1. */
const drift = (t: number, k: number): number => (fbm3(t, k * 7.31, 0.5, 2, 77) - 0.5) * 2.6;
/** Critically damped follower: bodies start gently and never overshoot. */
class Ease { x: number; v = 0; constructor(x = 0) { this.x = x; } to(g: number, dt: number, f: number): number { const w = 6.283 * f, a = Math.exp(-w * dt), d = this.x - g, e = (this.v + w * d) * dt; this.x = g + (d + e) * a; this.v = (this.v - w * e) * a; return this.x; } }
const _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _a = W3(), _b = W3(), _c = W3(), _d = W3(), _q = Q(), _r = Q(), _one = new THREE.Vector3(1, 1, 1);
/** Rotation that carries one pair (direction, normal) onto another. */
function turn(d0: THREE.Vector3, n0: THREE.Vector3, d1: THREE.Vector3, n1: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const f = (d: THREE.Vector3, n: THREE.Vector3, m: THREE.Matrix4) => { _a.copy(d).normalize(); _c.crossVectors(_a, n).normalize(); _b.crossVectors(_c, _a); return m.makeBasis(_a, _b, _c); }; f(d0, n0, _m).transpose(); f(d1, n1, _n).multiply(_m); return out.setFromRotationMatrix(_n);
}
const v3 = (p: V) => new THREE.Vector3(p[0], p[1], p[2]);

abstract class Rig {
  protected readonly q: THREE.Quaternion[]; protected readonly x: THREE.Vector3[]; readonly eyes = W3(); protected G = new THREE.Matrix4(); protected inv = new THREE.Matrix4();
  constructor(protected bones: THREE.Bone[], protected p: THREE.Vector3[], readonly place: [number, number, number]) { this.q = p.map(Q); this.x = p.map((v) => v.clone()); }
  /** Bone `b` hangs from `a` and is turned by `l` on top of it. */
  protected hang(b: number, a: number, l?: THREE.Quaternion): void { this.q[b]!.copy(this.q[a]!); if (l) this.q[b]!.multiply(l); this.x[b]!.copy(this.p[b]!).sub(this.p[a]!).applyQuaternion(this.q[a]!).add(this.x[a]!); }
  /** A scanned avatar drives this body instead: the sculpted one folds to nothing, except what the hand holds. */
  hidden = false; keep: number[] = []; /** Not at this table: nothing of the sculpted body shows, not even what the hand holds. */ away = false;
  boneAt(i: number): THREE.Bone { return this.bones[i]!; }
  /** The solved pose, in the guest's own axes, and where the guest sits. */
  get pose(): { x: readonly THREE.Vector3[]; q: readonly THREE.Quaternion[]; G: THREE.Matrix4 } { return { x: this.x, q: this.q, G: this.G }; }
  protected flush(): void { this.G.compose(_a.set(this.place[0], 0, this.place[1]), _q.setFromAxisAngle(Y, this.place[2]), _one); for (let i = 0; i < this.bones.length; i++) this.bones[i]!.matrixWorld.compose(this.away || (this.hidden && !this.keep.includes(i)) ? this.x[1]! : this.x[i]!, this.q[i]!, this.away || (this.hidden && !this.keep.includes(i)) ? _zero : _one).premultiply(this.G); }
}
const _zero = new THREE.Vector3(1e-5, 1e-5, 1e-5);
const euler = new THREE.Euler();
const rot = (x: number, y: number, z: number, o: THREE.Quaternion): THREE.Quaternion => o.setFromEuler(euler.set(x, y, z, 'YXZ'));

/** One guest: breathes, shifts weight, looks at what matters, blinks, talks with a free hand, drinks. */
export class PersonRig extends Rig {
  private seed: number; private next = 0; private aim = W3(); private aimId = ''; private gy = new Ease(); private joke = new Ease(); private gp = new Ease(-0.1); private ey = new Ease(); private ep = new Ease(); private roll = new Ease(); private lean = new Ease(); private twist = new Ease(); private side = new Ease(); private talk = new Ease(); private smile = new Ease(0.3); private brow = new Ease(); private lift = [new Ease(), new Ease()];
  private post = [0, 0, 0]; private postAt = 0; private blink = 1; private blinkT = 0; private sipT = -1; private sipAt: number; private rs: () => number; private rest: [THREE.Vector3, THREE.Vector3]; private poles: [THREE.Vector3, THREE.Vector3]; private prop: THREE.Vector3; private first = true; private chew = new Ease(); private clapE = new Ease();
  /** What the guest is up to, for an avatar that moves with captured motion: gaze (radians, own axes), face and gestures (0..1). */
  readonly brain = { dt: 0, yaw: 0, pitch: 0, roll: 0, aimYaw: 0, aimPitch: 0, open: 0, lid: 0, brow: 0, smile: 0, talk: 0, clap: 0, sip: 0, eat: 0 };
  /** Place of what the right hand holds, resting on the table (own axes). */
  get propRest(): THREE.Vector3 { return this.p[B.prop]!; }
  constructor(readonly L: Layout, bones: THREE.Bone[]) {
    super(bones, L.k.p.map(v3), L.place); this.seed = L.c.hair.seed; let s = this.seed * 7919; this.rs = () => ((s = Math.imul(s ^ (s >>> 13), 1597334677) + 12345) >>> 0) / 4294967296; for (let i = 0; i < 4; i++) this.rs();
    this.rest = [v3(L.k.W[0]), v3(L.k.W[1])]; this.poles = [0, 1].map((i) => v3(L.b.poles[i]!).normalize()) as [THREE.Vector3, THREE.Vector3]; this.prop = v3(L.k.p[B.prop]!).sub(this.rest[1]); this.sipAt = 3 + this.rs() * 16; this.blink = 1 + this.rs() * 3; void HOLD;
  }
  private choose(s: Scene): void {
    const id = this.L.c.id, r = this.rs(), e = this.eyes, others = Object.keys(s.heads).filter((k) => k !== id); this.aimId = '';
    const cook = (): void => { this.aim.copy(s.look); this.aimId = '*'; }, at = (k: string): void => { this.aimId = k; };
    if (s.speaking && s.speaking !== id && s.heads[s.speaking] && r < 0.68) at(s.speaking); else if (s.speaking === id ? r < 0.7 : r < (id === 'primo' || id === 'viejo' ? 0.72 : 0.52)) cook();
    else if ((s.plates[id] ?? 0) > 0.02 || r > 0.90) this.aim.set(e.x * 0.45, 0.80, e.z * 0.45); else if (others.length) at(others[Math.floor(this.rs() * others.length)]!); else cook();
    this.next = (s.speaking === id ? 1.1 : 1.8) + this.rs() * 3.4; if (this.rs() < 0.55) this.blink = 0;
  }
  update(dt: number, t: number, s: Scene): void {
    const { c, k, hs } = this.L, id = c.id, en = c.energy, sit = c.build.sit, me = s.speaking === id, sd = this.seed, P = this.p, x = this.x, q = this.q, eat = (s.plates[id] ?? 0) > 0.02, mood = s.mood[id] ?? 0.25;
    // ---- attention
    this.next -= dt; if (this.next <= 0 || this.first || (this.aimId !== '' && this.aimId !== '*' && !s.heads[this.aimId])) this.choose(s); if (this.aimId === '*') this.aim.copy(s.look); else if (this.aimId) this.aim.copy(s.heads[this.aimId]!);
    this.inv.copy(this.G).invert(); const g = _d.copy(this.aim).applyMatrix4(this.inv), hd = _a.copy(this.eyes).applyMatrix4(this.inv); if (this.first) hd.set(...k.head); g.sub(hd); const sip = this.drink(dt, me), yaw0 = clamp(Math.atan2(g.x, g.z), -2.2, 2.2), pit0 = Math.atan2(g.y, Math.hypot(g.x, g.z));
    const f = this.first ? 1e3 : 1, yawW = clamp(yaw0, -1.0, 1.0), ty = Math.sign(yawW) * Math.max(0, Math.abs(yawW) - 0.10) * 0.96 * (1 - 0.55 * sip), tp = (clamp(pit0, -0.75, 0.4) * 0.72 + 0.02) * (1 - sip) + 0.10 * sip * (c.holds === 'mate' ? -1.6 : 1); this.gy.to(ty + 0.05 * drift(t * 0.35, sd), dt, (0.55 + 0.25 * en) * f); this.gp.to(tp + 0.035 * drift(t * 0.4, sd + 3) + (me ? 0.05 * drift(t * 1.6, sd + 5) : 0), dt, (0.6 + 0.25 * en) * f);
    this.ey.to(clamp(yaw0 - this.gy.x, -0.52, 0.52), dt, 4 * f); this.ep.to(clamp(pit0 - this.gp.x, -0.40, 0.25), dt, 4 * f); this.roll.to(0.06 * drift(t * 0.16, sd + 8) + (this.aimId && this.aimId !== '*' && !me ? 0.05 * Math.sign(sd % 2 - 0.5) : 0), dt, 0.5 * f);
    // ---- posture: every so often the weight goes somewhere else
    this.postAt -= dt; if (this.postAt <= 0) { this.postAt = 6 + this.rs() * 14 / (0.6 + en); this.post = [(this.rs() - 0.45) * 0.10 * en, (this.rs() - 0.5) * 0.16 * en, (this.rs() - 0.5) * (sit ? 0.055 : 0.09)]; }
    this.lean.to(this.post[0]! + (me ? 0.055 : 0) + (eat ? 0.09 : 0) - sip * 0.03 + 0.012 * drift(t * 0.3, sd + 11), dt, 0.35 * f); this.twist.to(this.post[1]! + this.gy.x * 0.16, dt, 0.4 * f); this.side.to(this.post[2]! + 0.010 * drift(t * 0.25, sd + 13), dt, 0.32 * f);
    const rate = 1.45 + 0.02 * (sd % 13), br = Math.sin(t * rate + sd), up = br * 0.5 + 0.5, laugh = (Math.max(0, mood - 0.6) * 2.5 * Math.max(0, drift(t * 0.5, sd + 17)) + this.joke.to(me ? 0 : (s.laugh ?? 0) * ((sd >> 2) % 3 ? 1 : 0.25), dt, 0.25) * 1.1) * Math.abs(Math.sin(t * 13));   /* some laugh at a line, some only smile */
    x[B.root]!.set(0, 0, 0); q[B.root]!.identity(); x[B.pelvis]!.copy(P[B.pelvis]!); x[B.pelvis]!.x += this.side.x * (sit ? 0.18 : 0.42); rot(0, this.twist.x * (sit ? 0.12 : 0.3), -this.side.x * (sit ? 0.35 : 0.6), q[B.pelvis]!);
    this.hang(B.spine, B.pelvis, rot(this.lean.x * 0.55, this.twist.x * 0.38, this.side.x * 0.55, _r)); this.hang(B.chest, B.spine, rot(this.lean.x * 0.45 - 0.014 * br - 0.02 * laugh, this.twist.x * 0.42, this.side.x * 0.55, _r));
    // ---- head: half the turn in the neck, half in the skull; what the back leans the head takes back
    const gy = this.gy.x - this.twist.x * 0.92, gp = -this.gp.x - this.lean.x * 0.7; this.hang(B.neck, B.chest, rot(gp * 0.40 - 0.006 * br, gy * 0.42, this.roll.x * 0.4, _r)); this.hang(B.head, B.neck, rot(gp * 0.60 + (me ? 0.035 * Math.sin(t * 3.3 + sd) * this.talk.x : 0), gy * 0.58, this.roll.x * 0.7 - gy * 0.05, _r));
    // ---- face
    this.talk.to(me ? 1 : 0, dt, 2); this.clapE.to(s.clap ?? 0, dt, 1.1); this.chew.to(eat && !me ? 1 : 0, dt, 0.8); const syl = Math.max(0, Math.sin(t * 17.3 + sd) * 0.45 + Math.sin(t * 11.1) * 0.35 + 0.35) * (0.55 + 0.45 * Math.max(0, drift(t * 2.2, sd + 21) + 0.5)), open = clamp(this.talk.x * syl * 1.15 + this.chew.x * 0.30 * Math.max(0, Math.sin(t * 7.5 + sd)) + laugh * 0.5 + sip * 0.12, 0, 1.4);
    rot(open * 0.05, 0, 0, _r); this.hang(B.jaw, B.head, _r); x[B.jaw]!.add(_b.set(0, GAP * hs * (1.26 - open * 1.2), -0.0015 * open).applyQuaternion(q[B.head]!)); const sm = this.smile.to(0.15 + mood * 0.85 + (this.aimId && this.aimId !== '*' ? 0.12 : 0) - sip * 0.4, dt, 0.8) * (1 - 0.4 * open);
    for (const [b, i] of [[B.cornL, 1], [B.cornR, -1]] as const) { this.hang(b, B.head); x[b]!.add(_b.set(i * 0.0030 * sm, 0.0036 * sm - 0.0010 * open, -0.0022 * sm).multiplyScalar(hs).applyQuaternion(q[B.head]!)); }
    this.brow.to((me ? 0.55 * Math.max(0, drift(t * 1.2, sd + 25)) : 0) + Math.max(0, drift(t * 0.3, sd + 26) - 0.3) * 0.8, dt, 1.6); this.hang(B.brow, B.head); x[B.brow]!.add(_b.set(0, 0.0045 * this.brow.x * hs, 0).applyQuaternion(q[B.head]!));
    this.blink -= dt; if (this.blink <= 0) { this.blinkT = 0.0001; this.blink = 1.6 + this.rs() * 4.6; } if (this.blinkT > 0) { this.blinkT += dt; if (this.blinkT > 0.22) this.blinkT = 0; } const lid = this.blinkT > 0 ? Math.sin(Math.PI * Math.min(1, this.blinkT / 0.22)) ** 0.7 : 0;
    this.hang(B.lids, B.head, _r.setFromAxisAngle(X, clamp(-this.ep.x * 0.55, -0.16, 0.30) * (1 - lid) + lid * 0.66 + 0.05 * sm)); for (const b of [B.eyeL, B.eyeR]) this.hang(b, B.head, rot(-this.ep.x, this.ey.x, 0, _r));
    { const b = this.brain; b.dt = dt; b.yaw = this.gy.x; b.pitch = this.gp.x; b.roll = this.roll.x; b.aimYaw = yaw0; b.aimPitch = pit0; b.open = open; b.lid = lid; b.brow = this.brow.x; b.smile = sm; b.talk = this.talk.x; b.clap = this.clapE.x; b.sip = sip; b.eat = this.chew.x; }
    // ---- arms: the hands stay where they rest while the trunk moves; a free one talks
    for (const i of [0, 1] as const) {
      const sg = i ? -1 : 1, cl = B.clavL + i, free = !(i === 1 && c.holds !== 'nada') && !(id === 'vieja' && i === 1), g2 = this.lift[i]!.to(me && free && drift(t * 0.33, sd + 31 + i) > -0.35 ? 1 : 0, dt, 0.9), W0 = this.rest[i]!; rot(0, 0, sg * (0.012 * up + 0.05 * g2 + 0.03 * laugh), _r); this.hang(cl, B.chest, _r); this.hang(B.uarL + i, cl); const S = x[B.uarL + i]!, tgt = _c.copy(W0); const hq = q[B.hanL + i]!; hq.identity();
      if (!(this.L.c.hands[i]!.space === 'plato')) tgt.sub(P[B.chest]!).applyQuaternion(_q.identity().slerp(q[B.chest]!, id === 'vieja' ? 1 : 0.4)).add(_b.copy(x[B.chest]!).sub(P[B.chest]!).multiplyScalar(id === 'vieja' ? 1 : 0.4)).add(P[B.chest]!);
      if (g2 > 0.001) { const beat = Math.sin(t * 5.1 + sd) * 0.5 + drift(t * 1.4, sd + 33 + i), a = ease(g2); tgt.lerp(_b.set(sg * 0.17 * k.lu / 0.285, S.y - 0.17 + 0.045 * beat, S.z + 0.30 + 0.03 * drift(t * 1.1, sd + 35)), a); _q.setFromAxisAngle(Z, sg * -0.95 * a); hq.multiply(_q); _q.setFromAxisAngle(X, -0.45 * a + 0.12 * beat * a); hq.premultiply(_q); }
      { // applause: free hands meet in front of the chest on a beat each person keeps; a hand with a glass raises it
        const cg = this.clapE.x; if (cg > 0.001) { const a = ease(cg), holds = i === 1 && c.holds !== 'nada' && c.holds !== 'pan', hit = Math.max(0, Math.sin(t * (10.5 + (sd % 5) * 0.4) + sd)) ** 3;
          if (holds) { tgt.lerp(_b.set(sg * 0.16, S.y + 0.06 + 0.02 * Math.sin(t * 2 + sd), S.z + 0.24), a); }
          else { tgt.lerp(_b.set(sg * (0.012 + 0.045 * (1 - hit)), S.y - 0.10, S.z + 0.26), a); _q.setFromAxisAngle(Z, sg * -1.35 * a); hq.multiply(_q); _q.setFromAxisAngle(X, -0.55 * a); hq.premultiply(_q); } }
      }
      if (i === 1 && sip > 0) { // to the mouth: a glass tips, a mate does not
        const m = c.holds === 'mate', pan = c.holds === 'pan', mouth = _a.set(k.head[0], k.head[1] - 0.064 * hs, k.head[2] + 0.106 * hs).sub(P[B.head]!).applyQuaternion(q[B.head]!).add(x[B.head]!); _q.setFromAxisAngle(X, (m ? -0.10 : pan ? -0.2 : -0.75 * ease((sip - 0.75) * 4) - 0.1) * sip).premultiply(_r.setFromAxisAngle(Y, 0.25 * sip)); hq.copy(_q); const off = _b.copy(this.prop); if (m) off.add(_d.set(0.026, 0.104, -0.036)); else if (!pan) off.add(_d.set(0, 0.050, -0.030)); off.applyQuaternion(hq); mouth.sub(off); const e = ease(sip); tgt.lerp(mouth, e); tgt.z += 0.06 * Math.sin(Math.PI * e); tgt.y += 0.02 * Math.sin(Math.PI * e);
      }
      const pole = _b.copy(this.poles[i]!).applyQuaternion(_q.identity().slerp(q[B.chest]!, 0.5)), r = elbow([S.x, S.y, S.z], [tgt.x, tgt.y, tgt.z], [pole.x, pole.y, pole.z], k.lu, k.lf), E = x[B.farL + i]!.set(...r.E), Wn = x[B.hanL + i]!.set(...r.W);
      const d0 = this.t1.copy(P[B.farL + i]!).sub(P[B.uarL + i]!), f0 = this.t2.copy(W0).sub(P[B.farL + i]!), n0 = this.t3.crossVectors(d0, f0), d1 = this.t4.copy(E).sub(S), f1 = this.t5.copy(Wn).sub(E), n1 = this.t6.crossVectors(d1, f1);
      turn(d0, n0, d1, n1, q[B.uarL + i]!); turn(f0, n0, f1, n1, q[B.farL + i]!); if (g2 > 0.001) hq.slerp(_q.copy(q[B.farL + i]!).multiply(_r.setFromAxisAngle(this.t2.normalize(), sg * -1.1)), 0.65 * ease(g2));
      const fl = free ? 0.05 * drift(t * 0.7, sd + 40 + i) + (id === 'ruben' && !me ? 0.14 * Math.max(0, Math.sin(t * 9)) * Math.max(0, drift(t * 0.21, 5)) : 0) - 0.12 * g2 : 0; this.t1.copy(X).applyAxisAngle(Y, 0); this.hang(B.finL + i, B.hanL + i, _r.setFromAxisAngle(this.t1, -fl));
    }
    this.hang(B.prop, B.hanR); this.hang(B.fork, B.hanR);
    // ---- legs: planted; the kid's do not reach the ground, so they swing
    for (const i of [0, 1]) { const o = this.side.x * (sit ? 0.05 : 0.42), sw = id === 'primo' ? 0.30 * Math.sin(t * 2.6 + i * 2.4) * clamp(0.6 + drift(t * 0.2, 9), 0, 1) : 0; for (const [b, w] of [[B.thiL, 0.9], [B.shiL, 0.5], [B.footL, 0]] as const) { x[b + i]!.copy(P[b + i]!); x[b + i]!.x += o * w; q[b + i]!.identity(); } if (sw) { q[B.shiL + i]!.setFromAxisAngle(X, sw); this.hang(B.footL + i, B.shiL + i, _r.setFromAxisAngle(X, 0.25 + sw * 0.4)); } }
    this.flush(); this.eyes.set(...k.head).addScaledVector(Z, 0.06 * hs).sub(P[B.head]!).applyQuaternion(q[B.head]!).add(x[B.head]!).applyMatrix4(this.G); this.first = false;
  }
  private t1 = W3(); private t2 = W3(); private t3 = W3(); private t4 = W3(); private t5 = W3(); private t6 = W3();
  /** 0 at rest .. 1 at the mouth. */
  private drink(dt: number, busy: boolean): number {
    if (this.L.c.holds === 'nada') return 0; if (this.sipT < 0) { this.sipAt -= dt; if (this.sipAt <= 0 && !busy) this.sipT = 0; return 0; }
    this.sipT += dt; const up = 1.25, hold = this.L.c.holds === 'mate' ? 2.6 : 1.5, dn = 1.35, t = this.sipT; if (t > up + hold + dn) { this.sipT = -1; this.sipAt = 9 + this.rs() * 22 / this.L.c.energy; return 0; } return t < up ? t / up : t < up + hold ? 1 : 1 - (t - up - hold) / dn;
  }
}

/** Pancho sits by the table and follows the food with his nose. */
export class DogRig extends Rig {
  private gy = new Ease(); private gp = new Ease(); private roll = new Ease(); private wag = new Ease(0.3); private pant = new Ease(1); private blink = 2; private bt = 0; private first = true; private tilt = 0; private tiltAt = 4;
  constructor(bones: THREE.Bone[]) { super(bones, DOG_P.map(v3), [-1.22, 0.70, 0.35]); }
  update(dt: number, t: number, s: Scene): void {
    const q = this.q, x = this.x, P = this.p, f = this.first ? 1e3 : 1; this.G.compose(_a.set(this.place[0], 0, this.place[1]), _q.setFromAxisAngle(Y, this.place[2]), _one); const g = _d.copy(s.look).applyMatrix4(this.inv.copy(this.G).invert()).sub(P[D.head]!), far = Math.hypot(g.x, g.z), near = clamp((3.2 - far) / 2, 0, 1);
    this.gy.to(clamp(Math.atan2(g.x, g.z), -1.25, 1.25) + 0.06 * drift(t * 0.5, 3), dt, 0.9 * f); this.gp.to(clamp(Math.atan2(g.y, far), -0.5, 0.75) + 0.03 * drift(t * 0.6, 4), dt, 1.1 * f); this.tiltAt -= dt; if (this.tiltAt <= 0) { this.tilt = this.tilt ? 0 : (drift(t, 6) > 0 ? 1 : -1) * 0.34; this.tiltAt = this.tilt ? 1.6 : 5 + 5 * Math.abs(drift(t, 7)); } this.roll.to(this.tilt, dt, 1.5 * f);
    const eat = Object.values(s.plates).some((v) => (v ?? 0) > 0.02), exc = this.wag.to(clamp(0.25 + 0.7 * near + (eat ? 0.3 : 0) + 0.25 * drift(t * 0.2, 9), 0.05, 1), dt, 0.6), br = Math.sin(t * (3.2 + 0.4)), pant = this.pant.to(this.tilt ? 0 : clamp(0.6 + drift(t * 0.13, 12), 0, 1), dt, 1);
    x[D.root]!.set(0, 0, 0); q[D.root]!.identity(); this.hang(D.hips, D.root, rot(0, 0, 0.03 * drift(t * 0.2, 1), _r)); this.hang(D.chest, D.hips, rot(-0.012 * br - 0.03 * pant * Math.sin(t * 19) * 0.25, this.gy.x * 0.12, 0.02 * drift(t * 0.3, 2), _r)); this.hang(D.neck, D.chest, rot(-this.gp.x * 0.35 - 0.04, this.gy.x * 0.40, 0, _r)); this.hang(D.head, D.neck, rot(-this.gp.x * 0.60 + 0.012 * pant * Math.sin(t * 19), this.gy.x * 0.48, this.roll.x, _r));
    this.hang(D.jaw, D.head, rot(0.05 + pant * (0.26 + 0.05 * Math.sin(t * 19)), 0, 0, _r)); const perk = 0.22 * near + (this.tilt ? 0.35 : 0); this.hang(D.earL, D.head, rot(-perk * 0.5, 0, perk * 0.9 + 0.04 * Math.sin(t * 19) * pant, _r)); this.hang(D.earR, D.head, rot(-perk * 0.3, 0, -perk * 0.5 - 0.04 * Math.sin(t * 19) * pant, _r));
    const w = Math.sin(t * (6 + 6 * exc)) * exc, w2 = Math.sin(t * (6 + 6 * exc) - 0.7) * exc, w3 = Math.sin(t * (6 + 6 * exc) - 1.4) * exc; this.hang(D.tail1, D.hips, rot(0.04 * exc, w * 0.55, 0, _r)); this.hang(D.tail2, D.tail1, rot(0.05 * exc, w2 * 0.45, 0, _r)); this.hang(D.tail3, D.tail2, rot(0.06 * exc, w3 * 0.45, 0, _r));
    this.blink -= dt; if (this.blink <= 0) { this.bt = 0.0001; this.blink = 2.5 + 3 * Math.abs(drift(t, 14)); } if (this.bt > 0) { this.bt += dt; if (this.bt > 0.24) this.bt = 0; } this.hang(D.lids, D.head, rot(this.bt > 0 ? 0.5 : -0.62, 0, 0, _r)); this.flush(); this.eyes.set(0, 0.555, 0.23).sub(P[D.head]!).applyQuaternion(q[D.head]!).add(x[D.head]!).applyMatrix4(this.G); this.first = false;
  }
}
