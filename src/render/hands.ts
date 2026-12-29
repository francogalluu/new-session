import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { fbm3 } from '../shared/rng';
import { circle, sweep } from './geo';
import type { Materials } from './materials';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { asset, light } from './ligero';

/**
 * The cook's right arm. The hand is LibHand by Marin Saric (CC BY 3.0, docs/ASSETS.md): a scanned man's right hand and a stretch of
 * forearm in one skinned mesh, with its photographic skin (nails, veins, arm hair). tools/blender/mano3.py adds real hair strands,
 * thin ribbons bound to the same bones, and scales it to metres. Each finger curls joint by joint toward the palm.
 * Hand frame, metres: wrist at the origin, fingers toward -z, back of the hand +y, thumb on the -x side.
 * The forearm goes into a rolled-up flannel sleeve a hand's width above the wrist, and it follows the hand: a wrist bends little.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const tsl = TSL as N;

export type PoseName = 'pinza' | 'puño' | 'palo' | 'pizca' | 'palma';
/** Fingers in the order every pose lists them, by the model's names: index, middle, ring, little, thumb. */
const FINGERS = ['finger4', 'finger3', 'finger2', 'finger1', 'finger5'] as const;
/** How far each joint folds in a full fist, radians (knuckle, middle joint, last joint); the thumb folds less and crosses the palm. */
const THX = typeof location !== 'undefined' && /thx=([-\d.]+)/.test(location.search) ? +RegExp.$1 : 4;
const WRIST = typeof location !== 'undefined' && /wrist=([-\d.]+)/.test(location.search) ? +RegExp.$1 : 0.35;
const FIST = [1.30, 1.55, 0.95], THUMB = [0.40, 0.55, 0.60];
/** Per finger: how much of the fist each of its three joints makes. */
type Shape = [number, number, number];
const POSES: Record<PoseName, Shape[]> = {
  // round the tongs' arm: the fingers wrap less toward the index, the thumb lies along the other arm
  pinza: [[0.62, 0.85, 0.75], [0.68, 0.88, 0.78], [0.74, 0.90, 0.80], [0.80, 0.92, 0.82], [1.0, 1.0, 0.9]],
  'puño': [[0.85, 0.95, 0.80], [0.90, 0.98, 0.82], [0.93, 1.0, 0.85], [0.95, 1.0, 0.88], [0.85, 0.70, 0.60]],
  'palo': [[1.0, 1.12, 0.95], [1.02, 1.15, 0.98], [1.05, 1.15, 1.0], [1.06, 1.15, 1.0], [0.95, 0.85, 0.75]],   // a thin stick: the fingers close right round it
  // a pinch of salt: index and thumb meet, the other three folded loosely
  pizca: [[0.55, 0.65, 0.45], [0.50, 0.60, 0.45], [0.58, 0.66, 0.50], [0.64, 0.70, 0.52], [0.90, 0.50, 0.40]],
  palma: [[0.08, 0.10, 0.06], [0.10, 0.12, 0.08], [0.12, 0.15, 0.10], [0.15, 0.18, 0.12], [0.05, 0.05, 0.05]],
};

/** How far the wrist may bend away from the forearm, radians: real wrists carry tools nearly straight. */
const BEND = 0.0;
/** Where a hand goes: a parent (tool or scene) and the wrist's place in it. */
export interface Grip { pose: PoseName; at: THREE.Vector3; rot: THREE.Euler; /** A handle: placed once the hand is loaded, round the hollow its own fingers make. */ fit?: Fit; }
interface Fit { axis: V3; side: V3; point: V3; hSide: V3; diag?: V3; done?: boolean; }
type V3 = [number, number, number];
/**
 * A grip on a stick-like handle, the way photographs of cooks show it: the handle crosses the palm on a diagonal, from the heel
 * of the hand to the web between thumb and index, the fingers wrapped round it. `axis` is the handle's direction in the tool's
 * axes pointing back toward its butt, `side` a second direction of the tool, `point` where on the handle the hand closes;
 * `hSide` is where `side` points in the hand's axes.
 */
export function fit(pose: PoseName, axis: V3, side: V3, point: V3, hSide: V3, diag?: V3): Grip { return { pose, at: new THREE.Vector3(), rot: new THREE.Euler(), fit: { axis, side, point, hSide, diag } }; }
/** Turns a handle spec into the wrist's place: the handle's `axis` along the hand's diagonal, through `hollow` (hand axes). */
function place(g: Grip, hollow: THREE.Vector3): void {
  const f = g.fit!, frame = (a: V3 | THREE.Vector3, s: V3) => { const z = (Array.isArray(a) ? new THREE.Vector3(...a) : a.clone()).normalize(), x = new THREE.Vector3(...s).addScaledVector(z, -new THREE.Vector3(...s).dot(z)).normalize(); return new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z); };
  const q = new THREE.Quaternion().setFromRotationMatrix(frame(f.axis, f.side).multiply(frame(new THREE.Vector3(...(f.diag ?? DIAG)), f.hSide).transpose()));   // hand axes -> tool axes
  g.at.copy(new THREE.Vector3(...f.point).sub(hollow.clone().applyQuaternion(q))); g.rot.setFromQuaternion(q); f.done = true;
}
/** Heel of the hand (little-finger side, by the wrist) toward the web of the thumb, reversed: the handle's way back to its butt. */
const DIAG: V3 = [0.62, 0, 0.78];
/** Wrist frames, measured in each tool's own axes. */
export const GRIPS: Record<'pinza' | 'cuchillo' | 'abanico' | 'pala' | 'sal' | 'palma', Grip> = {
  pinza: fit('pinza', [0, 0, 1], [1, 0, 0], [0, 0, 0.36], [1, 0, 0], [0.25, 0, 0.97]),   // a hand's width below the spring loop; one arm under the thumb, the other in the fingers
  cuchillo: fit('puño', [-1, 0, 0], [0, 1, 0], [-0.062, 0, 0], [0, 1, 0]),   // handle behind the bolster, spine up, edge toward the fingertips
  abanico: fit('palo', [0, -1, 0], [0, 0, -1], [0, -0.17, 0], [0, 1, 0]),   // the stick upright in the fist, the woven face parallel to the palm
  pala: fit('puño', [1, 0, 0], [0, 1, 0], [0.93, 0, 0], [0, 1, 0]),   // the wooden grip at the rod's end
  sal: { pose: 'pizca', at: new THREE.Vector3(0.030, 0.085, 0.078), rot: new THREE.Euler(-0.10, 0.55, 0, 'YXZ') },
  palma: { pose: 'palma', at: new THREE.Vector3(0.02, 0.0, 0.080), rot: new THREE.Euler(0.26, 0.42, 0, 'YXZ') },
};

/**
 * How far to roll a tool about its own long axis (its z, through its origin) so that the forearm holding it points at the
 * cook's shoulder. A hand can hold a stick at any turn round it, so the turn is the one the arm asks for: the hand then shows
 * its back and knuckles to the eye, as a real one does. `yaw` and `pitch` are the tool's own (YXZ order), `shoulder` a world
 * direction from the tool toward the shoulder. Needs the grip placed (after load); returns 0 before that.
 */
export function rollFor(g: Grip, yaw: number, pitch: number, shoulder: THREE.Vector3, axis: V3 = [0, 0, 1]): number {
  if (g.fit && !g.fit.done) return 0; const w = _z.set(...axis).applyQuaternion(_q.setFromEuler(g.rot)), s = _u.copy(shoulder).applyQuaternion(_t.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ')).invert());
  return Math.atan2(w.x * s.y - w.y * s.x, w.x * s.x + w.y * s.y);
}
/** The roll that turns the back of the hand toward the eye and a little up, as a cook's hand looks over a grill. */
let TIP = typeof location !== 'undefined' && /tip=([-\d.]+)/.test(location.search) ? +RegExp.$1 : 0.8;
const TURN = typeof location !== 'undefined' && /turn=([-\d.]+)/.test(location.search) ? +RegExp.$1 : -0.6;
export function backRoll(g: Grip, yaw: number, pitch: number, cam: THREE.Camera, from: THREE.Vector3): number {
  // tipped a little toward the tool's tip, so the knuckles and the first joints of the fingers face the eye and not only the flat back
  const fwd = _z.set(0, 0, -1).applyQuaternion(_t.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ'))).multiplyScalar(TIP);
  return rollFor(g, yaw, pitch, _b.copy(cam.position).sub(from).normalize().add(_c.set(0.3, 0.6, 0)).add(fwd).normalize(), [0, 1, 0]) + TURN;
}
/** Where the cook's shoulder is, as a direction from `from`: low and to the right of the eye. */
export function shoulderDir(cam: THREE.Camera, from: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  return out.set(0.40, -0.52, 0.02).applyQuaternion(_q.setFromEuler(_e.set(0, new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ').y, 0))).add(cam.position).sub(from).normalize();
}
/** The cook's right arm: the animated hand and a long flannel sleeve over the forearm. */
export class Hands {
  readonly root = new THREE.Group(); private hand = new THREE.Group(); private mirror = new THREE.Group(); private arm = new THREE.Group(); private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private p = new THREE.Vector3(); private mats: Materials;
  private bones: THREE.Bone[][] = []; private hollows = new Map<PoseName, THREE.Vector3>(); private rest: THREE.Quaternion[][] = []; private axes: THREE.Vector3[][] = []; private now: number[][] = []; private pose: PoseName | null = null; private last = 0;
  /** Where the wrist is, in the world. */
  readonly wrist = new THREE.Vector3();
  /** The forearm's axis and the middle of it at the wrist, in hand axes (found from the scan). */
  private fore = new THREE.Vector3(0, 0, 1); private foreAt = new THREE.Vector3();
  /** The hand and its hair. Until they arrive the arm shows without a hand. */
  async load(base: string): Promise<void> {
    const { texture, vec3, float, mix, uv } = tsl, g = await new GLTFLoader().loadAsync(light.on ? asset('models/mano3/mano.glb') : `${base}models/mano3/mano.glb`);
    const skins: THREE.SkinnedMesh[] = []; g.scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skins.push(o as THREE.SkinnedMesh); });
    const sk = skins.find((m) => (m.material as THREE.Material).name === 'piel'), hair = skins.find((m) => m !== sk); if (!sk) throw new Error('mano.glb: falta la mano');
    const src = sk.material as THREE.MeshStandardMaterial, U = uv(), A = texture(src.map!, U).rgb, lum = A.dot(vec3(0.3, 0.55, 0.15));
    /* the scan's own skin, a touch less pink, so the fire warms it without turning it orange */
    const col = mix(A, vec3(lum), 0.30).mul(vec3(0.96, 0.92, 0.92)).mul(lum.mul(0.9).add(0.55));   // less orange, the veins and red knuckles kept
    sk.material = this.mats.make({ color: col, rough: float(0.45).add(texture(this.mats.noise.tile, U.mul(11)).r.sub(0.5).mul(0.12)), specTint: vec3(0.70, 0.68, 0.66), wrap: float(0.40) });
    sk.castShadow = sk.receiveShadow = true; sk.frustumCulled = false;
    if (hair) { hair.material = this.mats.make({ color: vec3(0.27, 0.18, 0.125), rough: float(0.5), side: THREE.DoubleSide }); hair.castShadow = false; hair.receiveShadow = true; hair.frustumCulled = false; if (typeof location !== 'undefined' && location.search.includes('sinpelo')) hair.visible = false; }
    const bone = (n: string) => sk.skeleton.bones.find((b) => b.name === n)!;
    this.bones = FINGERS.map((f) => [1, 2, 3].map((j) => bone(`${f}joint${j}`)));
    // the wrist frame, found from the joints at rest: wrist at the origin, fingers toward -z, back of the right hand +y, thumb -x
    g.scene.updateMatrixWorld(true); const at = (n: string) => bone(n).getWorldPosition(new THREE.Vector3());
    const W = at('metacarpals'), K = at('finger3joint1'), u = K.clone().sub(W).normalize(), s = 0.095 / K.distanceTo(W), side = at('finger4joint1').sub(at('finger1joint1')).normalize(), back = u.clone().cross(side).normalize(), z = u.clone().negate(), y = back.sub(z.clone().multiplyScalar(back.dot(z))).normalize(), x = y.clone().cross(z);
    // each joint's fold axis, in its own axes: the one that turns the bone toward the palm
    const palm = y.clone().negate(); this.rest = this.bones.map((f) => f.map((b) => b.quaternion.clone()));
    this.axes = this.bones.map((f, fi) => f.map((b, j) => { const d = (j < 2 ? f[j + 1]!.getWorldPosition(new THREE.Vector3()) : b.localToWorld(new THREE.Vector3(0, 1, 0))).sub(b.getWorldPosition(new THREE.Vector3())).normalize(); const n = fi === 4 ? palm.clone().add(x.clone().multiplyScalar(THX)).normalize() : palm; const w = d.clone().cross(n).normalize(); return w.applyQuaternion(b.getWorldQuaternion(new THREE.Quaternion()).invert()); }));
    this.now = this.bones.map(() => [0, 0, 0]);
    // the scan's wrist is cocked back; a cook's wrist on the tongs is nearly straight, so the hand bends down on it a little
    { const mc = bone('metacarpals'), ax = x.clone().applyQuaternion(mc.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize(); mc.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(ax, WRIST)); mc.updateMatrixWorld(true); }
    const fit = new THREE.Group(); fit.matrixAutoUpdate = false; fit.matrix.makeBasis(x, y, z).transpose().premultiply(_m.makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-W.x, -W.y, -W.z)); fit.add(g.scene);
    // the forearm's own axis, from the scan: the middle of a slice by the wrist and of one near the cut. The sleeve follows it,
    // (tools/blender/mano3.py already drew the scan's short forearm out to mid forearm)
    { sk.updateMatrixWorld(true); const M = fit.matrix.clone().multiply(sk.matrixWorld), P = sk.geometry.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(); let na = 0, nb = 0;
      for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(M); if (v.z > 0 && v.z < 0.012) { a.add(v); na++; } else if (v.z > 0.06 && v.z < 0.08) { b.add(v); nb++; } }
      if (na && nb) { this.foreAt.copy(a.divideScalar(na)); this.fore.copy(b.divideScalar(nb)).sub(this.foreAt).normalize(); } }
    this.mirror.add(fit); this.hand.add(this.mirror); this.root.add(this.hand);
    // the hollow of each closed grip, in hand axes: the middle of the ring the four fingers make, from knuckles to last joints
    this.hand.position.set(0, 0, 0); this.hand.quaternion.identity(); this.hand.updateMatrixWorld(true); const inv = this.hand.matrixWorld.clone().invert();
    for (const p of Object.keys(POSES) as PoseName[]) { this.pose = null; this.shape(p); this.hand.updateMatrixWorld(true); const c = new THREE.Vector3(); let n = 0; for (let f = 0; f < 4; f++) for (const i of [0, 2]) { c.add(this.bones[f]![i]!.getWorldPosition(_p).applyMatrix4(inv)); n++; } this.hollows.set(p, c.divideScalar(n)); }
    this.pose = null;
  }
  constructor(mats: Materials) {
    const { texture, vec2, vec3, float, mix, smoothstep, positionGeometry, normalWorld, sin } = tsl, t = mats.noise.tile; this.mats = mats;
    const put = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.castShadow = false; o.receiveShadow = true; o.frustumCulled = false; this.arm.add(o); }, v = (z: number, y = 0) => new THREE.Vector3(0, y, z), X = new THREE.Vector3(1, 0, 0);
    // a long sleeve with a buttoned cuff: checked flannel, a little loose at the wrist, fuller toward the elbow
    const sleeve = (z0: number, L: number, a: number, b: number, grow: number, seed: number, open: boolean) => { const g = sweep(circle(1, 56), Array.from({ length: 19 }, (_, i) => v(z0 + (i / 18) * L, 0.0015)), X, (u) => { const e = open ? Math.pow(Math.min(1, u * 9), 0.5) : 1; return [(a + grow * u) * (0.93 + 0.07 * e), (b + grow * 0.9 * u) * (0.93 + 0.07 * e)]; }), P = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), l = Math.hypot(x, y) || 1, d = (fbm3(x * 22, y * 22, z * 30, 3, seed) - 0.5) * 0.010 * Math.min(1, (z - z0) / 0.06) + (fbm3(x * 70, y * 70, z * 90, 2, seed + 1) - 0.5) * 0.003; P.setXYZ(i, x + (x / l) * d, y + (y / l) * d, z); } g.computeVertexNormals(); return g; };
    const p = positionGeometry, ang = tsl.atan(p.y, p.x).mul(0.041), chk = (x: N, w: number) => smoothstep(w, w + 0.03, tsl.abs(tsl.fract(x).sub(0.5))), a1 = chk(ang.mul(24), 0.22), a2 = chk(p.z.mul(24), 0.22), th = smoothstep(0.455, 0.475, tsl.abs(tsl.fract(ang.mul(24).add(0.25)).sub(0.5))).max(smoothstep(0.455, 0.475, tsl.abs(tsl.fract(p.z.mul(24).add(0.25)).sub(0.5)))), weave = sin(ang.mul(5200)).mul(sin(p.z.mul(5200))), fz = texture(t, vec2(ang, p.z).mul(30)).r;
    const cloth = mats.make({ color: mix(mix(vec3(0.030, 0.045, 0.085), vec3(0.20, 0.028, 0.026), a1.mul(0.5).add(a2.mul(0.5))), vec3(0.42, 0.38, 0.32), th.mul(0.55)).mul(weave.mul(0.10).add(1)).mul(mix(float(0.75), 1.2, fz)), rough: float(0.94), side: THREE.DoubleSide, normalW: normalWorld });
    put(sleeve(0.090, 0.042, 0.0450, 0.0395, 0.0015, 21, true), cloth); put(sleeve(0.120, 0.55, 0.0455, 0.0405, 0.030, 33, false), cloth);   // long enough to leave the screen before it ends   // the rolled cuff, then the sleeve
    this.root.add(this.arm); this.root.visible = false;
    if (typeof location !== 'undefined' && location.search.includes('marca')) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.006), new THREE.MeshBasicNodeMaterial({ color: 0x00ff00 })); b.position.set(0, 0, 0); (this as unknown as { marca: THREE.Object3D }).marca = b; this.hand.add(b); const c = new THREE.Mesh(new THREE.SphereGeometry(0.005), new THREE.MeshBasicNodeMaterial({ color: 0x0000ff })); c.position.set(0, 0.03, 0); this.hand.add(c); const d = new THREE.Mesh(new THREE.SphereGeometry(0.005), new THREE.MeshBasicNodeMaterial({ color: 0xff0000 })); d.position.set(-0.04, 0, -0.03); this.hand.add(d); }
  }
  /** Bends the fingers toward `pose`, quickly but not in one frame: the hand closes on a tool, it does not snap. */
  private shape(pose: PoseName): void {
    const t = performance.now() / 1000, dt = Math.min(0.1, Math.max(0, t - this.last)); this.last = t; const k = this.pose === null ? 1 : 1 - Math.exp(-dt * 14); this.pose = pose;
    POSES[pose].forEach((sh, f) => { const full = f === 4 ? THUMB : FIST; this.bones[f]!.forEach((bone, i) => { const c = this.now[f]!; c[i]! += (sh[i]! * full[i]! - c[i]!) * k; bone.quaternion.copy(this.rest[f]![i]!).multiply(_t.setFromAxisAngle(this.axes[f]![i]!, c[i]!)); }); });
  }
  /** Places the wrist at `grip` in `parent`'s axes; the forearm leans toward the shoulder of whoever is looking, as far as a wrist allows. */
  hold(parent: THREE.Object3D | null, g: Grip, cam: THREE.Camera, at?: THREE.Vector3): void {
    this.root.visible = true; if (this.bones.length) this.shape(g.pose); const h = this.hand; if (g.fit && !g.fit.done) { const o = this.hollows.get(g.pose); if (o) place(g, o); else return; } const mk = (this as unknown as { marca?: THREE.Object3D }).marca; if (mk) mk.position.copy(this.hollows.get(g.pose) ?? _p.set(0, 0, 0));
    this.m.compose(_p.copy(g.at), _q.setFromEuler(g.rot), _one); if (at) this.m.setPosition(_p.add(at)); if (parent) { parent.updateWorldMatrix(true, false); this.m.premultiply(parent.matrixWorld); }
    this.m.decompose(h.position, h.quaternion, this.s); h.scale.set(1, 1, 1); this.wrist.copy(h.position);
    this.p.set(0.40, -0.52, 0.02).applyQuaternion(_q.setFromEuler(_e.set(0, new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ').y, 0))).add(cam.position).sub(h.position).normalize();
    const hz = _z.copy(this.fore).applyQuaternion(h.quaternion), a = Math.acos(Math.max(-1, Math.min(1, hz.dot(this.p)))); if (a > BEND) this.p.lerp(hz, 1 - BEND / a).normalize();
    const up = _u.set(0, 1, 0).applyQuaternion(h.quaternion), x = _x.crossVectors(up, this.p).normalize(); up.crossVectors(this.p, x); this.q.setFromRotationMatrix(_m.makeBasis(x, up, this.p)); this.arm.position.copy(this.foreAt).applyQuaternion(h.quaternion).add(h.position); this.arm.quaternion.copy(this.q);
  }
  hide(): void { this.root.visible = false; }
}
const _b = new THREE.Vector3(), _c = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1), _z = new THREE.Vector3(), _u = new THREE.Vector3(), _x = new THREE.Vector3(), _m = new THREE.Matrix4(), _e = new THREE.Euler(), _t = new THREE.Quaternion();
