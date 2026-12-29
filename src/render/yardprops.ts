import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import type { Materials, MatOpts } from './materials';
import { prop, propCopies, type Spot3 } from './props';
import { circle, merge, rbox, sweep, v3 } from './geo';
import { Rng, fbm3 } from '../shared/rng';
import { SUN_DIR } from './lighting';
import { asset, light } from './ligero';
const { vec2, vec3, vec4, float, mix, smoothstep, positionWorld, normalWorld, texture, uv, hash, instanceIndex, attribute, dot, cameraPosition, positionLocal, sin, floor, fract, abs, pow } = tsl;

/** What the yard is made of beyond the grill: scanned walls and lawn, a hedge, trees and creepers made of photographed leaves, the neighbours' roofs, and the clutter of a real patio. Everything here loads from public/models/patio and public/models/props. */
const URL = (f: string) => asset(`models/patio/${f}`);
const S = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);
type V3 = [number, number, number];
async function tex(name: string, srgb = true, wrap: THREE.Wrapping = THREE.RepeatWrapping): Promise<THREE.Texture> {
  const t = await new THREE.TextureLoader().loadAsync(URL(`${name}.webp`)); t.wrapS = t.wrapT = wrap; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t;
}
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.receiveShadow = true; return o; };

// ------------------------------------------------------------------ sky
const blank = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); blank.needsUpdate = true;
const skyMap: N = texture(blank), skyOn: N = tsl.uniform(0);
/** Photographed sky (Poly Haven kloofendal_48d_partly_cloudy_puresky), turned so its sun stands over ours, warmed toward the horizon as late in the day. Falls back to `old` until the file is there. */
export function photoSky(d: N, old: N): N {
  const y = d.y, az = tsl.atan(d.x, d.z).sub(Math.atan2(SUN_DIR.x, SUN_DIR.z)), u = fract(az.div(-6.2831853).add(0.5)), v = tsl.asin(y.clamp(0.004, 1)).div(1.5707963), e = skyMap.sample(vec2(u, v)).level(0).rgb, e2 = e.mul(e).min(0.985), c = e2.div(e2.oneMinus()), sun = dot(d, S).clamp(0, 1);
  const low = pow(smoothstep(0.62, -0.02, y), 1.6), lum = dot(c, vec3(0.3, 0.6, 0.1)); let k = mix(c.mul(vec3(0.94, 1.0, 1.05)), vec3(lum).mul(vec3(1.32, 1.02, 0.76)).add(vec3(0.06, 0.03, 0.0)), low.mul(0.62)).mul(1.45);
  k = k.add(vec3(1.1, 0.62, 0.28).mul(pow(sun, 7)).mul(0.6)).add(vec3(3.0, 2.0, 1.1).mul(pow(sun, 70)));
  return mix(old, k, skyOn);
}
export const loadSky = async (): Promise<void> => { const t = await tex('cielo', false, THREE.ClampToEdgeWrapping); t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; skyMap.value = t; skyOn.value = 1; };

// ------------------------------------------------------------------ scanned surfaces
/** World-projected scan. Reads it twice, `shift` apart, and lets soft patches choose between the two, so no stain comes back at every repeat. */
function scan(m: Materials, c: THREE.Texture, n: THREE.Texture, metres: number, shift: V3, extra: (s: { color: N; p: N; q: N; k: N }) => Partial<MatOpts>, bump = 1): THREE.Material {
  const f = m.box(positionWorld, normalWorld), q = f.q.div(metres), q2 = q.add(vec2(shift[0], shift[1])), k = smoothstep(0.44, 0.56, texture(m.noise.tile, f.q.mul(shift[2])).r), rd = (t: THREE.Texture) => mix(texture(t, q).rgb, texture(t, q2).rgb, k), nx = rd(n).xy.mul(2).sub(1), color = rd(c);
  return m.make({ color, rough: float(0.92), embers: false, spec: false, normalW: m.perturb(normalWorld, f.T, f.B, nx, bump), ...extra({ color, p: positionWorld, q: f.q, k }) });
}
/** Garden walls: old lime over brick at the back, ochre render on the neighbour's side, green with damp near the ground and streaked under the coping. */
export async function yardWalls(m: Materials): Promise<{ back: THREE.Material; side: THREE.Material; block: THREE.Material; tiles: THREE.Material; white: THREE.Material }> {
  const [a, an, b, bn, h, hn, t, tn] = await Promise.all([tex('pared'), tex('pared_n', false), tex('revoque'), tex('revoque_n', false), ...(light.on ? [blank, blank, blank, blank] : [tex('hueco'), tex('hueco_n', false), tex('tejas'), tex('tejas_n', false)])]), nt = m.noise.tile;
  const age = (c: N, q: N, top: number): N => { const n1 = texture(nt, q.mul(0.55)).r, n2 = texture(nt, q.mul(2.7)).r, run = texture(nt, vec2(q.x.mul(2.3), q.y.mul(0.16))).level(1).r, damp = smoothstep(0.75, 0.0, q.y.add(n1.sub(0.5).mul(1.1)).add(n2.sub(0.5).mul(0.35))), drip = smoothstep(top - 1.1, top, q.y).mul(smoothstep(0.50, 0.68, run)); return mix(mix(c, c.mul(vec3(0.42, 0.46, 0.30)).add(vec3(0.004, 0.010, 0.0)), damp.mul(0.80)), c.mul(vec3(0.34, 0.33, 0.31)), drip.mul(0.70)); };
  return {
    back: scan(m, a, an, 1.85, [0.43, 0, 0.21], ({ color, q }) => ({ color: age(color.mul(vec3(1.02, 0.95, 0.84)), q, 2.15) }), 1.1),
    side: scan(m, b, bn, 1.75, [0.37, 0.28, 0.19], ({ color, q }) => ({ color: age(mix(vec3(dot(color, vec3(0.3, 0.6, 0.1))), color, 0.62).mul(vec3(1.10, 1.0, 0.86)), q, 2.15) }), 0.4),
    block: scan(m, h, hn, 1.9, [0.31, 0, 0.17], ({ color, q }) => ({ color: mix(color, color.mul(vec3(0.50, 0.47, 0.45)), smoothstep(0.46, 0.70, texture(nt, vec2(q.x.mul(0.7), q.y.mul(0.13))).r).mul(0.70)).mul(vec3(0.80, 0.95, 1.05)) })),
    tiles: scan(m, t, tn, 2.5, [0.4, 0, 0.13], ({ color, q }) => ({ color: mix(color, vec3(0.11, 0.095, 0.075), smoothstep(0.45, 0.70, texture(nt, q.mul(0.31)).r).mul(0.6)).mul(0.8) })),
    white: scan(m, b, bn, 2.3, [0.37, 0.28, 0.12], ({ color, q }) => ({ color: age(vec3(dot(color, vec3(0.3, 0.6, 0.1))).mul(vec3(1.75, 1.70, 1.58)).min(0.62), q.add(vec2(0, -1.4)), 2.6) }), 0.7),
  };
}
/** Lawn seen from above: a photographed sward, greener where it is watered, worn to earth along the tiles. The blades stand on it. */
export async function lawn(m: Materials): Promise<THREE.Material> {
  const [c, n] = await Promise.all([tex('pasto'), tex('pasto_n', false)]), t = m.noise.tile, p = positionWorld.xz, r1 = vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.y.mul(0.8).sub(p.x.mul(0.6))), k = smoothstep(0.40, 0.60, texture(t, p.mul(0.27)).r), A = mix(texture(c, p.div(1.55)).rgb, texture(c, r1.div(2.1).add(0.37)).rgb, k), nx = mix(texture(n, p.div(1.55)).xy, texture(n, r1.div(2.1).add(0.37)).xy, k).mul(2).sub(1);
  const macro = texture(t, p.mul(0.083)).r.mul(0.6).add(texture(t, p.mul(0.23).add(0.4)).r.mul(0.4)), dry = smoothstep(0.52, 0.76, texture(t, p.mul(0.13).add(0.7)).r), l = dot(A, vec3(0.35, 0.55, 0.1)), lush = vec3(0.50, 0.86, 0.17).mul(l), base = mix(mix(lush, A.mul(vec3(0.66, 0.78, 0.34)), 0.30), vec3(0.92, 0.80, 0.36).mul(l), dry.mul(0.42));
  // bare earth where feet and the broom keep the edge of the paving, and in the shade right under the hedge
  const dx = p.x.sub(3.80), dz = float(-1.50).sub(p.y), off = tsl.max(dx, dz), n2 = texture(t, p.mul(1.3)).r.mul(0.6).add(texture(t, p.mul(5.1)).r.mul(0.4)), edge = smoothstep(0.30, 0.02, off.add(n2.sub(0.5).mul(0.55))), hedge = smoothstep(-4.60, -4.95, p.y.add(n2.sub(0.5).mul(0.4))), soil = mix(vec3(0.050, 0.034, 0.022), vec3(0.135, 0.098, 0.066), n2.mul(0.6).add(l.mul(0.9)));
  return m.make({ color: mix(base.mul(mix(float(0.60), 1.12, macro)), soil, edge.max(hedge).mul(0.85)), rough: float(0.96), normalW: m.perturb(normalWorld, vec3(1, 0, 0), vec3(0, 0, 1), nx, 0.9), embers: false, spec: false, specTint: vec3(0.10) });
}

// ------------------------------------------------------------------ leaves
/** One leaf card: where its middle (or foot) stands, its turn, its size, and which way is out of the plant there. */
export interface Card { p: THREE.Vector3; r: V3; s: number; out: THREE.Vector3; }
interface LeafLook { map: THREE.Texture; nor?: THREE.Texture; tiles: number; tint: (h: N, h2: N) => N; glow?: N; wind: N; time: N; soft?: number; foot?: boolean; cut?: number; dark?: number; }
/** Photographed twigs on slightly cupped cards, one draw for a whole plant. Shading takes most of its normal from the shape of the plant, a third from the leaves themselves; sun behind a leaf shines through it. */
export function leafCards(m: Materials, list: Card[], o: LeafLook): THREE.InstancedMesh {
  const g = new THREE.PlaneGeometry(1, 1, 2, 2), P = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i); P.setXYZ(i, x, y + (o.foot ? 0.5 : 0), 0.10 - 0.42 * (x * x + (o.foot ? 0 : y * y))); } g.computeVertexNormals();
  const out = new Float32Array(list.length * 3), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), sc = new THREE.Vector3(); list.forEach((c, i) => { c.out.toArray(out, i * 3); });
  g.setAttribute('leafOut', new THREE.InstancedBufferAttribute(out, 3));
  const id = float(instanceIndex), h1 = hash(id.add(11)), h2 = hash(id.add(173)), h3 = hash(id.add(911)), T = o.tiles, cell = vec2(floor(h3.mul(T)), floor(fract(h3.mul(T)).mul(T))), q = uv().add(cell).div(T), A = texture(o.map, q), oN = attribute('leafOut', 'vec3').normalize(), v = cameraPosition.sub(positionWorld).normalize();
  let nW: N = mix(normalWorld, oN, o.soft ?? 0.72); if (o.nor) { const f = m.frame(uv()), nn = texture(o.nor, q).xy.mul(2).sub(1); nW = nW.add(f.T.mul(nn.x.mul(0.55))).add(f.B.mul(nn.y.mul(0.55))); } nW = nW.normalize();
  const lit = smoothstep(-0.35, 0.55, dot(oN, S)), thru = pow(dot(v.negate(), S).clamp(0, 1), 3).mul(1.1).add(0.22), col = A.rgb.mul(o.tint(h1, h2)), deep = mix(float(o.dark ?? 0.55), 1, attribute('leafOut', 'vec3').length().sub(0.5).mul(2).clamp(0, 1));
  const mat = m.make({ color: col.mul(deep), opacity: A.a, rough: float(0.62), embers: false, spec: false, specTint: vec3(0.35), side: THREE.DoubleSide, normalW: nW, emissive: col.mul(o.glow ?? vec3(1.5, 1.7, 0.5)).mul(thru).mul(lit).mul(deep).mul(0.85) }) as N; mat.alphaTest = o.cut ?? 0.42;
  const sw = sin(o.time.mul(1.25).add(h1.mul(6.28)).add(positionWorld.x.mul(0.7))).mul(0.010).add(sin(o.time.mul(3.1).add(h2.mul(6.28))).mul(0.0035)).mul(o.wind); mat.positionNode = positionLocal.add(vec3(sw, sw.mul(0.35), sw.mul(0.5)));
  const im = new THREE.InstancedMesh(g, mat, list.length); list.forEach((c, i) => im.setMatrixAt(i, M.compose(c.p, Q.setFromEuler(E.set(c.r[0], c.r[1], c.r[2], 'YXZ')), sc.setScalar(c.s)))); im.castShadow = false; im.receiveShadow = true; im.computeBoundingSphere(); return im;
}
/** A tree from its cloud of bunches (tools/blender/leaf_cards.py): `per` crossed cards for each, facing out of the crown. `out` is shorter than 1 for bunches deep inside, which the shader darkens. */
function crown(cloud: { half: number; p: number[][] }, at: THREE.Vector3, scale: number, turn: number, per: number, seed: number, grow = 1.15): Card[] {
  const r = new Rng(seed), c = Math.cos(turn), s = Math.sin(turn), L: Card[] = [], mid = v3(0, 0, 0), pts = cloud.p.map(([x, y, z, k]) => ({ p: v3((x! * c + z! * s) * scale, y! * scale, (-x! * s + z! * c) * scale), k: k! * scale })); pts.forEach((q) => mid.add(q.p)); mid.divideScalar(pts.length); let R = 0; pts.forEach((q) => { R = Math.max(R, q.p.distanceTo(mid)); });
  for (const { p, k } of pts) { const o = p.clone().sub(mid), d = o.length() / R; o.y += 0.25 * R; o.normalize().multiplyScalar(0.5 + 0.5 * Math.min(1, d * 1.35)); for (let i = 0; i < per; i++) L.push({ p: p.clone().add(at).add(v3(r.gauss(), r.gauss(), r.gauss()).multiplyScalar(k * 0.22)), r: [r.gauss() * 0.45, (i / per) * Math.PI + r.gauss() * 0.4 + seed, r.gauss() * 0.35], s: k * 2.7 * grow * r.range(0.85, 1.25), out: o }); }
  return L;
}
const readCloud = async (n: string) => (await (await fetch(URL(`${n}.json`))).json()) as { half: number; p: number[][] };
const trunk = async (n: string, at: THREE.Vector3, s: number, turn: number): Promise<THREE.Object3D> => { const o = (await prop(`../patio/${n}.glb`)).clone(true); o.position.copy(at); o.scale.setScalar(s); o.rotation.y = turn; o.traverse((c) => { c.castShadow = false; }); return o; };

const NO_CLOUD: { half: number; p: number[][] } = { half: 0, p: [] };
export interface Greenery { time: N; wind: N; quality: number; /** Points on the canes over the wall: x, y, lean. */ canes: V3[]; /** Tips of the bougainvillea. */ santaRita: { p: THREE.Vector3; out: THREE.Vector3 }[]; }
/** Hedge, garden tree, street trees over the wall, creeper and bougainvillea. */
export async function greenery(m: Materials, G: Greenery): Promise<THREE.Group> {
  const g = new THREE.Group(), r = new Rng(808), q = Math.sqrt(G.quality), { time, wind } = G;
  const [lig, ligN, arb, arbN, cal, hie, ca, cc] = await Promise.all([tex('ligustro'), tex('ligustro_n', false), ...(light.on ? [blank, blank, blank, blank, NO_CLOUD, NO_CLOUD] as const : [tex('arbol'), tex('arbol_n', false), tex('calle'), tex('hiedra'), readCloud('arbol'), readCloud('calle')] as const)]);
  for (const t of [lig, arb, cal, hie, ligN, arbN]) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  // --- clipped privet: shoots stand out of a dark, twiggy inside. Clipped by eye, so the top is not quite level and the young shoots have already passed it
  const x0 = 0.55, x1 = 9.38, zc = -5.18, D = 0.50, H = 1.20, bulge = (x: number, y: number) => (fbm3(x * 1.1, y * 1.6, 3, 3, 61) - 0.5) * 0.26, L: Card[] = [], put = (x: number, y: number, z: number, lean: number, yaw: number, roll: number, s: number, o: THREE.Vector3, depth: number) => L.push({ p: v3(x, y, z), r: [lean, yaw, roll], s, out: o.normalize().multiplyScalar(depth) });
  const N1 = Math.round(300 * (x1 - x0) * q); for (let i = 0; i < N1; i++) { const x = r.range(x0, x1), y = H * Math.pow(r.next(), 0.80), deep = r.next(), z = zc + D / 2 + bulge(x, y) - 0.02 - 0.16 * deep; put(x, Math.min(y, H - 0.22) - 0.10, z, 0.35 + r.gauss() * 0.40, r.gauss() * 0.85, r.gauss() * 0.75, r.range(0.24, 0.38), v3(r.gauss() * 0.35, 0.35 + 0.5 * (y / H), 1), 0.5 + 0.5 * (1 - deep) * (0.35 + 0.65 * y / H)); }
  const N2 = Math.round(120 * (x1 - x0) * q); for (let i = 0; i < N2; i++) { const x = r.range(x0, x1), z = zc + r.range(-D / 2, D / 2 + 0.05), tall = r.next() < 0.05; put(x, H - 0.21 + bulge(x * 1.3, z) * 0.35 + (tall ? 0.10 : 0), z, r.gauss() * 0.35, r.next() * 6.283, r.gauss() * 0.40, r.range(0.22, 0.34), v3(r.gauss() * 0.3, 1.6, r.gauss() * 0.3 + (z > zc + 0.1 ? 0.5 : 0)), 1); }
  for (let i = 0; i < 90 * q; i++) { const y = H * r.next(); put(x0 - 0.02 + 0.10 * r.next(), y - 0.12, zc + r.range(-D / 2, D / 2), r.gauss() * 0.4, Math.PI / 2 + r.gauss() * 0.7, 0.3 + r.gauss() * 0.6, r.range(0.24, 0.36), v3(-1, 0.4, r.gauss() * 0.3), 0.7 + 0.3 * y / H); }
  g.add(leafCards(m, L, { map: lig, nor: ligN, tiles: 2, foot: true, time, wind, soft: 0.70, cut: 0.38, dark: 0.22, glow: vec3(0.85, 1.25, 0.35), tint: (h, h2) => mix(vec3(0.30, 0.52, 0.24), mix(vec3(0.42, 0.70, 0.30), vec3(0.72, 0.92, 0.40), h2.mul(h2)), h) }));
  const nt = m.noise.tile, w = positionWorld, core = m.make({ color: mix(vec3(0.004, 0.006, 0.002), vec3(0.020, 0.030, 0.009), smoothstep(0.45, 0.7, texture(nt, w.xy.mul(7)).r).mul(smoothstep(0, 1, w.y))), rough: float(1), embers: false, spec: false, specTint: vec3(0.02) }), body = new THREE.BoxGeometry(x1 - x0 - 0.16, H - 0.16, D - 0.26, 60, 6, 1), bp = body.attributes.position as THREE.BufferAttribute; for (let i = 0; i < bp.count; i++) { const z = bp.getZ(i); if (z > 0) bp.setZ(i, z + bulge(bp.getX(i) + (x0 + x1) / 2, bp.getY(i) + H / 2) - 0.02); } body.computeVertexNormals(); g.add(mesh(body, core, (x0 + x1) / 2, (H - 0.16) / 2, zc));
  if (light.on) return g;   // the hedge is all the express camera sees
  // --- the tree that shades the table
  const tp = v3(5.9, -0.06, -4.15), ts = 1.0, tt = 2.1, leafy = (h: N, h2: N) => mix(vec3(0.62, 0.78, 0.42), vec3(1.18, 1.22, 0.62), h.mul(0.6).add(h2.mul(h2).mul(0.4)));
  g.add(await trunk('arbol_tronco', tp, ts, tt)); g.add(leafCards(m, crown(ca, tp, ts, tt, G.quality > 0.6 ? 3 : 2, 21, 1.40), { map: arb, nor: arbN, tiles: 2, time, wind, soft: 0.55, dark: 0.30, glow: vec3(2.4, 2.5, 0.7), tint: leafy }));
  // --- over the wall: a jacaranda still in bloom, a plain green one, both across the street
  for (const [x, z, s, turn, violet] of [[8.6, -15.5, 0.92, 0.6, 1], [2.2, -19.5, 0.95, 2.9, 0], [15.5, -9.5, 0.80, 4.2, 0]] as const) {
    const at = v3(x, -0.4, z); g.add(await trunk('calle_tronco', at, s, turn)); const c = crown(cc, at, s, turn, 2, 31 + x, 1.25);
    g.add(leafCards(m, c, { map: cal, tiles: 2, time, wind, soft: 0.80, dark: 0.5, cut: 0.30, glow: violet ? vec3(0.6, 0.5, 0.9) : undefined, tint: violet ? (h, h2) => mix(vec3(0.60, 0.78, 0.45), vec3(0.98, 0.66, 3.0), smoothstep(0.16, 0.30, h2)).mul(mix(float(0.55), 1.0, h)) : (h) => mix(vec3(0.62, 0.80, 0.50), vec3(1.05, 1.15, 0.62), h) }));
  }
  // --- creeper flat on the plaster, thinning toward the tips of its canes
  const iv: Card[] = G.canes.map(([x, y, d], i) => ({ p: v3(x + r.gauss() * 0.05, y + r.gauss() * 0.04, -5.492 + 0.035 * r.next()), r: [r.gauss() * 0.22, r.gauss() * 0.28, d + r.gauss() * 1.2] as V3, s: r.range(0.22, 0.34), out: v3(r.gauss() * 0.3, 0.4, 1).normalize().multiplyScalar(0.72 + 0.28 * ((i * 7) % 5) / 4) }));
  g.add(leafCards(m, iv, { map: hie, tiles: 2, time, wind: wind.mul(0.4), soft: 0.78, dark: 0.45, tint: (h, h2) => mix(vec3(0.55, 0.70, 0.45), vec3(1.05, 1.05, 0.55), h.mul(h2)) }));
  // --- santa rita: papery bracts in heavy sprays, green only near the canes
  const sr: Card[] = [], gr: Card[] = []; for (const { p, out } of G.santaRita) for (let i = 0; i < 5; i++) { const o = out.clone().multiplyScalar(0.6).add(v3(r.gauss() * 0.5, 0.45, 0.7)), t = r.next() < 0.70; (t ? sr : gr).push({ p: p.clone().add(v3(r.gauss() * 0.11, r.gauss() * 0.09 - 0.05, r.gauss() * 0.10 + (t ? 0.05 : -0.03))), r: [r.gauss() * 0.7, r.next() * 6.283, r.gauss() * 0.8], s: r.range(0.17, 0.30), out: o.normalize().multiplyScalar(t ? 0.8 + 0.2 * r.next() : 0.65) }); }
  if (sr.length) { g.add(leafCards(m, sr, { map: arb, nor: arbN, tiles: 2, time, wind, soft: 0.6, dark: 0.5, glow: vec3(1.4, 1.1, 1.3), tint: (h, h2) => mix(vec3(3.9, 0.22, 1.75), vec3(5.4, 0.50, 2.9), h).mul(mix(float(0.75), 1.15, h2)) })); g.add(leafCards(m, gr, { map: arb, nor: arbN, tiles: 2, time, wind, soft: 0.6, dark: 0.45, tint: leafy })); }
  return g;
}

// ------------------------------------------------------------------ beyond the walls
/** The block behind: a house still waiting for its upper floor (bare hollow brick, columns with their iron sticking out, the water tank on its stand), another with a tiled roof, the street's pole and its wires. */
export async function neighbours(m: Materials, W: Awaited<ReturnType<typeof yardWalls>>): Promise<THREE.Group> {
  const g = new THREE.Group(), r = new Rng(66), add = (geo: THREE.BufferGeometry, mt: THREE.Material, x: number, y: number, z: number) => { const o = mesh(geo, mt, x, y, z); g.add(o); return o; }, box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d), nt = m.noise.tile, p = positionWorld;
  const cement = m.make({ color: vec3(0.30, 0.285, 0.26).mul(mix(float(0.62), 1.2, texture(nt, vec2(p.x.add(p.z).mul(0.6), p.y.mul(0.5))).r)), rough: float(0.95), embers: false, spec: false }), rust = m.make({ color: vec3(0.16, 0.062, 0.028), rough: float(0.8), embers: false }), dark = m.make({ color: vec3(0.015, 0.017, 0.019), rough: float(0.12), embers: false }), frame = m.make({ color: vec3(0.62, 0.61, 0.58), rough: float(0.5), embers: false }), wire = m.make({ color: vec3(0.012), rough: float(0.6), embers: false });
  // unfinished house, left
  const X = -1.6, Z = -11.2, w = 6.2, d = 5.0, h1 = 3.05, h2 = 2.55, zf = Z + d / 2; add(box(w, h1, d), W.white, X, h1 / 2, Z); add(box(w + 0.16, 0.20, d + 0.16), cement, X, h1 + 0.10, Z); add(box(w - 2.0, h2, d - 0.3), W.block, X - 0.95, h1 + 0.20 + h2 / 2, Z - 0.05); add(box(w - 1.9, 0.16, d - 0.2), cement, X - 0.95, h1 + 0.28 + h2, Z - 0.05);
  const rods: THREE.BufferGeometry[] = []; for (const [cx, top] of [[X + w / 2 - 0.16, 0.95], [X + w / 2 - 1.75, h2 + 0.55], [X - w / 2 + 0.16, h2 + 0.55]] as const) { add(box(0.22, top, 0.22), cement, cx, h1 + 0.2 + top / 2, zf - 0.13); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) { const y = h1 + 0.2 + top, l = r.range(0.45, 0.62); rods.push(sweep(circle(0.009, 5), [v3(cx + a * 0.07, y, zf - 0.13 + b * 0.07), v3(cx + a * 0.07 + r.gauss() * 0.012, y + l * 0.6, zf - 0.13 + b * 0.07), v3(cx + a * 0.07 + r.gauss() * 0.05, y + l, zf - 0.13 + b * 0.07 + r.gauss() * 0.03)], v3(1, 0, 0))); } } add(merge(rods), rust, 0, 0, 0);
  // window with its iron frame, half-lowered blind
  const wx = X - 0.35, wy = h1 + 1.45; add(box(1.30, 1.10, 0.05), frame, wx, wy, zf - 0.19); add(box(1.18, 0.98, 0.06), dark, wx, wy, zf - 0.185); add(box(0.04, 0.98, 0.07), frame, wx, wy, zf - 0.18); add(box(1.18, 0.36, 0.075), frame, wx, wy + 0.31, zf - 0.18); add(box(1.42, 0.07, 0.16), cement, wx, wy - 0.59, zf - 0.13);
  // tiled house, right
  const X2 = 13.6, Z2 = -2.6, w2 = 5.2, d2 = 7.2, e = 2.75, rg = 1.25; add(box(w2, e, d2), W.white, X2, e / 2, Z2); const roof = new THREE.BufferGeometry(), ov = 0.35, xa = X2 - w2 / 2 - ov, xb = X2 + w2 / 2 + ov, za = Z2 - d2 / 2 - ov, zb = Z2 + d2 / 2 + ov, y0 = e - 0.10, yr = e + rg; roof.setAttribute('position', new THREE.Float32BufferAttribute([xa, y0, za, xa, y0, zb, X2, yr, zb, X2, yr, za, X2, yr, za, X2, yr, zb, xb, y0, zb, xb, y0, za, xa + ov, e, za + ov, X2, yr - 0.1, za + ov, xb - ov, e, za + ov, xa + ov, e, zb - ov, xb - ov, e, zb - ov, X2, yr - 0.1, zb - ov], 3)); roof.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]); roof.computeVertexNormals(); add(roof, W.tiles, 0, 0, 0); const gab = roof.clone(); gab.setIndex([8, 9, 10, 11, 12, 13]); gab.computeVertexNormals(); add(gab, W.white, 0, 0, 0); add(box(0.55, 1.0, 0.55), W.white, X2 + 0.6, yr + 0.1, Z2 - 1.4); add(box(0.68, 0.07, 0.68), cement, X2 + 0.6, yr + 0.63, Z2 - 1.4);
  const [tank, air, pole] = await Promise.all([prop('tanque.glb'), prop('aire.glb'), prop('../patio/poste.glb')]);
  // water tanks on cement stands
  for (const [x, y, z, s] of [[X + w / 2 - 0.85, h1 + 0.2, Z + 0.7, 0.92], [X2 - 0.2, yr - 0.15, Z2 + 2.2, 0.85]] as const) { const sy = 0.55; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) add(box(0.14, sy, 0.14), cement, x + a * 0.42, y + sy / 2, z + b * 0.42); add(box(1.2, 0.09, 1.2), cement, x, y + sy + 0.045, z); const t = tank.clone(true); t.position.set(x, y + sy + 0.09, z); t.scale.setScalar(s); t.rotation.y = x; g.add(t); }
  const a1 = air.clone(true); a1.position.set(X - 2.1, h1 + 0.55, zf - 0.02); g.add(a1);
  // aerial on the unfinished roof
  { const y = h1 + 0.36 + h2, A: THREE.BufferGeometry[] = [], c = circle(0.012, 5), ax = X - 2.3, az = Z + 0.6; A.push(sweep(c, [v3(ax, y, az), v3(ax + 0.02, y + 1.9, az)], v3(1, 0, 0))); A.push(sweep(c, [v3(ax - 0.75, y + 1.8, az), v3(ax + 0.65, y + 1.86, az)])); for (let i = 0; i < 8; i++) { const l = 0.42 - i * 0.032, x = ax - 0.68 + i * 0.17, yy = y + 1.8 + i * 0.007; A.push(sweep(circle(0.006, 4), [v3(x, yy, az - l), v3(x, yy, az + l)])); } add(merge(A), frame, 0, 0, 0); }
  // pole and wires along the back street, one drop to each house
  const px = 4.7, pz = -10.4, P1 = pole.clone(true); P1.position.set(px, 0, pz); P1.rotation.y = 1.42; g.add(P1); const P2 = pole.clone(true); P2.position.set(px + 17, 0, pz - 1.4); P2.rotation.y = 1.42; g.add(P2);
  const lines: THREE.BufferGeometry[] = [], sag = (a: THREE.Vector3, b: THREE.Vector3, s: number, rad = 0.010) => { const pts: THREE.Vector3[] = []; for (let i = 0; i <= 18; i++) { const t = i / 18; pts.push(a.clone().lerp(b, t).add(v3(0, -4 * s * t * (1 - t), 0))); } lines.push(sweep(circle(rad, 5), pts, v3(0.02, 0.1, 1).normalize())); };
  for (const [dz, y] of [[-0.55, 5.72], [0.55, 5.72], [-0.30, 4.62], [0.30, 4.62]] as const) { sag(v3(px, y, pz + dz), v3(px + 17, y, pz - 1.4 + dz), 0.55); sag(v3(px - 18, y - 0.1, pz + 1.0 + dz), v3(px, y, pz + dz), 0.60); }
  sag(v3(px, 4.2, pz), v3(X + w / 2 - 0.16, h1 + 1.05, zf - 0.13), 0.35, 0.014); sag(v3(px, 4.2, pz), v3(X2 - w2 / 2, e - 0.1, Z2 - 2), 0.5, 0.014); for (let k = 0; k < 3; k++) sag(v3(px, 3.7 - k * 0.09, pz), v3(px + 17, 3.7 - k * 0.07, pz - 1.4), 0.62 + k * 0.05, 0.013); add(merge(lines), wire, 0, 0, 0);
  g.traverse((o) => { o.castShadow = false; }); return g;
}

// ------------------------------------------------------------------ clutter
/** A cloth pegged by its top edge to a slack line: folds hang from the pegs and open toward the hem. */
function hung(w: number, h: number, seed: number, cutout?: (u: number, v: number) => boolean): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, 28, 22), P = g.attributes.position as THREE.BufferAttribute, U = g.attributes.uv as THREE.BufferAttribute, keep: number[] = []; for (let i = 0; i < P.count; i++) { const u = U.getX(i), v = 1 - U.getY(i), f = Math.sin(u * 15 + seed) * 0.5 + Math.sin(u * 31 + seed * 2.3 + v) * 0.25 + (fbm3(u * 3, v * 2, seed, 3, 9) - 0.5) * 2.2; P.setXYZ(i, P.getX(i) * (1 - 0.05 * v), -v * h - 0.035 * w * 4 * u * (1 - u) * (1 - v), f * 0.045 * (0.25 + v) + 0.05 * v * Math.sin(seed)); }
  if (cutout) { const I = g.index!.array; for (let i = 0; i < I.length; i += 3) { let u = 0, v = 0; for (let k = 0; k < 3; k++) { u += U.getX(I[i + k]!) / 3; v += (1 - U.getY(I[i + k]!)) / 3; } if (cutout(u, v)) keep.push(I[i]!, I[i + 1]!, I[i + 2]!); } g.setIndex(keep); }
  g.computeVertexNormals(); return g;
}
/** Ground kept dark by what stands on it: [x, z, half width, half depth, turn, strength]. The sun's map covers one place at a time and the screen-space shade only a hand's breadth. */
export function grounded(list: [number, number, number, number, number, number][]): THREE.InstancedMesh {
  const mt = new THREE.MeshBasicNodeMaterial() as N, d = uv().sub(0.5).mul(2).length(), k = new Float32Array(list.length), M = new THREE.Matrix4(), g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2); list.forEach((l, i) => { k[i] = l[5]; }); g.setAttribute('dark', new THREE.InstancedBufferAttribute(k, 1));
  mt.colorNode = vec4(vec3(0.004, 0.005, 0.003), pow(smoothstep(1.0, 0.25, d), 1.5).mul(attribute('dark', 'float'))); mt.transparent = true; mt.depthWrite = false; mt.fog = false;
  const im = new THREE.InstancedMesh(g, mt, list.length), Q = new THREE.Quaternion(), up = v3(0, 1, 0); list.forEach(([x, z, w, h, a], i) => im.setMatrixAt(i, M.compose(v3(x, x > -2.5 && x < 3.82 && z > -1.52 ? 0.0335 : 0.012, z), Q.setFromAxisAngle(up, a), v3(w, 1, h)))); im.renderOrder = 1; im.frustumCulled = false; return im;
}
/** The things that live in a patio. Returns the group; the counter's own things go in too. */
export async function clutter(m: Materials, time: N, wind: N): Promise<THREE.Group> {
  const g = new THREE.Group(), one = async (id: string, p: V3, ry = 0, s = 1, tilt: V3 = [0, 0, 0]): Promise<THREE.Object3D> => { const o = (await prop(id)).clone(true), h = new THREE.Group(); o.scale.setScalar(s); h.add(o); h.position.set(...p); h.rotation.set(tilt[0], ry + tilt[1], tilt[2], 'YXZ'); g.add(h); return h; };
  if (light.on) { await one('bolsa.glb', [1.36, 0.0, -1.72], -0.45); g.add(grounded([[1.36, -1.72, 0.55, 0.42, -0.45, 0.75], [2.3, -1.75, 0.95, 0.42, 0, 0.75]])); return g; }
  await Promise.all([
    one('manguera.glb', [-0.35, 0.86, -5.39], 0), one('escoba.glb', [0.34, 0.0, -5.28], 0.15, 1, [-0.13, 0, 0.05]), one('balde.glb', [-0.05, 0.0, -4.95], 1.1), one('banquito.glb', [3.25, 0.028, 1.0], 0.5),
    one('garrafa.glb', [-1.15, 0.0, -5.2], 2.2), one('pelota.glb', [5.0, 0.0, -1.75], 0.7), one('bolsa.glb', [1.36, 0.0, -1.72], -0.45), one('pala.glb', [0.05, 0.0, -5.42], 0.3, 1, [-0.10, 0, -0.06]),
    one('maceta_malvon.glb', [3.55, 0.028, 0.35], 0.6, 0.72), one('maceta_potus.glb', [3.50, 0.028, -0.55], 2.0, 0.78), one('maceta_malvon.glb', [-0.95, 0.0, -5.0], 3.4, 0.70), one('maceta_potus.glb', [9.02, 0.0, -2.6], 1.0, 0.95), one('maceta_malvon.glb', [9.05, 0.0, -3.6], 4.0, 0.9),
    one('guantes.glb', [0.985, 0.9555, -0.248], 0.10, 0.80).then((o) => o.traverse((c) => { const q = c as THREE.Mesh; if (!q.isMesh) return; const k = (q.material as THREE.MeshStandardMaterial).clone(); k.color.setRGB(2.3, 1.75, 1.15); k.roughness = 0.82; k.metalness = 0; q.material = k; })),
    // ferns in clay pots along the neighbour's wall and by the tap
    Promise.all([prop('maceta.glb'), prop('helecho.glb')]).then(([pot, fe]) => { const F = ['fern_02_a', 'fern_02_b', 'fern_02_c', 'fern_02_d'].map((n) => fe.getObjectByName(n)).filter(Boolean) as THREE.Object3D[]; ([[3.62, 0.028, -0.12, 0.95], [9.12, 0, -1.75, 1.15], [9.10, 0, -0.95, 1.0], [-1.65, 0, -5.15, 1.1]] as const).forEach(([x, y, z, s], i) => { const h = new THREE.Group(), p = pot.clone(true); h.add(p); const f = F[i % F.length]; if (f) { const c = f.clone(true); c.position.set(0, 0.17, 0); c.rotation.y = i * 2; c.scale.setScalar(0.40); h.add(c); } h.position.set(x, y, z); h.scale.setScalar(s); h.rotation.y = i * 1.7; g.add(h); }); }),
  ]);
  g.add(grounded([[-0.05, -4.95, 0.24, 0.24, 0, 0.6], [3.25, 1.0, 0.30, 0.30, 0, 0.5], [-1.15, -5.2, 0.32, 0.30, 0, 0.6], [5.0, -1.75, 0.15, 0.15, 0, 0.7], [1.36, -1.72, 0.55, 0.42, -0.45, 0.75], [3.55, 0.35, 0.24, 0.24, 0, 0.7], [3.5, -0.55, 0.30, 0.30, 0, 0.7], [3.62, -0.12, 0.18, 0.18, 0, 0.7], [-0.95, -5.0, 0.28, 0.28, 0, 0.6], [9.02, -2.6, 0.36, 0.36, 0, 0.6], [9.05, -3.6, 0.32, 0.32, 0, 0.6], [9.12, -1.75, 0.24, 0.24, 0, 0.6], [9.1, -0.95, 0.22, 0.22, 0, 0.6], [-1.65, -5.15, 0.24, 0.24, 0, 0.6], [2.3, -1.75, 0.95, 0.42, 0, 0.75], [5.9, -4.15, 0.55, 0.50, 0, 0.55]]));
  // clothes line: from a hook on the neighbour's wall to the tree
  const a = v3(6.02, 1.98, -4.10), b = v3(9.40, 2.02, -0.95), at = (t: number) => a.clone().lerp(b, t).add(v3(0, -4 * 0.16 * t * (1 - t), 0)), rope = m.make({ color: vec3(0.42, 0.40, 0.34), rough: float(0.9), embers: false }), pts = Array.from({ length: 21 }, (_, i) => at(i / 20)); g.add(mesh(sweep(circle(0.004, 6), pts, v3(0, 1, 0.01)), rope));
  const yaw = Math.atan2(-(b.z - a.z), b.x - a.x), u = uv(), cloth = (color: N) => { const c = m.make({ color: color.mul(mix(float(0.90), 1.05, texture(m.noise.tile, u.mul(vec2(1.4, 0.8))).r)), rough: float(0.95), embers: false, spec: false, specTint: vec3(0.1), side: THREE.DoubleSide, emissive: color.mul(vec3(1, 0.82, 0.6)).mul(pow(dot(positionWorld.sub(cameraPosition).normalize(), S).clamp(0, 1), 2).mul(0.9).add(0.05)) }) as N; c.positionNode = positionLocal.add(vec3(0, 0, sin(time.mul(1.1).add(positionWorld.x.mul(1.7))).mul(0.035).mul(wind).mul(u.y.oneMinus()))); return c as THREE.Material; };
  const shirt = (x: number, y: number) => { const c = Math.abs(x - 0.5); return y < 0.30 ? c < 0.26 + (y > 0.02 ? 0.24 : 0.12) && !(y > 0.22 && c > 0.40) && !(y < 0.07 && c < 0.10) : c < 0.27; }, stripe = (n: number) => smoothstep(0.46, 0.54, abs(fract(u.x.mul(n)).sub(0.5)).mul(2));
  ([[0.16, 0.72, 0.98, cloth(vec3(0.60, 0.585, 0.55)), undefined], [0.37, 0.78, 0.66, cloth(mix(vec3(0.60, 0.60, 0.58), vec3(0.20, 0.40, 0.62), stripe(9))), shirt], [0.555, 0.46, 0.80, cloth(mix(vec3(0.56, 0.52, 0.44), vec3(0.36, 0.06, 0.05), smoothstep(0.40, 0.46, abs(fract(u.y.mul(4)).sub(0.5)).mul(2)).mul(0.85))), undefined], [0.73, 0.74, 0.64, cloth(vec3(0.045, 0.085, 0.13)), shirt], [0.87, 0.42, 0.62, cloth(vec3(0.42, 0.36, 0.17)), undefined]] as const).forEach(([t, w, h, mt, cut], i) => { const o = mesh(hung(w, h, i * 2.1 + 1, cut), mt); o.position.copy(at(t)); o.rotation.y = yaw; g.add(o); const peg = rbox(0.012, 0.055, 0.014, 0.003, 1), pm = m.make({ color: vec3(0.45, 0.30, 0.16), rough: float(0.8), embers: false }); for (const s of [-0.36, 0.36]) { const q = mesh(peg, pm); q.position.copy(at(t)).add(v3(Math.cos(yaw) * s * w, -0.004 - 0.012 * (1 - Math.abs(s)), -Math.sin(yaw) * s * w)); g.add(q); } });
  g.traverse((o) => { const p = new THREE.Vector3(); o.getWorldPosition(p); o.castShadow = p.x < 4.2 && p.z > -4; }); return g;
}
/** The scanned chopping board, stretched to the board the game measures by. */
export async function choppingBoard(w: number, h: number, d: number): Promise<THREE.Mesh | null> {
  const s = await prop('tabla_asador.glb'); let out: THREE.Mesh | null = null; s.updateMatrixWorld(true); s.traverse((o) => { const q = o as THREE.Mesh; if (!q.isMesh || out) return; const g = q.geometry.clone(); for (const k of ['position', 'normal']) { const A = g.attributes[k]!; const f = new Float32Array(A.count * 3); for (let i = 0; i < A.count; i++) { f[i * 3] = A.getX(i); f[i * 3 + 1] = A.getY(i); f[i * 3 + 2] = A.getZ(i); } g.setAttribute(k, new THREE.BufferAttribute(f, 3)); } g.applyMatrix4(q.matrixWorld); g.computeBoundingBox(); const b = g.boundingBox!, c = b.getCenter(new THREE.Vector3()), z = b.getSize(new THREE.Vector3()); g.translate(-c.x, -c.y, -c.z); g.scale(w / z.x, h / z.y, d / z.z); out = new THREE.Mesh(g, q.material); out.castShadow = out.receiveShadow = true; });
  return out;
}
void vec4; void propCopies; export type { Spot3 };
