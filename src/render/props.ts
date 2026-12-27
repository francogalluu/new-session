import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Scanned props from Poly Haven (CC0, see docs/ASSETS.md), loaded as glTF from public/models/props/<id>/<id>.gltf. */
const cache = new Map<string, Promise<THREE.Group>>();
export function prop(id: string): Promise<THREE.Group> {
  let p = cache.get(id);
  if (!p) { p = new GLTFLoader().loadAsync(id.endsWith('.glb') ? `${import.meta.env.BASE_URL}models/props/${id}` : `${import.meta.env.BASE_URL}models/props/${id}/${id}.gltf`).then((g) => { g.scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.castShadow = m.receiveShadow = true; for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshPhysicalMaterial[]) if (mt.transmission > 0) { mt.transmission = 0; mt.transparent = true; mt.opacity = 0.78; mt.roughness = Math.min(mt.roughness, 0.08); mt.depthWrite = false; } }); return g.scene; }); cache.set(id, p); }
  return p;
}
/** One named node of a prop, detached and centred on its own footprint. */
export async function propPart(id: string, name: string): Promise<THREE.Object3D | null> {
  const s = await prop(id), o = s.getObjectByName(name); if (!o) return null; const c = o.clone(true); c.position.set(0, 0, 0); return c;
}
/** Where one copy of a prop goes: position, turn (euler), uniform scale. */
export interface Spot3 { p: [number, number, number]; r?: [number, number, number]; s?: number; }
/**
 * Many copies of a small prop in as few draws as it has materials. `mat` may swap the loaded material (the shop needs its own light on it).
 * The returned group holds InstancedMeshes; `userData.n` keeps the full count so a game rule may show fewer.
 */
export async function propCopies(id: string, spots: Spot3[], mat: (m: THREE.MeshStandardMaterial) => THREE.Material = (m) => m, cast = true): Promise<THREE.Group> {
  const src = await prop(id), out = new THREE.Group(), M = new THREE.Matrix4(), L = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), a = new THREE.Vector3(), b = new THREE.Vector3(); src.updateMatrixWorld(true);
  src.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const im = new THREE.InstancedMesh(m.geometry, mat(m.material as THREE.MeshStandardMaterial), spots.length); L.copy(m.matrixWorld);
    spots.forEach((k, i) => { const s = k.s ?? 1; im.setMatrixAt(i, M.compose(a.set(...k.p), q.setFromEuler(e.set(...(k.r ?? [0, 0, 0]))), b.set(s, s, s)).multiply(L)); }); im.castShadow = cast; im.receiveShadow = true; im.frustumCulled = false; im.userData.n = spots.length; out.add(im); });
  return out;
}
