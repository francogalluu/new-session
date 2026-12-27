import { fbm3 } from '../shared/rng';

/**
 * The mesh of a bare hand, grown from a distance field: bones are tapered capsules, flesh is a smooth union of them, skin is meshed with surface nets.
 * Hand frame, metres: wrist at the origin, fingers toward -z, back of the hand +y, thumb on the -x side. Pure numbers: a worker of the crew does it while the page loads.
 */
/** 0 up to `min`, 1 from `max` on, as in THREE.MathUtils. */
const ramp = (x: number, min: number, max: number): number => { if (x <= min) return 0; if (x >= max) return 1; x = (x - min) / (max - min); return x * x * (3 - 2 * x); };
type V = [number, number, number];
/** Curl of the three joints and sideways splay of a finger, radians. */
type Curl = [number, number, number, number?];
export interface HandPose { fingers: [Curl, Curl, Curl, Curl]; thumb: [V, V, V]; }
export type PoseName = 'pinza' | 'puño' | 'pizca' | 'palma';

export const POSES: Record<PoseName, HandPose> = {
  // overhand on the tongs: thumb on one arm, fingers round the other
  pinza: { fingers: [[0.16, 0.38, 0.26, 0.05], [0.30, 0.62, 0.34, 0.0], [0.42, 0.80, 0.42, -0.04], [0.55, 0.88, 0.45, -0.10]], thumb: [[-0.031, -0.036, -0.044], [-0.028, -0.066, -0.066], [-0.020, -0.086, -0.088]] },
  'puño': { fingers: [[1.10, 1.45, 0.75, 0.02], [1.18, 1.50, 0.80, 0], [1.24, 1.50, 0.80, -0.03], [1.30, 1.45, 0.80, -0.08]], thumb: [[-0.040, -0.028, -0.044], [-0.030, -0.052, -0.068], [-0.006, -0.057, -0.082]] },
  // a pinch of salt: thumb rubbing along the first two fingers
  pizca: { fingers: [[0.62, 0.70, 0.42, -0.02], [0.68, 0.74, 0.44, 0.02], [0.80, 0.90, 0.45, 0.0], [0.88, 0.95, 0.45, -0.04]], thumb: [[-0.036, -0.032, -0.044], [-0.030, -0.054, -0.074], [-0.014, -0.066, -0.098]] },
  palma: { fingers: [[0.10, 0.16, 0.10, 0.13], [0.08, 0.14, 0.10, 0.02], [0.12, 0.17, 0.10, -0.09], [0.17, 0.20, 0.12, -0.22]], thumb: [[-0.047, -0.014, -0.043], [-0.071, -0.018, -0.068], [-0.090, -0.021, -0.090]] },
};
const MCP: V[] = [[-0.0245, 0.0035, -0.090], [-0.003, 0.0065, -0.094], [0.0175, 0.0045, -0.088], [0.0355, -0.0015, -0.078]];
const LEN: V[] = [[0.043, 0.026, 0.019], [0.047, 0.029, 0.020], [0.044, 0.027, 0.020], [0.034, 0.020, 0.018]];
const RAD: [number, number, number, number][] = [[0.0102, 0.0090, 0.0081, 0.0068], [0.0104, 0.0092, 0.0083, 0.0070], [0.0098, 0.0087, 0.0078, 0.0066], [0.0087, 0.0075, 0.0067, 0.0057]];

interface Cone { a: V; b: V; ra: number; rb: number; }
const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const cone = (x: number, y: number, z: number, c: Cone) => {
  const bx = c.b[0] - c.a[0], by = c.b[1] - c.a[1], bz = c.b[2] - c.a[2], px = x - c.a[0], py = y - c.a[1], pz = z - c.a[2], t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (c.ra + (c.rb - c.ra) * t);
};
/** Joint positions of one finger, and the direction its nail faces. */
function chain(i: number, c: Curl): { j: V[]; up: V } {
  const s = c[3] ?? 0, j: V[] = [MCP[i]!]; let a = 0, up: V = [0, 1, 0];
  for (let k = 0; k < 3; k++) { a += c[k] as number; const l = LEN[i]![k]!, f = Math.cos(a), p = j[k]!; j.push([p[0] - Math.sin(s) * f * l, p[1] - Math.sin(a) * l, p[2] - Math.cos(s) * f * l]); up = [-Math.sin(s) * Math.sin(a), Math.cos(a), -Math.cos(s) * Math.sin(a)]; }
  return { j, up };
}

export interface HandData { pos: Float32Array<ArrayBuffer>; nor: Float32Array<ArrayBuffer>; tone: Float32Array<ArrayBuffer>; idx: Uint32Array<ArrayBuffer>; }
export function handData(pose: HandPose, cell = 0.0019): HandData {
  const fing = pose.fingers.map((c, i) => chain(i, c)), T: V[] = [[-0.021, -0.008, -0.016], ...pose.thumb], tr = [0.0165, 0.0128, 0.0108, 0.0086];
  const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], norm = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, crs = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const chains = fing.map((f, i) => [0, 1, 2].map((k): Cone => ({ a: f.j[k]!, b: f.j[k + 1]!, ra: RAD[i]![k]!, rb: RAD[i]![k + 1]! })));
  chains.push([0, 1, 2].map((k): Cone => ({ a: T[k]!, b: T[k + 1]!, ra: tr[k]!, rb: tr[k + 1]! })));
  // thumb nail looks away from the fingers it opposes
  const td = norm(sub(T[3]!, T[2]!)), tUp = norm(crs(crs(td, norm(sub(T[2]!, [0.0, -0.03, -0.085]))), td));
  const tips = [...fing.map((f, i) => ({ p: f.j[3]!, d: norm(sub(f.j[3]!, f.j[2]!)), up: f.up, r: RAD[i]![3]! })), { p: T[3]!, d: td, up: tUp, r: tr[3]! }];
  const palm: Cone[] = [...MCP.map((m, i): Cone => ({ a: [-0.013 + i * 0.0095, -0.002, -0.004], b: [m[0], m[1] - 0.003, m[2] + 0.002], ra: 0.0165, rb: 0.0128 - i * 0.0006 })), { a: [-0.020, -0.010, -0.020], b: [-0.027, -0.016, -0.056], ra: 0.0165, rb: 0.0125 }, { a: [0.018, -0.008, -0.014], b: [0.029, -0.010, -0.062], ra: 0.0160, rb: 0.0125 }, { a: [-0.009, 0, 0.004], b: [-0.010, -0.001, -0.012], ra: 0.0168, rb: 0.0168 }, { a: [0.010, 0, 0.004], b: [0.012, -0.001, -0.012], ra: 0.0165, rb: 0.0165 }];
  const web: Cone = { a: [-0.026, -0.008, -0.070], b: T[1]!, ra: 0.0075, rb: 0.0085 };
  const tend = MCP.map((m, i): Cone => ({ a: [-0.006 + i * 0.004, 0.0135, -0.010], b: [m[0], m[1] + 0.0085, m[2] + 0.004], ra: 0.0016, rb: 0.0028 }));
  const joints = chains.flatMap((c, i) => c.slice(1).map((k, n) => ({ p: k.a, r: k.ra, i, n })));
  const field = (x: number, y: number, z: number): number => {
    let p = 1; for (const c of palm) p = smin(p, cone(x, y, z, c), 0.014); p = smin(p, cone(x, y, z, web), 0.014); for (const c of tend) p = smin(p, cone(x, y, z, c), 0.0055);
    for (const m of MCP) p = smin(p, Math.hypot(x - m[0], y - m[1] - 0.0035, z - m[2]) - 0.0098, 0.006);   // knuckles
    let d = p; for (let i = 0; i < 5; i++) { let f = 1; for (const c of chains[i]!) f = smin(f, cone(x, y, z, c), 0.0035); const root = i < 4 ? MCP[i]! : T[1]!, near = Math.hypot(x - root[0], y - root[1], z - root[2]); d = smin(d, f, near < 0.030 ? 0.0100 * (1 - near / 0.030) + 0.0007 : 0.0007); }
    return d;
  };
  const skin = (x: number, y: number, z: number): { d: number; red: number; nail: number; line: number } => {
    let d = field(x, y, z), red = 0, nail = 0, line = 0;
    for (const t of tips) { const q: V = [x - t.p[0], y - t.p[1], z - t.p[2]], al = q[0] * t.d[0] + q[1] * t.d[1] + q[2] * t.d[2], u = q[0] * t.up[0] + q[1] * t.up[1] + q[2] * t.up[2], s2 = Math.max(0, q[0] ** 2 + q[1] ** 2 + q[2] ** 2 - al * al - u * u), s = Math.sqrt(s2), e = Math.hypot((al - 0.0012) / (t.r * 0.98), s / (t.r * 0.74)); if (u > 0 && e < 1.6) { const n = 1 - ramp(e, 0.90, 1.0); nail = Math.max(nail, n); d -= -0.00035 * ramp(e, 1.35, 1.02) * (1 - n) * -1 - 0.0002 * n; } red = Math.max(red, ramp(al, -0.006, 0.004) * (Math.hypot(...q) < t.r * 2.2 ? 0.75 : 0)); }
    for (const j of joints) { const l = Math.hypot(x - j.p[0], y - j.p[1], z - j.p[2]); red = Math.max(red, 0.8 * ramp(l, j.r * 1.9, j.r * 0.9)); const c = chains[j.i]![j.n]!, dir = norm(sub(c.b, c.a)), al = (x - j.p[0]) * dir[0] + (y - j.p[1]) * dir[1] + (z - j.p[2]) * dir[2]; if (l < j.r * 1.6) line = Math.max(line, ramp(Math.abs(al), 0.0060, 0.0015)); }
    for (const m of MCP) red = Math.max(red, 0.55 * ramp(Math.hypot(x - m[0], y - m[1] - 0.012, z - m[2]), 0.013, 0.004));
    d += (fbm3(x * 110, y * 110, z * 110, 2, 5) - 0.5) * 0.0007; return { d, red, nail, line };
  };
  // surface nets
  const lo: V = [1, 1, 1], hi: V = [-1, -1, -1]; for (const c of [...palm, ...chains.flat()]) for (const [p, r] of [[c.a, c.ra], [c.b, c.rb]] as [V, number][]) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p[k]! - r - 0.012); hi[k] = Math.max(hi[k]!, p[k]! + r + 0.012); }
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k]! - lo[k]!) / cell) + 1) as V, [nx, ny, nz] = n, F = new Float32Array(nx * ny * nz), at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  // coarse pass skips the empty blocks: the field is a true distance to within a millimetre or so
  const B = 4; for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = field(lo[0] + (i + B / 2) * cell, lo[1] + (j + B / 2) * cell, lo[2] + (k + B / 2) * cell), far = Math.abs(c) > cell * B * 0.9 + 0.004;
    for (let kk = k; kk < Math.min(nz, k + B); kk++) for (let jj = j; jj < Math.min(ny, j + B); jj++) for (let ii = i; ii < Math.min(nx, i + B); ii++) F[at(ii, jj, kk)] = far ? c : field(lo[0] + ii * cell, lo[1] + jj * cell, lo[2] + kk * cell);
  }
  const id = new Int32Array(F.length).fill(-1), pos: number[] = [], nor: number[] = [], tone: number[] = [], idx: number[] = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = [F[at(i, j, k)]!, F[at(i + 1, j, k)]!, F[at(i, j + 1, k)]!, F[at(i + 1, j + 1, k)]!, F[at(i, j, k + 1)]!, F[at(i + 1, j, k + 1)]!, F[at(i, j + 1, k + 1)]!, F[at(i + 1, j + 1, k + 1)]!]; let m = 0; for (let q = 0; q < 8; q++) if (v[q]! < 0) m |= 1 << q; if (m === 0 || m === 255) continue;
    let sx = 0, sy = 0, sz = 0, c = 0; for (const [a, b] of EDGES) { const x = v[a]!, y = v[b]!; if ((x < 0) === (y < 0)) continue; const t = x / (x - y), A = CORNER[a]!, C = CORNER[b]!; sx += A[0] + (C[0] - A[0]) * t; sy += A[1] + (C[1] - A[1]) * t; sz += A[2] + (C[2] - A[2]) * t; c++; }
    let x = lo[0] + (i + sx / c) * cell, y = lo[1] + (j + sy / c) * cell, z = lo[2] + (k + sz / c) * cell; const h = 0.0005, g = (a: number, b: number, e: number): V => norm([field(a + h, b, e) - field(a - h, b, e), field(a, b + h, e) - field(a, b - h, e), field(a, b, e + h) - field(a, b, e - h)]);
    const N = g(x, y, z), s = skin(x, y, z); x -= N[0] * s.d; y -= N[1] * s.d; z -= N[2] * s.d; id[at(i, j, k)] = pos.length / 3; pos.push(x, y, z); nor.push(...N); tone.push(s.red, s.nail, s.line);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = F[at(i, j, k)]! < 0;
    if (s !== F[at(i + 1, j, k)]! < 0) quad(id[at(i, j - 1, k - 1)]!, id[at(i, j, k - 1)]!, id[at(i, j, k)]!, id[at(i, j - 1, k)]!, s);
    if (s !== F[at(i, j + 1, k)]! < 0) quad(id[at(i - 1, j, k - 1)]!, id[at(i - 1, j, k)]!, id[at(i, j, k)]!, id[at(i, j, k - 1)]!, s);
    if (s !== F[at(i, j, k + 1)]! < 0) quad(id[at(i - 1, j - 1, k)]!, id[at(i, j - 1, k)]!, id[at(i, j, k)]!, id[at(i - 1, j, k)]!, s);
  }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), tone: Float32Array.from(tone), idx: Uint32Array.from(idx) };
}
const CORNER: V[] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const EDGES: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
