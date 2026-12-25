import { MATS, type MatId, type Part, type Parts } from './build';
import { Soup, add, axis, clamp, cone, cross, dot, ell, fbm3, mad, mixV, mul, nets, norm, occlusion, smin, smax, ss, sub, wind, type Field, type V, type Weights } from './sdf';
import { Rng } from '../../shared/rng';

/** Pancho: a caramel mutt sitting down, white bib, dark ears, one of them never quite up. Own axes: ground at y = 0, looks along +z. */
export const D = { root: 0, hips: 1, chest: 2, neck: 3, head: 4, jaw: 5, earL: 6, earR: 7, tail1: 8, tail2: 9, tail3: 10, lids: 11 } as const;
export const DOG_BONES = 12;
export const DOG_P: V[] = [[0, 0, 0], [0, 0.10, -0.10], [0, 0.26, 0.02], [0, 0.40, 0.105], [0, 0.515, 0.165], [0, 0.505, 0.225], [0.047, 0.592, 0.165], [-0.047, 0.592, 0.165], [0, 0.065, -0.195], [0.010, 0.036, -0.275], [0.035, 0.030, -0.350], [0, 0.557, 0.238]];
const EYE: V = [0.0290, 0.5570, 0.2370], ER = 0.0112;

export function buildDog(q: number, base: number): Parts {
  const S = Object.fromEntries(MATS.map((m) => [m, new Soup(['ca', 'cb', 'dat'], [3, 3, 4])])) as Record<MatId, Soup>;
  const lump: Field = (x0, y, z) => {
    const x = Math.abs(x0); let d = ell(x, y, z, 0, 0.125, -0.085, 0.098, 0.118, 0.120); d = smin(d, cone(x, y, z, [0, 0.150, -0.050], [0, 0.300, 0.070], 0.095, 0.082), 0.05); d = smin(d, ell(x, y, z, 0, 0.300, 0.085, 0.078, 0.095, 0.070), 0.04);
    d = smin(d, ell(x, y, z, 0.078, 0.110, -0.040, 0.046, 0.088, 0.102), 0.025); d = smin(d, cone(x, y, z, [0.098, 0.026, -0.050], [0.095, 0.022, 0.070], 0.024, 0.020), 0.022); d = smin(d, ell(x, y, z, 0.095, 0.018, 0.090, 0.026, 0.019, 0.034), 0.014);
    let l = cone(x, y, z, [0.054, 0.290, 0.095], [0.052, 0.155, 0.118], 0.036, 0.0245); l = smin(l, cone(x, y, z, [0.052, 0.155, 0.118], [0.050, 0.035, 0.125], 0.0245, 0.0190), 0.012); l = smin(l, ell(x, y, z, 0.050, 0.019, 0.148, 0.026, 0.0195, 0.036), 0.014); d = smin(d, l, 0.022);
    d = smin(d, cone(x, y, z, [0, 0.345, 0.075], [0, 0.500, 0.150], 0.076, 0.060), 0.05);
    d = smin(d, cone(x0, y, z, [0, 0.080, -0.180], DOG_P[9]!, 0.024, 0.019), 0.03); d = smin(d, cone(x0, y, z, DOG_P[9]!, [0.045, 0.028, -0.375], 0.021, 0.016), 0.012); d = smin(d, cone(x0, y, z, [0.045, 0.028, -0.375], [0.085, 0.024, -0.430], 0.017, 0.007), 0.010);
    let h = ell(x, y, z, 0, 0.552, 0.178, 0.061, 0.054, 0.068); h = smin(h, cone(x, y, z, [0, 0.540, 0.215], [0, 0.524, 0.318], 0.0365, 0.0235), 0.028); h = smin(h, ell(x, y, z, 0.013, 0.514, 0.305, 0.0165, 0.017, 0.030), 0.012); h = smin(h, ell(x, y, z, 0.026, 0.578, 0.222, 0.017, 0.010, 0.014), 0.014); h = smin(h, ell(x, y, z, 0.040, 0.520, 0.190, 0.026, 0.026, 0.034), 0.02); h = smax(h, -(Math.hypot(x - EYE[0], y - EYE[1], z - EYE[2]) - ER - 0.0004), 0.004);
    return smin(d, h, 0.035);
  };
  const fur: Field = (x, y, z) => { const d = lump(x, y, z); return Math.abs(d) > 0.015 ? d : d - (fbm3(x * 60, y * 26, z * 60, 2, 5) - 0.5) * 0.007 * ss(0.62, 0.42, y) - (fbm3(x * 130, y * 60, z * 130, 2, 6) - 0.5) * 0.0024; };
  const near = (p: V, c: V, r0: number, r1: number) => ss(r1, r0, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]));
  const w = (p: V): Weights => {
    const [, y, z] = p;
    if (z < -0.17 && y < 0.11) { const t1 = ss(-0.17, -0.22, z), t2 = ss(-0.25, -0.30, z), t3 = ss(-0.325, -0.375, z); return [D.hips, 1 - t1, D.tail1, t1 - t2, D.tail2, t2 - t3, D.tail3, t3]; }
    const hd = ss(-0.035, 0.035, dot(sub(p, [0, 0.480, 0.150]), norm([0, 0.8, 0.45]))), nk = ss(-0.05, 0.05, dot(sub(p, [0, 0.385, 0.095]), norm([0, 0.8, 0.35]))) * (1 - hd), leg = ss(0.24, 0.14, y) * ss(0.03, 0.08, z), ch = ss(0.10, 0.28, y) * (1 - hd - nk) * (1 - leg), foot = ss(0.09, 0.03, y); const r = 1 - hd - nk - ch, o: number[] = [D.head, hd, D.neck, nk, D.chest, ch, foot > 0.5 || leg > 0.5 ? D.root : D.hips, r]; return o;
  };
  const comb = (p: V, n: V): V => { const h = p[1] > 0.49 ? norm([p[0] * 3, 0.15 - Math.max(0, p[1] - 0.56) * 2, -1]) : ([p[0] * 0.8, -1, p[2] < -0.05 ? -0.7 : -0.15] as V), k = dot(h, n); return norm(mad(h, n, -k)); };
  const coat = (p: V, n: V): V => {
    const [x, y, z] = p, ax = Math.abs(x); let c: V = mixV([0.205, 0.092, 0.034], [0.355, 0.180, 0.074], clamp(fbm3(x * 30, y * 14, z * 30, 2, 3) * 1.6 - 0.3)); c = mixV(c, [0.100, 0.045, 0.020], 0.6 * ss(0.0, 0.8, n[1]) * ss(0.4, 0.1, y) * ss(0.05, -0.1, z)); const e = (fbm3(x * 45, y * 45, z * 45, 2, 9) - 0.5) * 0.05;
    const white = Math.max(ss(0.055, 0.035, ax + e) * ss(0.02, 0.07, z) * ss(0.46, 0.42, y + e) * ss(0.10, 0.16, y), ss(0.10, 0.07, y + e * 0.8) * ss(0.02, 0.08, z), ss(0.012, 0.006, ax + e * 0.25) * ss(0.545, 0.560, y) * ss(0.17, 0.22, z), ss(0.525, 0.512, y) * ss(0.21, 0.25, z), ss(-0.375, -0.40, z)); c = mixV(c, [0.52, 0.455, 0.365], white);
    c = mixV(c, [0.045, 0.024, 0.014], 0.85 * near([ax, y, z], EYE, 0.013, 0.021) * 0.8); return c;
  };
  const fine: [number, number, number][] = [[0.49, 0.60, 0.0062 * q]], g = nets(fur, axis(-0.15, 0.15, 0.0100 * q, [[-0.045, 0.045, 0.0072 * q]]), axis(-0.004, 0.625, 0.0135 * q, fine), axis(-0.47, 0.36, 0.0125 * q, [[0.20, 0.35, 0.0068 * q]]), 0.012, 0.001);
  const ex = (p: V, n: V, tip = 0): number[][] => [mul(coat(p, n), 1 + tip * 0.25), comb(p, n), [Math.atan2(p[0], p[1] > 0.49 ? p[1] - 0.53 : p[2] + 0.02) * 0.085 + p[0] * 0.2, p[1] + p[2] * 0.6, 1, 0.45 + 0.55 * occlusion(fur, p, n, 0.03)]];
  S.pelo.net(g, base, w, (p, n) => ex(p, n));
  // soft ears: a flap that rises a little at the root and folds over, darker toward the tip
  for (const sd of [1, -1]) {
    const nu = 8, nv = 9, o = S.pelo, at = (u: number, v: number, off: number): V => { const h = 0.026 * Math.sqrt(Math.min(1, v * 2 + 0.22)) * Math.sqrt(Math.max(0, 1 - Math.pow(v, 3.2))) + 0.002, drop = (sd > 0 ? 0.088 : 0.080) * v ** 1.25; return [sd * (0.036 + 0.034 * ss(0, 0.40, v) - 0.007 * u * u + 0.004 * v + off), 0.590 + 0.016 * Math.sin(Math.PI * Math.min(1, v * 1.9)) - drop, 0.160 + 0.022 * v + u * h]; };
    const ids: number[][] = [0, 1].map((side) => { const out: number[] = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const u = (i / nu) * 2 - 1, v = j / nv, edge = Math.min(1, (1 - Math.abs(u)) * 4, (1 - v) * 5), P = at(u, v, (side ? -1 : 1) * 0.0032 * edge), n = norm(cross(sub(at(u + 0.05, v, 0), at(u - 0.05, v, 0)), sub(at(u, v + 0.05, 0), at(u, v - 0.05 < 0 ? 0 : v - 0.05, 0)))), N = mul(n, (n[0] * sd > 0 ? 1 : -1) * (side ? -1 : 1)), t = ss(0.05, 0.35, v); out.push(o.put(P, N, [sd > 0 ? D.earL : D.earR, t, D.head, 1 - t], base, mixV([0.27, 0.130, 0.052], side ? [0.16, 0.07, 0.05] : [0.060, 0.030, 0.017], ss(0.1, 0.6, v)), norm(sub(at(u, v + 0.05, 0), at(u, v, 0))), [u * 0.03 + 0.2, v * 0.08, 1, side ? 0.5 : 0.9])); } return out; });
    for (const [side, id] of ids.entries()) for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const A = j * (nu + 1) + i, C = A + nu + 1; void side; o.idx.push(id[A]!, id[A + 1]!, id[C]!, id[A + 1]!, id[C + 1]!, id[C]!); }
  }
  // loose coat: short tapered tufts laid along the way the hair grows
  const r = new Rng(77), pt = (i: number): V => [g.pos[i * 3]!, g.pos[i * 3 + 1]!, g.pos[i * 3 + 2]!], n0 = Math.round(1100 / q); for (let k = 0; k < n0; k++) { const i = r.int(g.n), p = pt(i), n: V = [g.nor[i * 3]!, g.nor[i * 3 + 1]!, g.nor[i * 3 + 2]!]; if (p[1] < 0.02 || (p[1] > 0.49 && p[2] > 0.20)) { continue; } const d = comb(p, n), s = norm(cross(d, n)), L = (p[2] < -0.18 ? 0.045 : p[1] > 0.5 ? 0.016 : 0.028) * r.range(0.6, 1.3), W = 0.0026 * r.range(0.7, 1.3), bw = w(p), e = ex(p, n, r.next() * 1.6 - 0.8), id: number[] = []; for (let j = 0; j < 3; j++) { const t = j / 2, c = add(add(p, mul(d, L * t)), add(mul(n, L * (0.30 * t - 0.12 * t * t) - 0.001), mul(s, L * 0.15 * r.gauss() * t))); for (const u of j === 2 ? [0] : [-1, 1]) id.push(S.pelo.put(add(c, mul(s, u * W * (1 - t * 0.6))), norm(add(n, mul(s, u * 0.3))), bw, base, ...e)); } S.pelo.idx.push(id[0]!, id[1]!, id[2]!, id[1]!, id[3]!, id[2]!, id[2]!, id[3]!, id[4]!); }
  // eyes, lids, nose, mouth
  const ball = (c: V, rad: V, col: (n: V) => V, dat: number[], bone: number, m: MatId = 'brillo', nx = 14, ny = 9, part = 1): void => { const o = S[m], id: number[] = []; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const a = (i / nx) * Math.PI * 2, b = (j / ny) * Math.PI * part, n: V = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)]; id.push(o.put([c[0] + n[0] * rad[0], c[1] + n[1] * rad[1], c[2] + n[2] * rad[2]], norm([n[0] / rad[0], n[1] / rad[1], n[2] / rad[2]]), [bone, 1], base, col(n), [0, 0, 1], dat)); } const W = nx + 1; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * W + i; o.idx.push(id[a]!, id[a + 1]!, id[a + W]!, id[a + 1]!, id[a + W + 1]!, id[a + W]!); } };
  for (const sd of [1, -1]) { const E: V = [sd * EYE[0], EYE[1], EYE[2]], f = norm([sd * 0.42, 0.06, 0.9]); ball(E, [ER, ER, ER], (n) => { const a = Math.acos(clamp(dot(n, f), -1, 1)); return a < 0.42 ? [0.003, 0.003, 0.003] : a < 0.85 ? [0.055, 0.022, 0.007] : [0.09, 0.06, 0.05]; }, [0.06, 1, 0, 0.9], D.head); ball([E[0], E[1] + 0.0012, E[2] - 0.0012], [ER + 0.0008, ER * 0.98, ER + 0.0006], () => [0.030, 0.016, 0.010], [0.5, 0, 0, 0.7], D.lids, 'brillo', 14, 5, 0.5); }
  ball([0, 0.5325, 0.3385], [0.0135, 0.0100, 0.0085], (n) => (Math.abs(Math.abs(n[0]) - 0.5) < 0.2 && n[1] < 0.1 && n[2] > 0.3 ? [0.003, 0.002, 0.002] : [0.018, 0.014, 0.013]), [0.28, 0.5, 0, 0.9], D.head);
  const jawF: Field = (x, y, z) => { const j = smin(cone(x, y, z, [0, 0.507, 0.205], [0, 0.4985, 0.300], 0.0225, 0.0130), ell(x, y, z, 0, 0.4975, 0.298, 0.0145, 0.008, 0.014), 0.008); return j; }, jg = nets(jawF, axis(-0.032, 0.032, 0.0075 * q), axis(0.475, 0.535, 0.0070 * q), axis(0.175, 0.325, 0.0085 * q), 0.008); S.pelo.net(jg, base, () => [D.jaw, 1], (p, n) => { const e = ex(p, n); e[0] = n[1] > 0.55 && p[2] > 0.24 ? [0.10, 0.022, 0.022] : [0.50, 0.44, 0.355]; return e; });
  ball([0, 0.5085, 0.286], [0.0105, 0.0030, 0.030], () => [0.42, 0.105, 0.105], [0.22, 0.6, 0, 0.85], D.jaw, 'brillo', 12, 8);
  return Object.fromEntries(MATS.map((m) => { const o = S[m]; wind(o); const P: Part = { pos: Float32Array.from(o.pos), nor: Float32Array.from(o.nor), si: Uint16Array.from(o.si), sw: Float32Array.from(o.sw), ca: Float32Array.from(o.ex[0]!), cb: Float32Array.from(o.ex[1]!), dat: Float32Array.from(o.ex[2]!), idx: Uint32Array.from(o.idx) }; return [m, P]; })) as Parts;
}
