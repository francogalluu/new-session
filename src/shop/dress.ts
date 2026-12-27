/** Downloaded models standing in the shop (docs/ASSETS.md, "Butcher shop"). The builders ask `kit.has(id)` and keep their hand-made version for anything that did not arrive. */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ShopMats, ScanLook } from './mats';

type V3 = [number, number, number];
export interface Put { at: V3; rot?: V3 | THREE.Quaternion; s?: number | V3; tint?: V3; }
/** file: glb of public/models/props/tienda. mid: origin in the middle of the body instead of under it. The rest corrects the photo's colour and finish for this room. */
const LIST: Record<string, ScanLook & { file?: string; mid?: boolean; cast?: boolean }> = {
  tomate: { mid: true, gain: [0.95, 0.72, 0.62], rough: 0.24 }, lechuga: { gain: [0.92, 0.96, 0.80], rough: 0.46 }, morron_rojo: { mid: true, gain: [1.0, 0.8, 0.75], rough: 0.20 }, morron_verde: { mid: true, gain: [0.72, 0.62, 0.66], rough: 0.22 }, ajo: { mid: true, rough: 0.6 }, cebolla: { mid: true, rough: 0.42 }, limon: { mid: true, rough: 0.42 },
  pan: { gain: [1.0, 0.92, 0.80], rough: 0.80 }, lena_0: { file: 'lena', mid: true, rough: 0.9 }, lena_1: { file: 'lena', mid: true, rough: 0.9 }, lena_2: { file: 'lena', mid: true, rough: 0.9 }, lena_3: { file: 'lena', mid: true, rough: 0.9 }, lena_4: { file: 'lena', mid: true, rough: 0.9 },
  cajon: { gain: [1.05, 1.0, 0.92], rough: 0.85 }, perejil: { gain: [0.34, 0.42, 0.26], rough: 0.5 }, registradora: {}, escoba: {}, reloj: {}, termo: {}, mate: { rough: 0.5 }, virgen: { rough: 0.45 }, radio: {}, canasta: { gain: [1.7, 1.45, 1.15], rough: 0.8 }, cuchilla: {}, cuchillos_0: { file: 'cuchillos', mid: true }, cuchillos_1: { file: 'cuchillos', mid: true }, cuchillos_2: { file: 'cuchillos', mid: true }, bolsa: {},
};
interface Part { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial; local: THREE.Matrix4; }
const files = new Map<string, Promise<THREE.Group | null>>();
const file = (n: string): Promise<THREE.Group | null> => { let p = files.get(n); if (!p) { p = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/props/tienda/${n}.glb`).then((g) => { g.scene.updateMatrixWorld(true); return g.scene; }).catch((e) => { console.warn('shop prop', n, e); files.delete(n); return null; }); files.set(n, p); } return p; };

export class Kit {
  private parts = new Map<string, Part[]>(); private spots = new Map<string, { m: THREE.Matrix4; tint?: V3 }[]>();
  static async load(): Promise<Kit> {
    const k = new Kit(); await Promise.all(Object.entries(LIST).map(async ([id, o]) => {
      const g = await file(o.file ?? id), src = g && o.file ? g.getObjectByName(id) : g; if (!src) return; const out: Part[] = [], b = new THREE.Box3().setFromObject(src), c = b.getCenter(new THREE.Vector3()), shift = o.mid ? new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z) : new THREE.Matrix4();
      src.traverse((q) => { const m = q as THREE.Mesh; if (m.isMesh) out.push({ geo: m.geometry, mat: m.material as THREE.MeshStandardMaterial, local: shift.clone().multiply(m.matrixWorld) }); }); if (out.length) k.parts.set(id, out);
    })); return k;
  }
  has(id: string): boolean { return this.parts.has(id); }
  /** One more copy of `id`, placed inside `frame` (Props.frame: where the builder is working). */
  put(id: string, frame: THREE.Matrix4, o: Put): void {
    const s = o.s ?? 1, r = o.rot ?? [0, 0, 0], q = r instanceof THREE.Quaternion ? r : new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), m = new THREE.Matrix4().compose(new THREE.Vector3(...o.at), q, typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s)).premultiply(frame);
    const l = this.spots.get(id); if (l) l.push({ m, tint: o.tint }); else this.spots.set(id, [{ m, tint: o.tint }]);
  }
  /** Plain float copy of the first mesh, in metres: for shapes that take the shop's own material. */
  geometry(id: string): THREE.BufferGeometry | null {
    const p = this.parts.get(id)?.[0]; if (!p) return null; const g = new THREE.BufferGeometry(), v = new THREE.Vector3(), n3 = new THREE.Matrix3().getNormalMatrix(p.local), P = p.geo.attributes.position!, N = p.geo.attributes.normal, a = new Float32Array(P.count * 3), b = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(p.local).toArray(a, i * 3); if (N) v.fromBufferAttribute(N, i).applyMatrix3(n3).normalize().toArray(b, i * 3); } g.setAttribute('position', new THREE.BufferAttribute(a, 3)); g.setAttribute('normal', new THREE.BufferAttribute(b, 3)); if (p.geo.index) g.setIndex(p.geo.index.clone()); if (N) return g; g.deleteAttribute('normal'); const w = mergeVertices(g, 1e-5); w.computeVertexNormals(); return w;
  }
  /** All copies asked for so far, one instanced draw per model and material, lit by the shop. */
  build(S: ShopMats): THREE.Group {
    const out = new THREE.Group(), done = new Map<THREE.Material, THREE.Material>(), M = new THREE.Matrix4(), col = new THREE.Color();
    for (const [id, l] of this.spots) for (const p of this.parts.get(id) ?? []) {
      const look = LIST[id]!; let mat = done.get(p.mat); if (!mat) { mat = S.scan(p.mat, look); done.set(p.mat, mat); }
      const im = new THREE.InstancedMesh(p.geo, mat, l.length); l.forEach((k, i) => im.setMatrixAt(i, M.multiplyMatrices(k.m, p.local))); if (l.some((k) => k.tint)) l.forEach((k, i) => im.setColorAt(i, col.setRGB(...(k.tint ?? [1, 1, 1])))); im.castShadow = look.cast !== false; im.receiveShadow = true; im.computeBoundingSphere(); out.add(im);
    } this.spots.clear(); return out;
  }
}
