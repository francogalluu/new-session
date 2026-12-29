import { asset, light } from '../ligero';
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Materials } from '../materials';

/**
 * Pancho, the family's shiba: quander's animated Shiba Inu (CC BY 4.0, docs/ASSETS.md) with his own sitting, standing and shake,
 * and a run, a walk and a jump up at the counter prepared by tools/blender/perro.py. The run and the walk are cycles in place:
 * the whole dog is moved at the speed his planted paws travel in the clip, so they do not slide over the ground.
 * His own axes: ground at y = 0, nose toward +z.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const tsl = TSL as N;
/** Shoulder height of a male shiba, metres. */
const SHOULDER = 0.38;
export type Gait = 'correr' | 'caminar';
type Clip = 'sentado' | 'parado' | 'sacudir' | 'correr' | 'caminar' | 'trepar';
const NAMES: Record<Clip, string> = { sentado: 'sitting', parado: 'standing', sacudir: 'shake', correr: 'correr', caminar: 'caminar', trepar: 'trepar' };
interface Info { shoulder: number; fps: number; trepar?: { down: number }; correr: { speed: number; low: number }; caminar: { speed: number; low: number } }

export class Pancho {
  readonly root = new THREE.Group(); readonly pos = new THREE.Vector3(); yaw = 0; private fit = new THREE.Group(); private mixer: THREE.AnimationMixer; private acts = new Map<Clip, THREE.AnimationAction>(); private now: Clip | null = null;
  private path: THREE.Vector3[] = []; private gait: Gait = 'correr'; private onArrive: (() => void) | null = null; private speed: Record<Gait, number>; private low: Record<Gait, number>; private lift = 0;
  private headB: THREE.Bone | null = null; private neckB: THREE.Bone | null = null; private jawB: THREE.Bone | null = null; private mouth: (THREE.Bone | null)[] = []; private look = new THREE.Vector3(); private lookK = 0; private turn = 0; private nod = 0; private carried: THREE.Object3D | null = null; private chestB: THREE.Bone | null = null; private ears: (THREE.Bone | null)[] = []; private biteT = -1; private clock = 0; private twitch = [0, 0]; private twitchAt = [1.2, 2.1];
  private constructor(scene: THREE.Group, clips: THREE.AnimationClip[], info: Info, mats: Materials) {
    let skin: THREE.SkinnedMesh | null = null; scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) { skin = o as THREE.SkinnedMesh; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
    const sk = skin as unknown as THREE.SkinnedMesh, src = sk.material as THREE.MeshStandardMaterial, { texture, uv, float, vec3, mix, normalWorld } = tsl, U = uv(), A = texture(src.map!, U).rgb;
    /* fur: no shine, a little light through the edges */
    sk.material = mats.make({ color: A.mul(0.92), rough: float(0.86).add(texture(mats.noise.tile, U.mul(40)).r.sub(0.5).mul(0.1)), normalW: normalWorld, specTint: vec3(0.4, 0.38, 0.35), wrap: float(0.45) }); void mix;
    const bone = (p: string) => sk.skeleton.bones.find((b) => b.name.startsWith(p)) ?? null; this.headB = bone('head_jnt'); this.neckB = bone('neck_mid_jnt'); this.jawB = bone('jaw_jnt'); this.mouth = [bone('L_mouth_corner'), bone('R_mouth_corner'), bone('nose_jnt')]; this.chestB = bone('chest_jnt'); this.ears = [bone('L_ear_base'), bone('R_ear_base')];
    // own axes from the joints at rest: nose toward +z, feet on the ground, shoulder at a shiba's height
    scene.updateMatrixWorld(true); const w = (b: THREE.Bone | null) => b!.getWorldPosition(new THREE.Vector3()), head = w(this.headB), hip = w(bone('pelvis_jnt'));
    const s = SHOULDER / info.shoulder, f = head.sub(hip); f.y = 0; this.fit.rotation.y = -Math.atan2(f.x, f.z); this.fit.scale.setScalar(s); this.fit.add(scene); this.root.add(this.fit);
    this.speed = { correr: info.correr.speed * s, caminar: info.caminar.speed * s }; this.low = { correr: info.correr.low * s, caminar: info.caminar.low * s };
    this.mixer = new THREE.AnimationMixer(scene);
    for (const [k, n] of Object.entries(NAMES) as [Clip, string][]) { const c = clips.find((q) => q.name.includes(n)); if (c) { const a = this.mixer.clipAction(c); if (k === 'trepar' || k === 'sacudir') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } this.acts.set(k, a); } }
    this.holdAt = ((info.trepar?.down ?? 40) - 2) / (info.fps || 24); this.mixer.addEventListener('finished', (e: { action: THREE.AnimationAction }) => { if (e.action === this.acts.get('trepar') || e.action === this.acts.get('sacudir')) { if (!this.path.length) this.play('parado', 0.3); } });
    this.root.visible = false;
  }
  static async create(mats: Materials, base = import.meta.env.BASE_URL): Promise<Pancho> {
    const [g, info] = await Promise.all([new GLTFLoader().loadAsync(light.on ? asset('models/perro/pancho.glb') : `${base}models/perro/pancho.glb`), fetch(light.on ? asset('models/perro/pancho.json') : `${base}models/perro/pancho.json`).then((r) => r.json() as Promise<Info>)]);
    return new Pancho(g.scene, g.animations, info, mats);
  }
  private play(c: Clip, fade = 0.25): void {
    if (this.now === c) return; const a = this.acts.get(c); if (!a) return; const o = this.now ? this.acts.get(this.now) : null; a.reset(); a.timeScale = 1; a.enabled = true; a.setEffectiveWeight(1); a.play(); if (o) a.crossFadeFrom(o, fade, false); this.now = c;
  }
  /** Sits here facing `yaw` (radians about y, 0 faces +z). */
  sit(p: THREE.Vector3, yaw: number): void { this.pos.copy(p); this.yaw = yaw; this.path = []; this.onArrive = null; this.root.visible = true; this.play('sentado', 0.5); }
  stand(): void { this.path = []; this.play('parado', 0.35); }
  /** Goes through the points (y ignored) at a run or a walk; `then` runs on arrival. */
  go(points: THREE.Vector3[], gait: Gait, then: (() => void) | null = null): void { this.path = points.map((p) => p.clone()); this.gait = gait; this.onArrive = then; this.play(gait, 0.2); }
  /** Up on his hind legs with his front paws on the counter's edge, then down again by himself. */
  jump(): void { this.path = []; this.hold = true; this.play('trepar', 0.15); }
  /** Down from the counter (then stands). */
  down(): void { this.hold = false; const a = this.acts.get('trepar'); if (a && this.now === 'trepar') { a.paused = false; a.timeScale = 0.55; } }   // slowly enough to read: about half a second down
  get up(): boolean { return this.now === 'trepar'; }
  private hold = false; private holdAt = 1.6;
  /** A lunge at the board and a snap of the jaws. */
  bite(): void { this.biteT = 0; }
  shake(): void { this.path = []; this.play('sacudir', 0.25); }
  /** Turns his head toward a point of the world (null: looks where he faces). */
  watch(p: THREE.Vector3 | null): void { if (p) { this.look.copy(p); this.lookK = 1; } else this.lookK = 0; }
  /** Something held in his mouth (null drops it). */
  carry(o: THREE.Object3D | null): void { if (this.carried && this.carried !== o) this.carried.removeFromParent(); this.carried = o; if (o && this.jawB) { this.root.updateMatrixWorld(true); this.jawB.add(o); const ws = this.jawB.getWorldScale(_a).clone(); const [lc, rc, nz] = this.mouth; const at = lc && rc && nz ? lc.getWorldPosition(_b).add(rc.getWorldPosition(_c)).multiplyScalar(0.5).lerp(nz.getWorldPosition(_c), 0.35) : this.jawB.getWorldPosition(_b).add(_c.set(Math.sin(this.yaw) * 0.15, -0.015, Math.cos(this.yaw) * 0.15)); o.position.copy(this.jawB.worldToLocal(at));   /* between the corners of the mouth, a little toward the nose */ const keep = o.scale.clone(); o.scale.set(keep.x / ws.x, keep.y / ws.y, keep.z / ws.z); o.quaternion.copy(this.jawB.getWorldQuaternion(_q1).invert().multiply(_q2.setFromAxisAngle(_y, this.yaw))); } }   // held across the mouth, at its own size
  get jaw(): THREE.Bone | null { return this.jawB; }
  get moving(): boolean { return this.path.length > 0; }
  /** Where his head is, for taps and the camera. */
  head(o: THREE.Vector3): THREE.Vector3 { if (this.headB) { this.root.updateMatrixWorld(true); return this.headB.getWorldPosition(o); } return o.copy(this.pos).setY(0.5); }
  hide(): void { this.root.visible = false; this.path = []; }
  update(dt: number): void {
    if (!this.root.visible) return;
    if (this.path.length) {
      const tgt = this.path[0]!, dx = tgt.x - this.pos.x, dz = tgt.z - this.pos.z, d = Math.hypot(dx, dz); let dy = Math.atan2(dx, dz) - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.yaw += dy * Math.min(1, dt * 5);
      const v = this.speed[this.gait], step = Math.min(d, v * dt * Math.max(0.3, Math.cos(dy))); this.pos.x += Math.sin(this.yaw) * step; this.pos.z += Math.cos(this.yaw) * step;
      // the animation plays faster when he slows into a turn less, so the paws keep pace with the ground
      this.acts.get(this.gait)!.timeScale = Math.max(0.3, Math.cos(dy));
      if (d < 0.05) { this.path.shift(); if (!this.path.length) { const f = this.onArrive; this.onArrive = null; this.play('parado', 0.3); f?.(); } }
    }
    const gaitLow = this.now === 'correr' || this.now === 'caminar' ? this.low[this.now] : 0; this.lift += (gaitLow - this.lift) * Math.min(1, dt * 8);
    this.root.position.set(this.pos.x, -this.lift, this.pos.z); this.root.rotation.y = this.yaw; this.mixer.update(dt);
    if (this.now === 'trepar' && this.hold) { const a = this.acts.get('trepar')!; if (a.time >= this.holdAt) { a.time = this.holdAt; a.paused = true; } }
    // a glance: the head and neck turn toward what he watches, on top of the clip
    this.clock += dt; const up = this.now === 'trepar'; const k = this.lookK && !this.path.length ? (up ? 0.7 : 1) : 0; let ty = 0, tp = 0;
    if (k && this.headB) { this.root.updateMatrixWorld(true); const h = this.headB.getWorldPosition(_a), dx = this.look.x - h.x, dz = this.look.z - h.z; let a = Math.atan2(dx, dz) - this.yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); ty = THREE.MathUtils.clamp(a, -1.1, 1.1); tp = THREE.MathUtils.clamp(Math.atan2(this.look.y - h.y, Math.hypot(dx, dz)), -0.4, 0.7); }
    ty *= k; tp *= k; let dip = 0, open = 0; if (this.biteT >= 0) { this.biteT += dt; const p = this.biteT / 0.55; if (p >= 1) this.biteT = -1; else { dip = Math.sin(Math.PI * p) * 0.45; open = Math.sin(Math.PI * Math.min(1, p * 1.7)); } }
    this.turn += (ty - this.turn) * Math.min(1, dt * 4); this.nod += (tp - dip - this.nod) * Math.min(1, dt * (dip ? 14 : 4));
    // alive while he waits: breathing in the chest, the ears turning now and then, the jaw for a bite
    const lean = (b: THREE.Bone | null, pitch: number, yaw = 0) => { if (!b || (Math.abs(pitch) < 1e-4 && Math.abs(yaw) < 1e-4)) return; b.updateWorldMatrix(true, false); const pw = b.parent!.getWorldQuaternion(_q1), bw = b.getWorldQuaternion(_q2); _q3.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ')); _q4.setFromAxisAngle(_y, this.yaw); const r = _q4.clone().multiply(_q3).multiply(_q4.invert()); b.quaternion.copy(pw.invert().multiply(r.multiply(bw))); };
    if (!this.path.length) lean(this.chestB, Math.sin(this.clock * (up ? 3.4 : 2.2)) * (up ? 0.035 : 0.015));
    for (let i = 0; i < 2; i++) { this.twitchAt[i]! -= dt; if (this.twitchAt[i]! <= 0) { this.twitch[i] = this.twitch[i] ? 0 : (i ? -1 : 1) * (0.25 + 0.2 * Math.sin(this.clock * 7.1 + i)); this.twitchAt[i] = this.twitch[i] ? 0.35 : 1.5 + 2.5 * Math.abs(Math.sin(this.clock * 3.3 + i * 2)); } lean(this.ears[i] ?? null, 0, this.twitch[i]!); }
    lean(this.jawB, open * 0.42);
    for (const [b, f] of [[this.neckB, 0.45], [this.headB, 0.55]] as [THREE.Bone | null, number][]) {
      if (!b || (Math.abs(this.turn) < 1e-3 && Math.abs(this.nod) < 1e-3)) continue; b.updateWorldMatrix(true, false); const pw = b.parent!.getWorldQuaternion(_q1), bw = b.getWorldQuaternion(_q2);
      _q3.setFromEuler(_e.set(-this.nod * f, this.turn * f, 0, 'YXZ')); _q4.setFromAxisAngle(_y, this.yaw); const r = _q4.clone().multiply(_q3).multiply(_q4.invert()); b.quaternion.copy(pw.invert().multiply(r.multiply(bw)));
    }
  }
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion(), _e = new THREE.Euler(), _y = new THREE.Vector3(0, 1, 0);
