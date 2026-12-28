import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { fbm3 } from '../shared/rng';
import { circle, sweep } from './geo';
import type { Materials } from './materials';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * The cook's right arm. The hand is a scanned Microsoft Rocketbox hand (MIT, docs/ASSETS.md), posed in Blender on its own finger bones
 * by tools/blender/mano.py, one mesh per grip; skin creases, knuckles and nails come from its photo texture, not from paint.
 * Hand frame, metres: wrist at the origin, fingers toward -z, back of the hand +y, thumb on the -x side.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const tsl = TSL as N;
export type PoseName = 'pinza' | 'puño' | 'pizca' | 'palma';
const FILE: Record<PoseName, string> = { pinza: 'pinza', 'puño': 'puno', pizca: 'pizca', palma: 'palma' };

const FORE = [-0.020, -0.0185, -0.015, -0.010, -0.004, 0.004, 0.016, 0.034, 0.055, 0.09, 0.15, 0.22, 0.30];
/** Where a hand goes: a parent (tool or scene) and the wrist's place in it. */
export interface Grip { pose: PoseName; at: THREE.Vector3; rot: THREE.Euler; }
/** Wrist frames, measured in each tool's own axes. */
export const GRIPS: Record<'pinza' | 'cuchillo' | 'abanico' | 'pala' | 'sal' | 'palma', Grip> = {
  pinza: { pose: 'pinza', at: new THREE.Vector3(0.0, -0.0114, 0.285), rot: new THREE.Euler(0.459, 0.4556, -0.9835, 'YXZ') },   // fist round the lower arm, thumb toward the upper one, back of the hand to the camera (fitted by tools/blender/agarre.py near the hinge, then slid half way down the tongs, where the arms run parallel, so the camera sees it)
  cuchillo: { pose: 'puño', at: new THREE.Vector3(-0.110, 0.065, 0.018), rot: new THREE.Euler(-0.860, -1.853, -1.205, 'YXZ') },   // handle along +x: index finger to the blade, back of the hand to the right, forearm behind and above
  abanico: { pose: 'puño', at: new THREE.Vector3(0.078, -0.175, 0.032), rot: new THREE.Euler(0, Math.PI / 2, -Math.PI / 2, 'YXZ') },
  pala: { pose: 'puño', at: new THREE.Vector3(0.80, 0.033, 0.076), rot: new THREE.Euler(0, 0, 0) },
  sal: { pose: 'pizca', at: new THREE.Vector3(0.030, 0.085, 0.078), rot: new THREE.Euler(-0.10, 0.55, 0, 'YXZ') },
  palma: { pose: 'palma', at: new THREE.Vector3(0.02, 0.0, 0.080), rot: new THREE.Euler(0.26, 0.42, 0, 'YXZ') },
};

/** The cook's right arm: one hand per grip, a forearm that always leads back to the shoulder, a leather bracelet and a rolled sleeve. */
export class Hands {
  readonly root = new THREE.Group(); private hands = new Map<PoseName, THREE.Mesh>(); private arm = new THREE.Group(); private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private p = new THREE.Vector3(); private mats: Materials; private bare = new THREE.Object3D(); private skin: (tone: N) => THREE.Material;
  /** The four posed hands and their photo texture. Until they arrive the arm shows without a hand. */
  async load(base: string): Promise<void> {
    const { texture, vec2, vec3, float, mix, smoothstep, uv, normalWorld } = tsl, tl = new THREE.TextureLoader(), at = (f: string) => `${base}models/mano/${f}`;
    const [g, cm, nm] = await Promise.all([new GLTFLoader().loadAsync(at('mano.glb')), tl.loadAsync(at('mano_color.jpg')), tl.loadAsync(at('mano_normal.png'))]);
    cm.colorSpace = THREE.SRGBColorSpace; for (const t of [cm, nm]) { t.flipY = false; t.anisotropy = 8; }
    const U = uv(), A = texture(cm, U).rgb, n = texture(nm, U).xy.mul(2).sub(1), fr = this.mats.frame(U), lum = A.dot(vec3(0.3, 0.55, 0.15));
    /* the scan is a pale, pinkish office skin: pulled toward a cook who spends Sundays outside, keeping its own light and dark */
    const c0 = mix(A.mul(vec3(0.80, 0.68, 0.60)), vec3(0.40, 0.27, 0.205).mul(lum.mul(1.6)), 0.35), col = mix(c0, vec3(c0.dot(vec3(0.3333))), 0.16), nail = smoothstep(0.62, 0.78, lum);
    const m = this.mats.make({ color: col, rough: mix(float(0.52).add(texture(this.mats.noise.tile, U.mul(9)).r.sub(0.5).mul(0.16)), 0.30, nail), normalW: this.mats.perturb(normalWorld, fr.T, fr.B, n.mul(vec2(1, -1)), 0.9), specTint: vec3(0.72, 0.70, 0.68), wrap: float(0.32) });
    for (const name of Object.keys(FILE) as PoseName[]) {
      let src: THREE.Mesh | null = null; g.scene.traverse((o) => { if (!src && (o as THREE.Mesh).isMesh && o.name.startsWith(FILE[name])) src = o as THREE.Mesh; });
      if (!src) throw new Error(`mano.glb: falta ${FILE[name]}`); const h = new THREE.Mesh((src as THREE.Mesh).geometry, m); h.castShadow = h.receiveShadow = true; h.frustumCulled = false; h.visible = false; this.hands.set(name, h); this.root.add(h);
    }
  }
  constructor(mats: Materials) {
    const { texture, vec2, vec3, float, mix, smoothstep, positionGeometry, normalWorld, positionWorld, attribute, uv, sin } = tsl, t = mats.noise.tile, f = mats.box(positionGeometry, tsl.normalGeometry);
    const skin = (tone: N): THREE.Material => {
      const n1 = texture(t, f.q.mul(5)).r, n2 = texture(t, f.q.mul(23)), pore = texture(t, f.q.mul(380)), e = 0.0035, ph = pore.r.add(n2.g.mul(0.25))   /* pores are a fraction of a millimetre; the old 62 per metre read as scales */, red = tone.x, nail = smoothstep(0.35, 0.65, tone.y), line = tone.z;
      const vein = smoothstep(0.035, 0.0, texture(t, f.q.mul(2.1).add(0.2)).b).mul(red.oneMinus()).mul(0.10)   /* at 0.35 the cell edges read as cracked mud on the forearm */, wr = line.mul(smoothstep(0.42, 0.62, texture(t, f.q.mul(vec2(9, 31))).r));
      /* less orange than before: skin's green and blue sit at about 0.63 and 0.48 of its red, and the ember light already warms it */ let c: N = mix(vec3(0.360, 0.228, 0.172), vec3(0.455, 0.300, 0.228), smoothstep(0.3, 0.7, n1)).mul(mix(float(0.86), 1.10, n2.r)); c = mix(c, vec3(0.42, 0.135, 0.085), red.mul(0.45)); c = mix(c, vec3(0.20, 0.125, 0.095), vein); c = c.mul(wr.mul(0.40).oneMinus()); c = mix(c, vec3(0.52, 0.315, 0.235), nail);
      const bump = vec2(ph.sub(texture(t, f.q.mul(380).add(vec2(e, 0))).r.add(texture(t, f.q.mul(23).add(vec2(e, 0))).g.mul(0.25))), ph.sub(texture(t, f.q.mul(380).add(vec2(0, e))).r.add(texture(t, f.q.mul(23).add(vec2(0, e))).g.mul(0.25)))).mul(nail.oneMinus().mul(0.45)), w = mats.box(positionWorld, normalWorld);
      return mats.make({ color: c, rough: mix(float(0.56).add(n2.r.sub(0.5).mul(0.24)), 0.26, nail), normalW: mats.perturb(normalWorld, w.T, w.B, bump), specTint: vec3(0.72, 0.70, 0.68), wrap: float(0.32) /* skin lets light through at the fingers' edges: less like painted rubber */ });
    };
    this.mats = mats; this.skin = skin;
    // forearm along +z from the wrist: oval at the wrist, fuller toward the elbow
    const put = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; this.arm.add(o); }, v = (z: number, y = 0) => new THREE.Vector3(0, y, z), X = new THREE.Vector3(1, 0, 0);
    put(sweep(circle(1, 40), [-0.020, -0.0185, -0.015, -0.010, -0.004, 0.004, 0.016, 0.034, 0.055, 0.09, 0.15, 0.22, 0.30].map((z) => v(z, -0.013 * Math.max(0, z))), X, (u) => { const z = FORE[Math.round(u * 12)]!, k = Math.max(0, z) / 0.30, cap = z < 0.004 ? Math.sqrt(Math.max(0.02, 1 - Math.pow((0.004 - z) / 0.0245, 2))) : 1; return [cap * (0.0315 + 0.0125 * Math.pow(k, 1.15)), cap * (0.0214 + 0.0167 * Math.pow(k, 0.95))];   /* the scanned wrist is 6 by 4 cm: the forearm starts just outside its cut */ }), skin(vec3(0.12, 0, 0)));
    const lt = texture(t, uv().mul(vec2(3, 12))).r; put(sweep(circle(1, 40), [v(0.066, -0.001), v(0.071, -0.001), v(0.076, -0.001), v(0.081, -0.001)], X, (u) => [0.0356 + 0.0014 * Math.sin(u * 3.14), 0.0290 + 0.0014 * Math.sin(u * 3.14)]), mats.make({ color: mix(vec3(0.045, 0.022, 0.012), vec3(0.12, 0.058, 0.030), lt), rough: float(0.55), normalW: normalWorld }));
    // sleeve rolled twice above the wrist: checked flannel with lumpy folds
    const roll = (z0: number, L: number, a: number, b: number, seed: number) => { const g = sweep(circle(1, 56), Array.from({ length: 15 }, (_, i) => v(z0 + (i / 14) * L, -0.003)), X, (u) => { const e = Math.pow(Math.sin(Math.min(1, u * 5 + 0.12) * 1.57), 0.6); return [a * (0.90 + 0.10 * e), b * (0.88 + 0.12 * e)]; }), P = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), l = Math.hypot(x, y) || 1, d = (fbm3(x * 26, y * 26, z * 38, 3, seed) - 0.5) * 0.016 + (fbm3(x * 70, y * 70, z * 90, 2, seed + 1) - 0.5) * 0.004; P.setXYZ(i, x + (x / l) * d, y + (y / l) * d, z + d * 0.4); } g.computeVertexNormals(); return g; };
    const p = positionGeometry, ang = tsl.atan(p.y, p.x).mul(0.041), chk = (x: N, w: number) => smoothstep(w, w + 0.03, tsl.abs(tsl.fract(x).sub(0.5))), a1 = chk(ang.mul(24), 0.22), a2 = chk(p.z.mul(24), 0.22), th = smoothstep(0.455, 0.475, tsl.abs(tsl.fract(ang.mul(24).add(0.25)).sub(0.5))).max(smoothstep(0.455, 0.475, tsl.abs(tsl.fract(p.z.mul(24).add(0.25)).sub(0.5)))), weave = sin(ang.mul(5200)).mul(sin(p.z.mul(5200))), fz = texture(t, vec2(ang, p.z).mul(30)).r;
    const cloth = mats.make({ color: mix(mix(vec3(0.030, 0.045, 0.085), vec3(0.20, 0.028, 0.026), a1.mul(0.5).add(a2.mul(0.5))), vec3(0.42, 0.38, 0.32), th.mul(0.55)).mul(weave.mul(0.10).add(1)).mul(mix(float(0.75), 1.2, fz)), rough: float(0.94), side: THREE.DoubleSide, normalW: normalWorld });
    put(roll(0.165, 0.052, 0.0465, 0.0435, 21), cloth); put(roll(0.196, 0.30, 0.0520, 0.0500, 33), cloth); this.root.add(this.arm); this.root.visible = false;
  }
  /** Places the wrist at `grip` in `parent`'s axes; the elbow hangs from the shoulder of whoever is looking. */
  hold(parent: THREE.Object3D | null, g: Grip, cam: THREE.Camera, at?: THREE.Vector3): void {
    this.root.visible = true; for (const [n, h] of this.hands) h.visible = n === g.pose; const h = this.hands.get(g.pose) ?? this.bare;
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
