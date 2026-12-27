import { hash3 } from '../shared/rng';

/** The numbers behind the noise textures. No three.js here: it runs in a worker (crew.ts) or, failing that, on the main thread. */
export type NoiseId = 'vol' | 'tile' | 'fine';
export const NOISE_IDS: readonly NoiseId[] = ['vol', 'tile', 'fine'];
export const VOL_N = 64, TILE_N = 512, FINE_N = 1024;

const F = new Float32Array(1), U = new Uint32Array(F.buffer);
/** Same truncating float16 as THREE.DataUtils.toHalfFloat, for the 0..1 values used here. */
export function half(v: number): number { F[0] = v; const b = U[0]!, e = (b >>> 23) & 255, m = b & 0x7fffff, s = (b >>> 16) & 0x8000; if (e < 103) return s; if (e < 113) return s | (m >> (126 - e)) + (0x400 >> (113 - e)); return s | (((e - 112) << 10) + (m >> 13)); }
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const mod = (a: number, n: number) => ((a % n) + n) % n;
const G = Float64Array.of(1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 1, 1, 0, -1, 1, 0, 0, -1, 1, 0, -1, -1);

/** One octave of tileable Perlin noise. The hashes of its lattice (period `p`, `k` layers from z0) are drawn once; asking for them at every sample was most of the wait. */
function perlin(p: number, seed: number, z0 = 0, k = p): (x: number, y: number, z: number) => number {
  const g = new Uint8Array(p * p * k); for (let c = 0; c < k; c++) for (let b = 0; b < p; b++) for (let a = 0; a < p; a++) g[a + p * (b + p * c)] = ((hash3(a, b, mod(z0 + c, p), seed) * 16) | 0) * 3;
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi, u = fade(fx), v = fade(fy), w = fade(fz);
    const x0 = xi % p, x1 = (xi + 1) % p, y0 = (yi % p) * p, y1 = ((yi + 1) % p) * p, zs = p * p, z1 = ((zi - z0) % k) * zs, z2 = ((zi - z0 + 1) % k) * zs;
    const d = (i: number, X: number, Y: number, Z: number): number => { const h = g[i]!; return G[h]! * X + G[h + 1]! * Y + G[h + 2]! * Z; }, l = (a: number, b: number, t: number): number => a + (b - a) * t, X = fx - 1, Y = fy - 1, Z = fz - 1;
    return l(l(l(d(x0 + y0 + z1, fx, fy, fz), d(x1 + y0 + z1, X, fy, fz), u), l(d(x0 + y1 + z1, fx, Y, fz), d(x1 + y1 + z1, X, Y, fz), u), v), l(l(d(x0 + y0 + z2, fx, fy, Z), d(x1 + y0 + z2, X, fy, Z), u), l(d(x0 + y1 + z2, fx, Y, Z), d(x1 + y1 + z2, X, Y, Z), u), v), w);
  };
}
/** Distances to the nearest and second nearest point of a tileable scatter, one point per cell. */
function worley(p: number, seed: number, dims: 2 | 3): (x: number, y: number, z: number, out: Float32Array) => void {
  const L = dims === 3 ? p : 1, P = new Float64Array(p * p * L * 3); for (let c = 0; c < L; c++) for (let b = 0; b < p; b++) for (let a = 0; a < p; a++) for (let i = 0; i < dims; i++) P[(a + p * (b + p * c)) * 3 + i] = hash3(a, b, c, seed + i);
  const k0 = dims === 3 ? -1 : 0, k1 = dims === 3 ? 1 : 0;
  return (x, y, z, out) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let f1 = 9, f2 = 9;
    for (let k = k0; k <= k1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const q = (mod(xi + i, p) + p * (mod(yi + j, p) + p * (dims === 3 ? mod(zi + k, p) : 0))) * 3, dx = xi + i + P[q]! - x, dy = yi + j + P[q + 1]! - y, dz = dims === 3 ? zi + k + P[q + 2]! - z : 0, d = dx * dx + dy * dy + dz * dz;
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    out[0] = Math.sqrt(f1); out[1] = Math.sqrt(f2);
  };
}

/** R fbm, G distance to the nearest cell point, B distance to the cell border (F2-F1), A a second fbm. */
function vol(): Uint16Array<ArrayBuffer> {
  const n = VOL_N, d = new Uint16Array(n * n * n * 4), w = new Float32Array(2), a1 = perlin(4, 1), a2 = perlin(8, 2), a3 = perlin(16, 3), b1 = perlin(4, 11), b2 = perlin(8, 12), wo = worley(6, 21, 3); let q = 0;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const X = x / n, Y = y / n, Z = z / n, a = a1(X * 4, Y * 4, Z * 4) * 0.6 + a2(X * 8, Y * 8, Z * 8) * 0.3 + a3(X * 16, Y * 16, Z * 16) * 0.15, b = b1(X * 4, Y * 4, Z * 4) * 0.6 + b2(X * 8, Y * 8, Z * 8) * 0.35; wo(X * 6, Y * 6, Z * 6, w);
    d[q++] = half(0.5 + a * 0.75); d[q++] = half(Math.min(1, w[0]!)); d[q++] = half(Math.min(1, w[1]! - w[0]!)); d[q++] = half(0.5 + b * 0.75);
  }
  return d;
}
/** R fbm of six octaves, G and B cells as above, A ridges. */
function tile(): Uint16Array<ArrayBuffer> {
  const m = TILE_N, e = new Uint16Array(m * m * 4), w = new Float32Array(2), oct = Array.from({ length: 6 }, (_, o) => perlin(4 << o, 40 + o, Math.floor(0.37 + o * 1.3), 2)), wo = worley(16, 71, 2); let q = 0;
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const X = x / m, Y = y / m; let f = 0, amp = 0.55, p = 4, r = 0;
    for (let o = 0; o < 6; o++) { const v = oct[o]!(X * p, Y * p, 0.37 + o * 1.3); f += v * amp; r += (1 - Math.abs(v) * 2.2) * amp; amp *= 0.52; p *= 2; }
    wo(X * 16, Y * 16, 0, w);
    e[q++] = half(0.5 + f * 0.8); e[q++] = half(Math.min(1, w[0]!)); e[q++] = half(Math.min(1, w[1]! - w[0]!)); e[q++] = half(Math.max(0, Math.min(1, r * 0.9)));
  }
  return e;
}
/** Photograph-like: energy hardly falls with scale (gain 0.85), so albedo keeps contrast right down to the grain of sand. */
function fine(): Uint8Array<ArrayBuffer> {
  const M = FINE_N, u8 = new Uint8Array(M * M * 4), oct = [8, 16, 32, 64, 128, 256].map((p, o) => { const s = Math.min(M, p * 8), a = new Float32Array(s * s), b = new Float32Array(s * s), za = 0.41 + o * 1.7, zb = 0.73 + o * 1.7, A = perlin(p, 90 + o, Math.floor(za), 2), B = perlin(p, 120 + o, Math.floor(zb), 2); for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { a[x + y * s] = A((x / s) * p, (y / s) * p, za); b[x + y * s] = B((x / s) * p, (y / s) * p, zb); } return { s, a, b }; });
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    let f = 0, g = 0, amp = 0.42; for (const o of oct) { const k = M / o.s, fx = x / k, fy = y / k, x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, x1 = (x0 + 1) % o.s, y1 = ((y0 + 1) % o.s) * o.s, r0 = y0 * o.s, w0 = (1 - tx) * (1 - ty), w1 = tx * (1 - ty), w2 = (1 - tx) * ty, w3 = tx * ty; f += amp * (o.a[x0 + r0]! * w0 + o.a[x1 + r0]! * w1 + o.a[x0 + y1]! * w2 + o.a[x1 + y1]! * w3); g += amp * (o.b[x0 + r0]! * w0 + o.b[x1 + r0]! * w1 + o.b[x0 + y1]! * w2 + o.b[x1 + y1]! * w3); amp *= 0.85; }
    const i = (x + y * M) * 4, c = (v: number) => Math.max(0, Math.min(255, v * 255)); u8[i] = c(0.5 + f * 0.62); u8[i + 1] = c(0.5 + g * 0.62); u8[i + 2] = c(hash3(x, y, 3, 77)); u8[i + 3] = 255;
  }
  return u8;
}
export const noiseData = (id: NoiseId): Uint16Array<ArrayBuffer> | Uint8Array<ArrayBuffer> => (id === 'vol' ? vol() : id === 'tile' ? tile() : fine());
