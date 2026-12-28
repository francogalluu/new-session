import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { fbm3 } from '../shared/rng';
import { circle, sweep } from './geo';
import type { Materials } from './materials';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * The cook's right arm. Fists (tongs, knife, shovel, fan) are grown from a distance field: bones are tapered capsules, flesh a smooth
 * union of them, meshed with surface nets. The pinch of salt and the open palm are the scanned Microsoft Rocketbox hand (MIT,
 * docs/ASSETS.md) posed in Blender by tools/blender/mano.py: its few vertices hold an open hand well and melt a fist into a mitten.
 * Hand frame, metres: wrist at the origin, fingers toward -z, back of the hand +y, thumb on the -x side.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const tsl = TSL as N;
type V = [number, number, number];
/** Curl of the three joints and sideways splay of a finger, radians. */
type Curl = [number, number, number, number?];
export interface HandPose { fingers: [Curl, Curl, Curl, Curl]; thumb: [V, V, V]; }

export const POSES: Record<PoseName, HandPose> = {
  // overhand on the tongs: thumb on one arm, fingers round the other
  pinza: { fingers: [[0.16, 0.38, 0.26, 0.05], [0.30, 0.62, 0.34, 0.0], [0.42, 0.80, 0.42, -0.04], [0.55, 0.88, 0.45, -0.10]], thumb: [[-0.031, -0.036, -0.044], [-0.028, -0.066, -0.066], [-0.020, -0.086, -0.088]] },
  'puño': { fingers: [[1.10, 1.45, 0.75, 0.02], [1.18, 1.50, 0.80, 0], [1.24, 1.50, 0.80, -0.03], [1.30, 1.45, 0.80, -0.08]], thumb: [[-0.040, -0.028, -0.044], [-0.030, -0.052, -0.068], [-0.006, -0.057, -0.082]] },
  // a pinch of salt: thumb rubbing along the first two fingers
  pizca: { fingers: [[0.62, 0.70, 0.42, -0.02], [0.68, 0.74, 0.44, 0.02], [0.80, 0.90, 0.45, 0.0], [0.88, 0.95, 0.45, -0.04]], thumb: [[-0.036, -0.032, -0.044], [-0.030, -0.054, -0.074], [-0.014, -0.066, -0.098]] },
  palma: { fingers: [[0.10, 0.16, 0.10, 0.13], [0.08, 0.14, 0.10, 0.02], [0.12, 0.17, 0.10, -0.09], [0.17, 0.20, 0.12, -0.22]], thumb: [[-0.047, -0.014, -0.043], [-0.071, -0.018, -0.068], [-0.090, -0.021, -0.090]] },
};
const MCP: V[] = [[-0.0245, 0.0035, -0.090], [-0.003, 0.0065, -0.094], [0.0175, 0.0045, -0.088], [0.0355, -0.0015, -0.078]];
const LEN: V[] = [[0.043, 0.026, 0.019], [0.047, 0.029, 0.020], [0.044, 0.027, 0.020], [0.034, 0.020, 0.018]];
/* thinner toward the tip than before, and a little leaner overall: the old radii read as sausages */
const RAD: [number, number, number, number][] = [[0.0094, 0.0080, 0.0071, 0.0058], [0.0096, 0.0082, 0.0073, 0.0060], [0.0090, 0.0077, 0.0069, 0.0057], [0.0080, 0.0067, 0.0060, 0.0050]];

interface Cone { a: V; b: V; ra: number; rb: number; }
const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const cone = (x: number, y: number, z: number, c: Cone) => {
  const bx = c.b[0] - c.a[0], by = c.b[1] - c.a[1], bz = c.b[2] - c.a[2], px = x - c.a[0], py = y - c.a[1], pz = z - c.a[2], t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (c.ra + (c.rb - c.ra) * t);
};
/** Joint positions of one finger, and the direction its nail faces. */
function chain(i: number, c: Curl): { j: V[]; up: V } {
  const s = c[3] ?? 0, j: V[] = [MCP[i]!]; let a = 0, up: V = [0, 1, 0];
  for (let k = 0; k < 3; k++) { a += c[k] as number; const l = LEN[i]![k]!, f = Math.cos(a), p = j[k]!; j.push([p[0] - Math.sin(s) * f * l, p[1] - Math.sin(a) * l, p[2] - Math.cos(s) * f * l]); up = [-Math.sin(s) * Math.sin(a), Math.cos(a), -Math.cos(s) * Math.sin(a)]; }
  return { j, up };
}

export function handGeometry(pose: HandPose, cell = 0.0019): THREE.BufferGeometry {
  const fing = pose.fingers.map((c, i) => chain(i, c)), T: V[] = [[-0.021, -0.008, -0.016], ...pose.thumb], tr = [0.0165, 0.0128, 0.0108, 0.0086];
  const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], norm = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, crs = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const chains = fing.map((f, i) => [0, 1, 2].map((k): Cone => ({ a: f.j[k]!, b: f.j[k + 1]!, ra: RAD[i]![k]!, rb: RAD[i]![k + 1]! })));
  chains.push([0, 1, 2].map((k): Cone => ({ a: T[k]!, b: T[k + 1]!, ra: tr[k]!, rb: tr[k + 1]! })));
  // thumb nail looks away from the fingers it opposes
  const td = norm(sub(T[3]!, T[2]!)), tUp = norm(crs(crs(td, norm(sub(T[2]!, [0.0, -0.03, -0.085]))), td));
  const tips = [...fing.map((f, i) => ({ p: f.j[3]!, d: norm(sub(f.j[3]!, f.j[2]!)), up: f.up, r: RAD[i]![3]! })), { p: T[3]!, d: td, up: tUp, r: tr[3]! }];
  const palm: Cone[] = [...MCP.map((m, i): Cone => ({ a: [-0.013 + i * 0.0095, -0.002, -0.004], b: [m[0], m[1] - 0.003, m[2] + 0.002], ra: 0.0165, rb: 0.0128 - i * 0.0006 })), { a: [-0.020, -0.010, -0.020], b: [-0.027, -0.016, -0.056], ra: 0.0165, rb: 0.0125 }, { a: [0.018, -0.008, -0.014], b: [0.029, -0.010, -0.062], ra: 0.0160, rb: 0.0125 }, { a: [-0.009, 0, 0.004], b: [-0.010, -0.001, -0.012], ra: 0.0168, rb: 0.0168 }, { a: [0.010, 0, 0.004], b: [0.012, -0.001, -0.012], ra: 0.0165, rb: 0.0165 }];
  const web: Cone = { a: [-0.026, -0.008, -0.070], b: T[1]!, ra: 0.0075, rb: 0.0085 };
  const tend = MCP.map((m, i): Cone => ({ a: [-0.006 + i * 0.004, 0.0135, -0.010], b: [m[0], m[1] + 0.0085, m[2] + 0.004], ra: 0.0016, rb: 0.0028 }));
  const joints = chains.flatMap((c, i) => c.slice(1).map((k, n) => ({ p: k.a, r: k.ra, i, n })));
  const field = (x: number, y: number, z: number): number => {
    let p = 1; for (const c of palm) p = smin(p, cone(x, y, z, c), 0.014); p = smin(p, cone(x, y, z, web), 0.014); for (const c of tend) p = smin(p, cone(x, y, z, c), 0.0055);
    for (const m of MCP) p = smin(p, Math.hypot(x - m[0], y - m[1] - 0.0035, z - m[2]) - 0.0098, 0.006);   // knuckles
    let d = p; for (let i = 0; i < 5; i++) { let f = 1; for (const c of chains[i]!) f = smin(f, cone(x, y, z, c), 0.0035); const root = i < 4 ? MCP[i]! : T[1]!, near = Math.hypot(x - root[0], y - root[1], z - root[2]); d = smin(d, f, near < 0.030 ? 0.0100 * (1 - near / 0.030) + 0.0007 : 0.0007); }
    return d;
  };
  const skin = (x: number, y: number, z: number): { d: number; red: number; nail: number; line: number } => {
    let d = field(x, y, z), red = 0, nail = 0, line = 0;
    for (const t of tips) { const q: V = [x - t.p[0], y - t.p[1], z - t.p[2]], al = q[0] * t.d[0] + q[1] * t.d[1] + q[2] * t.d[2], u = q[0] * t.up[0] + q[1] * t.up[1] + q[2] * t.up[2], s2 = Math.max(0, q[0] ** 2 + q[1] ** 2 + q[2] ** 2 - al * al - u * u), s = Math.sqrt(s2), e = Math.hypot((al - 0.0012) / (t.r * 0.98), s / (t.r * 0.74)); if (u > 0 && e < 1.6) { const n = 1 - THREE.MathUtils.smoothstep(e, 0.90, 1.0); nail = Math.max(nail, n); d -= -0.00035 * THREE.MathUtils.smoothstep(e, 1.35, 1.02) * (1 - n) * -1 - 0.0002 * n; } red = Math.max(red, THREE.MathUtils.smoothstep(al, -0.006, 0.004) * (Math.hypot(...q) < t.r * 2.2 ? 0.75 : 0)); }
    for (const j of joints) { const l = Math.hypot(x - j.p[0], y - j.p[1], z - j.p[2]); red = Math.max(red, 0.8 * THREE.MathUtils.smoothstep(l, j.r * 1.9, j.r * 0.9)); const c = chains[j.i]![j.n]!, dir = norm(sub(c.b, c.a)), al = (x - j.p[0]) * dir[0] + (y - j.p[1]) * dir[1] + (z - j.p[2]) * dir[2]; if (l < j.r * 1.6) { const bk = norm(crs([1, 0, 0], dir)), u = (x - j.p[0]) * bk[0] + (y - j.p[1]) * bk[1] + (z - j.p[2]) * bk[2]; line = Math.max(line, THREE.MathUtils.smoothstep(Math.abs(al), 0.0045, 0.0010) * (u < 0 ? 1 : 0.22)); } }   /* a crease all round the joint read as a painted ring: palm side only, a faint fold on the back */
    for (const m of MCP) red = Math.max(red, 0.55 * THREE.MathUtils.smoothstep(Math.hypot(x - m[0], y - m[1] - 0.012, z - m[2]), 0.013, 0.004));
    d += (fbm3(x * 110, y * 110, z * 110, 2, 5) - 0.5) * 0.0007; return { d, red, nail, line };
  };
  // surface nets
  const lo: V = [1, 1, 1], hi: V = [-1, -1, -1]; for (const c of [...palm, ...chains.flat()]) for (const [p, r] of [[c.a, c.ra], [c.b, c.rb]] as [V, number][]) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p[k]! - r - 0.012); hi[k] = Math.max(hi[k]!, p[k]! + r + 0.012); }
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k]! - lo[k]!) / cell) + 1) as V, [nx, ny, nz] = n, F = new Float32Array(nx * ny * nz), at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  // coarse pass skips the empty blocks: the field is a true distance to within a millimetre or so
  const B = 4; for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = field(lo[0] + (i + B / 2) * cell, lo[1] + (j + B / 2) * cell, lo[2] + (k + B / 2) * cell), far = Math.abs(c) > cell * B * 0.9 + 0.004;
    for (let kk = k; kk < Math.min(nz, k + B); kk++) for (let jj = j; jj < Math.min(ny, j + B); jj++) for (let ii = i; ii < Math.min(nx, i + B); ii++) F[at(ii, jj, kk)] = far ? c : field(lo[0] + ii * cell, lo[1] + jj * cell, lo[2] + kk * cell);
  }
  const id = new Int32Array(F.length).fill(-1), pos: number[] = [], nor: number[] = [], tone: number[] = [], idx: number[] = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = [F[at(i, j, k)]!, F[at(i + 1, j, k)]!, F[at(i, j + 1, k)]!, F[at(i + 1, j + 1, k)]!, F[at(i, j, k + 1)]!, F[at(i + 1, j, k + 1)]!, F[at(i, j + 1, k + 1)]!, F[at(i + 1, j + 1, k + 1)]!]; let m = 0; for (let q = 0; q < 8; q++) if (v[q]! < 0) m |= 1 << q; if (m === 0 || m === 255) continue;
    let sx = 0, sy = 0, sz = 0, c = 0; for (const [a, b] of EDGES) { const x = v[a]!, y = v[b]!; if ((x < 0) === (y < 0)) continue; const t = x / (x - y), A = CORNER[a]!, C = CORNER[b]!; sx += A[0] + (C[0] - A[0]) * t; sy += A[1] + (C[1] - A[1]) * t; sz += A[2] + (C[2] - A[2]) * t; c++; }
    let x = lo[0] + (i + sx / c) * cell, y = lo[1] + (j + sy / c) * cell, z = lo[2] + (k + sz / c) * cell; const h = 0.0005, g = (a: number, b: number, e: number): V => norm([field(a + h, b, e) - field(a - h, b, e), field(a, b + h, e) - field(a, b - h, e), field(a, b, e + h) - field(a, b, e - h)]);
    const N = g(x, y, z), s = skin(x, y, z); x -= N[0] * s.d; y -= N[1] * s.d; z -= N[2] * s.d; id[at(i, j, k)] = pos.length / 3; pos.push(x, y, z); nor.push(...N); tone.push(s.red, s.nail, s.line);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = F[at(i, j, k)]! < 0;
    if (s !== F[at(i + 1, j, k)]! < 0) quad(id[at(i, j - 1, k - 1)]!, id[at(i, j, k - 1)]!, id[at(i, j, k)]!, id[at(i, j - 1, k)]!, s);
    if (s !== F[at(i, j + 1, k)]! < 0) quad(id[at(i - 1, j, k - 1)]!, id[at(i - 1, j, k)]!, id[at(i, j, k)]!, id[at(i, j, k - 1)]!, s);
    if (s !== F[at(i, j, k + 1)]! < 0) quad(id[at(i - 1, j - 1, k)]!, id[at(i, j - 1, k)]!, id[at(i, j, k)]!, id[at(i - 1, j, k)]!, s);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 3)); g.setIndex(idx); return g;
}
const CORNER: V[] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const EDGES: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

export type PoseName = 'pinza' | 'puño' | 'pizca' | 'palma';
/** Grips drawn from the scanned hand; the fists stay sculpted, where the scan's few vertices melt into a mitten. */
const FILE: Partial<Record<PoseName, string>> = { pizca: 'pizca', palma: 'palma' };

/** The scanned hand is a small one (14 cm wrist to fingertip); a cook's is about a sixth bigger. */
const HAND = 1.0;
const FORE = [-0.020, -0.0185, -0.015, -0.010, -0.004, 0.004, 0.016, 0.034, 0.055, 0.09, 0.15, 0.22, 0.30];
/** Where a hand goes: a parent (tool or scene) and the wrist's place in it. */
export interface Grip { pose: PoseName; at: THREE.Vector3; rot: THREE.Euler; }
/** Wrist frames, measured in each tool's own axes. */
export const GRIPS: Record<'pinza' | 'cuchillo' | 'abanico' | 'pala' | 'sal' | 'palma', Grip> = {
  pinza: { pose: 'pinza', at: new THREE.Vector3(-0.0135, 0.0817, 0.33), rot: new THREE.Euler(-0.9708, -1.5708, 0, 'YXZ') },   // a fist round both arms near the hinge, rolled so the knuckles face the cook   // thumb on one arm, fingers round the other, as the sculpted hand was tuned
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
    const c0 = mix(A.mul(vec3(0.80, 0.68, 0.60)), vec3(0.40, 0.27, 0.205).mul(lum.mul(1.6)), 0.35), col = mix(c0, vec3(c0.dot(vec3(0.3333))), 0.28).mul(0.94), nail = smoothstep(0.62, 0.78, lum);
    const m = this.mats.make({ color: col, rough: mix(float(0.52).add(texture(this.mats.noise.tile, U.mul(9)).r.sub(0.5).mul(0.16)), 0.30, nail), normalW: this.mats.perturb(normalWorld, fr.T, fr.B, n.mul(vec2(1, -1)), 0.9), specTint: vec3(0.72, 0.70, 0.68), wrap: float(0.32) });
    for (const name of Object.keys(FILE) as PoseName[]) {
      this.hands.get(name)?.removeFromParent();
      let src: THREE.Mesh | null = null; g.scene.traverse((o) => { if (!src && (o as THREE.Mesh).isMesh && o.name.startsWith(FILE[name]!)) src = o as THREE.Mesh; });
      if (!src) throw new Error(`mano.glb: falta ${FILE[name]!}`); const h = new THREE.Mesh((src as THREE.Mesh).geometry, m); h.userData.scan = true; h.castShadow = h.receiveShadow = true; h.frustumCulled = false; h.visible = false; this.hands.set(name, h); this.root.add(h);
    }
  }
  /** The arm from the elbow to the fingertips as one skinned mesh (docs/ASSETS.md): when it loads it replaces every hand and the drawn forearm. */
  private rig: { mesh: THREE.SkinnedMesh; bone: Map<string, THREE.Bone>; rest: Map<string, THREE.Matrix4>; quat: Map<string, THREE.Quaternion>; poses: Record<string, Record<string, number[]>>; elbow: THREE.Vector3 } | null = null;
  private drawn: THREE.Object3D[] = [];
  async loadArm(base: string): Promise<void> {
    const { texture, vec3, float, mix, uv, normalWorld } = tsl, at = (f: string) => `${base}models/mano/${f}`;
    const [g, poses] = await Promise.all([new GLTFLoader().loadAsync(at('brazo.glb')), fetch(at('brazo.json')).then((r) => r.json() as Promise<Record<string, Record<string, number[]>>>)]);
    let mesh: THREE.SkinnedMesh | null = null; g.scene.traverse((o) => { if (!mesh && (o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; }); if (!mesh) throw new Error('brazo.glb: sin malla');
    const M = mesh as THREE.SkinnedMesh, src = M.material as THREE.MeshStandardMaterial, U = uv();
    const base0 = src.map ? texture(src.map, U).rgb : vec3(0.6, 0.45, 0.38), rgh = src.roughnessMap ? texture(src.roughnessMap, U).g : float(0.5), nrm = src.normalMap ? texture(src.normalMap, U).xy.mul(2).sub(1) : tsl.vec2(0, 0), fr = this.mats.frame(U);
    /* a pale, pink studio skin: toward a cook who spends Sundays outside, keeping its own light and dark; matte, as skin is outdoors */
    const lum = base0.dot(vec3(0.3, 0.55, 0.15)), col = mix(base0.mul(vec3(0.86, 0.70, 0.60)), vec3(0.44, 0.29, 0.21).mul(lum.mul(1.7)), 0.30);
    M.material = this.mats.make({ color: col, rough: rgh.mul(0.35).add(0.52), normalW: this.mats.perturb(normalWorld, fr.T, fr.B, nrm.mul(tsl.vec2(1, -1)), 1.0), specTint: vec3(0.70, 0.68, 0.66), wrap: float(0.30) });
    M.castShadow = M.receiveShadow = true; M.frustumCulled = false;
    g.scene.updateMatrixWorld(true); const bone = new Map<string, THREE.Bone>(), rest = new Map<string, THREE.Matrix4>(), quat = new Map<string, THREE.Quaternion>();
    for (const b of M.skeleton.bones) { bone.set(b.name, b); rest.set(b.name, b.matrixWorld.clone()); quat.set(b.name, b.quaternion.clone()); }
    const key = (k: string) => k.replace(/[.\s]/g, ''), P: Record<string, Record<string, number[]>> = {}; for (const [n, v] of Object.entries(poses)) { P[n] = {}; for (const [b, q] of Object.entries(v)) P[n]![key(b)] = q; }
    const e = new THREE.Vector3().setFromMatrixPosition(rest.get('defforearmupperr') ?? rest.get('defarmlowerr')!);
    this.rig = { mesh: M, bone, rest, quat, poses: P, elbow: e }; this.root.add(g.scene);
    for (const h of this.hands.values()) h.visible = false; this.root.visible = false;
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
    const hm = skin(attribute('tone', 'vec3')); for (const [n, p] of Object.entries(POSES) as [PoseName, HandPose][]) { const h = new THREE.Mesh(handGeometry(p), hm); h.castShadow = h.receiveShadow = true; h.frustumCulled = false; h.visible = false; this.hands.set(n, h); this.root.add(h); }
    // forearm along +z from the wrist: oval at the wrist, fuller toward the elbow
    const put = (g: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; this.arm.add(o); }, v = (z: number, y = 0) => new THREE.Vector3(0, y, z), X = new THREE.Vector3(1, 0, 0);
    put(sweep(circle(1, 40), [-0.020, -0.0185, -0.015, -0.010, -0.004, 0.004, 0.016, 0.034, 0.055, 0.09, 0.15, 0.22, 0.30].map((z) => v(z, -0.0022 * (1 - Math.min(1, Math.max(0, z) / 0.05)) - 0.013 * Math.max(0, z))), X, (u) => { const z = FORE[Math.round(u * 12)]!, k = Math.max(0, z) / 0.30, cap = z < 0.004 ? Math.sqrt(Math.max(0.02, 1 - Math.pow((0.004 - z) / 0.0245, 2))) : 1; return [cap * (0.0268 + 0.0170 * Math.pow(k, 1.15)), cap * (0.0158 + 0.0030 * Math.min(1, Math.max(0, z) / 0.05) + 0.0219 * Math.pow(k, 0.95))];   /* fitted to the sculpted wrist; the scanned hands sit inside it */ }), skin(vec3(0.12, 0, 0)));
    const lt = texture(t, uv().mul(vec2(3, 12))).r; put(sweep(circle(1, 40), [v(0.066, -0.001), v(0.071, -0.001), v(0.076, -0.001), v(0.081, -0.001)], X, (u) => [0.0322 + 0.0014 * Math.sin(u * 3.14), 0.0262 + 0.0014 * Math.sin(u * 3.14)]), mats.make({ color: mix(vec3(0.045, 0.022, 0.012), vec3(0.12, 0.058, 0.030), lt), rough: float(0.55), normalW: normalWorld }));
    // sleeve rolled twice above the wrist: checked flannel with lumpy folds
    const roll = (z0: number, L: number, a: number, b: number, seed: number) => { const g = sweep(circle(1, 56), Array.from({ length: 15 }, (_, i) => v(z0 + (i / 14) * L, -0.003)), X, (u) => { const e = Math.pow(Math.sin(Math.min(1, u * 5 + 0.12) * 1.57), 0.6); return [a * (0.90 + 0.10 * e), b * (0.88 + 0.12 * e)]; }), P = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), l = Math.hypot(x, y) || 1, d = (fbm3(x * 26, y * 26, z * 38, 3, seed) - 0.5) * 0.016 + (fbm3(x * 70, y * 70, z * 90, 2, seed + 1) - 0.5) * 0.004; P.setXYZ(i, x + (x / l) * d, y + (y / l) * d, z + d * 0.4); } g.computeVertexNormals(); return g; };
    const p = positionGeometry, ang = tsl.atan(p.y, p.x).mul(0.041), chk = (x: N, w: number) => smoothstep(w, w + 0.03, tsl.abs(tsl.fract(x).sub(0.5))), a1 = chk(ang.mul(24), 0.22), a2 = chk(p.z.mul(24), 0.22), th = smoothstep(0.455, 0.475, tsl.abs(tsl.fract(ang.mul(24).add(0.25)).sub(0.5))).max(smoothstep(0.455, 0.475, tsl.abs(tsl.fract(p.z.mul(24).add(0.25)).sub(0.5)))), weave = sin(ang.mul(5200)).mul(sin(p.z.mul(5200))), fz = texture(t, vec2(ang, p.z).mul(30)).r;
    const cloth = mats.make({ color: mix(mix(vec3(0.030, 0.045, 0.085), vec3(0.20, 0.028, 0.026), a1.mul(0.5).add(a2.mul(0.5))), vec3(0.42, 0.38, 0.32), th.mul(0.55)).mul(weave.mul(0.10).add(1)).mul(mix(float(0.75), 1.2, fz)), rough: float(0.94), side: THREE.DoubleSide, normalW: normalWorld });
    this.drawn = [...this.arm.children];
    put(roll(0.165, 0.052, 0.0465, 0.0435, 21), cloth); put(roll(0.196, 0.30, 0.0520, 0.0500, 33), cloth); this.root.add(this.arm); this.root.visible = false;
  }
  /** Places the wrist at `grip` in `parent`'s axes; the elbow hangs from the shoulder of whoever is looking. */
  hold(parent: THREE.Object3D | null, g: Grip, cam: THREE.Camera, at?: THREE.Vector3): void {
    this.root.visible = true; for (const [n, h] of this.hands) h.visible = n === g.pose; const h = this.hands.get(g.pose) ?? this.bare;
    this.m.compose(_p.copy(g.at), _q.setFromEuler(g.rot), _one); if (at) this.m.setPosition(_p.add(at)); if (parent) { parent.updateWorldMatrix(true, false); this.m.premultiply(parent.matrixWorld); }
    this.m.decompose(h.position, h.quaternion, this.s); h.scale.setScalar(h.userData.scan ? HAND : 1);
    // forearm: z axis runs wrist -> elbow, blended with the hand's own axis so the wrist never folds past what a wrist can do
    this.p.set(0.40, -0.52, 0.02).applyQuaternion(_q.setFromEuler(_e.set(0, new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ').y, 0))).add(cam.position).sub(h.position).normalize();
    const hz = _z.set(0, 0, 1).applyQuaternion(h.quaternion), lim = 0.95, a = Math.acos(Math.max(-1, Math.min(1, hz.dot(this.p)))); if (a > lim) this.p.lerp(hz, 1 - lim / a).normalize();
    const up = _u.set(0, 1, 0).applyQuaternion(h.quaternion), x = _x.crossVectors(up, this.p).normalize(); up.crossVectors(this.p, x); this.q.setFromRotationMatrix(_m.makeBasis(x, up, this.p)); this.arm.position.copy(h.position); this.arm.quaternion.copy(this.q);
    if (h.userData.scan) this.arm.scale.set(1.07, 1.09, 1); else this.arm.scale.setScalar(1);   // the scanned wrist is a little thicker than the sculpted one
    if (this.rig) this.pose(g, up);
  }
  /** The skinned arm: the hand bone exactly where the grip puts the hand, the forearm swung (and twisted) round the wrist toward the elbow, the fingers in the grip's pose. */
  private pose(g: Grip, handUp: THREE.Vector3): void {
    const R = this.rig!; for (const h of this.hands.values()) h.visible = false; for (const o of this.drawn) o.visible = false;
    const G = this.m, wrist = _w.setFromMatrixPosition(G);
    // forearm frame at rest (wrist at the origin, z toward the elbow) and the one wanted now (z along this.p, y as close to the back of the hand as it can be)
    const z0 = _a.copy(R.elbow).normalize(), y0 = _b.set(0, 1, 0).addScaledVector(z0, -z0.y).normalize(), x0 = _c.crossVectors(y0, z0);
    const r0 = _m0.makeBasis(x0, y0, z0), z1 = this.p, y1 = _d.copy(handUp).addScaledVector(z1, -handUp.dot(z1)).normalize(), x1 = _f.crossVectors(y1, z1), r1 = _m1.makeBasis(x1, y1, z1);
    const T = _m2.copy(r1).multiply(r0.transpose()).setPosition(wrist);
    const set = (name: string, W: THREE.Matrix4): void => { const b = R.bone.get(name); if (!b) return; const pw = b.parent ? b.parent.matrixWorld : _I; _m3.copy(pw).invert().multiply(W).decompose(b.position, b.quaternion, b.scale); b.updateMatrixWorld(false); };
    for (const n of ['defarmlowerr', 'defforearmupperr', 'defforearmlowerr']) set(n, _m4.copy(T).multiply(R.rest.get(n)!));
    set('defhandr', _m4.copy(G).multiply(R.rest.get('defhandr')!));
    const P = R.poses[g.pose === 'puño' ? 'puno' : g.pose] ?? {};
    for (const [n, b] of R.bone) { if (!n.startsWith('deff') && !n.startsWith('defpalm')) continue; const q = P[n]; b.quaternion.copy(R.quat.get(n)!); if (q) b.quaternion.multiply(_qq.set(q[1]!, q[2]!, q[3]!, q[0]!)); }
    R.bone.get('defhandr')!.updateMatrixWorld(true);
  }
  hide(): void { this.root.visible = false; }
}
const _w = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3(), _m0 = new THREE.Matrix4(), _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _m3 = new THREE.Matrix4(), _m4 = new THREE.Matrix4(), _I = new THREE.Matrix4(), _qq = new THREE.Quaternion();
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _one = new THREE.Vector3(1, 1, 1), _z = new THREE.Vector3(), _u = new THREE.Vector3(), _x = new THREE.Vector3(), _m = new THREE.Matrix4(), _e = new THREE.Euler();
