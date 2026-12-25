import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';

const { texture, vec3, float, mix, modelNormalMatrix, smoothstep } = tsl;

/** A model made and baked offline in Blender (`tools/blender/*.py`): a light mesh plus colour, object-space normal and ambient occlusion maps. */
export interface Baked { geo: THREE.BufferGeometry; color: THREE.Texture; normal: THREE.Texture; ao: THREE.Texture }

const tex = (url: string, srgb: boolean): Promise<THREE.Texture> => new Promise((ok, fail) => new THREE.TextureLoader().load(url, (t) => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = false; t.generateMipmaps = true; t.anisotropy = 4; ok(t); }, undefined, fail));

/** Loads `models/<name>.bin` and its maps, next to the page. Rejects if any file is missing, so callers can fall back to their procedural version. */
export async function loadBaked(name: string): Promise<Baked> {
  const base = `${import.meta.env.BASE_URL}models/${name}`;
  const [buf, color, normal, ao] = await Promise.all([fetch(`${base}.bin`).then((r) => { if (!r.ok) throw new Error(`${name}.bin ${r.status}`); return r.arrayBuffer(); }), tex(`${base}_color.jpg`, true), tex(`${base}_normal.png`, false), tex(`${base}_ao.jpg`, false)]);
  const [nv, ni] = new Uint32Array(buf, 0, 2) as unknown as [number, number]; let o = 8;
  const f32 = (n: number): Float32Array => { const a = new Float32Array(buf, o, n); o += n * 4; return a; };
  const P = f32(nv * 3), Nn = f32(nv * 3), U = f32(nv * 2), I = new Uint16Array(buf, o, ni);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(U, 2)); geo.setIndex(new THREE.BufferAttribute(I, 1)); geo.computeBoundingSphere();
  return { geo, color, normal, ao };
}

/** Material inputs for raw meat (the normal map is in Blender's object space, z up, turned here to the game's y up) baked this way: wet lean is glossier than fat, the occlusion darkens the creases between the ribs. */
export function rawMeatInputs(b: Baked): { color: N; rough: N; normalW: N; ao: N } {
  const c = texture(b.color).rgb, t = texture(b.normal).xyz.mul(2).sub(1), n = vec3(t.x, t.z, t.y.negate()), ao = texture(b.ao).r, fat = smoothstep(0.18, 0.40, c.g.div(c.r.max(0.02)));
  return { color: c.mul(mix(float(0.8), 1, ao)), rough: mix(float(0.34), 0.55, fat), normalW: modelNormalMatrix.mul(n).normalize(), ao };
}
