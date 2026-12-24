import * as THREE from 'three/webgpu';
import { hash3 } from '../shared/rng';

/** Tileable noise volumes/planes, computed once on the CPU and sampled everywhere instead of per-pixel noise math. */
const half = THREE.DataUtils.toHalfFloat;
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const mod = (a: number, n: number) => ((a % n) + n) % n;
const G = new Float32Array(48);
{ const g = [1,1,0,-1,1,0,1,-1,0,-1,-1,0,1,0,1,-1,0,1,1,0,-1,-1,0,-1,0,1,1,0,-1,1,0,1,-1,0,-1,-1,1,1,0,-1,1,0,0,-1,1,0,-1,-1]; G.set(g); }

export function perlinTile(x: number, y: number, z: number, p: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi, u = fade(fx), v = fade(fy), w = fade(fz);
  const g = (i: number, j: number, k: number) => {
    const h = (hash3(mod(xi + i, p), mod(yi + j, p), mod(zi + k, p), seed) * 16) | 0;
    return G[h * 3]! * (fx - i) + G[h * 3 + 1]! * (fy - j) + G[h * 3 + 2]! * (fz - k);
  };
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(l(l(g(0, 0, 0), g(1, 0, 0), u), l(g(0, 1, 0), g(1, 1, 0), u), v), l(l(g(0, 0, 1), g(1, 0, 1), u), l(g(0, 1, 1), g(1, 1, 1), u), v), w);
}
function worleyTile(x: number, y: number, z: number, p: number, seed: number, dims: 2 | 3, out: Float32Array): void {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let f1 = 9, f2 = 9;
  const k0 = dims === 3 ? -1 : 0, k1 = dims === 3 ? 1 : 0;
  for (let k = k0; k <= k1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const a = mod(xi + i, p), b = mod(yi + j, p), c = dims === 3 ? mod(zi + k, p) : 0;
    const dx = xi + i + hash3(a, b, c, seed) - x, dy = yi + j + hash3(a, b, c, seed + 1) - y;
    const dz = dims === 3 ? zi + k + hash3(a, b, c, seed + 2) - z : 0;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  out[0] = Math.sqrt(f1); out[1] = Math.sqrt(f2);
}

export interface NoiseSet { vol: THREE.Data3DTexture; tile: THREE.DataTexture; fine: THREE.DataTexture; }

export function makeNoise(): NoiseSet {
  const n = 64, d = new Uint16Array(n * n * n * 4), w = new Float32Array(2);
  let q = 0;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const X = x / n, Y = y / n, Z = z / n;
    const a = perlinTile(X * 4, Y * 4, Z * 4, 4, 1) * 0.6 + perlinTile(X * 8, Y * 8, Z * 8, 8, 2) * 0.3 + perlinTile(X * 16, Y * 16, Z * 16, 16, 3) * 0.15;
    const b = perlinTile(X * 4, Y * 4, Z * 4, 4, 11) * 0.6 + perlinTile(X * 8, Y * 8, Z * 8, 8, 12) * 0.35;
    worleyTile(X * 6, Y * 6, Z * 6, 6, 21, 3, w);
    d[q++] = half(0.5 + a * 0.75);                 // R fbm perlin
    d[q++] = half(Math.min(1, w[0]!));             // G worley F1
    d[q++] = half(Math.min(1, w[1]! - w[0]!));     // B worley F2-F1 (cell borders = 0)
    d[q++] = half(0.5 + b * 0.75);                 // A second fbm
  }
  const vol = new THREE.Data3DTexture(d as unknown as Uint16Array<ArrayBuffer>, n, n, n);
  vol.format = THREE.RGBAFormat; vol.type = THREE.HalfFloatType;
  vol.wrapS = vol.wrapT = vol.wrapR = THREE.RepeatWrapping; vol.minFilter = vol.magFilter = THREE.LinearFilter;
  vol.unpackAlignment = 1; vol.needsUpdate = true;

  const m = 512, e = new Uint16Array(m * m * 4); q = 0;
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const X = x / m, Y = y / m;
    let f = 0, amp = 0.55, p = 4, r = 0;
    for (let o = 0; o < 6; o++) { const v = perlinTile(X * p, Y * p, 0.37 + o * 1.3, p, 40 + o); f += v * amp; r += (1 - Math.abs(v) * 2.2) * amp; amp *= 0.52; p *= 2; }
    worleyTile(X * 16, Y * 16, 0, 16, 71, 2, w);
    e[q++] = half(0.5 + f * 0.8); e[q++] = half(Math.min(1, w[0]!)); e[q++] = half(Math.min(1, w[1]! - w[0]!)); e[q++] = half(Math.max(0, Math.min(1, r * 0.9)));
  }
  const tile = new THREE.DataTexture(e as unknown as Uint16Array<ArrayBuffer>, m, m, THREE.RGBAFormat, THREE.HalfFloatType);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping; tile.minFilter = THREE.LinearMipmapLinearFilter; tile.magFilter = THREE.LinearFilter;
  tile.generateMipmaps = true; tile.anisotropy = 8; tile.needsUpdate = true;
  // Second tile, photograph-like: energy hardly falls with scale (gain 0.85), so albedo keeps contrast right down to the grain of sand
  const M = 1024, u8 = new Uint8Array(M * M * 4), oct = [8, 16, 32, 64, 128, 256].map((p, o) => { const s = Math.min(M, p * 8), a = new Float32Array(s * s), b = new Float32Array(s * s); for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { a[x + y * s] = perlinTile((x / s) * p, (y / s) * p, 0.41 + o * 1.7, p, 90 + o); b[x + y * s] = perlinTile((x / s) * p, (y / s) * p, 0.73 + o * 1.7, p, 120 + o); } return { s, a, b }; });
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    let f = 0, g = 0, amp = 0.42; for (const o of oct) { const k = M / o.s, fx = x / k, fy = y / k, x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, x1 = (x0 + 1) % o.s, y1 = ((y0 + 1) % o.s) * o.s, r0 = y0 * o.s, w0 = (1 - tx) * (1 - ty), w1 = tx * (1 - ty), w2 = (1 - tx) * ty, w3 = tx * ty; f += amp * (o.a[x0 + r0]! * w0 + o.a[x1 + r0]! * w1 + o.a[x0 + y1]! * w2 + o.a[x1 + y1]! * w3); g += amp * (o.b[x0 + r0]! * w0 + o.b[x1 + r0]! * w1 + o.b[x0 + y1]! * w2 + o.b[x1 + y1]! * w3); amp *= 0.85; }
    const i = (x + y * M) * 4, c = (v: number) => Math.max(0, Math.min(255, v * 255)); u8[i] = c(0.5 + f * 0.62); u8[i + 1] = c(0.5 + g * 0.62); u8[i + 2] = c(hash3(x, y, 3, 77)); u8[i + 3] = 255;
  }
  const fine = new THREE.DataTexture(u8, M, M, THREE.RGBAFormat); fine.wrapS = fine.wrapT = THREE.RepeatWrapping; fine.minFilter = THREE.LinearMipmapLinearFilter; fine.magFilter = THREE.LinearFilter; fine.generateMipmaps = true; fine.anisotropy = 8; fine.needsUpdate = true;
  return { vol, tile, fine };
}
