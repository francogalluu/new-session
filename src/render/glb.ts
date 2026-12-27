import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Loads the .glb files of public/models. tools/optimizar.py stores positions, normals, uv and weights as small integers; here they become plain floats again,
 * in the units and with the bind matrices the exporter wrote, so whoever uses the model never knows. Files that never went through the tool load just the same.
 */
/** Pictures inside a .glb arrive as blob: addresses. Where the page's policy forbids fetching those, an <img> still may. */
class Pictures extends THREE.ImageBitmapLoader {
  override load(url: string, ok?: (b: ImageBitmap) => void, prog?: (e: ProgressEvent) => void, bad?: (e: unknown) => void): undefined {
    super.load(url, ok, prog, () => { const i = new Image(); i.onload = () => createImageBitmap(i, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then((b) => ok?.(b), bad); i.onerror = (e) => bad?.(e); i.src = url; }); return undefined;
  }
}
const plain = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute => { const o = new Float32Array(a.count * a.itemSize); for (let i = 0, k = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) o[k++] = a.getComponent(i, c); return new THREE.BufferAttribute(o, a.itemSize); };
function unpack(root: THREE.Object3D): void {
  const back = new Map<THREE.Skeleton, THREE.Matrix4>(), seen = new Set<THREE.BufferGeometry>();
  root.traverse((n) => {
    const m = n as THREE.SkinnedMesh; if (!m.isMesh) return; const g = m.geometry, q = g.userData.q as [number, number, number, number] | undefined;
    if (!seen.has(g)) { seen.add(g); for (const [k, a] of Object.entries(g.attributes)) if ((a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || (a.normalized && k !== 'color')) g.setAttribute(k, plain(a as THREE.BufferAttribute)); if (q) { const p = g.attributes.position!.array as Float32Array; for (let i = 0; i < p.length; i++) p[i] = p[i]! * q[0] + q[1 + (i % 3)]!; g.computeBoundingBox(); g.computeBoundingSphere(); } }
    if (!q) return; if (m.isSkinnedMesh) { m.boundingBox = null; m.boundingSphere = null; back.set(m.skeleton, new THREE.Matrix4().makeScale(q[0], q[0], q[0]).setPosition(q[1], q[2], q[3]).invert()); } else { m.position.set(0, 0, 0); m.scale.setScalar(1); m.updateMatrix(); }
  });
  for (const [s, M] of back) for (const b of s.boneInverses) b.multiply(M);
}
/** A multi-material mesh loads as a group that carries the node's transform; its parts hold none of their own. */
const cache = new Map<string, Promise<THREE.Group>>();
/** `url` is relative to the page. The same file is fetched and read once; callers that change it must clone it. */
export function loadGlb(url: string): Promise<THREE.Group> {
  let p = cache.get(url);
  if (!p) { p = new GLTFLoader().register((parser) => { const l = new Pictures(); l.setOptions({ premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); (parser as unknown as { textureLoader: THREE.Loader }).textureLoader = l; return { name: 'asador-pictures' }; }).loadAsync(import.meta.env.BASE_URL + url).then((g) => { unpack(g.scene); return g.scene; }); p.catch(() => cache.delete(url)); cache.set(url, p); }
  return p;
}
