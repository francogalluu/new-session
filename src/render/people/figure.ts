import { add, clamp, cone, cross, dot, ell, fbm3, len, lerp, mad, mixV, mul, norm, smax, smin, ss, sub, type Field, type V, type Weights } from './sdf';
import { foreR } from './hand';

/** Bodies: joint layout in the pose each person keeps most of the time, the bare body and the clothes as distance fields, and skin weights. Person space: feet on y = 0, facing +z, so the person's right hand is on -x. */
export const B = { root: 0, pelvis: 1, spine: 2, chest: 3, neck: 4, head: 5, jaw: 6, lids: 7, eyeL: 8, eyeR: 9, cornL: 10, cornR: 11, brow: 12, clavL: 13, clavR: 14, uarL: 15, uarR: 16, farL: 17, farR: 18, hanL: 19, hanR: 20, finL: 21, finR: 22, thiL: 23, thiR: 24, shiL: 25, shiR: 26, footL: 27, footR: 28, prop: 29, fork: 30 } as const;
export const BONES = 31;

/** Rows of the torso: height along the spine, centre offset forward, half width, front depth, back depth (metres at scale 1). */
export type Row = [number, number, number, number, number];
export const MAN: Row[] = [[-0.12, 0, 0.150, 0.100, 0.115], [-0.02, 0, 0.170, 0.110, 0.125], [0.08, 0, 0.158, 0.112, 0.105], [0.18, 0.004, 0.148, 0.112, 0.094], [0.29, 0.004, 0.162, 0.118, 0.104], [0.37, -0.002, 0.168, 0.108, 0.104], [0.43, -0.012, 0.150, 0.084, 0.088], [0.475, -0.016, 0.100, 0.062, 0.068], [0.52, -0.012, 0.062, 0.056, 0.058], [0.60, 0.000, 0.055, 0.052, 0.054]];
export const WOMAN: Row[] = [[-0.12, 0, 0.160, 0.095, 0.120], [-0.02, 0, 0.178, 0.105, 0.128], [0.08, 0, 0.150, 0.098, 0.100], [0.18, 0.004, 0.122, 0.090, 0.080], [0.29, 0.004, 0.134, 0.098, 0.088], [0.37, -0.002, 0.140, 0.088, 0.088], [0.43, -0.012, 0.122, 0.068, 0.074], [0.475, -0.016, 0.078, 0.052, 0.058], [0.52, -0.012, 0.050, 0.047, 0.049], [0.60, 0.000, 0.045, 0.044, 0.046]];
export const CHILD: Row[] = [[-0.12, 0, 0.130, 0.090, 0.095], [-0.02, 0, 0.142, 0.098, 0.100], [0.08, 0, 0.132, 0.102, 0.086], [0.18, 0.004, 0.126, 0.100, 0.082], [0.29, 0.004, 0.130, 0.096, 0.086], [0.37, -0.002, 0.128, 0.086, 0.082], [0.43, -0.012, 0.112, 0.066, 0.070], [0.475, -0.016, 0.076, 0.052, 0.056], [0.52, -0.012, 0.050, 0.046, 0.048], [0.60, 0.000, 0.045, 0.043, 0.045]];

export interface Build {
  scale: number; rows: Row[]; sit: boolean; lean: number;   // forward pitch of the back
  stoop: number;                                            // extra forward carriage of the head, metres
  shoulder: number;                                         // half distance between shoulder joints
  arm: number; leg: number; hand: number;                   // thickness of limbs, size of hands
  bust?: number; belly?: number;
  wrists: [V, V];                                           // resting wrists, left and right
  poles: [V, V];                                            // where the elbows point
  footZ?: number;
}
export interface Skeleton { p: V[]; u: V; f: V; S: [V, V]; E: [V, V]; W: [V, V]; H: [V, V]; K: [V, V]; A: [V, V]; lu: number; lf: number; lt: number; ls: number; head: V; }

/** Two-bone IK: elbow position for a shoulder and a wrist. The wrist is pulled in when out of reach. */
export function elbow(S: V, W: V, pole: V, a: number, b: number): { E: V; W: V } {
  let d = sub(W, S), L = len(d); const n = norm(d), M = (a + b) * 0.995; if (L > M) { L = M; W = mad(S, n, M); } L = Math.max(L, Math.abs(a - b) * 1.05); d = n;
  const q = clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1), h = a * Math.sqrt(1 - q * q), side = norm(sub(pole, mul(d, dot(pole, d)))); return { E: mad(mad(S, d, a * q), side, h), W };
}

export function skeleton(b: Build): Skeleton {
  const s = b.scale, u: V = [0, Math.cos(b.lean), Math.sin(b.lean)], f: V = [0, -Math.sin(b.lean), Math.cos(b.lean)], P: V = b.sit ? [0, 0.4625 + 0.095 * s, -0.045] : [0, 0.93 * s, 0], up = (t: number, z = 0): V => mad(mad(P, u, t * s), f, z * s);
  const p: V[] = Array.from({ length: BONES }, () => [0, 0, 0] as V), S = [1, -1].map((k) => mad(up(0.430, -0.014), [1, 0, 0], k * b.shoulder * s)) as [V, V], lu = 0.285 * s, lf = 0.245 * s, lt = 0.42 * s, ls = 0.40 * s;
  const E: V[] = [], W: V[] = []; for (const i of [0, 1] as const) { const r = elbow(S[i], b.wrists[i], b.poles[i], lu, lf); E.push(r.E); W.push(r.W); }
  const H = [1, -1].map((k) => [k * 0.088 * s, P[1] - (b.sit ? 0 : 0.02 * s), P[2] + (b.sit ? 0.01 : 0)] as V) as [V, V], fz = b.footZ ?? 0;
  const K = [1, -1].map((k) => (b.sit ? [k * 0.125 * s, Math.max(P[1] - 0.045, 0.09 * s + ls * 0.9), P[2] + lt * 0.99] : [k * 0.095 * s, 0.09 * s + ls, 0.012]) as V) as [V, V], A = [1, -1].map((k, i) => (b.sit ? [k * 0.125 * s, Math.max(0.085 * s, K[i]![1] - ls * 1.12), K[i]![2] + 0.03 + fz] : [k * 0.10 * s, 0.085 * s, -0.015]) as V) as [V, V];
  const head = add(up(0.645, 0.014), [0, 0, b.stoop]); if (b.stoop) head[1] -= b.stoop * 0.35;
  p[B.pelvis] = P; p[B.spine] = up(0.11); p[B.chest] = up(0.27); p[B.neck] = mixV(up(0.490, -0.018), [head[0], head[1] - 0.13 * s, head[2] - 0.03 * s], 0.35); p[B.head] = add(head, [0, -0.060 * s, -0.015 * s]);
  p[B.clavL] = up(0.43, -0.01); p[B.clavL]![0] = 0.02; p[B.clavR] = [-0.02, p[B.clavL]![1], p[B.clavL]![2]];
  for (const i of [0, 1]) { p[B.uarL + i] = S[i]!; p[B.farL + i] = E[i]!; p[B.hanL + i] = W[i]!; p[B.thiL + i] = H[i]!; p[B.shiL + i] = K[i]!; p[B.footL + i] = A[i]!; }
  return { p, u, f, S, E: E as [V, V], W: W as [V, V], H, K, A, lu, lf, lt, ls, head };
}

/** Bare body without head, hands and legs, plus the pieces the clothes are built from. */
export interface Body { b: Build; k: Skeleton; torso: Field; arm: (i: 0 | 1, x: number, y: number, z: number) => number; along: (x: number, y: number, z: number) => number; bare: Field; foreAxes: [Frame, Frame]; }
/** Right-handed frame of a forearm in the bind pose: X across (thumb on -X for a right hand), Y back of the hand, Z wrist -> elbow. */
export interface Frame { X: V; Y: V; Z: V; }
export function frame(Z: V, back: V): Frame { const Y = norm(sub(back, mul(Z, dot(back, Z)))); return { X: cross(Y, Z), Y, Z }; }

export function body(b: Build, backs: [V, V]): Body {
  const k = skeleton(b), s = b.scale, P = k.p[B.pelvis]!, N = 80, T0 = -0.14, T1 = 0.62, tab: Float64Array[] = [0, 1, 2, 3].map(() => new Float64Array(N + 2));
  for (let i = 0; i <= N + 1; i++) { const t = T0 + (T1 - T0) * (i / N), R = b.rows; let j = 0; while (j < R.length - 2 && t > R[j + 1]![0]) j++; const a = R[Math.max(0, j - 1)]!, c = R[j]!, d = R[j + 1]!, e = R[Math.min(R.length - 1, j + 2)]!, w = clamp((t - c[0]) / (d[0] - c[0])); for (let m = 0; m < 4; m++) { const y0 = c[m + 1]!, y1 = d[m + 1]!, h = d[0] - c[0], m0 = ((y1 - a[m + 1]!) / Math.max(0.01, d[0] - a[0])) * h, m1 = ((e[m + 1]! - y0) / Math.max(0.01, e[0] - c[0])) * h, w2 = w * w, w3 = w2 * w; tab[m]![i] = (2 * w3 - 3 * w2 + 1) * y0 + (w3 - 2 * w2 + w) * m0 + (3 * w2 - 2 * w3) * y1 + (w3 - w2) * m1; } }
  const stoopAt = (t: number) => { const w = ss(0.25, 0.62, t); return (b.stoop / s) * w * Math.sqrt(w); };
  const along = (x: number, y: number, z: number) => ((x - P[0]) * k.u[0] + (y - P[1]) * k.u[1] + (z - P[2]) * k.u[2]) / s;
  const TR: V = [0.030, 0.522, -0.026 + stoopAt(0.50)], SH: V = [b.shoulder - 0.006, 0.430, -0.014 + stoopAt(0.43)];
  const torso: Field = (x, y, z) => {
    const t = along(x, y, z), w = ((y - P[1]) * k.f[1] + (z - P[2]) * k.f[2]) / s, X = x / s, q = clamp((t - T0) / (T1 - T0)) * N, i = Math.min(N, q | 0), h = q - i, g = (m: number) => tab[m]![i]! + (tab[m]![i + 1]! - tab[m]![i]!) * h, wz = w - g(0) - stoopAt(t), rx = g(1), rz = wz > 0 ? g(2) : g(3);
    // slightly squared section: people are not cylinders
    const a = Math.abs(X) / rx, c = Math.abs(wz) / rz, k0 = Math.pow(Math.pow(a, 2.3) + Math.pow(c, 2.3), 1 / 2.3), k1 = Math.hypot(a / rx, c / rz) || 1e-6; let d = k0 < 1e-4 ? -Math.min(rx, rz) : (k0 * (k0 - 1)) / Math.max(k1, 1 / Math.max(rx, rz) * k0);
    if (b.belly) d = smin(d, ell(X, t, w, 0, 0.105, 0.030 + 0.020 * b.belly, 0.150 + 0.030 * b.belly, 0.135, 0.095 + 0.075 * b.belly), 0.06);
    if (b.bust) d = smin(d, ell(Math.abs(X), t, w, 0.066, 0.268, 0.066, 0.056, 0.056, 0.030 + 0.036 * b.bust), 0.035);
    const sh = cone(Math.abs(X), t, w, TR, SH, 0.034, 0.047); d = smin(d, sh, 0.045);
    return Math.max(d, T0 + 0.01 - t, t - T1 + 0.01) * s;
  };
  const fr = [0, 1].map((i) => frame(norm(sub(k.E[i]!, k.W[i]!)), backs[i]!)) as [Frame, Frame], ra = b.arm * s;
  const mids = [0, 1].map((i) => mixV(k.S[i]!, k.E[i]!, 0.52)), fr0 = [0, 1].map((i) => mad(k.W[i]!, fr[i]!.Z, 0));
  const arm = (i: 0 | 1, x: number, y: number, z: number): number => {
    const S = k.S[i], E = k.E[i], F = fr[i]!, m = mids[i]!, W = fr0[i]!; let d = cone(x, y, z, S, E, 0.0500 * ra, 0.0400 * ra); d = smin(d, ell(x, y, z, m[0], m[1], m[2] + 0.010 * ra, 0.044 * ra, 0.075 * ra, 0.046 * ra), 0.03);
    const ex = x - E[0], ey = y - E[1], ez = z - E[2]; d = smin(d, Math.sqrt(ex * ex + ey * ey + ez * ez) - 0.0405 * ra, 0.02);
    const qx = x - W[0], qy = y - W[1], qz = z - W[2], l = qx * F.Z[0] + qy * F.Z[1] + qz * F.Z[2], L = k.lf, kk = clamp(l / L), rx = (0.0268 + 0.0185 * Math.pow(kk, 0.9) * (kk > 0.8 ? 1 - (kk - 0.8) * 0.5 : 1)) * ra, ry = (0.0190 + 0.0210 * Math.pow(kk, 0.8)) * ra, a = (qx * F.X[0] + qy * F.X[1] + qz * F.X[2]) / rx, c = (qx * F.Y[0] + qy * F.Y[1] + qz * F.Y[2]) / ry, k0 = Math.sqrt(a * a + c * c), k1 = Math.sqrt((a / rx) ** 2 + (c / ry) ** 2); const f = Math.max(k1 < 1e-6 ? -ry : (k0 * (k0 - 1)) / k1, -l - 0.004, l - L - 0.01); return smin(d, f, 0.022);
  };
  const bare: Field = (x, y, z) => { const d = torso(x, y, z), i = x > 0 ? 0 : 1; return smin(d, arm(i, x, y, z), 0.045 * s * armpit(k, i, x, y, z) + 0.004); };
  return { b, k, torso, arm, along, bare, foreAxes: fr };
}
/** Blend radius between arm and trunk: soft at the shoulder, none where a forearm passes in front of the belly. */
const armpit = (k: Skeleton, i: 0 | 1, x: number, y: number, z: number): number => { const S = k.S[i], d = Math.hypot(x - S[0], y - S[1], z - S[2]); return ss(k.lu * 0.85, k.lu * 0.25, d); };

/** Weights of anything that hangs on the trunk and arms. */
export function bodyWeights(B0: Body): (p: V) => Weights {
  const { k, torso } = B0, s = B0.b.scale; return (p) => {
    const t = B0.along(...p), i = p[0] > 0 ? 0 : 1, S = k.S[i]!, E = k.E[i]!, W = k.W[i]!, dU = norm(sub(E, S)), dF = norm(sub(W, E)), a = dot(sub(p, S), dU) / k.lu, dA = Math.min(cone(...p, S, E, 0.05 * s, 0.04 * s), cone(...p, E, W, 0.04 * s, 0.025 * s)), dT = torso(...p), far = ss(0.02 * s, -0.03 * s, dA - dT);
    let w = Math.max(ss(-0.12, 0.30, a) * far, ss(0.055 * s, 0.11 * s, dT)); w = Math.min(w, ss(-0.25, 0.10, a)); const e = dot(sub(p, E), norm(add(dU, dF))), wf = ss(-0.040 * s, 0.040 * s, e) * w, wu = w - wf, r = 1 - w, cl = r * 0.85 * ss(0.04 * s, 0.15 * s, Math.abs(p[0])) * ss(0.33, 0.44, t), q = r - cl, pe = ss(0.16, 0.03, t), ch = ss(0.14, 0.30, t);
    const all: [number, number][] = [[B.uarL + i, wu], [B.farL + i, wf], [B.clavL + i, cl], [B.pelvis, q * pe], [B.chest, q * ch], [B.spine, q * Math.max(0, 1 - pe - ch)]]; return top4(all);
  };
}
/** Like top4 for the face, where bones only slide: weights add up to one but the head's own share may go below zero. */
export function slide(a: [number, number][]): Weights { const o: number[] = []; let s = 0; const l = a.filter(([, w]) => Math.abs(w) > 0.003).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).slice(0, 4); for (const [, w] of l) s += w; l[0]![1] += 1 - s; for (const [b, w] of l) o.push(b, w); return o; }
export function top4(a: [number, number][]): Weights { a.sort((x, y) => y[1] - x[1]); const o: number[] = []; for (const [b, w] of a.slice(0, 4)) if (w > 0.002) o.push(b, w); if (!o.length) o.push(a[0]![0], 1); return o; }
export function legWeights(k: Skeleton, s: number): (p: V) => Weights {
  return (p) => { const i = p[0] > 0 ? 0 : 1, H = k.H[i]!, K = k.K[i]!, A = k.A[i]!, dT = norm(sub(K, H)), dS = norm(sub(A, K)), mid = ss(0.05 * s, 0, Math.abs(p[0])) * 0.5, a = dot(sub(p, H), dT) / k.lt, th = ss(-0.05, 0.32, a), kn = ss(-0.05 * s, 0.05 * s, dot(sub(p, K), norm(add(dT, dS)))) * th, ft = ss(-0.03 * s, 0.03 * s, dot(sub(p, A), norm(add(dS, [0, 0, 1])))) * kn, o = 1 - i;
    return top4([[B.pelvis, 1 - th], [B.thiL + i, (th - kn) * (1 - mid)], [B.thiL + o, (th - kn) * mid], [B.shiL + i, (kn - ft) * (1 - mid)], [B.shiL + o, (kn - ft) * mid], [B.footL + i, ft]]); };
}

/** A sculpted crease: a valley between two soft ridges along a segment. */
export interface Crease { a: V; b: V; w: number; h: number; }
export function creases(list: Crease[], x: number, y: number, z: number): number {
  let o = 0; for (const c of list) { const d = cone(x, y, z, c.a, c.b, 0, 0); if (d > c.w * 3) continue; const bx = c.b[0] - c.a[0], by = c.b[1] - c.a[1], bz = c.b[2] - c.a[2], t = clamp(((x - c.a[0]) * bx + (y - c.a[1]) * by + (z - c.a[2]) * bz) / (bx * bx + by * by + bz * bz)), q = (d / c.w) ** 2; o -= c.h * (1 - 1.6 * q) * Math.exp(-q) * Math.sin(Math.PI * (0.12 + 0.76 * t)); } return o;
}
/** Folds of loose cloth: ridged noise, stretched along the way the cloth hangs. */
export const drape = (x: number, y: number, z: number, along: number, across: number, seed: number): number => { const w = (fbm3(x * 5, y * 5, z * 5, 2, seed + 9) - 0.5) * 1.6, n = fbm3(x * across + w, y * along + w, z * across, 2, seed); return 0.5 - Math.abs(n - 0.5) * 3.2; };

/** Clothes over the trunk. `grow` is the ease of the garment, `sleeve` how far down the arm it reaches (0 shoulder, 1 elbow, 2 wrist), `hem` where it ends along the spine. */
export interface Top { grow: number; sleeve: number; hem: number; folds: number; neck: number; neckV: number; tight?: number; seed: number; skirt?: number; }
export interface TopField { f: Field; plain: Field; open: Field; cut: [V, V][]; neck: V[]; }
export function topField(B0: Body, t: Top): TopField {
  const { k, b } = B0, s = b.scale, list: Crease[] = [], P = k.p[B.pelvis]!, on = (h: number, x: number, z: number): V => mad(mad([x * s, P[1], P[2]], k.u, h * s), k.f, z * s), r = (n: number) => fbm3(n * 3.7, t.seed, 1.3, 2, 3);
  for (const i of [0, 1] as const) {
    const g = i ? -1 : 1, S = k.S[i], E = k.E[i], W = k.W[i], pit = mad(S, [0, -1, 0], 0.075 * s), inner = norm(sub(mixV(S, W, 0.5), E));
    // pulls that leave the armpit across the chest and the back
    for (const [h, x, z, w] of [[0.36, 0.085, 0.10, 0.017], [0.27, 0.100, 0.10, 0.020], [0.34, 0.080, -0.10, 0.018], [0.22, 0.125, -0.085, 0.022], [0.15, 0.130, 0.060, 0.022]] as const) list.push({ a: pit, b: on(h + (r(i * 9 + h * 50) - 0.5) * 0.05, g * x, z), w: w * s, h: 0.0065 * t.folds * s });
    // elbow: cloth packs on the inside of the bend
    if (t.sleeve > 1.1) for (let n = 0; n < 5; n++) { const q = (n - 2) * 0.026 * s, c = add(mad(E, inner, 0.020 * s), mul(norm(sub(n < 2 ? S : W, E)), Math.abs(q))), sd = cross(norm(sub(W, E)), inner); list.push({ a: mad(mad(c, sd, 0.045 * s), inner, -0.012 * s), b: mad(mad(c, sd, -0.045 * s), inner, 0.006 * s), w: 0.0095 * s, h: 0.0070 * t.folds * s }); }
    const U = norm(sub(E, S)), side = norm(cross(U, [0, 0, 1])); for (let n = 0; n < 3; n++) { const c = mad(S, U, (0.075 + 0.06 * n) * s), q = (r(n + 20 + i * 7) - 0.5) * 0.06; list.push({ a: mad(mad(c, side, 0.05 * s), U, q), b: mad(mad(c, side, -0.05 * s), U, -q), w: 0.014 * s, h: 0.0048 * t.folds * s }); }
  }
  // sitting (and any waist) gathers cloth into rolls across the belly and at the sides
  for (let n = 0; n < 6; n++) { const h = 0.02 + n * 0.038 + (r(n) - 0.5) * 0.03, x0 = -0.15 + 0.10 * r(n + 5), x1 = 0.05 + 0.10 * r(n + 9), z = n % 3 === 2 ? -0.11 : 0.125; list.push({ a: on(h, x0, z * 0.75), b: on(h + (r(n + 3) - 0.5) * 0.07, x1, z), w: (0.013 + 0.006 * r(n + 13)) * s, h: (b.sit ? 0.0075 : 0.0035) * t.folds * s }); }
  const cut: [V, V][] = [0, 1].map((i) => { const S = k.S[i]!, E = k.E[i]!, W = k.W[i]!; return t.sleeve <= 1 ? [mixV(S, E, Math.max(0.02, t.sleeve)), norm(sub(E, S))] : [mixV(E, W, t.sleeve - 1), norm(sub(W, E))]; });
  const grow = t.grow * s, sag = 0.010 * s;
  const nz = -0.012 + (b.stoop / s) * 0.55, tight = t.tight ?? 1, dotAt = (x: number, y: number, z: number, o: V, n: V) => (x - o[0]) * n[0] + (y - o[1]) * n[1] + (z - o[2]) * n[2];
  const whole = (x: number, y: number, z: number, strap = true): number => {
    const h = B0.along(x, y, z), i = x > 0 ? 0 : 1, w = ((y - P[1]) * k.f[1] + (z - P[2]) * k.f[2]) / s; let d = B0.torso(x, y, z) - grow - sag * ss(0.30, 0.05, h) * tight; if (b.bust) d = smin(d, ell(x / s, h, w, 0, 0.262, 0.058, 0.090, 0.050, 0.044 + 0.026 * b.bust) * s - grow, 0.03 * s);
    if (t.sleeve > 0.02) {
      const [o, n] = cut[i]!, S = k.S[i], E = k.E[i], gx = x - (S[0] + E[0]) / 2, gy = y - (S[1] + E[1]) / 2, gz = z - (S[2] + E[2]) / 2;
      if (gx * gx + gy * gy + gz * gz < 0.36 * s) { let a = B0.arm(i, x, y, z) - grow * 1.05; if (t.sleeve <= 1) a -= 0.005 * s * ss(0.3, 1, dotAt(x, y, z, S, n) / (k.lu * t.sleeve)); const e = dotAt(x, y, z, o, n); if (t.sleeve <= 1 || dotAt(x, y, z, E, n) > -0.02) a = smax(a, e, 0.006 * s); d = smin(d, a, 0.050 * s * armpit(k, i, x, y, z) + 0.006); }
    } else if (strap) d = smax(d, Math.abs(x) - (b.shoulder - 0.035 + 0.30 * Math.max(0, 0.37 - h)) * s, 0.012 * s);
    return smax(d, (t.hem - h) * s, 0.012 * s);
  };
  // neckline: a hole round the neck that comes down in front, round or pointed; negative inside. Bare shoulders are cut the same way.
  const open: Field = (x, y, z) => {
    const h = B0.along(x, y, z), w = ((y - P[1]) * k.f[1] + (z - P[2]) * k.f[2]) / s, X = Math.abs(x / s), wn = w - nz, front = t.neck - 0.004 - t.neckV, wide = 0.070 + 0.9 * Math.max(0, h - t.neck - 0.012), strap = t.sleeve > 0.02 ? 1 : (b.shoulder - 0.035 + 0.30 * Math.max(0, 0.37 - h)) - X;
    const hole = wn > 0 ? Math.max(X - wide * Math.pow(clamp((h - front) / (0.022 + t.neckV)), t.neckV > 0.045 ? 0.8 : 0.5), front - h) : Math.max(Math.sqrt(X * X + wn * wn) - wide, t.neck - 0.02 + 0.045 * Math.min(1, -wn / 0.05) - h); return Math.min(hole, strap) * s;
  };
  const plain: Field = (x, y, z) => smax(whole(x, y, z), -open(x, y, z), 0.006 * s);
  const f: Field = (x, y, z) => { const d = whole(x, y, z, false); if (Math.abs(d) > 0.03) return d; const h = B0.along(x, y, z), a = t.folds * s; return d - creases(list, x, y, z) - (drape(x, y, z, b.sit && h < 0.25 ? 11 : 5, b.sit && h < 0.25 ? 6 : 13, t.seed) - 0.1) * 0.0040 * a * ss(0.47, 0.38, h) - (fbm3(x * 34, y * 34, z * 34, 2, t.seed + 4) - 0.5) * 0.0022 * a; };
  // the neckline as a closed line on the cloth: down the front, up one side, round the nape and back
  const on3 = (h: number, X: number, w: number): V => mad(mad([X * s, P[1], P[2]], k.u, h * s), k.f, w * s), fall = (p: V, d: V): V => { let q = p; for (let i = 0; i < 40; i++) { const v = whole(...q); if (v < 0.0006) break; q = mad(q, d, Math.max(0.0012, v * 0.8)); } return q; }, half: V[] = [], fr = t.neck - 0.004 - t.neckV, inn: V = [-k.f[0], -k.f[1], -k.f[2]], hw = (h: number) => 0.071 * Math.pow(clamp((h - fr) / (0.022 + t.neckV)), t.neckV > 0.045 ? 0.8 : 0.5);
  for (let i = 0; i <= 9; i++) { const e = i / 9, h = fr + (0.018 + t.neckV) * e * (0.35 + 0.65 * e); half.push(fall(on3(h - 0.002, hw(h) + 0.004, 0.24), inn)); } for (let i = 1; i <= 7; i++) { const a = (i / 7) * Math.PI / 2; let h = 0.62, p: V = [0, 0, 0]; for (let j = 0; j < 60; j++, h -= 0.004) { const r = 0.071 + 0.9 * Math.max(0, h - t.neck - 0.012); p = on3(h, r * Math.cos(a), nz - r * Math.sin(a)); if (whole(...p) < 0) break; } half.push(p); }
  const neck: V[] = [...half, ...half.slice(1, -1).reverse().map((p): V => [-p[0], p[1], p[2]])]; for (let i = 0; i < 2; i++) { const c = neck.map((p, j) => { const a = neck[(j + neck.length - 1) % neck.length]!, b2 = neck[(j + 1) % neck.length]!; return mixV(p, mixV(a, b2, 0.5), 0.45); }); neck.splice(0, neck.length, ...c); }
  return { f, plain, open, cut, neck };
}

/** Trousers, shorts or a skirt. `end` is where the cloth stops: 0 hip, 1 knee, 2 ankle. */
export interface Bottom { kind: 'pantalon' | 'pollera'; end: number; grow: number; folds: number; seed: number; bag?: number; }
export function bottomField(B0: Body, t: Bottom, over: Field, hem: number): Field {
  const { k, b } = B0, s = b.scale, lg = b.leg * s, P = k.p[B.pelvis]!, list: Crease[] = []; for (const i of [0, 1]) { const H = k.H[i]!, K = k.K[i]!, A = k.A[i]!; for (let n = 0; n < 4; n++) { const c = mad(K, norm(sub(n < 2 ? H : A, K)), 0.025 * s * (n % 2 ? 2.2 : 0.8)); list.push({ a: add(c, [0.06 * s, 0, -0.02 * s]), b: add(c, [-0.06 * s, 0.01 * s, -0.02 * s]), w: 0.014 * s, h: 0.007 * t.folds * s }); } if (b.sit) for (let n = 0; n < 4; n++) list.push({ a: add(H, [(n - 1.5) * 0.03 * s, 0.085 * s, 0.03 * s]), b: add(H, [(n - 1.5) * 0.045 * s, 0.075 * s, 0.17 * s]), w: 0.013 * s, h: 0.006 * t.folds * s }); }
  const tb = t.bag ?? 0;
  return (x0, y, z) => {
    const i = x0 > 0 ? 0 : 1, H = k.H[i]!, K = k.K[i]!, A = k.A[i]!, x = x0; let d = B0.torso(x, y, z) - 0.006 * s; d = Math.max(d, (B0.along(x, y, z) - 0.10) * s);
    d = smin(d, ell(x, y, z, 0, P[1] - 0.01 * s, P[2] - 0.01 * s, 0.172 * lg, 0.095 * s, 0.125 * s), 0.03);
    if (t.kind === 'pantalon') {
      let l = cone(x, y, z, H, K, (0.086 + tb * 0.010) * lg, (0.062 + tb * 0.022) * lg); if (t.end > 1) l = smin(l, cone(x, y, z, K, A, (0.060 + tb * 0.026) * lg, (0.052 + tb * 0.004) * lg), 0.03); else { const q = mixV(H, K, t.end), n = norm(sub(K, H)); l = smax(l - 0.006, (x - q[0]) * n[0] + (y - q[1]) * n[1] + (z - q[2]) * n[2], 0.008); } if (t.end > 1) l = Math.max(l, A[1] + 0.005 - y); d = smin(d, l, 0.045 * s);
    } else {
      const ax = Math.abs(x), Hm: V = [0.055 * s, k.H[0]![1], k.H[0]![2]], Km: V = b.sit ? [0.115 * s, k.K[0]![1] + 0.004, k.K[0]![2] - 0.02] : [0.095 * s, k.K[0]![1] - 0.02, 0.02]; let l = cone(ax, y, z, Hm, Km, 0.100 * lg, 0.082 * lg); l = smin(l, cone(x, y, z, [0, Hm[1], Hm[2]], [0, Km[1] - 0.012, Km[2]], 0.09 * lg, 0.066 * lg), 0.06);
      if (b.sit) { const D: V = [0.125 * s, Km[1] - 0.26 * s * (t.end - 1) - 0.05, Km[2] + 0.055]; l = smin(l, cone(ax, y, z, Km, D, 0.075 * lg, 0.070 * lg), 0.05); l = smin(l, cone(x, y, z, [0, Km[1], Km[2]], [0, D[1], D[2]], 0.062 * lg, 0.060 * lg), 0.06); } else l = smin(l, cone(ax, y, z, Km, [0.105 * s, Km[1] - 0.15 * s, 0.02], 0.085 * lg, 0.095 * lg), 0.05);
      const bot = b.sit ? Km[1] - 0.26 * s * (t.end - 1) - 0.06 : Km[1] - 0.40 * s * (t.end - 1) ; l = smax(l, bot - y, 0.01); d = smin(d, l, 0.04 * s);
    }
    if (Math.abs(d) < 0.03) d = d - t.grow * s - creases(list, x, y, z) - (drape(x, y, z, 4, 11, t.seed) - 0.1) * 0.005 * t.folds;
    // tucked under whatever hangs over it, let go below the hem and, sitting, where the thigh leaves the belly
    const h = B0.along(x, y, z); if (h > hem - 0.01) { const w = (y - P[1]) * k.f[1] + (z - P[2]) * k.f[2]; d = Math.max(d, over(x, y, z) + 0.012 - 3 * Math.max(0, hem + 0.03 - h) - (b.sit ? 2.2 * Math.max(0, w / s - 0.022) : 0)); } return d;
  };
}
export const lerp1 = lerp;
