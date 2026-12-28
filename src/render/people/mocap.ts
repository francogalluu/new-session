import * as THREE from 'three/webgpu';

/**
 * Captured motion for the people (Microsoft Rocketbox, MIT: docs/ASSETS.md), packed by tools/blender/clips.py.
 * A pose is the parent-relative rotation of 22 body joints and 30 finger joints plus the pelvis; the avatars' joints have the
 * same axes, so it needs no translation to be worn by any of them.
 */
interface ClipHead { n: number; fps: number; mean: number[]; s: number; p: number[]; ps: number; cs: number[]; o: [number, number, number]; }
interface Head { body: string[]; parent: number[]; fingers: string[]; k: number; fmean: number[]; foff: number[]; fbasis: number[]; clips: Record<string, ClipHead>; }
export interface Pose { q: THREE.Quaternion[]; f: THREE.Quaternion[]; p: THREE.Vector3; }
const _v = new THREE.Vector3();
const exp = (x: number, y: number, z: number, o: THREE.Quaternion): THREE.Quaternion => { const a = Math.hypot(x, y, z), k = a > 1e-6 ? Math.sin(a / 2) / a : 0.5; return o.set(x * k, y * k, z * k, Math.cos(a / 2)); };

export class Clips {
  private constructor(readonly h: Head, private buf: ArrayBuffer, private at: number) {}
  static parse(buf: ArrayBuffer): Clips { const n = new DataView(buf).getUint32(0, true); return new Clips(JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as Head, buf, 4 + n); }
  private static all: Promise<Clips> | null = null;
  static load(): Promise<Clips> { return (Clips.all ??= fetch(`${import.meta.env.BASE_URL}models/people/clips.bin`).then((r) => r.arrayBuffer()).then((b) => Clips.parse(b))); }
  blank(): Pose { return { q: this.h.body.map(() => new THREE.Quaternion()), f: this.h.fingers.map(() => new THREE.Quaternion()), p: new THREE.Vector3() }; }
  length(id: string): number { const c = this.h.clips[id]!; return (c.n - 1) / c.fps; }
  private views = new Map<string, { b: Int16Array; p: Int16Array; f: Int8Array; mq: THREE.Quaternion[] }>(); private fm: THREE.Quaternion[] | null = null; private _q = new THREE.Quaternion();
  /** The pose `t` seconds into a clip (held at both ends). */
  sample(id: string, t: number, out: Pose): Pose {
    const { h } = this, c = h.clips[id]!, nb = h.body.length, nf = h.fingers.length, K = h.k; let v = this.views.get(id);
    if (!v) { const quat = (a: number[], i: number) => new THREE.Quaternion(a[i * 4], a[i * 4 + 1], a[i * 4 + 2], a[i * 4 + 3]); v = { b: new Int16Array(this.buf, this.at + c.o[0], c.n * nb * 3), p: new Int16Array(this.buf, this.at + c.o[1], c.n * 3), f: new Int8Array(this.buf, this.at + c.o[2], c.n * K), mq: h.body.map((_, i) => quat(c.mean, i)) }; this.views.set(id, v); this.fm ??= h.fingers.map((_, i) => quat(h.fmean, i)); }
    const x = Math.min(c.n - 1.0001, Math.max(0, t * c.fps)), i = Math.floor(x), w = x - i, w2 = w * w, w3 = w2 * w, i0 = Math.max(0, i - 1), i2 = Math.min(c.n - 1, i + 1), i3 = Math.min(c.n - 1, i + 2);
    /* cubic through four frames: 7.5 frames a second must not show as corners */
    const c0 = -0.5 * w3 + w2 - 0.5 * w, c1 = 1.5 * w3 - 2.5 * w2 + 1, c2 = -1.5 * w3 + 2 * w2 + 0.5 * w, c3 = 0.5 * w3 - 0.5 * w2, at = (a: Int16Array | Int8Array, n: number, j: number): number => a[i0 * n + j]! * c0 + a[i * n + j]! * c1 + a[i2 * n + j]! * c2 + a[i3 * n + j]! * c3;
    for (let j = 0; j < nb; j++) out.q[j]!.copy(v.mq[j]!).multiply(exp(at(v.b, nb * 3, j * 3) * c.s, at(v.b, nb * 3, j * 3 + 1) * c.s, at(v.b, nb * 3, j * 3 + 2) * c.s, this._q));
    out.p.set(c.p[0]! + at(v.p, 3, 0) * c.ps, c.p[1]! + at(v.p, 3, 1) * c.ps, c.p[2]! + at(v.p, 3, 2) * c.ps);
    const u: number[] = []; for (let k = 0; k < K; k++) u.push(at(v.f, K, k) * c.cs[k]!);
    for (let j = 0; j < nf; j++) { _v.set(h.foff[j * 3]!, h.foff[j * 3 + 1]!, h.foff[j * 3 + 2]!); for (let k = 0; k < K; k++) { const b = k * nf * 3 + j * 3, a = u[k]!; _v.x += a * h.fbasis[b]!; _v.y += a * h.fbasis[b + 1]!; _v.z += a * h.fbasis[b + 2]!; } out.f[j]!.copy(this.fm![j]!).multiply(exp(_v.x, _v.y, _v.z, this._q)); }
    return out;
  }
}
export function mixPose(a: Pose, b: Pose, w: number, body: readonly number[] | null = null, fingers: readonly number[] | null = null): void {
  if (body) for (const j of body) a.q[j]!.slerp(b.q[j]!, w); else a.q.forEach((q, j) => q.slerp(b.q[j]!, w));
  if (fingers) for (const j of fingers) a.f[j]!.slerp(b.f[j]!, w); else a.f.forEach((q, j) => q.slerp(b.f[j]!, w));
  if (!body) a.p.lerp(b.p, w);
}

/** What somebody does with their body while nothing in particular happens. `calma` loops; `gestos` come up now and then. */
export interface Repertoire { calma: string[]; gestos: string[]; habla: string[]; aplaude: string; every: number; }
const M = { habla: ['m_habla1', 'm_habla2'], aplaude: 'm_aplaude' }, F = { habla: ['f_habla1', 'f_habla2'], aplaude: 'f_aplaude' };
export const REPERTOIRE: Record<string, Repertoire> = {
  /* every so often each one does something: the old man slowest, the boy fidgeting. Before 28 Dec most went 20-45 s with one gesture and the table looked frozen */
  viejo: { calma: ['m_neutro', 'm_espera'], gestos: ['m_piensa', 'm_cara'], every: 18, ...M }, suegro: { calma: ['m_neutro', 'm_brazos'], gestos: ['m_piensa'], every: 20, ...M }, ruben: { calma: ['m_espera', 'm_neutro', 'm_brazos'], gestos: ['m_cara', 'm_cabeza', 'm_piensa'], every: 12, ...M },
  tincho: { calma: ['m_brazos', 'm_neutro', 'm_espera'], gestos: ['m_cabeza', 'm_piensa', 'm_cara'], every: 13, ...M }, primo: { calma: ['m_espera', 'm_brazos'], gestos: ['m_cabeza', 'm_cara'], every: 8, ...M },
  abuela: { calma: ['f_neutro', 'f_espera'], gestos: ['f_piensa', 'f_cara'], every: 22, habla: ['f_habla2'], aplaude: F.aplaude }, caro: { calma: ['f_relajada', 'f_neutro', 'f_espera'], gestos: ['f_pelo', 'f_piensa', 'f_cara'], every: 11, ...F },
  vieja: { calma: ['f_pie'], gestos: [], every: 1e9, ...F }, cacho: { calma: ['m_pie'], gestos: [], every: 1e9, ...M },
};

const ease = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (t * 6 - 15) + 10); };
/** Plays one person's clips: a calm one until it ends, then another, with a gesture in between now and then; every change is a one-second blend. */
export class Player {
  readonly out: Pose; private from: Pose; private tmp: Pose; private id: string; private t: number; private old: { id: string; t: number } | null = null; private fade = 1; private wait: number; private s: number; private rate: number;
  readonly talkPose: Pose; private talkId: string; private talkT: number; readonly clapPose: Pose; private clapT: number;
  constructor(readonly clips: Clips, readonly rep: Repertoire, seed: number) {
    this.out = clips.blank(); this.from = clips.blank(); this.tmp = clips.blank(); this.talkPose = clips.blank(); this.clapPose = clips.blank(); this.s = seed * 7919 + 13; for (let i = 0; i < 3; i++) this.rnd();
    this.id = rep.calma[0]!; this.t = this.rnd() * clips.length(this.id) * 0.7; this.wait = rep.every * (0.3 + this.rnd()); this.rate = 0.92 + 0.14 * this.rnd(); this.talkId = rep.habla[0]!; this.talkT = this.rnd() * 12; this.clapT = this.rnd() * 3;
  }
  private rnd(): number { this.s = (Math.imul(this.s ^ (this.s >>> 13), 1597334677) + 12345) | 0; return (this.s >>> 0) / 4294967296; }
  private go(id: string, t: number): void { this.old = { id: this.id, t: this.t }; this.id = id; this.t = t; this.fade = 0; }
  /** A clip of the game's own choosing (a walk, a reach): `loop` repeats it, otherwise it holds its last frame until the next call. `fade` seconds of blend. */
  play(id: string, loop = false, t = 0, fade = 0.35): void { if (this.id === id && this.loop === (loop ? id : null)) return; this.old = { id: this.id, t: this.t }; this.id = id; this.t = t; this.fade = 0; this.fadeS = fade; this.loop = loop ? id : null; this.own = true; }
  /** Back to the calm clips. */
  free(): void { this.own = false; this.loop = null; }
  /** Seconds into the clip that plays now. */
  get at(): number { return this.t; }
  private loop: string | null = null; private own = false; private fadeS = 1.05;
  update(dt: number, quiet: boolean): Pose {
    const { clips, rep } = this; this.t += dt * (this.own ? 1 : this.rate); this.wait -= dt; const L = clips.length(this.id), gesture = rep.gestos.includes(this.id);
    if (this.loop === this.id && this.t >= L) this.t -= L;
    if (this.fade >= 1 && !this.own) {
      if (!gesture && this.wait <= 0 && quiet && rep.gestos.length) { this.wait = rep.every * (0.6 + 0.8 * this.rnd()); this.go(rep.gestos[Math.floor(this.rnd() * rep.gestos.length)]!, 0); }
      else if (this.t > L - 1.1) { const c = rep.calma.length > 1 ? rep.calma.filter((x) => x !== this.id) : rep.calma, id = c[Math.floor(this.rnd() * c.length)]!; this.go(id, this.rnd() * Math.max(0, clips.length(id) - 9)); }
    }
    clips.sample(this.id, this.t, this.out);
    if (this.fade < 1 && this.old) { this.fade = Math.min(1, this.fade + dt / (this.own ? this.fadeS : 1.05)); this.old.t += dt * this.rate; clips.sample(this.old.id, this.old.t, this.from); mixPose(this.out, this.from, 1 - ease(this.fade)); }
    return this.out;
  }
  /** Arms and hands of somebody explaining something. */
  talk(dt: number): Pose { this.talkT += dt; const L = this.clips.length(this.talkId); if (this.talkT > L - 0.8) { const w = ease((this.talkT - L + 0.8) / 0.8), next = this.rep.habla.find((x) => x !== this.talkId) ?? this.talkId; this.clips.sample(this.talkId, this.talkT, this.talkPose); this.clips.sample(next, this.talkT - L + 0.8, this.tmp); mixPose(this.talkPose, this.tmp, w); if (this.talkT >= L) { this.talkId = next; this.talkT = 0.8; } return this.talkPose; } return this.clips.sample(this.talkId, this.talkT, this.talkPose); }
  clap(dt: number): Pose { this.clapT += dt * this.rate; const L = this.clips.length(this.rep.aplaude); const u = this.clapT % (L - 0.3); this.clips.sample(this.rep.aplaude, u, this.clapPose); if (u < 0.3) { this.clips.sample(this.rep.aplaude, L - 0.3 + u, this.tmp); mixPose(this.clapPose, this.tmp, 1 - u / 0.3); } return this.clapPose; }
  private grip: Pose | null = null;
  /** Fingers round a glass, from a person holding one. */
  get glass(): Pose { return (this.grip ??= this.clips.sample('m_vaso', 0, this.clips.blank())); }
}
