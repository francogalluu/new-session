/**
 * Indirect light of the shop, path traced once on the CPU over a box model of the room (about a second) and stored as an L1
 * spherical-harmonic volume. Real-time lights add their own direct term; the volume holds the bounces, the sky through the
 * door and the wide soft part of the ceiling tubes. No three.js, so it can be tested.
 */
import { Rng } from '../shared/rng';
export type V = [number, number, number];
export interface GiBox { a: V; b: V; c: V; e?: V; }
export interface GiScene { lo: V; hi: V; boxes: GiBox[]; holes: { lo: V; hi: V; tint: number }[]; walls: { floor: V; ceil: V; left: V; right: V; back: V; front: V }; tubes: { p: V; q: V; i: V }[]; sunDir: V; sun: V; down: V; sky: V; street: V; }
export interface GiGrid { n: V; lo: V; hi: V; data: [Float32Array, Float32Array, Float32Array]; }

const EPS = 1e-3; const nrm: V = [0, 0, 0]; let hitBox: GiBox | null = null, hitWall = 0;
function trace(s: GiScene, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): number {
  let t = max; hitBox = null; hitWall = 0; const ix = 1 / (dx || 1e-9), iy = 1 / (dy || 1e-9), iz = 1 / (dz || 1e-9);
  for (const b of s.boxes) {
    let t0 = (b.a[0] - ox) * ix, t1 = (b.b[0] - ox) * ix, ax = 0; if (t0 > t1) { const k = t0; t0 = t1; t1 = k; }
    let u0 = (b.a[1] - oy) * iy, u1 = (b.b[1] - oy) * iy; if (u0 > u1) { const k = u0; u0 = u1; u1 = k; } if (u0 > t0) { t0 = u0; ax = 1; } if (u1 < t1) t1 = u1; if (t0 > t1) continue;
    let w0 = (b.a[2] - oz) * iz, w1 = (b.b[2] - oz) * iz; if (w0 > w1) { const k = w0; w0 = w1; w1 = k; } if (w0 > t0) { t0 = w0; ax = 2; } if (w1 < t1) t1 = w1; if (t0 > t1 || t0 < EPS || t0 >= t) continue;
    t = t0; hitBox = b; nrm[0] = ax === 0 ? -Math.sign(dx) : 0; nrm[1] = ax === 1 ? -Math.sign(dy) : 0; nrm[2] = ax === 2 ? -Math.sign(dz) : 0;
  }
  // the room itself, from inside
  const wx = ((dx > 0 ? s.hi[0] : s.lo[0]) - ox) * ix, wy = ((dy > 0 ? s.hi[1] : s.lo[1]) - oy) * iy, wz = ((dz > 0 ? s.hi[2] : s.lo[2]) - oz) * iz, w = Math.min(wx, wy, wz);
  if (w < t) { t = w; hitBox = null; if (w === wx) { hitWall = dx > 0 ? 4 : 3; nrm[0] = -Math.sign(dx); nrm[1] = nrm[2] = 0; } else if (w === wy) { hitWall = dy > 0 ? 2 : 1; nrm[1] = -Math.sign(dy); nrm[0] = nrm[2] = 0; } else { hitWall = dz > 0 ? 6 : 5; nrm[2] = -Math.sign(dz); nrm[0] = nrm[1] = 0; } }
  return t;
}
const hole = (s: GiScene, x: number, y: number, z: number): number => { for (const h of s.holes) if (y > h.lo[1] && y < h.hi[1] && z > h.lo[2] && z < h.hi[2] && x >= h.lo[0] - 0.02 && x <= h.hi[0] + 0.02) return h.tint; return 0; };
/** Direct light on a surface point: sun through the holes, the parallel part of the ceiling light, one random tube point. */
function direct(s: GiScene, x: number, y: number, z: number, n: V, r: Rng, out: V, real: boolean): void {
  const ox = x + n[0] * 2 * EPS, oy = y + n[1] * 2 * EPS, oz = z + n[2] * 2 * EPS, nx = n[0], ny = n[1], nz = n[2];
  if (real) {
    const c = nx * s.sunDir[0] + ny * s.sunDir[1] + nz * s.sunDir[2];
    if (c > 0) { const t = trace(s, ox, oy, oz, s.sunDir[0], s.sunDir[1], s.sunDir[2], 50); if (hitWall === 3) { const k = hole(s, ox + s.sunDir[0] * t, oy + s.sunDir[1] * t, oz + s.sunDir[2] * t) * c; for (let i = 0; i < 3; i++) out[i]! += s.sun[i]! * k; } }
    if (ny > 0) { trace(s, ox, oy, oz, 0.0001, 1, 0.0001, 50); if (hitWall === 2) for (let i = 0; i < 3; i++) out[i]! += s.down[i]! * ny; }
  }
  const u = s.tubes[r.int(s.tubes.length)]!, f = r.next(); let dx = u.p[0] + (u.q[0] - u.p[0]) * f - ox, dy = u.p[1] + (u.q[1] - u.p[1]) * f - oy, dz = u.p[2] + (u.q[2] - u.p[2]) * f - oz; const d = Math.hypot(dx, dy, dz); dx /= d; dy /= d; dz /= d;
  const cs = nx * dx + ny * dy + nz * dz; if (cs > 0) { const t = trace(s, ox, oy, oz, dx, dy, dz, d - 0.05); if (t >= d - 0.06) { const k = (cs * Math.max(0.12, dy) * s.tubes.length) / (d * d + 0.02); for (let i = 0; i < 3; i++) out[i]! += u.i[i]! * k; } }
}
const WALL = ['floor', 'floor', 'ceil', 'left', 'right', 'back', 'front'] as const;
const _E: V = [0, 0, 0], _n: V = [0, 0, 0];
function path(s: GiScene, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, r: Rng, out: V, bounces: number): void {
  let a = 1, b = 1, c = 1;
  for (let k = 0; k <= bounces; k++) {
    const t = trace(s, ox, oy, oz, dx, dy, dz, 50), x = ox + dx * t, y = oy + dy * t, z = oz + dz * t; let col: V;
    if (hitBox) { col = hitBox.c; const e = hitBox.e; if (e) { out[0] += a * e[0]; out[1] += b * e[1]; out[2] += c * e[2]; } }
    else { if (hitWall === 3) { const h = hole(s, x, y, z); if (h > 0) { const L = dy > -0.03 ? s.sky : s.street; out[0] += a * L[0] * h; out[1] += b * L[1] * h; out[2] += c * L[2] * h; return; } } col = s.walls[WALL[hitWall]!]; if (hitWall === 1 && y > 1) return; }
    a *= col[0]; b *= col[1]; c *= col[2]; _n[0] = nrm[0]; _n[1] = nrm[1]; _n[2] = nrm[2]; _E[0] = _E[1] = _E[2] = 0; direct(s, x, y, z, _n, r, _E, true);
    out[0] += (a * _E[0]) / Math.PI; out[1] += (b * _E[1]) / Math.PI; out[2] += (c * _E[2]) / Math.PI;
    // cosine bounce
    let gx = r.gauss(), gy = r.gauss(), gz = r.gauss(); const l = Math.hypot(gx, gy, gz) || 1; gx = gx / l + _n[0]; gy = gy / l + _n[1]; gz = gz / l + _n[2]; const m = Math.hypot(gx, gy, gz) || 1;
    dx = gx / m; dy = gy / m; dz = gz / m; ox = x + _n[0] * 2 * EPS; oy = y + _n[1] * 2 * EPS; oz = z + _n[2] * 2 * EPS;
  }
}
export function bakeGrid(s: GiScene, step = 0.3, rays = 96, seed = 5): GiGrid {
  const n: V = [0, 1, 2].map((i) => Math.max(2, Math.round((s.hi[i]! - s.lo[i]!) / step))) as V, N = n[0] * n[1] * n[2], data: GiGrid['data'] = [new Float32Array(N * 4), new Float32Array(N * 4), new Float32Array(N * 4)], bad = new Uint8Array(N), r = new Rng(seed), L: V = [0, 0, 0];
  const w = (4 * Math.PI) / rays, at = (i: number, k: number) => s.lo[k]! + ((i + 0.5) / n[k]!) * (s.hi[k]! - s.lo[k]!);
  for (let k = 0, q = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++, q++) {
    const x = at(i, 0), y = at(j, 1), z = at(k, 2);
    if (s.boxes.some((b) => x > b.a[0] && x < b.b[0] && y > b.a[1] && y < b.b[1] && z > b.a[2] && z < b.b[2])) { bad[q] = 1; continue; }
    const rot = r.next();
    for (let m = 0; m < rays; m++) { const h = 1 - (2 * (m + 0.5)) / rays, a = (m * 0.61803399 + rot) * 6.2831853, sn = Math.sqrt(1 - h * h), dx = Math.cos(a) * sn, dy = h, dz = Math.sin(a) * sn; L[0] = L[1] = L[2] = 0; path(s, x, y, z, dx, dy, dz, r, L, 3); for (let c = 0; c < 3; c++) { const e = Math.min(L[c]!, 8) * w, d = data[c]!; d[q * 4]! += e * dx; d[q * 4 + 1]! += e * dy; d[q * 4 + 2]! += e * dz; d[q * 4 + 3]! += e; } }
    // tubes seen directly: evenly spaced points instead of luck
    for (const u of s.tubes) for (let m = 0; m < 5; m++) { const f = (m + 0.5) / 5; let dx = u.p[0] + (u.q[0] - u.p[0]) * f - x, dy = u.p[1] + (u.q[1] - u.p[1]) * f - y, dz = u.p[2] + (u.q[2] - u.p[2]) * f - z; const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l; if (trace(s, x, y, z, dx, dy, dz, l - 0.05) < l - 0.06) continue; for (let c = 0; c < 3; c++) { const e = Math.min(2.5, (u.i[c]! * Math.max(0.12, dy)) / (l * l + 0.05)) / 5, d = data[c]!; d[q * 4]! += e * dx; d[q * 4 + 1]! += e * dy; d[q * 4 + 2]! += e * dz; d[q * 4 + 3]! += e; } }
  }
  // probes buried in furniture borrow from their neighbours, or they would leak darkness
  for (let pass = 0; pass < 5; pass++) { const nb = bad.slice(); for (let k = 0, q = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++, q++) { if (!bad[q]) continue; let c = 0; const S = new Float32Array(12); for (const [a, b, d] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as V[]) { const I = i + a, J = j + b, K = k + d; if (I < 0 || J < 0 || K < 0 || I >= n[0] || J >= n[1] || K >= n[2]) continue; const p = I + n[0] * (J + n[1] * K); if (bad[p]) continue; c++; for (let h = 0; h < 12; h++) S[h]! += data[(h / 4) | 0]![p * 4 + (h % 4)]!; } if (c) { for (let h = 0; h < 12; h++) data[(h / 4) | 0]![q * 4 + (h % 4)] = S[h]! / c; nb[q] = 0; } } bad.set(nb); }
  return { n, lo: s.lo, hi: s.hi, data };
}
/** Irradiance at a point for a normal, from the grid (nearest probe; used for the reflection proxy and tests). */
export function irradianceAt(g: GiGrid, p: V, n: V, out: V): V {
  const c = [0, 1, 2].map((k) => Math.max(0, Math.min(g.n[k]! - 1, Math.floor(((p[k]! + n[k]! * 0.15 - g.lo[k]!) / (g.hi[k]! - g.lo[k]!)) * g.n[k]!)))) as V, q = (c[0] + g.n[0] * (c[1] + g.n[1] * c[2])) * 4;
  for (let i = 0; i < 3; i++) { const d = g.data[i]!; out[i] = Math.max(0.05 * d[q + 3]!, 0.25 * d[q + 3]! + 0.5 * (n[0] * d[q]! + n[1] * d[q + 1]! + n[2] * d[q + 2]!)); } return out;
}
/** Quads of the box model with their outgoing light, for the reflection cube. */
export function proxyQuads(s: GiScene, g: GiGrid, cell = 0.28): { pos: number[]; col: number[] } {
  const pos: number[] = [], col: number[] = [], r = new Rng(9), E: V = [0, 0, 0], D: V = [0, 0, 0];
  const quad = (o: V, u: V, v: V, n: V, c: V, e: V | undefined, left: boolean): void => {
    const lu = Math.hypot(...u), lv = Math.hypot(...v), a = Math.max(1, Math.ceil(lu / cell)), b = Math.max(1, Math.ceil(lv / cell));
    for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) {
      const P = (x: number, y: number): V => [o[0] + (u[0] * x) / a + (v[0] * y) / b, o[1] + (u[1] * x) / a + (v[1] * y) / b, o[2] + (u[2] * x) / a + (v[2] * y) / b], m = P(i + 0.5, j + 0.5); let L: V;
      const h = left ? hole(s, s.lo[0], m[1], m[2]) : 0;
      if (h > 0) L = [s.sky[0] * h, s.sky[1] * h, s.sky[2] * h]; else { irradianceAt(g, m, n, E); D[0] = D[1] = D[2] = 0; for (let q = 0; q < 6; q++) direct(s, m[0], m[1], m[2], n, r, D, true); L = [0, 1, 2].map((k) => (c[k]! * (E[k]! + (D[k]! / 6) * 0.8)) / Math.PI + (e?.[k] ?? 0)) as V; }
      const q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)]; for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...q[k]!); col.push(...L); }
    }
  };
  const box = (a: V, b: V, c: (f: number) => V, e: V | undefined, k: 1 | -1): void => { const d: V = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; quad(a, [0, d[1], 0], [0, 0, d[2]], [-k, 0, 0], c(3), e, k < 0); quad([b[0], a[1], a[2]], [0, d[1], 0], [0, 0, d[2]], [k, 0, 0], c(4), e, false); quad(a, [d[0], 0, 0], [0, 0, d[2]], [0, -k, 0], c(1), e, false); quad([a[0], b[1], a[2]], [d[0], 0, 0], [0, 0, d[2]], [0, k, 0], c(2), e, false); quad(a, [d[0], 0, 0], [0, d[1], 0], [0, 0, -k], c(5), e, false); quad([a[0], a[1], b[2]], [d[0], 0, 0], [0, d[1], 0], [0, 0, k], c(6), e, false); };
  box(s.lo, s.hi, (f) => s.walls[WALL[f]!], undefined, -1); for (const b of s.boxes) box(b.a, b.b, () => b.c, b.e, 1);
  return { pos, col };
}
