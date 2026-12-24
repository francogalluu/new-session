/** Solid modelling for the few organic things in the shop (Cacho, the cat, half a cow): distance fields meshed with surface nets. */
import * as THREE from 'three/webgpu';
export type Field = (x: number, y: number, z: number) => number;
export const smin = (a: number, b: number, k: number): number => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);
export const ball = (x: number, y: number, z: number, cx: number, cy: number, cz: number, r: number): number => Math.hypot(x - cx, y - cy, z - cz) - r;
export const egg = (x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): number => { const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, k0 = Math.hypot(a, b, c), k1 = Math.hypot(a / rx, b / ry, c / rz); return k0 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1; };
export const rod = (x: number, y: number, z: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r0: number, r1 = r0): number => { const px = x - ax, py = y - ay, pz = z - az, dx = bx - ax, dy = by - ay, dz = bz - az, h = Math.max(0, Math.min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz))); return Math.hypot(px - dx * h, py - dy * h, pz - dz * h) - (r0 + (r1 - r0) * h); };
export const slab = (x: number, y: number, z: number, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, r: number): number => { const a = Math.abs(x - cx) - hx + r, b = Math.abs(y - cy) - hy + r, c = Math.abs(z - cz) - hz + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r; };

/** Naive surface nets with normals from the field gradient. `h` is the cell size in metres. */
export function mesh(f: Field, lo: [number, number, number], hi: [number, number, number], h: number): THREE.BufferGeometry {
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1, D = new Float32Array(nx * ny * nz), I = new Int32Array(nx * ny * nz).fill(-1), at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  // coarse pass first: cells far from the surface are filled with their distance
  const B = 4; for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = f(lo[0] + (i + 1.5) * h, lo[1] + (j + 1.5) * h, lo[2] + (k + 1.5) * h), far = Math.abs(c) > h * 4.2;
    for (let c2 = k; c2 < Math.min(nz, k + B); c2++) for (let b = j; b < Math.min(ny, j + B); b++) for (let a = i; a < Math.min(nx, i + B); a++) D[at(a, b, c2)] = far ? c : f(lo[0] + a * h, lo[1] + b * h, lo[2] + c2 * h);
  }
  const pos: number[] = [], idx: number[] = [], C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]] as const, E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const, v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let m = 0; for (let q = 0; q < 8; q++) { const c = C[q]!; v[q] = D[at(i + c[0], j + c[1], k + c[2])]!; if (v[q]! < 0) m |= 1 << q; } if (m === 0 || m === 255) continue;
    let n = 0, x = 0, y = 0, z = 0; for (const [a, b] of E) { const p = v[a]!, q = v[b]!; if (p < 0 === q < 0) continue; const t = p / (p - q), A = C[a]!, Q = C[b]!; x += A[0] + (Q[0] - A[0]) * t; y += A[1] + (Q[1] - A[1]) * t; z += A[2] + (Q[2] - A[2]) * t; n++; }
    I[at(i, j, k)] = pos.length / 3; pos.push(lo[0] + (i + x / n) * h, lo[1] + (j + y / n) * h, lo[2] + (k + z / n) * h);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = D[at(i, j, k)]! < 0, q = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
    if (s !== D[at(i + 1, j, k)]! < 0) q(I[at(i, j - 1, k - 1)]!, I[at(i, j, k - 1)]!, I[at(i, j, k)]!, I[at(i, j - 1, k)]!, !s);
    if (s !== D[at(i, j + 1, k)]! < 0) q(I[at(i - 1, j, k - 1)]!, I[at(i - 1, j, k)]!, I[at(i, j, k)]!, I[at(i, j, k - 1)]!, !s);
    if (s !== D[at(i, j, k + 1)]! < 0) q(I[at(i - 1, j - 1, k)]!, I[at(i, j - 1, k)]!, I[at(i, j, k)]!, I[at(i - 1, j, k)]!, !s);
  }
  const nor = new Float32Array(pos.length), e = h * 0.6; for (let i = 0; i < pos.length; i += 3) {
    let x = pos[i]!, y = pos[i + 1]!, z = pos[i + 2]!; let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e); const l = Math.hypot(gx, gy, gz) || 1; gx /= l; gy /= l; gz /= l; const d = Math.max(-h * 0.5, Math.min(h * 0.5, f(x, y, z))); x -= gx * d; y -= gy * d; z -= gz * d; pos[i] = x; pos[i + 1] = y; pos[i + 2] = z; nor[i] = gx; nor[i + 1] = gy; nor[i + 2] = gz;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2)); g.setIndex(idx); return g;
}
