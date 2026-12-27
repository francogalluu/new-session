import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { POSES, type HandData, type PoseName } from './handmesh';
import { fbm3 } from '../shared/rng';
import { take } from './crew';
export { POSES } from './handmesh'; export type { HandPose, PoseName } from './handmesh';
import { circle, sweep } from './geo';
import type { Materials } from './materials';

/**
 * The cook's right hand, grown from a distance field: bones are tapered capsules, flesh is a smooth union of them, skin is meshed with surface nets.
 * Hand frame, metres: wrist at the origin, fingers toward -z, back of the hand +y, thumb on the -x side.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const tsl = TSL as N;
export function handGeometry(pose: PoseName): THREE.BufferGeometry {
  const d = take({ k: 'hand', pose }) as HandData, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(d.nor, 3)); g.setAttribute('tone', new THREE.BufferAttribute(d.tone, 3)); g.setIndex(new THREE.BufferAttribute(d.idx, 1)); return g;
}
const FORE = [-0.020, -0.0185, -0.015, -0.010, -0.004, 0.004, 0.016, 0.034, 0.055, 0.09, 0.15, 0.22, 0.30];
/** Where a hand goes: a parent (tool or scene) and the wrist's place in it. */
export interface Grip { pose: PoseName; at: THREE.Vector3; rot: THREE.Euler; }
/** Wrist frames, measured in each tool's own axes. */
export const GRIPS: Record<'pinza' | 'cuchillo' | 'abanico' | 'pala' | 'sal' | 'palma', Grip> = {
  pinza: { pose: 'pinza', at: new THREE.Vector3(-0.060, 0.002, 0.385), rot: new THREE.Euler(0, 0, Math.PI / 2) },
  cuchillo: { pose: 'puño', at: new THREE.Vector3(-0.110, 0.065, 0.018), rot: new THREE.Euler(-0.860, -1.853, -1.205, 'YXZ') },   // handle along +x: index finger to the blade, back of the hand to the right, forearm behind and above
  abanico: { pose: 'puño', at: new THREE.Vector3(0.078, -0.175, 0.032), rot: new THREE.Euler(0, Math.PI / 2, -Math.PI / 2, 'YXZ') },
  pala: { pose: 'puño', at: new THREE.Vector3(0.80, 0.033, 0.076), rot: new THREE.Euler(0, 0, 0) },
  sal: { pose: 'pizca', at: new THREE.Vector3(0.030, 0.085, 0.078), rot: new THREE.Euler(-0.10, 0.55, 0, 'YXZ') },
  palma: { pose: 'palma', at: new THREE.Vector3(0.02, 0.0, 0.080), rot: new THREE.Euler(0.26, 0.42, 0, 'YXZ') },
};

/** The cook's right arm: one hand per grip, a forearm that always leads back to the shoulder, a leather bracelet and a rolled sleeve. */
export class Hands {
  readonly root = new THREE.Group(); private hands = new Map<PoseName, THREE.Mesh>(); private arm = new THREE.Group(); private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private p = new THREE.Vector3();
  constructor(mats: Materials) {
    const { texture, vec2, vec3, float, mix, smoothstep, positionGeometry, normalWorld, positionWorld, attribute, uv, sin } = tsl, t = mats.noise.tile, f = mats.box(positionGeometry, tsl.normalGeometry);
    const skin = (tone: N): THREE.Material => {
      const n1 = texture(t, f.q.mul(5)).r, n2 = texture(t, f.q.mul(23)), pore = texture(t, f.q.mul(380)), e = 0.0035, ph = pore.r.add(n2.g.mul(0.25))   /* pores are a fraction of a millimetre; the old 62 per metre read as scales */, red = tone.x, nail = smoothstep(0.35, 0.65, tone.y), line = tone.z;
      const vein = smoothstep(0.035, 0.0, texture(t, f.q.mul(2.1).add(0.2)).b).mul(red.oneMinus()).mul(0.35), wr = line.mul(smoothstep(0.42, 0.62, texture(t, f.q.mul(vec2(9, 31))).r));
      let c: N = mix(vec3(0.345, 0.196, 0.130), vec3(0.440, 0.270, 0.190), smoothstep(0.3, 0.7, n1)).mul(mix(float(0.86), 1.10, n2.r)); c = mix(c, vec3(0.42, 0.135, 0.085), red.mul(0.45)); c = mix(c, vec3(0.20, 0.125, 0.095), vein); c = c.mul(wr.mul(0.40).oneMinus()); c = mix(c, vec3(0.52, 0.315, 0.235), nail);
      const bump = vec2(ph.sub(texture(t, f.q.mul(380).add(vec2(e, 0))).r.add(texture(t, f.q.mul(23).add(vec2(e, 0))).g.mul(0.25))), ph.sub(texture(t, f.q.mul(380).add(vec2(0, e))).r.add(texture(t, f.q.mul(23).add(vec2(0, e))).g.mul(0.25)))).mul(nail.oneMinus().mul(0.45)), w = mats.box(positionWorld, normalWorld);
      return mats.make({ color: c, rough: mix(float(0.50).add(n2.r.sub(0.5).mul(0.20)), 0.26, nail), normalW: mats.perturb(normalWorld, w.T, w.B, bump), specTint: vec3(0.72, 0.70, 0.68) });
    };
    const hm = skin(attribute('tone', 'vec3')); for (const n of Object.keys(POSES) as PoseName[]) { const h = new THREE.Mesh(handGeometry(n), hm); h.castShadow = h.receiveShadow = true; h.frustumCulled = false; h.visible = false; this.hands.set(n, h); this.root.add(h); }
    // forearm along +z from the wrist: oval at the wrist, fuller toward the elbow
    const put = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; this.arm.add(o); }, v = (z: number, y = 0) => new THREE.Vector3(0, y, z), X = new THREE.Vector3(1, 0, 0);
    put(sweep(circle(1, 40), [-0.020, -0.0185, -0.015, -0.010, -0.004, 0.004, 0.016, 0.034, 0.055, 0.09, 0.15, 0.22, 0.30].map((z) => v(z, -0.0022 * (1 - Math.min(1, Math.max(0, z) / 0.05)) - 0.013 * Math.max(0, z))), X, (u) => { const z = FORE[Math.round(u * 12)]!, k = Math.max(0, z) / 0.30, cap = z < 0.004 ? Math.sqrt(Math.max(0.02, 1 - Math.pow((0.004 - z) / 0.0245, 2))) : 1; return [cap * (0.0268 + 0.0170 * Math.pow(k, 1.15)), cap * (0.0158 + 0.0030 * Math.min(1, Math.max(0, z) / 0.05) + 0.0219 * Math.pow(k, 0.95))]; }), skin(vec3(0.12, 0, 0)));
    const lt = texture(t, uv().mul(vec2(3, 12))).r; put(sweep(circle(1, 40), [v(0.066, -0.001), v(0.071, -0.001), v(0.076, -0.001), v(0.081, -0.001)], X, (u) => [0.0322 + 0.0014 * Math.sin(u * 3.14), 0.0262 + 0.0014 * Math.sin(u * 3.14)]), mats.make({ color: mix(vec3(0.045, 0.022, 0.012), vec3(0.12, 0.058, 0.030), lt), rough: float(0.55), normalW: normalWorld }));
    // sleeve rolled twice above the wrist: checked flannel with lumpy folds
    const roll = (z0: number, L: number, a: number, b: number, seed: number) => { const g = sweep(circle(1, 56), Array.from({ length: 15 }, (_, i) => v(z0 + (i / 14) * L, -0.003)), X, (u) => { const e = Math.pow(Math.sin(Math.min(1, u * 5 + 0.12) * 1.57), 0.6); return [a * (0.90 + 0.10 * e), b * (0.88 + 0.12 * e)]; }), P = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), l = Math.hypot(x, y) || 1, d = (fbm3(x * 26, y * 26, z * 38, 3, seed) - 0.5) * 0.016 + (fbm3(x * 70, y * 70, z * 90, 2, seed + 1) - 0.5) * 0.004; P.setXYZ(i, x + (x / l) * d, y + (y / l) * d, z + d * 0.4); } g.computeVertexNormals(); return g; };
    const p = positionGeometry, ang = tsl.atan(p.y, p.x).mul(0.041), chk = (x: N, w: number) => smoothstep(w, w + 0.03, tsl.abs(tsl.fract(x).sub(0.5))), a1 = chk(ang.mul(24), 0.22), a2 = chk(p.z.mul(24), 0.22), th = smoothstep(0.455, 0.475, tsl.abs(tsl.fract(ang.mul(24).add(0.25)).sub(0.5))).max(smoothstep(0.455, 0.475, tsl.abs(tsl.fract(p.z.mul(24).add(0.25)).sub(0.5)))), weave = sin(ang.mul(5200)).mul(sin(p.z.mul(5200))), fz = texture(t, vec2(ang, p.z).mul(30)).r;
    const cloth = mats.make({ color: mix(mix(vec3(0.030, 0.045, 0.085), vec3(0.20, 0.028, 0.026), a1.mul(0.5).add(a2.mul(0.5))), vec3(0.42, 0.38, 0.32), th.mul(0.55)).mul(weave.mul(0.10).add(1)).mul(mix(float(0.75), 1.2, fz)), rough: float(0.94), side: THREE.DoubleSide, normalW: normalWorld });
    put(roll(0.165, 0.052, 0.0465, 0.0435, 21), cloth); put(roll(0.196, 0.30, 0.0520, 0.0500, 33), cloth); this.root.add(this.arm); this.root.visible = false;
  }
  /** Places the wrist at `grip` in `parent`'s axes; the elbow hangs from the shoulder of whoever is looking. */
  hold(parent: THREE.Object3D | null, g: Grip, cam: THREE.Camera, at?: THREE.Vector3): void {
    this.root.visible = true; for (const [n, h] of this.hands) h.visible = n === g.pose; const h = this.hands.get(g.pose)!;
    this.m.compose(_p.copy(g.at), _q.setFromEuler(g.rot), _one); if (at) this.m.setPosition(_p.add(at)); if (parent) { parent.updateWorldMatrix(true, false); this.m.premultiply(parent.matrixWorld); }
    this.m.decompose(h.position, h.quaternion, this.s); h.scale.setScalar(1);
    // forearm: z axis runs wrist -> elbow, blended with the hand's own axis so the wrist never folds past what a wrist can do
    this.p.set(0.40, -0.52, 0.02).applyQuaternion(_q.setFromEuler(_e.set(0, new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ').y, 0))).add(cam.position).sub(h.position).normalize();
    const hz = _z.set(0, 0, 1).applyQuaternion(h.quaternion), lim = 0.95, a = Math.acos(Math.max(-1, Math.min(1, hz.dot(this.p)))); if (a > lim) this.p.lerp(hz, 1 - lim / a).normalize();
    const up = _u.set(0, 1, 0).applyQuaternion(h.quaternion), x = _x.crossVectors(up, this.p).normalize(); up.crossVectors(this.p, x); this.q.setFromRotationMatrix(_m.makeBasis(x, up, this.p)); this.arm.position.copy(h.position); this.arm.quaternion.copy(this.q);
  }
  hide(): void { this.root.visible = false; }
}
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1), _z = new THREE.Vector3(), _u = new THREE.Vector3(), _x = new THREE.Vector3(), _m = new THREE.Matrix4(), _e = new THREE.Euler();
