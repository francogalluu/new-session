import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import { meatScans, type Scan } from './meatscans';

const { texture, vec2, vec3, float, mix, modelNormalMatrix, smoothstep, positionGeometry } = tsl;

/** A model made and baked offline in Blender (`tools/blender/*.py`): a light mesh plus colour, object-space normal and ambient occlusion maps. */
export interface Baked { geo: THREE.BufferGeometry; color: THREE.Texture; normal: THREE.Texture; ao: THREE.Texture }

const tex = (url: string, srgb: boolean): Promise<THREE.Texture> => new Promise((ok, fail) => new THREE.TextureLoader().load(url, (t) => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = false; t.generateMipmaps = true; t.anisotropy = 4; ok(t); }, undefined, fail));

/** Loads `models/<name>.bin` and its maps, next to the page. Rejects if any file is missing, so callers can fall back to their procedural version. */
const cache = new Map<string, Promise<Baked>>();
export function loadBaked(name: string): Promise<Baked> { let p = cache.get(name); if (!p) { p = fetchBaked(name); p.catch(() => cache.delete(name)); cache.set(name, p); } return p; }
async function fetchBaked(name: string): Promise<Baked> {
  const base = `${import.meta.env.BASE_URL}models/${name}`;
  const [buf, color, normal, ao] = await Promise.all([fetch(`${base}.bin`).then((r) => { if (!r.ok) throw new Error(`${name}.bin ${r.status}`); return r.arrayBuffer(); }), tex(`${base}_color.webp`, true), tex(`${base}_normal.jpg`, false), tex(`${base}_ao.webp`, false)]);
  const [nv, ni] = new Uint32Array(buf, 0, 2) as unknown as [number, number]; let o = 8;
  const f32 = (n: number): Float32Array => { const a = new Float32Array(buf, o, n); o += n * 4; return a; };
  const P = f32(nv * 3), Nn = f32(nv * 3), U = f32(nv * 2), I = new Uint16Array(buf, o, ni);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(Nn, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(U, 2)); geo.setIndex(new THREE.BufferAttribute(I, 1)); geo.computeBoundingSphere();
  return { geo, color, normal, ao };
}

/** Material inputs for raw meat (the normal map is in Blender's object space, z up, turned here to the game's y up) baked this way: wet lean is glossier than fat, the occlusion darkens the creases between the ribs. */
export function rawMeatInputs(b: Baked): { color: N; rough: N; normalW: N; ao: N } {
  const c0 = texture(b.color).rgb, t = texture(b.normal).xyz.mul(2).sub(1), n0 = vec3(t.x, t.z, t.y.negate()), ao = texture(b.ao).r, fat = smoothstep(0.18, 0.40, c0.g.div(c0.r.max(0.02)));
  // photo-scan detail (meatscans.ts) laid on from the front: grain and wet flecks on the lean, streaks in the fat
  const S = meatScans(), p = positionGeometry.xy.mul(0.55), at = (s: Scan): N => p.div(s.tile).mul(vec2(1, -1)).add(vec2(0.31, 0.17)), lum = vec3(0.2126, 0.7152, 0.0722);   /* hung pieces are seen from metres away: a coarser repeat, read twice */
  const two = (s: Scan): N => mix(texture(s.c, at(s)), texture(s.c, at(s).mul(vec2(0.71, 0.77)).add(vec2(0.47, 0.29))), 0.5);
  const rat = (s: Scan): N => { const r = two(s).rgb.div(vec3(s.mean.x, s.mean.y, s.mean.z)), l = r.dot(lum); return mix(vec3(l, l, l), r, 0.5).clamp(0.3, 2.6); };
  const d = mix(rat(S.fibra), rat(S.grasa), fat), nd = mix(texture(S.fibra.n, at(S.fibra)).xy, texture(S.grasa.n, at(S.grasa)).xy, fat).mul(2).sub(1).mul(0.55);
  const c = c0.mul(mix(vec3(1, 1, 1), d, 0.6)), n = n0.add(vec3(nd.x, nd.y.negate(), 0).mul(n0.z.abs())).normalize();
  return { color: c.mul(mix(float(0.8), 1, ao)), rough: mix(float(0.34), 0.55, fat).sub(smoothstep(1.3, 2.0, d.dot(lum)).mul(0.12)), normalW: modelNormalMatrix.mul(n).normalize(), ao };
}
