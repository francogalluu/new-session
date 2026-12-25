import { Rng } from '../../shared/rng';
import { axis, clamp, cone, cross, dot, ell, fbm3, lerp, nets, norm, smax, smin, ss, type Field, type Net, type V } from './sdf';
import { closedFace, seam, type Face } from './head';

/** Hair as sculpted volumes that follow the skull, plus loose tapered strands that break the outline. Head frame, like head.ts. */
export interface Hair {
  style: 'corto' | 'herradura' | 'rodete' | 'melena' | 'largo' | 'jopo' | 'flequillo';
  recede: number;                      // metres the front hairline has gone back
  thick: number;                       // pile height
  colour: V; second: V; mix: number;   // two tones and how much of the second
  beard?: number; moustache?: number;  // thickness in metres
  beardColour?: V;
  strands: number; strandL: number; seed: number; curl?: number;
}
const LINE: [number, number][] = [[0.090, 0.0600], [0.078, 0.0630], [0.066, 0.0600], [0.056, 0.0440], [0.046, 0.0200], [0.039, -0.0020], [0.030, -0.0240], [0.018, -0.0160], [0.010, 0.0060], [-0.014, 0.0100], [-0.026, -0.0100], [-0.038, -0.0420], [-0.056, -0.0640], [-0.120, -0.0720]];
/** Height above the hairline, metres; negative on bare skin. */
export function hairline(h: Hair, x: number, y: number, z: number): number {
  let yb = LINE[LINE.length - 1]![1]; if (z >= LINE[0]![0]) yb = LINE[0]![1]; else for (let i = 0; i < LINE.length - 1; i++) { const a = LINE[i]!, b = LINE[i + 1]!; if (z <= a[0] && z > b[0]) { yb = lerp(b[1], a[1], (z - b[0]) / (a[0] - b[0])); break; } }
  const ax = Math.abs(x), front = ss(0.040, 0.062, z), zz = z + h.recede * (0.75 + 0.5 * ss(0.010, 0.040, ax)) * ss(0.02, 0.05, y); if (h.recede > 0 && zz > 0.05 && y > 0.03) yb = Math.max(yb, lerp(yb, 0.0600 + h.recede * 0.45 + (zz - 0.075) * 0.9, 1));
  let m = y - yb + (fbm3(x * 210, y * 60, z * 120, 2, 4) - 0.5) * 0.007; void front;
  if (h.style === 'herradura') m = Math.min(m, 0.034 - y + 0.010 * ss(0, -0.06, z) + (fbm3(x * 90, y * 90, z * 90, 2, 8) - 0.5) * 0.010);
  if (h.style === 'melena' || h.style === 'largo') m = Math.max(m, Math.min(y + 0.10, 0.050 - z, 0.03));
  return m;
}
/** Beard area: jaw, chin, moustache, sideburns; clear of the lips. */
export function beardMask(f: Face, x: number, y: number, z: number): number {
  const ax = Math.abs(x), s = seam(f, Math.min(ax, f.mouthW)), lineY = lerp(-0.052, -0.020, ss(0.040, 0.066, ax)), low = Math.min(lineY - y + 0.004, y + 0.128, z - 0.004 + ss(-0.06, -0.02, y) * 0.0), moust = 0.0085 - Math.abs(y - (-0.0530 - 0.10 * Math.max(0, ax - 0.010))) - 0.02 * ss(0.030, 0.045, ax), lips = Math.hypot(Math.max(0, ax - 0.018), y - s + 0.002) - 0.0100;
  const side = Math.min(0.006, 0.004 - Math.abs(z - 0.030) + 0.006, 0.0 - y); return Math.min(Math.max(low, moust, side), lips + (y < s ? 0.001 : 0.0015)) + (fbm3(x * 160, y * 160, z * 160, 2, 6) - 0.5) * 0.004;
}
const CROWN = -0.022;
/** Hair parted along the top falls away from a line, not from a point: signed place along that line (and round its ends), and distance from it. */
function parting(x: number, z: number): [number, number, number, number] { const sg = x < 0 ? -1 : 1, ax = Math.abs(x), a = 0.100, b = -0.045, c = clamp(z, b, a), dz = z - c, r = Math.hypot(ax, dz) || 1e-5, end = z > a ? (Math.PI / 2 - Math.atan2(ax, dz)) * 0.085 : z < b ? -(Math.PI / 2 - Math.atan2(ax, -dz)) * 0.085 : 0; return [sg * (c + end + 0.2), r, x / r, dz / r]; }
/** Strand coordinates: (across, along) in metres. */
export function strand(h: Hair, x: number, y: number, z: number): [number, number] {
  if (y < -0.03 && z > 0.02 && (h.beard || h.moustache)) return [Math.atan2(x, z + 0.01) * 0.085, -y];
  if (h.style === 'rodete' || h.style === 'jopo' && y > 0.05) { if (h.style === 'rodete' && z < -0.108) { const a = Math.atan2(y - 0.045, x); return [Math.hypot(x, y - 0.045), a * 0.03]; } return [Math.atan2(x, y + 0.02) * 0.085, -z]; }
  const zc = z - CROWN, r = Math.hypot(x, zc), wave = (h.curl ?? 0) * Math.sin(y * 70 + Math.atan2(x, zc) * 3) * ss(0.02, -0.06, y); if (h.style === 'melena' || h.style === 'largo') { const [u, d] = parting(x, z); return [u + (0.10 - y) * ss(0.045, 0.080, z) * (x < 0 ? -1 : 1) + wave, Math.min(d, 0.08) * 0.9 - Math.min(0, y - 0.05)]; } return [Math.atan2(x, zc) * 0.085 + wave, Math.min(r, 0.09) * 0.9 - Math.min(0, y - 0.05) + 0.0];
}
/** Direction the hair runs, tangent to n. */
export function flow(h: Hair, p: V, n: V): V {
  const [x, y, z] = p; let d: V;
  if (y < -0.035 && z > 0.02 && (h.beard || h.moustache)) d = y > -0.062 && Math.abs(x) < 0.04 ? norm([Math.sign(x) * 0.75, -1, 0.05]) : [Math.sign(x) * -0.15, -1, 0.25];
  else if (h.style === 'rodete' || (h.style === 'jopo' && y > 0.045)) d = h.style === 'rodete' && z < -0.108 ? cross([0, 0, 1], n) : [h.style === 'jopo' ? -0.25 : 0, clamp(z / 0.08, -1, 1) * ss(0.02, 0.09, y) + (h.style === 'jopo' ? 0.35 : -0.25 * ss(0.08, 0.03, y)), -1];
  else { const zc = z - CROWN, r = Math.hypot(x, zc), si = clamp(r / 0.088), c = Math.sqrt(1 - si * si) * ss(0, 0.05, y); d = r < 1e-4 ? [0, 0, 1] : [(x / r) * c, -si - 0.05, (zc / r) * c]; if (h.style === 'melena' || h.style === 'largo') { const [, l, dx, dz] = parting(x, z), k = clamp(l / 0.075), q = Math.sqrt(1 - k * k) * ss(0, 0.05, y); d = [dx * q, -k - 0.05, dz * q]; } }
  const k = dot(d, n); return norm([d[0] - n[0] * k, d[1] - n[1] * k, d[2] - n[2] * k]);
}
export function hairField(f: Face, h: Hair): Field {
  const face = closedFace(f), T = h.thick, W = f.wide; return (x, y, z) => {
    const m = hairline(h, x, y, z), ax = Math.abs(x); let pres = ss(-0.001, 0.014, m); const sweep = h.style === 'melena' || h.style === 'largo' ? 1 - 0.55 * ss(0.030, 0.070, z) * ss(0.02, 0.05, y) : 1; let th = -0.0045 + (T * sweep + 0.0045) * (0.45 * ss(-0.002, 0.007, m) + 0.55 * ss(0, h.style === 'flequillo' ? 0.014 : 0.036, m)); const top = ss(0.045, 0.100, y);
    if (h.style === 'corto') th += T * 0.4 * top; if (h.style === 'jopo') th = lerp(th * 0.45, th + 0.016 * ss(0.02, 0.07, z) + 0.008, top * ss(-0.10, -0.03, z)); if (h.style === 'flequillo') th += 0.006 * top;
    const base = face(x, y, z); if (base > 0.09 && h.style !== 'largo') return base - 0.05; let d = base - th;
    if (h.beard) { const b = beardMask(f, x, y, z); if (z > -0.02 && y < 0.01) { d = Math.min(d, base - (-0.004 + (h.beard + 0.004) * ss(-0.001, 0.008, b) + h.beard * 0.8 * ss(-0.085, -0.108, y) * ss(0.01, 0.05, z))); pres = Math.max(pres, ss(-0.002, 0.008, b)); } }
    if (h.moustache) { const mu = smin(cone(ax, y, z, [0.003, -0.0515, 0.0985], [0.018, -0.0565, 0.0935], 0.0052 * h.moustache, 0.0056 * h.moustache), cone(ax, y, z, [0.018, -0.0565, 0.0935], [0.0325, -0.0680, 0.0815], 0.0054 * h.moustache, 0.0020 * h.moustache), 0.004); d = Math.min(d, mu); pres = Math.max(pres, ss(0.004, 0, mu)); }
    if (h.style === 'rodete') { d = smin(d, ell(x, y, z, 0, 0.045, -0.126, 0.036, 0.034, 0.026), 0.008); }
    if (h.style === 'flequillo') { d = smin(d, ell(ax, y, z, 0.020, 0.058, 0.074, 0.040, 0.026, 0.024) + 0.0 * W, 0.016); d = smax(d, -(y - 0.030 - 0.05 * (x + 0.02) * 0.6) * (z > 0.05 ? 1 : -1) - (z > 0.05 ? 0 : 1), 0.006); }
    if (h.style === 'melena') { let c = cone(ax, y, z, [0.062, 0.050, -0.010], [0.076, -0.070, 0.010], 0.022, 0.024); c = smin(c, cone(ax, y, z, [0.030, 0.040, -0.075], [0.046, -0.078, -0.058], 0.030, 0.032), 0.04); c = smax(c, -(z < 0.055 ? -0.05 : 0.05), 0.001); c = smax(c, -0.098 + 0.10 * Math.abs(z) * 0.3 - y, 0.012); d = smin(d, c, 0.022); }
    if (h.style === 'largo') { let c = cone(ax, y, z, [0.060, 0.050, -0.016], [0.072, -0.080, -0.006], 0.020, 0.020); c = smin(c, cone(ax, y, z, [0.032, 0.030, -0.076], [0.058, -0.150, -0.088], 0.028, 0.032), 0.04); c = smin(c, cone(ax, y, z, [0.036, -0.140, -0.100], [0.034, -0.340, -0.118], 0.034, 0.020), 0.05); if (x > 0) c = smin(c, smin(cone(x, y, z, [0.074, -0.070, 0.002], [0.094, -0.160, 0.062], 0.020, 0.022), cone(x, y, z, [0.094, -0.160, 0.062], [0.088, -0.300, 0.112], 0.022, 0.011), 0.02), 0.02); d = smin(d, c, 0.024); }
    if (Math.abs(d) > 0.02) return d; const [u, v] = strand(h, x, y, z), wv = (h.curl ?? 0); const beardy = y < -0.03 && z > 0.02 && !!(h.beard || h.moustache); const g = fbm3(u * (beardy ? 260 : 150), v * (beardy ? 60 : 14) , h.seed, 2, h.seed) - 0.5, G = fbm3(u * 46, v * 9 + 3, h.seed + 2, 2, h.seed + 5) - 0.5; return d - pres * (g * (beardy ? 0.0022 : 0.0036) + G * Math.min(0.012, T * 0.75) * (1 + wv * 20));
  };
}
export function hairNet(f: Face, h: Hair, q: number): { F: Field; g: Net } {
  const F = hairField(f, h), c = 0.0062 * q, long = h.style === 'largo', y0 = long ? -0.37 : h.style === 'melena' ? -0.125 : h.beard ? -0.130 : -0.085, bz = h.style === 'rodete' ? -0.160 : long ? -0.155 : -0.135, fine: [number, number, number][] = h.beard || h.moustache ? [[-0.116, -0.040, 0.0042 * q]] : [];
  return { F, g: nets(F, axis(-0.125, 0.125, c), axis(y0, 0.150, long ? c * 1.25 : c, fine), axis(bz, long ? 0.140 : 0.118, c), 0.012, 0.0009) };
}
export interface Strands extends Net { uv: number[]; root: V[]; }
/** Tapered loose strands rooted on the hair surface; `pick` chooses where they may grow (0..1). */
export function strands(h: Hair, g: Net, n: number, L: number, width: number, pick: (p: V) => number, lift = 0.10): Strands {
  const r = new Rng(h.seed * 97 + 5), out: Strands = { pos: [], nor: [], idx: [], n: 0, uv: [], root: [] }, cum: number[] = []; let A = 0; const P = (i: number): V => [g.pos[i * 3]!, g.pos[i * 3 + 1]!, g.pos[i * 3 + 2]!], M = (i: number): V => [g.nor[i * 3]!, g.nor[i * 3 + 1]!, g.nor[i * 3 + 2]!];
  for (let t = 0; t < g.idx.length; t += 3) { const a = P(g.idx[t]!), b = P(g.idx[t + 1]!), c = P(g.idx[t + 2]!), k = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]); A += Math.hypot(...k) * pick(a); cum.push(A); }
  if (A <= 0) return out;
  for (let i = 0; i < n; i++) {
    const w = r.next() * A; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m]! < w) lo = m + 1; else hi = m; } const T = lo * 3, ia = g.idx[T]!, ib = g.idx[T + 1]!, ic = g.idx[T + 2]!; let u = r.next(), v = r.next(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const a = P(ia), b = P(ib), c = P(ic), p: V = [0, 1, 2].map((k) => a[k]! + (b[k]! - a[k]!) * u + (c[k]! - a[k]!) * v) as V, m = M(ia), d = flow(h, p, m), s = norm(cross(d, m)), len = L * r.range(0.55, 1.25) * (p[1] > -0.02 && L > 0.04 ? 0.45 : 1), up = lift * r.range(0.1, 1.2), sw = r.gauss() * 0.16, bend = r.gauss() * 0.16 * (1 + (h.curl ?? 0) * 60), o = out.n, W = width * r.range(0.6, 1.3), uu = r.next();
    for (let j = 0; j < 4; j++) { const t = j / 3, q: V = [0, 1, 2].map((k) => p[k]! - m[k]! * 0.0015 + d[k]! * len * t + m[k]! * len * up * (t - t * t * 0.9) + s[k]! * len * (sw * t + bend * t * t)) as V, ww = W * (j === 3 ? 0 : 1 - t * 0.55); for (const e of j === 3 ? [0] : [-1, 1]) { out.pos.push(q[0] + s[0] * ww * e, q[1] + s[1] * ww * e, q[2] + s[2] * ww * e); out.nor.push(...norm([m[0] + s[0] * e * 0.35, m[1] + s[1] * e * 0.35, m[2] + s[2] * e * 0.35])); out.uv.push(uu, t); out.root.push(p); out.n++; } }
    out.idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4, o + 3, o + 5, o + 4, o + 4, o + 5, o + 6);
  }
  return out;
}
