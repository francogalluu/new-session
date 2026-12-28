import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { fbm3 } from '../shared/rng';
import { circle, sweep } from './geo';
import type { Materials } from './materials';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * The cook's right arm. The hand is hugocolauto's animated hand (CC BY 4.0, docs/ASSETS.md; trimmed by tools/mano2.mjs):
 * a left hand with 23 joints, mirrored here into a right one. Its fingers are never bent by hand: every grip is a blend of poses
 * taken from the model's own clip (open hand, fist, OK sign), so each joint folds the way its animator folded it.
 * Hand frame, metres: wrist at the origin, fingers toward -z, back of the hand +y, thumb on the -x side.
 * The forearm is hidden in a flannel sleeve that starts just above the wrist, and it follows the hand: a wrist bends little.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const tsl = TSL as N;

export type PoseName = 'pinza' | 'puño' | 'pizca' | 'palma';
/** Moments of the model's clip, seconds: the shapes every grip is blended from. */
const KEYS = { abierta: 0, puño: 9, ok: 5 } as const;
type Key = keyof typeof KEYS;
const FINGERS = ['INDEX', 'MIDDLE_F', 'RING', 'PINK', 'THUMB'] as const;
/** Per finger (index, middle, ring, little, thumb): blend from one shape of the clip to another. */
type Shape = [Key, Key, number];
const POSES: Record<PoseName, Shape[]> = {
  // round the tongs' arm: the fingers wrap less toward the index, the thumb lies along the other arm
  pinza: [['abierta', 'puño', 0.52], ['abierta', 'puño', 0.62], ['abierta', 'puño', 0.70], ['abierta', 'puño', 0.76], ['abierta', 'puño', 0.42]],
  'puño': [['abierta', 'puño', 0.86], ['abierta', 'puño', 0.92], ['abierta', 'puño', 0.95], ['abierta', 'puño', 0.97], ['abierta', 'puño', 0.85]],
  // a pinch of salt: index and thumb meet as in the OK sign, the other three folded loosely
  pizca: [['abierta', 'ok', 1], ['abierta', 'puño', 0.50], ['abierta', 'puño', 0.58], ['abierta', 'puño', 0.64], ['abierta', 'ok', 1]],
  palma: [['abierta', 'puño', 0.10], ['abierta', 'puño', 0.12], ['abierta', 'puño', 0.15], ['abierta', 'puño', 0.18], ['abierta', 'puño', 0.06]],
};

/** A man's hand is about the size the model was scaled to (19 cm wrist to fingertip). */
const HAND = 1.0;
/** How far the wrist may bend away from the forearm, radians: real wrists carry tools nearly straight. */
const BEND = 0.26;
/** Where a hand goes: a parent (tool or scene) and the wrist's place in it. */
export interface Grip { pose: PoseName; at: THREE.Vector3; rot: THREE.Euler; /** A handle: placed once the hand is loaded, round the hollow its own fingers make. */ fit?: Fit; }
interface Fit { axis: V3; side: V3; point: V3; hSide: V3; done?: boolean; }
type V3 = [number, number, number];
/**
 * A grip on a stick-like handle, the way photographs of cooks show it: the handle crosses the palm on a diagonal, from the heel
 * of the hand to the web between thumb and index, the fingers wrapped round it. `axis` is the handle's direction in the tool's
 * axes pointing back toward its butt, `side` a second direction of the tool, `point` where on the handle the hand closes;
 * `hSide` is where `side` points in the hand's axes.
 */
function fit(pose: PoseName, axis: V3, side: V3, point: V3, hSide: V3): Grip { return { pose, at: new THREE.Vector3(), rot: new THREE.Euler(), fit: { axis, side, point, hSide } }; }
/** Turns a handle spec into the wrist's place: the handle's `axis` along the hand's diagonal, through `hollow` (hand axes). */
function place(g: Grip, hollow: THREE.Vector3): void {
  const f = g.fit!, frame = (a: V3 | THREE.Vector3, s: V3) => { const z = (Array.isArray(a) ? new THREE.Vector3(...a) : a.clone()).normalize(), x = new THREE.Vector3(...s).addScaledVector(z, -new THREE.Vector3(...s).dot(z)).normalize(); return new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z); };
  const q = new THREE.Quaternion().setFromRotationMatrix(frame(f.axis, f.side).multiply(frame(new THREE.Vector3(...DIAG), f.hSide).transpose()));   // hand axes -> tool axes
  g.at.copy(new THREE.Vector3(...f.point).sub(hollow.clone().applyQuaternion(q))); g.rot.setFromQuaternion(q); f.done = true;
}
/** Heel of the hand (little-finger side, by the wrist) toward the web of the thumb, reversed: the handle's way back to its butt. */
const DIAG: V3 = [0.62, 0, 0.78];
/** Wrist frames, measured in each tool's own axes. */
export const GRIPS: Record<'pinza' | 'cuchillo' | 'abanico' | 'pala' | 'sal' | 'palma', Grip> = {
  pinza: fit('pinza', [0, 0, 1], [1, 0, 0], [0, 0, 0.362], [0, -1, 0]),   // near the spring loop; one arm under the thumb, the other in the fingers
  cuchillo: fit('puño', [-1, 0, 0], [0, 1, 0], [-0.062, 0, 0], [0, 1, 0]),   // handle behind the bolster, spine up, edge toward the fingertips
  abanico: fit('puño', [0, -1, 0], [0, 0, 1], [0, -0.19, 0], [0, 1, 0]),   // the stick upright in the fist, the woven face parallel to the palm
  pala: fit('puño', [1, 0, 0], [0, 1, 0], [0.93, 0, 0], [0, 1, 0]),   // the wooden grip at the rod's end
  sal: { pose: 'pizca', at: new THREE.Vector3(0.030, 0.085, 0.078), rot: new THREE.Euler(-0.10, 0.55, 0, 'YXZ') },
  palma: { pose: 'palma', at: new THREE.Vector3(0.02, 0.0, 0.080), rot: new THREE.Euler(0.26, 0.42, 0, 'YXZ') },
};

/** The cook's right arm: the animated hand and a long flannel sleeve over the forearm. */
export class Hands {
  readonly root = new THREE.Group(); private hand = new THREE.Group(); private mirror = new THREE.Group(); private arm = new THREE.Group(); private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private p = new THREE.Vector3(); private mats: Materials;
  private bones: THREE.Bone[][] = []; private hollows = new Map<PoseName, THREE.Vector3>(); private keys = new Map<Key, THREE.Quaternion[][]>(); private now: THREE.Quaternion[][] = []; private pose: PoseName | null = null; private last = 0;
  /** Where the wrist is, in the world. */
  readonly wrist = new THREE.Vector3();
  /** The hand and its clip. Until they arrive the arm shows without a hand. */
  async load(base: string): Promise<void> {
    const { texture, vec2, vec3, float, mix, uv, normalWorld } = tsl, g = await new GLTFLoader().loadAsync(`${base}models/mano2/mano.glb`);
    let skin: THREE.SkinnedMesh | null = null; g.scene.traverse((o) => { if (!skin && (o as THREE.SkinnedMesh).isSkinnedMesh) skin = o as THREE.SkinnedMesh; });
    if (!skin) throw new Error('mano.glb: falta la mano'); const sk = skin as THREE.SkinnedMesh, src = sk.material as THREE.MeshStandardMaterial;
    const U = uv(), A = texture(src.map!, U).rgb, fr = this.mats.frame(U), lum = A.dot(vec3(0.3, 0.55, 0.15));
    const n = src.normalMap ? texture(src.normalMap, U).xy.mul(2).sub(1) : vec2(0, 0);
    /* the scan's light office skin, pulled a little toward a man who spends Sundays outside, keeping its own light and dark */
    const col = mix(A.mul(vec3(0.90, 0.82, 0.78)), vec3(0.40, 0.27, 0.205).mul(lum.mul(1.6)), 0.15).mul(0.92);
    sk.material = this.mats.make({ color: col, rough: float(0.55).add(texture(this.mats.noise.tile, U.mul(9)).r.sub(0.5).mul(0.14)), normalW: this.mats.perturb(normalWorld, fr.T, fr.B, n.mul(vec2(1, -1)), 0.8), specTint: vec3(0.72, 0.70, 0.68), wrap: float(0.32) });
    sk.castShadow = sk.receiveShadow = true; sk.frustumCulled = false;
    const byName = (p: string) => { const o: THREE.Bone[] = []; sk.skeleton.bones.forEach((b) => { if (b.name.startsWith(p + '_') && !(p === 'MIDDLE_F' ? false : b.name.startsWith('MIDDLE_F'))) o.push(b); }); return o; };
    this.bones = FINGERS.map(byName);
    // the clip's shapes, read once: only the fingers' own turns, never the wrist's travel
    const mix0 = new THREE.AnimationMixer(g.scene), act = mix0.clipAction(g.animations[0]!); act.play();
    for (const [k, t] of Object.entries(KEYS) as [Key, number][]) { mix0.setTime(t); this.keys.set(k, this.bones.map((f) => f.map((b) => b.quaternion.clone()))); }
    act.stop(); mix0.uncacheRoot(g.scene); this.now = this.keys.get('abierta')!.map((f) => f.map((q) => q.clone()));
    // the wrist frame, found from the joints at rest: a man's middle finger, 8.5 cm, and palm, 9.5 cm; wrist at the origin, fingers toward -z, back of the (left) hand +y, index +x
    g.scene.updateMatrixWorld(true); const at = (p: string) => sk.skeleton.bones.find((b) => b.name.startsWith(p))!.getWorldPosition(new THREE.Vector3());
    const K = at('MIDDLE_F_BASE'), u = K.clone().sub(at('HANDPALM')).normalize(), s = 0.076 / at('MIDDLE_F_UP_TOP').distanceTo(K), W = K.clone().addScaledVector(u, -0.095 / s), side = at('INDEX_BASE').sub(at('PINK_BASE')).normalize(), back = side.clone().cross(u).normalize(), z = u.clone().negate(), y = back.sub(z.clone().multiplyScalar(back.dot(z))).normalize(), x = y.clone().cross(z);
    const fit = new THREE.Group(); fit.matrixAutoUpdate = false; fit.matrix.makeBasis(x, y, z).transpose().premultiply(_m.makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-W.x, -W.y, -W.z)); fit.add(g.scene);
    // the forearm stub ends inside the cuff: past 2.5 cm above the wrist it is drawn in and shortened, so no cut edge can show
    { sk.updateMatrixWorld(true); const M = fit.matrix.clone().multiply(sk.matrixWorld), Mi = M.clone().invert(), P = sk.geometry.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(M); if (v.z <= 0.025) continue; const e = Math.min(1, (v.z - 0.025) / 0.03); v.x *= 1 - 0.18 * e; v.y *= 1 - 0.18 * e; v.z = 0.025 + (v.z - 0.025) * 0.35; v.applyMatrix4(Mi); P.setXYZ(i, v.x, v.y, v.z); } P.needsUpdate = true; }
    this.mirror.scale.set(-HAND, HAND, HAND); this.mirror.add(fit); this.hand.add(this.mirror); this.root.add(this.hand);
    // the hollow of each closed grip, in hand axes: the middle of the ring the four fingers make, from knuckles to last joints
    this.hand.position.set(0, 0, 0); this.hand.quaternion.identity(); this.hand.updateMatrixWorld(true); const inv = this.hand.matrixWorld.clone().invert();
    for (const p of Object.keys(POSES) as PoseName[]) { this.pose = null; this.shape(p); this.hand.updateMatrixWorld(true); const c = new THREE.Vector3(); let n = 0; for (let f = 0; f < 4; f++) for (const i of [0, 2]) { c.add(this.bones[f]![i]!.getWorldPosition(_p).applyMatrix4(inv)); n++; } this.hollows.set(p, c.divideScalar(n)); }
    this.pose = null;
  }
  constructor(mats: Materials) {
    const { texture, vec2, vec3, float, mix, smoothstep, positionGeometry, normalWorld, sin } = tsl, t = mats.noise.tile; this.mats = mats;
    const put = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; this.arm.add(o); }, v = (z: number, y = 0) => new THREE.Vector3(0, y, z), X = new THREE.Vector3(1, 0, 0);
    // a long sleeve with a buttoned cuff: checked flannel, a little loose at the wrist, fuller toward the elbow
    const sleeve = (z0: number, L: number, a: number, b: number, grow: number, seed: number, open: boolean) => { const g = sweep(circle(1, 56), Array.from({ length: 19 }, (_, i) => v(z0 + (i / 18) * L, -0.002)), X, (u) => { const e = open ? Math.pow(Math.min(1, u * 9), 0.5) : 1; return [(a + grow * u) * (0.93 + 0.07 * e), (b + grow * 0.9 * u) * (0.93 + 0.07 * e)]; }), P = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), l = Math.hypot(x, y) || 1, d = (fbm3(x * 22, y * 22, z * 30, 3, seed) - 0.5) * 0.010 * Math.min(1, (z - z0) / 0.06) + (fbm3(x * 70, y * 70, z * 90, 2, seed + 1) - 0.5) * 0.003; P.setXYZ(i, x + (x / l) * d, y + (y / l) * d, z); } g.computeVertexNormals(); return g; };
    const p = positionGeometry, ang = tsl.atan(p.y, p.x).mul(0.041), chk = (x: N, w: number) => smoothstep(w, w + 0.03, tsl.abs(tsl.fract(x).sub(0.5))), a1 = chk(ang.mul(24), 0.22), a2 = chk(p.z.mul(24), 0.22), th = smoothstep(0.455, 0.475, tsl.abs(tsl.fract(ang.mul(24).add(0.25)).sub(0.5))).max(smoothstep(0.455, 0.475, tsl.abs(tsl.fract(p.z.mul(24).add(0.25)).sub(0.5)))), weave = sin(ang.mul(5200)).mul(sin(p.z.mul(5200))), fz = texture(t, vec2(ang, p.z).mul(30)).r;
    const cloth = mats.make({ color: mix(mix(vec3(0.030, 0.045, 0.085), vec3(0.20, 0.028, 0.026), a1.mul(0.5).add(a2.mul(0.5))), vec3(0.42, 0.38, 0.32), th.mul(0.55)).mul(weave.mul(0.10).add(1)).mul(mix(float(0.75), 1.2, fz)), rough: float(0.94), side: THREE.DoubleSide, normalW: normalWorld });
    put(sleeve(0.020, 0.062, 0.0405, 0.0355, 0.002, 21, true), cloth); put(sleeve(0.080, 0.36, 0.0425, 0.0385, 0.022, 33, false), cloth);
    this.root.add(this.arm); this.root.visible = false;
    if (typeof location !== 'undefined' && location.search.includes('marca')) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.006), new THREE.MeshBasicNodeMaterial({ color: 0x00ff00 })); b.position.set(0, 0, 0); (this as unknown as { marca: THREE.Object3D }).marca = b; this.hand.add(b); const c = new THREE.Mesh(new THREE.SphereGeometry(0.005), new THREE.MeshBasicNodeMaterial({ color: 0x0000ff })); c.position.set(0, 0.03, 0); this.hand.add(c); const d = new THREE.Mesh(new THREE.SphereGeometry(0.005), new THREE.MeshBasicNodeMaterial({ color: 0xff0000 })); d.position.set(-0.04, 0, -0.03); this.hand.add(d); }
  }
  /** Bends the fingers toward `pose`, quickly but not in one frame: the hand closes on a tool, it does not snap. */
  private shape(pose: PoseName): void {
    const t = performance.now() / 1000, dt = Math.min(0.1, Math.max(0, t - this.last)); this.last = t; const k = this.pose === null ? 1 : 1 - Math.exp(-dt * 14); this.pose = pose;
    POSES[pose].forEach(([a, b, w], f) => { const A = this.keys.get(a)![f]!, B = this.keys.get(b)![f]!; this.bones[f]!.forEach((bone, i) => { const q = this.now[f]![i]!; _t.copy(A[i]!).slerp(B[i]!, w); q.slerp(_t, k); bone.quaternion.copy(q); }); });
  }
  /** Places the wrist at `grip` in `parent`'s axes; the forearm leans toward the shoulder of whoever is looking, as far as a wrist allows. */
  hold(parent: THREE.Object3D | null, g: Grip, cam: THREE.Camera, at?: THREE.Vector3): void {
    this.root.visible = true; if (this.bones.length) this.shape(g.pose); const h = this.hand; if (g.fit && !g.fit.done) { const o = this.hollows.get(g.pose); if (o) place(g, o); else return; } const mk = (this as unknown as { marca?: THREE.Object3D }).marca; if (mk) mk.position.copy(this.hollows.get(g.pose) ?? _p.set(0, 0, 0));
    this.m.compose(_p.copy(g.at), _q.setFromEuler(g.rot), _one); if (at) this.m.setPosition(_p.add(at)); if (parent) { parent.updateWorldMatrix(true, false); this.m.premultiply(parent.matrixWorld); }
    this.m.decompose(h.position, h.quaternion, this.s); h.scale.set(1, 1, 1); this.wrist.copy(h.position);
    this.p.set(0.40, -0.52, 0.02).applyQuaternion(_q.setFromEuler(_e.set(0, new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ').y, 0))).add(cam.position).sub(h.position).normalize();
    const hz = _z.set(0, 0, 1).applyQuaternion(h.quaternion), a = Math.acos(Math.max(-1, Math.min(1, hz.dot(this.p)))); if (a > BEND) this.p.lerp(hz, 1 - BEND / a).normalize();
    const up = _u.set(0, 1, 0).applyQuaternion(h.quaternion), x = _x.crossVectors(up, this.p).normalize(); up.crossVectors(this.p, x); this.q.setFromRotationMatrix(_m.makeBasis(x, up, this.p)); this.arm.position.copy(h.position); this.arm.quaternion.copy(this.q);
  }
  hide(): void { this.root.visible = false; }
}
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1), _z = new THREE.Vector3(), _u = new THREE.Vector3(), _x = new THREE.Vector3(), _m = new THREE.Matrix4(), _e = new THREE.Euler(), _t = new THREE.Quaternion();
