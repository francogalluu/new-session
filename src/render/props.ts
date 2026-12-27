import * as THREE from 'three/webgpu';
import { loadGlb } from './glb';

/** Scanned props from Poly Haven (CC0, see docs/ASSETS.md), loaded from public/models/props/<id>.glb. */
const cache = new Map<string, Promise<THREE.Group>>();
export function prop(id: string): Promise<THREE.Group> {
  let p = cache.get(id);
  if (!p) { p = loadGlb(`models/props/${id.replace(/\.glb$/, '')}.glb`).then((g) => { g.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.castShadow = m.receiveShadow = true; for (const mt of (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshPhysicalMaterial[]) if (mt.transmission > 0) { mt.transmission = 0; mt.transparent = true; mt.opacity = 0.78; mt.roughness = Math.min(mt.roughness, 0.08); mt.depthWrite = false; } }); return g; }); cache.set(id, p); }
  return p;
}
/** One named node of a prop, detached and centred on its own footprint. */
export async function propPart(id: string, name: string): Promise<THREE.Object3D | null> {
  const s = await prop(id), o = s.getObjectByName(name); if (!o) return null; const c = o.clone(true); c.position.set(0, 0, 0); return c;
}
