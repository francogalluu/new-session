import * as THREE from 'three/webgpu';
import { asset } from './ligero';
import { SCANS } from './logshapes';

/**
 * Firewood and charcoal maps made by tools/fuego_texturas.py: bark and split wood from Poly Haven (CC0, docs/ASSETS.md), end grain and char from noise made here.
 * `lenas`: six split logs unwrapped round their own axis, wood recoloured to quebracho and algarrobo. `carbon`: a seamless tile of alligatored char.
 */
const load = (name: string, srgb: boolean): THREE.Texture => {
  const t = new THREE.TextureLoader().load(asset(`models/fuego/${name}.webp`)); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
};
/** Colour maps: `logs` albedo, `logsN` slope xy + hollow; `char` tone, crack, shelter; `charN` slope xy. Metres covered by the char tile in `CHAR_TILE`. */
export interface FireMaps { logs: THREE.Texture; logsN: THREE.Texture; char: THREE.Texture; charN: THREE.Texture }
export const CHAR_TILE = 0.23;
let maps: FireMaps | null = null;
export const fireMaps = (): FireMaps => (maps ??= { logs: load('lenas', true), logsN: load('lenas_n', false), char: load('carbon', false), charN: load('carbon_n', false) });

/** Per log: way round, half-width of the end pictures, columns (texture v, angle, 1 = sharp edge) and radii: our own split logs, made with the maps (logshapes.ts). */
const LEN = 0.42, REF = 0.034, RINGS = 11, CW = 512, CH = 341, SH = 212, CP = 128, PX = 1 / 1024;
export const LOG_KINDS = SCANS.length;
/**
 * Scanned log `k`, axis y, `size` = radius of the round log with the same section. uv = atlas; `grain` = metres along and round the log, 1 on the sawn ends; `burn` = how soon the fire gets there.
 * Mirrored logs (`flip`) and a slow bend keep repeats apart.
 */
export function scannedLog(k: number, size: number, len: number, seed: number, flip = false): THREE.BufferGeometry {
  const s = SCANS[k % SCANS.length]!, q = size / REF, n = s.v.length, pos: number[] = [], uv: number[] = [], grain: number[] = [], idx: number[] = [], x0 = (k % 2) * CW, y0 = Math.floor((k % SCANS.length) / 2) * CH, sg = flip ? -1 : 1, rnd = (i: number) => { const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); };
  const bow = (rnd(1) - 0.5) * 0.05 * len, a0 = rnd(2) * 6.283, tilt = [(rnd(3) - 0.5) * 0.35, (rnd(4) - 0.5) * 0.35, (rnd(5) - 0.5) * 0.35, (rnd(6) - 0.5) * 0.35];
  // columns of the scan; a sharp edge becomes a narrow bevel, as axe-split wood wears and chars round
  const sh = (c: number) => s.crease[c % n] === '1', V = (c: number) => s.v[c % n]! + Math.floor(c / n), cut = (c: number) => Math.min(0.30, 0.0042 / (s.per * q * (V(c + 1) - V(c)))), col: [number, number, number][] = [];
  for (let c = 0; c <= n; c++) if (sh(c)) { if (c) col.push([c - 1, c, 1 - cut(c - 1)]); col.push([c, c + 1, cut(c)]); } else col.push([c, c, 0]);
  const at = (j: number, c: number): [number, number] => { const r = (s.r[j * n + (c % n)]! / 1e4) * q, t = s.th[c % n]!; return [Math.cos(t) * r, Math.sin(t) * r]; };
  const P = (j: number, [a, b, f]: [number, number, number]): [number, number, number] => { const e = (j / (RINGS - 1)) * 2 - 1, A = at(j, a), B = at(j, b), w = 1 + 0.05 * Math.sin(j * 1.9 + seed * 3 + a * 0.6) * (1 - Math.abs(e)), x = (A[0] + (B[0] - A[0]) * f) * w, z = (A[1] + (B[1] - A[1]) * f) * w, o = bow * (e * e - 0.33); return [x + Math.cos(a0) * o, (e * len) / 2 + (j === 0 ? x * tilt[0]! + z * tilt[1]! : j === RINGS - 1 ? x * tilt[2]! + z * tilt[3]! : 0), (z + Math.sin(a0) * o) * sg]; };
  for (let j = 0; j < RINGS; j++) for (const c of col) { const v = Math.min(1, V(c[0]) + (V(c[1]) - V(c[0])) * c[2]), e = j / (RINGS - 1); pos.push(...P(j, c)); uv.push((x0 + 1.5 + e * (CW - 3)) * PX, (y0 + 1 + v * (SH - 2)) * PX); grain.push(e * len, v * s.per * q, 0); }
  const w = col.length, tri = (a: number, b: number, c: number) => { if (flip) idx.push(a, c, b); else idx.push(a, b, c); };
  for (let j = 0; j < RINGS - 1; j++) for (let i = 0; i < w - 1; i++) { const a = j * w + i, b = a + 1, c = a + w, d = c + 1; tri(a, c, b); tri(b, c, d); }
  for (const e of [0, 1]) {
    const o = pos.length / 3, j = e * (RINGS - 1), nr = w - 1, ring = col.slice(0, nr).map((c) => P(j, c)), m = ring.reduce((a, p) => [a[0] + p[0] / nr, a[1] + p[1] / nr, a[2] + p[2] / nr], [0, 0, 0] as [number, number, number]), put = (p: [number, number, number]) => { const cx = Math.cos(a0) * bow * 0.67, cz = Math.sin(a0) * bow * 0.67; pos.push(...p); uv.push((x0 + e * CP + ((p[0] - cx) / (s.ext * q * 2) + 0.5) * CP) * PX, (y0 + SH + ((p[2] * sg - cz) / (s.ext * q * 2) + 0.5) * CP) * PX); grain.push(p[0], p[2], 1); };
    put(m); ring.forEach(put); for (let c = 0; c < nr; c++) { const a = o + 1 + c, b = o + 1 + ((c + 1) % nr); if (e) tri(o, b, a); else tri(o, a, b); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('grain', new THREE.Float32BufferAttribute(grain, 3)); g.setIndex(idx); g.computeVertexNormals();
  g.userData.wide = w; joinSeam(g);
  const c0 = (rnd(7) - 0.5) * 0.24 * len, bu = new Float32Array(pos.length / 3); for (let i = 0; i < bu.length; i++) bu[i] = 0.95 * Math.max(0, 1 - Math.abs(pos[i * 3 + 1]! + c0) / (len * 0.62)); g.setAttribute('burn', new THREE.BufferAttribute(bu, 1)); return g;
}
/** The first and the last column of a log are the same line: one normal for both. */
export function joinSeam(g: THREE.BufferGeometry): void {
  const w = g.userData.wide as number | undefined, N = g.attributes.normal as THREE.BufferAttribute; if (!w) return;
  for (let j = 0; j < RINGS; j++) { const a = j * w, b = a + w - 1, x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1; N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); }
}
