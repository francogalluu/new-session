import { fbm3 } from '../../shared/rng';

/** Distance-field modelling kit for people: primitives, a surface-nets mesher on a non-uniform grid, and a "soup" that collects skinned vertices of many bodies into one mesh. */
export type V = [number, number, number];
export type Field = (x: number, y: number, z: number) => number;

export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
export const mad = (a: V, b: V, k: number): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: V): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V): V => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const mixV = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (x: number, a = 0, b = 1): number => (x < a ? a : x > b ? b : x);
/** Smoothstep that also works with e0 > e1. */
export const ss = (e0: number, e1: number, x: number): number => { const t = clamp((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };

export const smin = (a: number, b: number, k: number): number => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);
/** Tapered capsule. */
export const cone = (x: number, y: number, z: number, a: V, b: V, ra: number, rb: number): number => {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2], t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  const qx = px - bx * t, qy = py - by * t, qz = pz - bz * t; return Math.sqrt(qx * qx + qy * qy + qz * qz) - (ra + (rb - ra) * t);
};
/** Ellipsoid, first-order distance. */
export const ell = (x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): number => {
  const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, k0 = Math.sqrt(a * a + b * b + c * c), k1 = Math.sqrt((a / rx) ** 2 + (b / ry) ** 2 + (c / rz) ** 2);
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};
export { fbm3 };

/** Grid lines from lo to hi: `coarse` apart, but `fine` inside the bands, with a soft change of size between them. */
export function axis(lo: number, hi: number, coarse: number, bands: [number, number, number][] = []): Float64Array {
  const out = [lo]; let x = lo;
  while (x < hi) { let h = coarse; for (const [a, b, f] of bands) { const d = x < a ? a - x : x > b ? x - b : 0; h = Math.min(h, f + d * 0.45); } x += h; out.push(x); }
  return Float64Array.from(out);
}

export interface Net { pos: number[]; nor: number[]; idx: number[]; n: number; }
const CORNER: V[] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const EDGES: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

/** Surface nets over a rectilinear grid. Vertices are pulled onto the true surface, normals come from the field, so shading holds more detail than the triangles. */
export function nets(field: Field, X: Float64Array, Y: Float64Array, Z: Float64Array, slack = 0.006, e = 0.0007): Net {
  const nx = X.length, ny = Y.length, nz = Z.length, F = new Float32Array(nx * ny * nz), at = (i: number, j: number, k: number) => i + nx * (j + ny * k), B = 8;
  // octree-like sweep: a block whose centre is farther from the surface than its own corners is filled with that one value
  const fill = (i: number, j: number, k: number, n: number): void => {
    const i1 = Math.min(nx - 1, i + n), j1 = Math.min(ny - 1, j + n), k1 = Math.min(nz - 1, k + n), hx = (X[i1]! - X[i]!) / 2, hy = (Y[j1]! - Y[j]!) / 2, hz = (Z[k1]! - Z[k]!) / 2, c = field(X[i]! + hx, Y[j]! + hy, Z[k]! + hz);
    const ie = Math.min(nx, i + n), je = Math.min(ny, j + n), ke = Math.min(nz, k + n);
    if (Math.abs(c) > Math.sqrt(hx * hx + hy * hy + hz * hz) * 1.12 + slack) { for (let kk = k; kk < ke; kk++) for (let jj = j; jj < je; jj++) F.fill(c, at(i, jj, kk), at(ie - 1, jj, kk) + 1); return; }
    if (n > 2) { const m = n >> 1; for (let c0 = 0; c0 < 8; c0++) { const a = i + (c0 & 1 ? m : 0), b = j + (c0 & 2 ? m : 0), d = k + (c0 & 4 ? m : 0); if (a < nx && b < ny && d < nz) fill(a, b, d, m); } return; }
    for (let kk = k; kk < ke; kk++) for (let jj = j; jj < je; jj++) for (let ii = i; ii < ie; ii++) F[at(ii, jj, kk)] = field(X[ii]!, Y[jj]!, Z[kk]!);
  };
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) fill(i, j, k, B);
  const id = new Int32Array(F.length).fill(-1), pos: number[] = [], nor: number[] = [], idx: number[] = []; let n = 0; const v = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = at(i, j, k); v[0] = F[o]!; v[1] = F[o + 1]!; v[2] = F[o + nx]!; v[3] = F[o + nx + 1]!; const q = o + nx * ny; v[4] = F[q]!; v[5] = F[q + 1]!; v[6] = F[q + nx]!; v[7] = F[q + nx + 1]!;
    let m = 0; for (let a = 0; a < 8; a++) if (v[a]! < 0) m |= 1 << a; if (m === 0 || m === 255) continue;
    let sx = 0, sy = 0, sz = 0, c = 0; for (const [a, b] of EDGES) { const p = v[a]!, r = v[b]!; if ((p < 0) === (r < 0)) continue; const t = p / (p - r), A = CORNER[a]!, C = CORNER[b]!; sx += A[0] + (C[0] - A[0]) * t; sy += A[1] + (C[1] - A[1]) * t; sz += A[2] + (C[2] - A[2]) * t; c++; }
    const hx = X[i + 1]! - X[i]!, hy = Y[j + 1]! - Y[j]!, hz = Z[k + 1]! - Z[k]!; let x = X[i]! + (sx / c) * hx, y = Y[j]! + (sy / c) * hy, z = Z[k]! + (sz / c) * hz;
    // tetrahedral gradient: four samples give the normal and their mean gives the distance
    const a = field(x + e, y - e, z - e), b = field(x - e, y - e, z + e), d = field(x - e, y + e, z - e), g = field(x + e, y + e, z + e);
    let gx = a - b - d + g, gy = -a - b + d + g, gz = -a + b - d + g; const l = Math.hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l;
    const w = clamp((a + b + d + g) / 4 / Math.max(0.35, l / (4 * e)), -Math.min(hx, hy, hz) * 0.8, Math.min(hx, hy, hz) * 0.8); x -= gx * w; y -= gy * w; z -= gz * w;
    id[o] = n++; pos.push(x, y, z); nor.push(gx, gy, gz);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = at(i, j, k), s = F[o]! < 0;
    if (s !== F[o + 1]! < 0) quad(id[o - nx - nx * ny]!, id[o - nx * ny]!, id[o]!, id[o - nx]!, s);
    if (s !== F[o + nx]! < 0) quad(id[o - 1 - nx * ny]!, id[o - 1]!, id[o]!, id[o - nx * ny]!, s);
    if (s !== F[o + nx * ny]! < 0) quad(id[o - 1 - nx]!, id[o - nx]!, id[o]!, id[o - 1]!, s);
  }
  return { pos, nor, idx, n };
}
/** Drops triangles whose three corners all satisfy `gone`, and the vertices nobody uses any more. */
export function trim(g: Net, gone: Field): Net {
  const kill = new Uint8Array(g.n); for (let i = 0; i < g.n; i++) kill[i] = gone(g.pos[i * 3]!, g.pos[i * 3 + 1]!, g.pos[i * 3 + 2]!) > 0 ? 1 : 0;
  const map = new Int32Array(g.n).fill(-1), out: Net = { pos: [], nor: [], idx: [], n: 0 };
  for (let t = 0; t < g.idx.length; t += 3) { const a = g.idx[t]!, b = g.idx[t + 1]!, c = g.idx[t + 2]!; if (kill[a] && kill[b] && kill[c]) continue; for (const i of [a, b, c]) { if (map[i]! < 0) { map[i] = out.n++; out.pos.push(g.pos[i * 3]!, g.pos[i * 3 + 1]!, g.pos[i * 3 + 2]!); out.nor.push(g.nor[i * 3]!, g.nor[i * 3 + 1]!, g.nor[i * 3 + 2]!); } out.idx.push(map[i]!); } }
  return out;
}
/** Ambient occlusion from the field itself: how much solid sits above the surface within `r` metres. */
export function occlusion(f: Field, p: V, n: V, r: number): number {
  let o = 0; for (const [k, w] of [[0.35, 0.58], [1, 0.42]] as const) { const h = r * k; o += w * clamp(1 - f(p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h) / h); } return clamp(1 - o * 1.05);
}

/** Turns every triangle so that its front agrees with the normals of its corners; mirrored parts come out right without bookkeeping. */
export function wind(o: { pos: number[]; nor: number[]; idx: number[] }): void {
  const { pos: p, nor: n, idx: t } = o; for (let i = 0; i < t.length; i += 3) { const a = t[i]! * 3, b = t[i + 1]! * 3, c = t[i + 2]! * 3, ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!, vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
    if ((uy * vz - uz * vy) * (n[a]! + n[b]! + n[c]!) + (uz * vx - ux * vz) * (n[a + 1]! + n[b + 1]! + n[c + 1]!) + (ux * vy - uy * vx) * (n[a + 2]! + n[b + 2]! + n[c + 2]!) < 0) { const q = t[i + 1]!; t[i + 1] = t[i + 2]!; t[i + 2] = q; } }
}
/** Bone influences: up to four (bone, weight) pairs, flat. */
export type Weights = number[];
/** Vertices of one material for every person, ready to become a single skinned mesh. */
export class Soup {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly si: number[] = []; readonly sw: number[] = []; readonly idx: number[] = []; readonly ex: number[][]; n = 0;
  constructor(readonly names: string[], readonly sizes: number[]) { this.ex = names.map(() => []); }
  /** Adds one vertex; `w` indexes bones of the current person, `base` is where that person's bones start. */
  put(p: V, n: V, w: Weights, base: number, ...ex: number[][]): number {
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); let s = 0; for (let i = 1; i < w.length; i += 2) s += w[i]!; for (let i = 0; i < 4; i++) { const b = w[i * 2]; this.si.push(b === undefined ? 0 : base + b); this.sw.push(b === undefined ? 0 : w[i * 2 + 1]! / (s || 1)); }
    for (let i = 0; i < this.ex.length; i++) for (let k = 0; k < this.sizes[i]!; k++) this.ex[i]!.push(ex[i]![k] ?? 0); return this.n++;
  }
  net(g: Net, base: number, w: (p: V, n: V) => Weights, ex: (p: V, n: V) => number[][], place: (p: V) => V = (p) => p, turn: (n: V) => V = (n) => n, flip = false): void {
    const o = this.n; for (let i = 0; i < g.n; i++) { const p: V = [g.pos[i * 3]!, g.pos[i * 3 + 1]!, g.pos[i * 3 + 2]!], n: V = [g.nor[i * 3]!, g.nor[i * 3 + 1]!, g.nor[i * 3 + 2]!], e = ex(p, n); const q = place(p), m = turn(n); this.put(q, m, w(q, m), base, ...e); }
    for (let t = 0; t < g.idx.length; t += 3) if (flip) this.idx.push(o + g.idx[t]!, o + g.idx[t + 2]!, o + g.idx[t + 1]!); else this.idx.push(o + g.idx[t]!, o + g.idx[t + 1]!, o + g.idx[t + 2]!);
  }
}
/** Tube along a polyline, open or closed, with an elliptical section; returns positions, normals and (around, along) coordinates. */
export function tube(path: V[], r: (t: number) => [number, number], up: V, seg = 10, closed = false): Net & { uv: number[] } {
  const g: Net & { uv: number[] } = { pos: [], nor: [], idx: [], n: 0, uv: [] }, m = path.length; let L = 0;
  for (let i = 0; i < m; i++) {
    const a = path[closed ? (i + m - 1) % m : Math.max(0, i - 1)]!, b = path[closed ? (i + 1) % m : Math.min(m - 1, i + 1)]!, T = norm(sub(b, a)), S = norm(cross(T, up)), U = cross(S, T), [rx, ry] = r(i / (m - 1)); if (i) L += len(sub(path[i]!, path[i - 1]!));
    for (let k = 0; k <= seg; k++) { const q = (k / seg) * Math.PI * 2, c = Math.cos(q), s = Math.sin(q), n = norm(add(mul(S, c * ry), mul(U, s * rx))), p = add(path[i]!, add(mul(S, c * rx), mul(U, s * ry))); g.pos.push(...p); g.nor.push(...n); g.uv.push(k / seg, L); g.n++; }
  }
  const w = seg + 1, rows = closed ? m : m - 1; for (let i = 0; i < rows; i++) for (let k = 0; k < seg; k++) { const a = i * w + k, b = a + 1, c = ((i + 1) % m) * w + k, d = c + 1; g.idx.push(a, c, b, b, c, d); }
  return g;
}
