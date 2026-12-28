import * as THREE from 'three/webgpu';
import { Avatar } from './avatar';
import { Clips, REPERTOIRE } from './mocap';

/**
 * A guest on their feet, walking the yard with captured steps (Microsoft Rocketbox, MIT). The clip carries the body forward;
 * here that travel is taken out of the pose and the whole body is moved instead, at the clip's own pace, so the planted foot stays put.
 */
export type WalkState = 'quieto' | 'camina' | 'estira';
const CLIP = { camina: 'm_camina', anda: 'm_anda' } as const;
export class Walker {
  readonly root = new THREE.Group(); state: WalkState = 'quieto'; private path: THREE.Vector3[] = []; private yaw = 0; private G = new THREE.Matrix4(); private gait: 'camina' | 'anda' = 'camina';
  private travel = 1; private len = 1; private reachAt: THREE.Vector3 | null = null; private reachK = 0; private look = 0; private talk = 0; private onArrive: (() => void) | null = null;
  readonly pos = new THREE.Vector3();
  private constructor(readonly a: Avatar, private clips: Clips) { for (const m of a.mesh) { m.frustumCulled = false; this.root.add(m); } this.root.visible = false; }
  static async create(url: string, height: number, who: keyof typeof REPERTOIRE, seed: number): Promise<Walker> {
    const [a, clips] = await Promise.all([Avatar.standing(url, height), Clips.load()]); a.move(clips, { ...REPERTOIRE[who]!, calma: ['m_pie'], gestos: [], every: 1e9 }, seed); return new Walker(a, clips);
  }
  /** Stands here facing `yaw` (radians about y, 0 faces +z). */
  place(p: THREE.Vector3, yaw: number): void { this.pos.copy(p); this.yaw = yaw; this.root.visible = true; this.state = 'quieto'; this.a.player?.free(); }
  hide(): void { this.root.visible = false; this.state = 'quieto'; this.path = []; }
  /** Walks through the points (y ignored); `then` runs on arrival. A sneaky walk or a plain one. */
  walk(points: THREE.Vector3[], gait: 'camina' | 'anda' = 'camina', then: (() => void) | null = null): void {
    this.path = points.map((p) => p.clone()); this.gait = gait; this.onArrive = then; this.state = 'camina'; const id = CLIP[gait], c = this.clips.h.clips[id]!;
    this.len = (c.n - 1) / c.fps; this.travel = (c.ps * 32767) * 2; this.a.player?.play(id, true, 0, 0.3);
  }
  /** Stops and reaches the right hand out to `p` (world); null drops the arm. */
  reach(p: THREE.Vector3 | null): void { this.reachAt = p ? p.clone() : null; if (p) { this.state = 'estira'; this.path = []; this.a.player?.free(); } else if (this.state === 'estira') this.state = 'quieto'; }
  say(k: number): void { this.talk = k; }
  get walking(): boolean { return this.state === 'camina'; }
  /** Where the head is, for taps and the camera. */
  head(o: THREE.Vector3): THREE.Vector3 { return o.set(this.pos.x, this.pos.y + 1.62, this.pos.z); }
  update(dt: number): void {
    if (!this.root.visible) return; const P = this.a.player;
    if (this.state === 'camina' && this.path.length) {
      const v = this.travel / this.len, tgt = this.path[0]!, dx = tgt.x - this.pos.x, dz = tgt.z - this.pos.z, d = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz); let dy = want - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.yaw += dy * Math.min(1, dt * 6);
      const step = Math.min(d, v * dt * Math.max(0.35, Math.cos(dy))); this.pos.x += Math.sin(this.yaw) * step; this.pos.z += Math.cos(this.yaw) * step;
      if (d < 0.06) { this.path.shift(); if (!this.path.length) { this.state = 'quieto'; P?.free(); const f = this.onArrive; this.onArrive = null; f?.(); } }
    }
    this.reachK += ((this.reachAt ? 1 : 0) - this.reachK) * Math.min(1, dt * 4);
    // the clip walks forward along +z: take its travel out of the pelvis so the body stays where this class puts it
    this.G.compose(this.pos, _q.setFromAxisAngle(_y, this.yaw), _one);
    let hands: [THREE.Vector3 | null, THREE.Vector3 | null] = [null, null];
    if (this.reachAt && this.reachK > 0.02) { const l = _l.copy(this.reachAt).applyMatrix4(_inv.copy(this.G).invert()); const rest = _r.set(-0.22, 0.95, 0.12); hands = [null, rest.lerp(l, this.reachK).clone()]; }
    this.look += ((this.reachAt ? -0.5 : 0) - this.look) * Math.min(1, dt * 3);
    if (P && this.state === 'camina') { const up = P.update.bind(P); P.update = (d2: number, q: boolean) => { const o = up(d2, q); o.p.z -= this.travel * ((P.at % this.len) / this.len - 0.5); P.update = up; return o; }; }
    this.a.driveStanding(this.G, dt, { yaw: 0, pitch: this.look, open: this.talk * (0.5 + 0.5 * Math.sin(performance.now() / 90)), talk: this.talk, hands, reach: !!this.reachAt, smile: 0.6 });
  }
}
const _q = new THREE.Quaternion(), _y = new THREE.Vector3(0, 1, 0), _one = new THREE.Vector3(1, 1, 1), _l = new THREE.Vector3(), _r = new THREE.Vector3(), _inv = new THREE.Matrix4();
