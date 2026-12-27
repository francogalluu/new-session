import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, fbm3, hash3, Rng, smooth, vnoise3 } from '../shared/rng';
import { VACIO } from '../shared/vacio';
import { B as BIFE, boneAt, fatAt, fatCapAt, lowerAt, meatOutline, outline as fullOutline, ribAxis, thicknessAt, type CutSpec } from '../shared/cuts';
/** What is drawn as meat: the bife's rib is a mesh of its own (bifeBoneGeometry), every other cut is drawn to its whole outline. */
const outline = meatOutline; void fullOutline;

export const rbox = (w: number, h: number, d: number, r: number, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));

/** Sweeps a closed, counter-clockwise 2D profile along a polyline/curve (faces outward). `up` fixes the frame. scale(t) lets blades and handles taper. */
export function sweep(profile: [number, number][], path: THREE.Vector3[], up = new THREE.Vector3(0, 1, 0), scale: (t: number) => [number, number] = () => [1, 1], caps = true): THREE.BufferGeometry {
  const n = profile.length, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const T = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3(), p = new THREE.Vector3();
  let len = 0;
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 1)]!, b = path[Math.min(path.length - 1, i + 1)]!;
    T.subVectors(b, a).normalize(); S.crossVectors(T, up).normalize(); U.crossVectors(S, T).normalize();
    if (i) len += path[i]!.distanceTo(path[i - 1]!);
    const [sx, sy] = scale(i / (path.length - 1));
    for (let k = 0; k <= n; k++) {
      const q = profile[k % n]!;
      p.copy(path[i]!).addScaledVector(S, q[0] * sx).addScaledVector(U, q[1] * sy);
      pos.push(p.x, p.y, p.z); uv.push(k / n, len);
    }
  }
  const m = n + 1;
  for (let i = 0; i < path.length - 1; i++) for (let k = 0; k < n; k++) { const a = i * m + k, b = a + 1, c = a + m, d = c + 1; idx.push(a, c, b, b, c, d); }
  if (caps) for (const e of [0, path.length - 1]) {
    const base = pos.length / 3; let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < n; k++) { const o = (e * m + k) * 3; pos.push(pos[o]!, pos[o + 1]!, pos[o + 2]!); uv.push(0, 0); cx += pos[o]!; cy += pos[o + 1]!; cz += pos[o + 2]!; }
    pos.push(cx / n, cy / n, cz / n); uv.push(0, 0);
    for (let k = 0; k < n; k++) { const a = base + k, b = base + ((k + 1) % n); if (e) idx.push(b, a, base + n); else idx.push(a, b, base + n); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
export const circle = (r: number, n = 12): [number, number][] => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * 6.28318) * r, Math.sin((i / n) * 6.28318) * r]);
export const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const c = gs.map((g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); return q; });
  return mergeGeometries(c)!;
}

/** V-shaped grill channel ("canaleta"): thin folded sheet, lips up, running along z, top lips at y=0. */
export function vChannel(w: number, len: number): THREE.BufferGeometry {
  const h = w * 0.62, t = 0.0016, hw = w / 2;
  // closed cross-section x,y; rounded lips
  const pr: [number, number][] = [[-hw - 0.0006, -0.0014], [-hw - 0.0002, -0.0003], [-hw + 0.0007, 0], [-hw + 0.0015, -0.0006], [-hw + 0.0021, -0.0022], [-0.0014, -h + t * 1.3], [0, -h + t * 1.05], [0.0014, -h + t * 1.3],
    [hw - 0.0021, -0.0022], [hw - 0.0015, -0.0006], [hw - 0.0007, 0], [hw + 0.0002, -0.0003], [hw + 0.0006, -0.0014], [0.0016, -h - t * 0.8], [0, -h - t], [-0.0016, -h - t * 0.8]];
  const path = [0, 0.25, 0.5, 0.75, 1].map((s) => v3(0, 0, (s - 0.5) * len));
  return sweep(pr.map(([x, y]) => [-x, y] as [number, number]), path);
}

/** One clump of grass: tapered, bent blades. uv.y runs from root to tip. */
export function grassTuft(n: number): THREE.BufferGeometry {
  const r = new Rng(12), pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = r.next() * 6.283, d = 0.045 * Math.sqrt(r.next()), x = Math.cos(a) * d, z = Math.sin(a) * d, h = r.range(0.030, 0.072), w = r.range(0.0011, 0.0021), b = r.next() * 6.283, lean = r.range(0.15, 0.85) * h, dx = Math.cos(b), dz = Math.sin(b), o = pos.length / 3;
    for (let j = 0; j < 4; j++) { const t = j / 3, k = w * (1 - t * t * 0.95), cx = x + dx * lean * t * t, cz = z + dz * lean * t * t, y = h * t * (1 - 0.22 * t * (lean / h)); for (const s of [-1, 1]) { pos.push(cx - dz * k * s, y, cz + dx * k * s); uv.push(s * 0.5 + 0.5, t); nor.push(-dx * 0.8, 0.6, -dz * 0.8); } }
    for (let j = 0; j < 3; j++) { const q = o + j * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
}
/** Firewood billet, axis y. `cut` = 1 on sawn ends and split faces, 0 on bark. */
export function woodLog(r: number, len: number, seed: number, split: boolean): THREE.BufferGeometry {
  const segs = 26, rows = 9, pos: number[] = [], cut: number[] = [], idx: number[] = [], a0 = 0.62 * Math.PI, at = (k: number, y: number): [number, number, number] => {
    let a = (k / segs) * Math.PI * 2, rr = r * (0.86 + 0.42 * (fbm3(Math.cos(a) * 1.3 + 5, Math.sin(a) * 1.3, y * 3 + seed * 3, 3, seed) - 0.35) + 0.10 * (vnoise3(Math.cos(a) * 9, Math.sin(a) * 9, y * 14, seed) - 0.5)), c = 0;
    if (split && a > Math.PI * 2 - a0) { const t = (a - (Math.PI * 2 - a0)) / a0, e0 = Math.PI * 2 - a0; const p0 = [Math.cos(e0) * rr, Math.sin(e0) * rr], p1 = [rr, 0], m = 0.18 * r, k2 = t < 0.5 ? t * 2 : 2 - t * 2, x = t < 0.5 ? p0[0]! * (1 - k2) + m * k2 : p1[0]! * (1 - k2) + m * k2, z = t < 0.5 ? p0[1]! * (1 - k2) - m * k2 : p1[1]! * (1 - k2) - m * k2; a = Math.atan2(z, x); rr = Math.hypot(x, z) * (1 + 0.10 * (vnoise3(t * 6, y * 9, seed, 4) - 0.5)); c = t > 0.02 && t < 0.98 ? 1 : 0; }
    return [Math.cos(a) * rr + 0.02 * r * Math.sin(y * 9 + seed), Math.sin(a) * rr, c];
  };
  for (let j = 0; j <= rows; j++) for (let k = 0; k <= segs; k++) { const y = (j / rows - 0.5) * len, [x, z, c] = at(k % segs, y); pos.push(x, y, z); cut.push(c); }
  for (let j = 0; j < rows; j++) for (let k = 0; k < segs; k++) { const q = j * (segs + 1) + k; idx.push(q, q + segs + 1, q + 1, q + 1, q + segs + 1, q + segs + 2); }
  for (const e of [-1, 1]) { const o = pos.length / 3, y = (e * len) / 2; pos.push(0, y + e * 0.002, 0); cut.push(1); for (let k = 0; k <= segs; k++) { const [x, z] = at(k % segs, y); pos.push(x, y, z); cut.push(1); } for (let k = 0; k < segs; k++) { if (e > 0) idx.push(o, o + k + 2, o + k + 1); else idx.push(o, o + k + 1, o + k + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('cut', new THREE.Float32BufferAttribute(cut, 1)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

/** Hand-made brick: rounded unevenly, chipped arrises, slightly bowed faces. */
export function brickGeometry(w: number, h: number, d: number, seed: number): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.BoxGeometry(w, h, d, 26, 7, 10); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g, 1e-5);
  const P = g.attributes.position as THREE.BufferAttribute, H = [w / 2, h / 2, d / 2] as const;
  for (let i = 0; i < P.count; i++) {
    const p = [P.getX(i), P.getY(i), P.getZ(i)] as [number, number, number], n = fbm3(p[0] * 26 + seed * 9, p[1] * 26, p[2] * 26, 4, seed), chip = Math.max(0, n - 0.55) * 6;
    const r = Math.min(h * 0.42, 0.0016 + 0.0044 * Math.min(1, chip * chip * 1.3)), q = p.map((v, k) => Math.max(-H[k]! + r, Math.min(H[k]! - r, v))) as [number, number, number], e = p.map((v, k) => v - q[k]!), l = Math.hypot(e[0]!, e[1]!, e[2]!) || 1, k = Math.min(1, r / l);
    const o = 1 + ((fbm3(p[0] * 13, p[1] * 13 + seed * 5, p[2] * 13, 3, seed + 4) - 0.5) * 0.0030 + (vnoise3(p[0] * 160, p[1] * 160, p[2] * 160 + seed, 9) - 0.5) * 0.0007) / r;
    P.setXYZ(i, q[0] + e[0]! * k * o, q[1] + e[1]! * k * o, q[2] + e[2]! * k * o);
  }
  g.computeVertexNormals(); return g;
}

/** Charcoal chunk: broken along the grain, flat facets, sharp edges. Unit radius. `long` > 1 = a stub of burnt branch. */
export function charcoal(seed: number, detail: number, long = 1): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g, 1e-4);
  const r = new Rng(seed * 977 + 13), P = g.attributes.position as THREE.BufferAttribute, v = v3(0, 0, 0);
  // hardwood breaks along the grain (x): long splits, near-square snapped ends, a couple of oblique chips
  const planes: { n: THREE.Vector3; d: number }[] = [], a0 = r.next() * 6.28, sides = 3 + (seed % 3);
  for (let i = 0; i < sides; i++) { const a = a0 + ((i + r.range(-0.30, 0.30)) / sides) * 6.283; planes.push({ n: v3(r.range(-0.16, 0.16), Math.sin(a), Math.cos(a)).normalize(), d: r.range(0.42, 0.66) }); }
  for (const e of [1, -1]) planes.push({ n: v3(e, r.range(-0.4, 0.4), r.range(-0.4, 0.4)).normalize(), d: r.range(0.56, 0.80) });
  for (let i = 0; i < 4; i++) planes.push({ n: v3(r.gauss(), r.gauss(), r.gauss()).normalize(), d: r.range(0.60, 0.84) });
  const w = 1 / Math.sqrt(long), s = v3(r.range(1.20, 1.75) * long, r.range(0.86, 1.10) * w, r.range(1.0, 1.36) * w);
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    for (let k = 0; k < 2; k++) for (const pl of planes) { const q = v.dot(pl.n) - pl.d; if (q > 0) v.addScaledVector(pl.n, -q); }
    const nn = (fbm3(v.x * 2.2 + 7, v.y * 2.2 + seed, v.z * 2.2 + 3, 3, seed) - 0.5) * 0.10 + (vnoise3(v.x * 1.4, v.y * 9, v.z * 9, seed) - 0.5) * 0.11;
    v.multiplyScalar(1.08 + nn).multiply(s); P.setXYZ(i, v.x, v.y, v.z);
  }
  return mergeVertices(toCreasedNormals(g, 0.50), 1e-5);
}

export interface MeatGeo { geo: THREE.BufferGeometry; maxT: number; }
/** Half sizes of the sawn rack in metres. The solver keeps its rounder outline; only the picture has true saw cuts. */
const rackHalf = (c: CutSpec) => ({ l: c.length * 0.485, w: c.width * 0.468 });
/** Bottom and top of a cut at (u,v), as drawn. A rack hangs its membrane between the ribs and keeps its full height right up to the saw cut. */
/** Render-only profile of flat cuts: the same thickness map, but the slab keeps most of its height out to the edge and drops
 *  steeply there, like a real flank, instead of doming like a pillow. The heat solver keeps the plain map. */
export const shapeT = (c: CutSpec, t: number, o: number, u = 0.5, v = 0.5): number => {
  if (t <= 0) return t;
  if (c.kind === 'vacio' || c.kind === 'matambre') return Math.max(c.thickness * Math.pow(Math.min(1.25, t / c.thickness), 0.6), c.thickness * 0.5 * smooth(0.0, 0.010, o)) * (0.42 + 0.58 * smooth(0.0, 0.14, o));   // the flank thins toward its edges instead of ending in a wall
  // a sweetbread is a bunch of small lobules: creased between them, swollen in the middle of each
  if (c.kind === 'molleja') { const n = fbm3(u * 19, v * 13, 2.1, 3, c.seed + 31), m = fbm3(u * 41, v * 29, 5.7, 2, c.seed + 37); return t * (0.80 + 0.30 * (1 - Math.abs(2 * n - 1)) + 0.10 * m); }
  return t;
};
function skinY(c: CutSpec, u: number, v: number): [number, number] {
  if (!c.bones) { const lo = lowerAt(c, u, v); return [lo, lo + shapeT(c, thicknessAt(c, u, v), Math.max(0, outline(c, u, v)), u, v)]; }
  const d = Math.abs(ribAxis(c, u).d), lo = 0.0042 * smooth(0.004, 0.019, d) + 0.0012 * fbm3(u * 14, v * 6, 2.2, 3, c.seed + 71);
  const T = thicknessAt(c, clamp(u, 0.08, 0.92), clamp(v, 0.14, 0.86)) - 0.10 * c.thickness * smooth(0.006, 0.020, Math.abs(ribAxis(c, clamp(u, 0.08, 0.92)).d)); return [lo, Math.max(lo + 0.012, T + 0.004 + 0.0016 * (fbm3(u * 26, v * 11, 3.3, 3, c.seed + 72) - 0.5))];
}
/** Points of the outline at even steps of angle, with the distance walked so far. */
function rimPath(c: CutSpec, segs: number): { R: number[]; s: number[]; per: number } {
  const R: number[] = [], s: number[] = [0];
  for (let k = 0; k < segs; k++) {
    const a = (k / segs) * Math.PI * 2, ca = Math.cos(a) / 2, sa = Math.sin(a) / 2; let lo = 0.3, hi = 1.4;
    for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (outline(c, 0.5 + ca * m, 0.5 + sa * m) > 0) lo = m; else hi = m; }
    R.push(lo * 0.9995);
  }
  for (let k = 0; k < segs; k++) { const a = (k / segs) * Math.PI * 2, b = ((k + 1) / segs) * Math.PI * 2, q = R[(k + 1) % segs]!; s.push(s[k]! + Math.hypot((Math.cos(a) * R[k]! - Math.cos(b) * q) * 0.5 * c.length, (Math.sin(a) * R[k]! - Math.sin(b) * q) * 0.5 * c.width)); }
  return { R, s, per: s[segs]! };
}
/** A rack of ribs sawn across the bones: flat long faces, knife-cut ends, a soft rounded edge only where the fat is. Same attributes as the other cuts. */
function rackGeometry(c: CutSpec): MeatGeo {
  const { l, w } = rackHalf(c), nx = 150, M = 22, R = 8, per = 4 * l + 4 * w, pos: number[] = [], uv: number[] = [], face: number[] = [], rim: number[] = [], side: number[] = [], idx: number[] = []; let maxT = 0;
  const put = (x: number, y: number, z: number, f: number, r: number, s: number, h: number, wall: number) => { pos.push(x, y, z); uv.push(x / c.length + 0.5, z / c.width + 0.5); face.push(f); rim.push(r); side.push(s / per, h, wall); maxT = Math.max(maxT, y); };
  const rb = 0.0012, rt = 0.0042, K = 2 * (M + 1) + 2 * (R + 1) + 2;
  for (let i = 0; i <= nx; i++) {
    const x = (i / nx) * 2 * l - l, u = x / c.length + 0.5, wz = (sd: number) => w + 0.0007 * (fbm3(u * 7, sd, 1, 3, c.seed + 5) - 0.5) + 0.0010 * sd * (u - 0.5), Y = (z: number) => skinY(c, u, z / c.width + 0.5), sOf = (z: number) => (z > 0 ? x + l : 3 * l + 2 * w - x);
    const wp = wz(1), wm = wz(-1), wall = (z: number, up: boolean) => { const [lo, hi] = Y(z), y0 = lo + rb, y1 = hi - rt; for (let j = 0; j <= R; j++) { const t = up ? j / R : 1 - j / R, y = y0 + (y1 - y0) * t; put(x, y, z, t, 1, sOf(z), (y - lo) / (hi - lo), 1); } };
    for (let j = 0; j <= M; j++) { const t = (j / M) * 2 - 1, z = t > 0 ? t * (wp - rb) : t * (wm - rb), [lo, hi] = Y(z); put(x, lo, z, 0, 0, sOf(z), 0, 0); void hi; }
    wall(wp, true); { const z = wp - rt * 0.30, hi = Y(z)[1]; put(x, hi - rt * 0.30, z, 1, 0.5, sOf(z), 0.97, 0.45); }
    for (let j = 0; j <= M; j++) { const t = 1 - (j / M) * 2, z = t > 0 ? t * (wp - rt) : t * (wm - rt); put(x, Y(z)[1], z, 1, 0, sOf(z), 1, 0); }
    { const z = -(wm - rt * 0.30), hi = Y(z)[1]; put(x, hi - rt * 0.30, z, 1, 0.5, sOf(z), 0.97, 0.45); } wall(-wm, false);
  }
  for (let i = 0; i < nx; i++) for (let k = 0; k < K; k++) { const a = i * K + k, b = i * K + ((k + 1) % K), d = a + K, e = b + K; idx.push(a, d, b, b, d, e); }
  // ends: cut with a knife between two ribs, so a little hollow and ragged
  for (const e of [-1, 1]) {
    const o = pos.length / 3, u = (e * l) / c.length + 0.5, H = 10;
    for (let i = 0; i <= M; i++) { const z = (i / M) * 2 * w - w, [lo, hi] = skinY(c, u, z / c.width + 0.5), eg = 1 - Math.pow(Math.abs(z) / w, 8); for (let j = 0; j <= H; j++) { const h = j / H, b = (0.0045 * (1 - Math.pow(Math.abs(2 * h - 1), 4)) + 0.007 * (fbm3(z * 40, h * 1.6, e, 3, c.seed + 6) - 0.5)) * eg, rd = j === H ? 0.0030 : j === H - 1 ? 0.0006 : 0; put(e * (l + (j && j < H ? b : 0) - rd), lo + (hi - lo) * h - (j === H ? 0.0008 : 0), z, h, 1, e > 0 ? 2 * l + w - z : 4 * l + 3 * w + z, h, 1); } }
    for (let i = 0; i < M; i++) for (let j = 0; j < H; j++) { const a = o + i * (H + 1) + j, b = a + 1, d = a + H + 1, q = d + 1; if (e > 0) idx.push(a, b, d, b, q, d); else idx.push(a, d, b, b, d, q); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('face', new THREE.Float32BufferAttribute(face, 1)); g.setAttribute('rim', new THREE.Float32BufferAttribute(rim, 1)); g.setAttribute('side', new THREE.Float32BufferAttribute(side, 3)); g.setIndex(idx); g.computeVertexNormals();
  return { geo: g, maxT };
}
/** Closed mesh of the cut from its procedural definition. uv = (u,v); `face` = 0 lean, 1 fat; `rim` = 1 at the outline; `side` = way round the flank 0..1, height on it 0..1, 1 where the surface is flank. */
export function meatGeometry(c: CutSpec = VACIO, rings = 64, segs = 240): MeatGeo {
  if (c.bones) return rackGeometry(c);
  const pos: number[] = [], uv: number[] = [], face: number[] = [], rim: number[] = [], side: number[] = [], idx: number[] = [], { R, s: S, per } = rimPath(c, segs), top: number[] = [];
  for (let k = 0; k < segs; k++) { const a = (k / segs) * Math.PI * 2, q = 0.90 * R[k]!; top.push(skinY(c, 0.5 + Math.cos(a) * 0.5 * q, 0.5 + Math.sin(a) * 0.5 * q)[1]); }
  let maxT = 0; const row = segs + 1;                                       // the seam column is doubled so `side` can wrap
  for (let f = 0; f < 2; f++) for (let j = 0; j <= rings; j++) {
    const t = j / rings, s = 1 - Math.pow(1 - t, 2.1);
    for (let i = 0; i <= segs; i++) {
      const k = i % segs, a = (k / segs) * Math.PI * 2, u = 0.5 + Math.cos(a) * 0.5 * s * R[k]!, v = 0.5 + Math.sin(a) * 0.5 * s * R[k]!;
      const o = Math.max(0, outline(c, u, v)), th = j === rings ? 0 : shapeT(c, thicknessAt(c, u, v), o, u, v), e = Math.pow(Math.min(1, o / 0.13), 0.46);
      const yb = lowerAt(c, u, v), y = f ? yb + th : yb;
      maxT = Math.max(maxT, y);
      pos.push((u - 0.5) * c.length, y, (v - 0.5) * c.width); uv.push(u, v); face.push(f); rim.push(1 - e); side.push(S[i]! / per, clamp(y / Math.max(0.004, top[k]!)), 0);
    }
  }
  const off = (rings + 1) * row;
  for (let f = 0; f < 2; f++) for (let j = 0; j < rings; j++) for (let k = 0; k < segs; k++) {
    const a = f * off + j * row + k, b = a + 1, d = a + row, e = b + row;
    if (f) idx.push(a, b, d, b, e, d); else idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('face', new THREE.Float32BufferAttribute(face, 1)); g.setAttribute('rim', new THREE.Float32BufferAttribute(rim, 1)); g.setIndex(idx); g.computeVertexNormals();
  // weld normals across the seam, the rim and the centre fan
  const N = g.attributes.normal as THREE.BufferAttribute, weld = (a: number, b: number) => { const x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1; N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); };
  for (let f = 0; f < 2; f++) for (let j = 1; j <= rings; j++) weld(f * off + j * row, f * off + j * row + segs);
  for (let k = 0; k <= segs; k++) weld(rings * row + k, off + rings * row + k);
  for (let f = 0; f < 2; f++) for (let k = 0; k <= segs; k++) N.setXYZ(f * off + k, 0, f ? 1 : -1, 0);
  if (c.kind === 'vacio' || c.kind === 'matambre' || c.kind === 'bife') for (let i = 0; i < N.count; i++) side[i * 3 + 2] = smooth(0.80, 0.42, Math.abs(N.getY(i)));
  g.setAttribute('side', new THREE.Float32BufferAttribute(side, 3));
  return { geo: g, maxT };
}

/** The flank unrolled, x = way round, y = height: R fat, G distance to the nearest rib in rib radii (halved, 1 = none), B silver skin, A how lengthwise the fibres are seen. */
export function sideFieldTexture(c: CutSpec, w = 768, h = 48): THREE.DataTexture {
  const d = new Uint8Array(w * h * 4), put = (x: number, y: number, r: number, g: number, b: number, a: number) => { const q = (x + y * w) * 4; d[q] = clamp(r) * 255; d[q + 1] = clamp(g) * 255; d[q + 2] = clamp(b) * 255; d[q + 3] = clamp(a) * 255; };
  if (c.bones) {
    const { l, w: hw } = rackHalf(c), per = 4 * l + 4 * hw;
    for (let x = 0; x < w; x++) {
      const s = ((x + 0.5) / w) * per, long = s < 2 * l || (s > 2 * l + 2 * hw && s < 4 * l + 2 * hw), X = s < 2 * l ? s - l : s < 2 * l + 2 * hw ? l : s < 4 * l + 2 * hw ? 3 * l + 2 * hw - s : -l, Z = s < 2 * l ? hw : s < 2 * l + 2 * hw ? 2 * l + hw - s : s < 4 * l + 2 * hw ? -hw : s - 4 * l - 3 * hw;
      const u = X / c.length + 0.5, v = Z / c.width + 0.5, [lo, hi] = skinY(c, u, v), T = hi - lo, { d: dx, i } = ribAxis(c, u), cap = fatCapAt(c, u, clamp(v, 0.10, 0.90)) * 0.9 + 0.0012, rnd = (k: number) => vnoise3(i * 3.1 + k, c.seed, Z > 0 ? 1.5 : 7.5, 23), ra = 0.0105 * (0.88 + 0.26 * rnd(0)), rb = 0.0068 * (0.88 + 0.26 * rnd(9)), cy = rb + 0.0012, tilt = (rnd(5) - 0.5) * 0.35;
      for (let y = 0; y < h; y++) {
        const H = ((y + 0.5) / h) * T, Y = H + lo, ex = dx, ey = Y - cy - dx * tilt, be = long ? Math.pow(Math.pow(Math.abs(ex) / ra, 2.3) + Math.pow(Math.abs(ey) / rb, 2.3), 1 / 2.3) : 2, line = (at: number, wd: number, k: number) => { const off = 0.006 * (fbm3(X * 19, Z * 9, k, 3, c.seed + k) - 0.5), t = wd * (0.45 + 1.1 * fbm3(X * 33, Z * 20, k + 4, 3, c.seed + k)); return 1 - smooth(t * 0.5, t * 0.5 + 0.0007, Math.abs(Y - at - off)); };
        // from the bone side up: membrane, ribs with meat between them, a sheet of fat over the ribs, two muscles with a seam, then the cap
        const f = Math.max(1 - smooth(cap, cap + 0.0011, T - H), line(0.0165, 0.0021, 1), line(0.0165 + (T - 0.0165) * 0.46, 0.0026, 5) * smooth(0.36, 0.50, fbm3(X * 14, Z * 14, 9, 3, c.seed + 61)), 1 - smooth(0.0, 0.0010, H - 0.0006), smooth(1.42, 1.16, be) * 0.75);
        put(x, y, f, be / 2, 1 - smooth(0.0004, 0.0016, H), Y < 0.0165 ? 0.35 : 0);
      }
    }
  } else {
    const n = 360, { R, s, per } = rimPath(c, n); let k = 0;
    for (let x = 0; x < w; x++) {
      const S = ((x + 0.5) / w) * per; while (k < n - 1 && s[k + 1]! < S) k++; const a = ((k + (S - s[k]!) / (s[k + 1]! - s[k]! || 1)) / n) * Math.PI * 2, q = 0.90 * R[k]!, u = 0.5 + Math.cos(a) * 0.5 * q, v = 0.5 + Math.sin(a) * 0.5 * q, T = Math.max(0.006, thicknessAt(c, u, v)), cap = fatCapAt(c, u, v) * 1.05;
      if (c.kind === 'bife') {   // a steak's edge: the fat cap round the outside, cut muscle and the fat seams where they reach the edge, no silver skin
        const q2 = 0.975 * R[k]!, u2 = 0.5 + Math.cos(a) * 0.5 * q2, v2 = 0.5 + Math.sin(a) * 0.5 * q2;
        for (let y = 0; y < h; y++) { const H = (y + 0.5) / h; put(x, y, fatAt(c, u2, v2, H), 1, 0, 0.3); } continue;
      }
      const seam = 0.40 + 0.22 * (fbm3(u * 7, v * 7, 0, 3, c.seed + 41) - 0.4), sk = smooth(0.42, 0.58, fbm3(u * 6, v * 6, 1.5, 3, c.seed + 47));
      for (let y = 0; y < h; y++) { const H = (y + 0.5) / h, dep = (1 - H) * T; put(x, y, Math.max(cap > 2e-4 ? 1 - smooth(cap * 0.8, cap * 1.1 + 0.0005, dep) : 0, (1 - smooth(0.02, 0.07, Math.abs(H - seam))) * sk * 0.9), 1, (1 - smooth(0.05, 0.16, H)) * smooth(0.40, 0.55, fbm3(u * 5, v * 5, 4, 3, c.seed + 81)), Math.abs(Math.sin(a) * c.width / Math.hypot(Math.sin(a) * c.width, Math.cos(a) * c.length)) > 0.25 ? 1 : 0.3); }
    }
  }
  const t = new THREE.DataTexture(d, w, h); t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true; return t;
}

/** Per-face raster of the cut's own fields: R fat-cap cover, G face fat (marbling, mince), B silver skin, A closeness to a rib axis (1 = on it). */
export function meatFieldTexture(c: CutSpec = VACIO, w = 384, h = 220): THREE.DataTexture {
  const d = new Uint8Array(w * h * 2 * 4);
  for (let f = 0; f < 2; f++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w, v = (y + 0.5) / h, q = (x + (y + f * h) * w) * 4, o = outline(c, u, v);
    if (o < -0.35) continue;
    if (c.kind === 'bife') {   // both faces are cut faces: the fat band round the edge shows on each, as a cap would; no silver skin, no ribs
      d[q] = (1 - smooth(c.fatCap * 0.85, c.fatCap * 1.12 + 0.0005, BIFE.outer(c, u, v))) * 255; d[q + 1] = fatAt(c, u, v, f ? 0.985 : 0.03) * 255; continue;
    }
    const cap = f ? fatCapAt(c, u, v) : 0;
    d[q] = Math.min(255, (cap / Math.max(1e-5, c.fatCap)) * 200); d[q + 1] = fatAt(c, u, v, f ? 0.985 : 0.03) * (f && cap > 0 ? 0.12 + 0.88 * smooth(0.35, 0.95, cap / Math.max(1e-5, c.fatCap)) : 1) * 255;   /* a thin film of fat lets the lean show through */ d[q + 3] = c.bones ? Math.max(0, 1 - Math.abs(ribAxis(c, u).d) / 0.02) * 255 : 0;
    d[q + 2] = f ? 0 : Math.max(0, Math.min(1, (fbm3(u * 2.6 + 5, v * 2.1, 9.1, 4, c.seed + 81) - 0.44) * 6)) * 255;
  }
  const t = new THREE.DataTexture(d, w, h * 2); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

/** Cross-section polygon at local x = cx: strip between lower and upper surface. uv = (v, w). */
export function sectionGeometry(c: CutSpec, cx: number, dir: 1 | -1, n = 90, m = 14): THREE.BufferGeometry {
  const u = cx / c.length + 0.5, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let v0 = 0.5, v1 = 0.5; if (c.bones) { v0 = 0.5 - rackHalf(c).w / c.width; v1 = 1 - v0; } else { while (outline(c, u, v0) > 0 && v0 > -0.1) v0 -= 0.001; while (outline(c, u, v1) > 0 && v1 < 1.1) v1 += 0.001; }
  for (let i = 0; i <= n; i++) {
    const v = v0 + (v1 - v0) * (0.5 - 0.5 * Math.cos((i / n) * Math.PI)), [yb, yt] = skinY(c, u, v), th = yt - yb;
    for (let j = 0; j <= m; j++) { pos.push(cx, yb + (th * j) / m, (v - 0.5) * c.width); uv.push(v, j / m); }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + 1, d = a + m + 1, e = d + 1; if (dir > 0) idx.push(a, b, d, b, e, d); else idx.push(a, d, b, b, d, e); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

export interface Billet { R: number; len: number; arc: number; seed: number; rows?: number; bark?: number; }
/**
 * Hardwood split with an axe, axis y, centred on its own mass. Wedge of `arc` radians cut from a trunk of radius `R`: two torn split faces, a strip of sapwood, and a loose shell of bark that lifts at its edges and is missing in places.
 * `kind` = 0 bark, 1 split wood, 2 sawn end. `pith` = position from the heart of the trunk (x, z) and that radius over R. uv in metres, u along the grain. `burn` = 1 in the middle, 0 at the tips.
 */
export function billet({ R, len, arc, seed, rows = 14, bark = 0.8 }: Billet): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], kind: number[] = [], pith: number[] = [], idx: number[] = [], r = new Rng(seed * 131 + 7), round = arc > 5.5, cx = round ? 0 : (4 * R * Math.sin(arc / 2)) / (3 * arc), twist = r.range(-0.5, 0.5), bow = r.range(-0.03, 0.03), tb = R * 0.10 + 0.0025, r0 = R * r.range(0.04, 0.22), tilt = [r.range(-0.14, 0.14), r.range(-0.14, 0.14)] as const, taper = r.range(-0.10, 0.10);
  const wood = (a: number, y: number) => R * (1 + taper * (y / len) + 0.13 * (fbm3(Math.cos(a) * 1.7 + 4, Math.sin(a) * 1.7, y * 4, 3, seed) - 0.5) * 2);
  const put = (x: number, z: number, y: number, k: number, u: number, v: number, rn: number) => { const e = (2 * y) / len, Y = y + (Math.abs(e) > 0.999 ? (x * tilt[0] + z * tilt[1]) * Math.sign(e) + (hash3(x * 4000, z * 4000, seed) - 0.5) * 0.0022 : 0), q = y * twist, c = Math.cos(q), s = Math.sin(q), X = x - cx + bow * (e * e - 0.3); pos.push(X * c - z * s, Y, X * s + z * c); uv.push(u, v); kind.push(k); pith.push(x, z, rn); };
  const strip = (nt: number, at: (t: number, y: number) => [number, number, number], k: number, width: number, flip = false) => { const o = pos.length / 3; for (let j = 0; j <= rows; j++) { const y = (j / rows - 0.5) * len; for (let i = 0; i <= nt; i++) { const t = i / nt, [x, z, rn] = at(t, y); put(x, z, y, k, y, t * width + k * 0.37, rn); } } for (let j = 0; j < rows; j++) for (let i = 0; i < nt; i++) { const a = o + j * (nt + 1) + i, b = a + 1, c = a + nt + 1, d = c + 1; if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); } };
  const h0 = -arc / 2, h1 = arc / 2;
  // split faces: long fibres pulled out of the wood, a couple of steps where a splinter tore away
  const facePt = (sd: 1 | -1) => (t: number, y: number): [number, number, number] => {
    const a = sd > 0 ? h1 : h0, rr = r0 + (wood(a, y) - r0) * t, eg = Math.min(1, t * 8, (1 - t) * 8), st = 0.32 + 0.35 * fbm3(y * 3, sd, 3, 2, seed + 1), d = ((fbm3(y * 5, t * 2.2, sd * 3, 3, seed + 2) - 0.5) * 0.20 + (vnoise3(y * 2.5, t * 9 + y * 2, sd, seed + 3) - 0.5) * 0.05 + (t > st ? 0.035 : 0)) * R * eg;
    const n = a + (Math.PI / 2) * sd; return [Math.cos(a) * rr + Math.cos(n) * d, Math.sin(a) * rr + Math.sin(n) * d, rr / R];
  };
  if (!round) { strip(7, facePt(-1), 1, R); strip(7, facePt(1), 1, R, true); const p0 = facePt(-1), p1 = facePt(1); strip(1, (t, y) => { const a = p1(0, y), b = p0(0, y); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0]; }, 1, r0); }
  const na = round ? 22 : Math.max(6, Math.round(arc * 6)); strip(na, (t, y) => { const a = h0 + arc * t, w = wood(a, y) * (bark > 0.05 ? 0.985 : 1); return [Math.cos(a) * w, Math.sin(a) * w, 0.985]; }, 1, arc * R);
  if (bark > 0.05) {
    const lim = (s: number, y: number) => (round ? 0 : (0.02 + 0.24 * Math.pow(fbm3(y * 7, s, 1, 3, seed + 9), 2)) * arc), gone = (a: number, y: number) => smooth(bark - 0.06, bark + 0.02, fbm3(Math.cos(a) * 1.5, Math.sin(a) * 1.5 + 2, y * 5, 3, seed + 12) * 1.25);
    const ang = (t: number, y: number) => h0 + lim(1, y) + (arc - lim(1, y) - lim(2, y)) * t, lift = (t: number, y: number) => (round ? 0 : Math.pow(Math.abs(2 * t - 1), 5) * 0.12 * R * smooth(0.40, 0.70, fbm3(y * 9, t > 0.5 ? 1 : 0, 6, 2, seed + 11)));
    const out = (t: number, y: number) => { const a = ang(t, y); return wood(a, y) + lift(t, y) + (tb * (0.75 + 0.9 * (fbm3(Math.cos(a) * 5, Math.sin(a) * 5, y * 11, 3, seed + 10) - 0.4))) * (1 - gone(a, y)) - gone(a, y) * R * 0.05; };
    strip(na, (t, y) => { const a = ang(t, y), w = out(t, y); return [Math.cos(a) * w, Math.sin(a) * w, w / R]; }, 0, arc * R);
    if (!round) for (const e of [0, 1]) strip(1, (t, y) => { const a = ang(e, y), w = out(e, y), lo = wood(a, y) * 0.97 + lift(e, y) * 0.55, q = lo + (w - lo) * t; return [Math.cos(a) * q, Math.sin(a) * q, 1.2]; }, 0, tb, e === 1);
    for (const e of [-1, 1]) { const o = pos.length / 3, y = (e * len) / 2; for (let i = 0; i <= na; i++) for (const q of [0, 1]) { const t = i / na, a = ang(t, y), w = q ? out(t, y) : wood(a, y) * 0.97; put(Math.cos(a) * w, Math.sin(a) * w, y, 0, q * tb, t * arc * R, 1.2); } for (let i = 0; i < na; i++) { const a = o + i * 2; if (e > 0) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  }
  for (const e of [-1, 1]) {
    const y = (e * len) / 2, ring: [number, number][] = [], fa = facePt(-1), fb = facePt(1); if (!round) for (let i = 0; i <= 7; i++) { const q = fa(i / 7, y); ring.push([q[0], q[1]]); } for (let i = round ? 0 : 1; i < na; i++) { const a = h0 + (arc * i) / na, w = wood(a, y) * 0.985; ring.push([Math.cos(a) * w, Math.sin(a) * w]); } if (!round) for (let i = 7; i >= 0; i--) { const q = fb(i / 7, y); ring.push([q[0], q[1]]); }
    const o = pos.length / 3, n = ring.length, mx = round ? 0 : cx, K = 3; for (let k = 0; k <= K; k++) for (const [x, z] of ring) { const f = k / K, X = mx + (x - mx) * f, Z = z * f; put(X, Z, y, 2, X, Z, Math.hypot(X, Z) / R); }
    for (let k = 0; k < K; k++) for (let i = 0; i < n; i++) { const a = o + k * n + i, b = o + k * n + ((i + 1) % n), c = a + n, d = b + n; if (e > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 1)); g.setAttribute('pith', new THREE.Float32BufferAttribute(pith, 3)); g.setIndex(idx); g.computeVertexNormals();
  const s0 = r.range(-0.1, 0.1) * len, bu = new Float32Array(kind.length); for (let i = 0; i < bu.length; i++) bu[i] = 0.95 * clamp(1 - Math.abs(pos[i * 3 + 1]! + s0) / (len * 0.62)); g.setAttribute('burn', new THREE.BufferAttribute(bu, 1)); return g;
}

/**
 * The rib of a bife con hueso, as its own part: the bone sawn through lengthwise, lying along the v=0 side of the cut, the full height of the steak.
 * `bq` = (local x, 0..1 from the rim of a sawn face to its middle, part: 0 the rounded outside, 1 the two sawn faces and the meat side, 2 the sawn ends).
 */
export function bifeBoneGeometry(c: CutSpec, n = 64, m = 10): THREE.BufferGeometry {
  const pos: number[] = [], bq: number[] = [], idx: number[] = [], u0 = 0.06, u1 = 0.985, L = c.length, W = c.width;
  const at = (s: number) => { const u = u0 + (u1 - u0) * s, bw = BIFE.boneW(c, u), z0 = (BIFE.bot(c, u) - 0.5) * W; return { u, bw, z0, x: (u - 0.5) * L }; };
  // cross-section: up the outer side (rounded), across the top, down the meat side, back across the bottom; each point = [across 0..1, height 0..1, kind]
  const prof: [number, number, number][] = [];
  for (let j = 0; j <= m; j++) { const a = -Math.PI / 2 + (j / m) * Math.PI; prof.push([0.5 - 0.5 * Math.cos(a) * 0.30, 0.5 + 0.5 * Math.sin(a), 0]); }   // outer side: a soft round
  for (let j = 1; j < m; j++) prof.push([0.15 + 0.85 * (j / m), 1, 1]);                                                                            // top face
  prof.push([1, 0.97, 1], [1, 0.03, 1]);                                                                                                          // meat side: flat against the muscle
  for (let j = m - 1; j > 0; j--) prof.push([0.15 + 0.85 * (j / m), 0, 1]);                                                                       // bottom face
  const P = prof.length;
  for (let i = 0; i <= n; i++) {
    const s = i / n, { u, bw, z0, x } = at(s), th = thicknessAt(c, clamp(u, 0.02, 0.98), clamp(BIFE.bot(c, u) + (bw * 0.5) / W, 0, 1)), H = Math.max(0.006, th * 0.93), lo = 0.0014 + lowerAt(c, u, BIFE.bot(c, u) + (bw * 0.6) / W) * 0.5;
    for (const [a, hh, k] of prof) { const z = z0 + a * bw, wob = k ? 0.00025 * (vnoise3(x * 300, a * 9, hh * 3, c.seed + 61) - 0.5) : 0; pos.push(x, lo + hh * H + (hh > 0.5 ? wob : -wob), z); bq.push(x, k ? clamp(Math.min(a - 0.15, 1 - a) / 0.425) : 0, k); }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < P; j++) { const a = i * P + j, b = i * P + ((j + 1) % P), d = a + P, e = b + P; idx.push(a, b, d, b, e, d); }
  // sawn ends
  for (const e of [0, n]) { const o = pos.length / 3; let cx = 0, cy = 0, cz = 0; for (let j = 0; j < P; j++) { const q = (e * P + j) * 3; pos.push(pos[q]!, pos[q + 1]!, pos[q + 2]!); bq.push(pos[q]!, 0, 2); cx += pos[q]!; cy += pos[q + 1]!; cz += pos[q + 2]!; } pos.push(cx / P, cy / P, cz / P); bq.push(cx / P, 1, 2); for (let j = 0; j < P; j++) { const a = o + j, b = o + ((j + 1) % P); if (e) idx.push(a, b, o + P); else idx.push(b, a, o + P); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('bq', new THREE.Float32BufferAttribute(bq, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
