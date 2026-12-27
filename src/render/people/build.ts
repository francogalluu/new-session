import { bodyPlace, plateToBody, type Person } from './cast';
import { B, body, bodyWeights, bottomField, frame, legWeights, skeleton, slide, top4, topField, type Body, type Build, type Frame, type Skeleton } from './figure';
import { EYE, EYE_R, browMask, ear, earPlace, eyeball, headMesh, jawShare, lashes, lid, lipMask, openFace, seam, teeth } from './head';
import { beardMask, flow, hairNet, hairline, strand, strands } from './hair';
import { HOLD, KNUCKLES, handNet } from './hand';
import { Soup, add, axis, clamp, cone, cross, dot, ell, fbm3, len, mad, mixV, mul, nets, norm, occlusion, smin, ss, sub, trim, tube, wind, type Field, type Net, type V, type Weights } from './sdf';

/** Turns one guest into skinned vertices. Pure numbers, no three.js: it runs in a worker or, failing that, in slices on the main thread. */
export interface Layout { c: Person; b: Build; k: Skeleton; place: [number, number, number]; hs: number; hand: [Frame, Frame]; fore: [Frame, Frame]; }
const MIR = (v: V, i: number): V => (i === 0 ? [-v[0], v[1], v[2]] : v);
export const apply = (f: Frame, v: V): V => [f.X[0] * v[0] + f.Y[0] * v[1] + f.Z[0] * v[2], f.X[1] * v[0] + f.Y[1] * v[1] + f.Z[1] * v[2], f.X[2] * v[0] + f.Y[2] * v[1] + f.Z[2] * v[2]];
/** Joints and hand frames of a guest in the resting pose, in the guest's own axes. Index 0 is the left side (+x). */
export function layout(c: Person): Layout {
  const hand = c.hands.map((h) => { const P = h.space === 'plato', f = P ? plateToBody(c, h.fingers, false) : h.fingers, b = P ? plateToBody(c, h.back, false) : h.back; return frame(norm(mul(f, -1)), b); }) as [Frame, Frame];
  const wrists = c.hands.map((h, i) => { const at = h.space === 'plato' ? plateToBody(c, h.at, true) : h.at; return h.shape === 'vaso' ? sub(at, apply(hand[i]!, mul(MIR(HOLD, i), c.build.hand))) : at; }) as [V, V];
  const b: Build = { ...c.build, wrists, poles: c.hands.map((h) => (h.space === 'plato' ? plateToBody(c, h.pole, false) : h.pole)) as [V, V] }, k = skeleton(b);
  const fore = [0, 1].map((i) => frame(norm(sub(k.E[i]!, k.W[i]!)), hand[i]!.Y)) as [Frame, Frame];
  // the small bones of the face, and the hinge of the fingers
  const hs = c.headScale, h = (x: number, y: number, z: number): V => [k.head[0] + x * hs, k.head[1] + y * hs, k.head[2] + z * hs], ex = EYE[0] * c.face.wide; k.p[B.jaw] = h(0, -0.030, 0.010); k.p[B.lids] = h(0, EYE[1], EYE[2]); k.p[B.eyeL] = h(ex, EYE[1], EYE[2]); k.p[B.eyeR] = h(-ex, EYE[1], EYE[2]); k.p[B.cornL] = h(c.face.mouthW, -0.064, 0.088); k.p[B.cornR] = h(-c.face.mouthW, -0.064, 0.088); k.p[B.brow] = h(0, 0.02, 0.085);
  for (const i of [0, 1]) k.p[B.finL + i] = add(k.W[i]!, apply(hand[i]!, mul(MIR(KNUCKLES, i), c.build.hand)));
  k.p[B.prop] = add(k.W[1], apply(hand[1], mul(HOLD, c.build.hand)));
  return { c, b, k, place: bodyPlace(c), hs: c.headScale, hand, fore };
}
export const MATS = ['piel', 'pelo', 'tela', 'brillo'] as const;
export type MatId = (typeof MATS)[number];
export interface Part { pos: Float32Array; nor: Float32Array; si: Uint16Array; sw: Float32Array; ca: Float32Array; cb: Float32Array; dat: Float32Array; idx: Uint32Array; }
export type Parts = Record<MatId, Part>;
const PAT = { liso: 0, cuadros: 1, rayas: 2, jean: 3, flores: 4, delantal: 5, tejido: 6, camiseta: 7 } as const;
const mix3 = (a: V, b: V, t: number): V => mixV(a, b, clamp(t));
const at3 = (a: number[], i: number): V => [a[i * 3]!, a[i * 3 + 1]!, a[i * 3 + 2]!];

/** `q` scales every cell: 1 is the closest look, 1.4 already holds at two metres. `base` is where this guest's bones start in the shared skeleton. */
export function buildPerson(c: Person, q: number, base: number): Parts {
  const L = layout(c), { b, k, hs } = L, s = b.scale, S = Object.fromEntries(MATS.map((m) => [m, new Soup(['ca', 'cb', 'dat'], [3, 3, 4])])) as Record<MatId, Soup>;
  const f = c.face, H = k.head, B0 = body(b, [L.fore[0].Y, L.fore[1].Y]), face = openFace(f), toH = (p: V): V => [(p[0] - H[0]) / hs, (p[1] - H[1]) / hs, (p[2] - H[2]) / hs], fromH = (h: V): V => [H[0] + h[0] * hs, H[1] + h[1] * hs, H[2] + h[2] * hs];
  const skinF: Field = (x, y, z) => { const yh = (y - H[1]) / hs; if (yh > -0.03) return face((x - H[0]) / hs, yh, (z - H[2]) / hs) * hs; const t = B0.bare(x, y, z); return yh < -0.25 ? t : smin(face((x - H[0]) / hs, yh, (z - H[2]) / hs) * hs + ss(-0.13, -0.25, yh) * 0.022 * hs, t, 0.014); };   // the head's own neck gives way to the body's lower down, so a stooped head leaves no sheet of skin hanging in front of the chest
  const top = topField(B0, c.top), bot = bottomField(B0, c.bottom, top.plain, c.top.hem), all: Field = (x, y, z) => { const a = skinF(x, y, z); return y > H[1] - 0.06 * hs ? a : Math.min(a, top.plain(x, y, z)); };
  // ---- weights
  const wBody = bodyWeights(B0), wNeck = (p: V): Weights => {
    const h = toH(p), up = ss(-0.225, -0.165, h[1]) * Math.max(ss(0.004, 0.034, top.plain(...p)), ss(-0.11, -0.08, h[1])), hd = ss(-0.150, -0.085, h[1] + 0.55 * Math.max(0, h[2])) * up; // skin at the collar stays with the chest, the twist happens above it
    if (up <= 0) return wBody(p); if (hd >= 1) return [B.head, 1];
    const o = wBody(p), r: [number, number][] = [[B.neck, up - hd], [B.head, hd]]; for (let i = 0; i < o.length; i += 2) r.push([o[i]!, o[i + 1]! * (1 - up)]); return top4(r);
  };
  const wFace = (p: V): Weights => {
    const h = toH(p), [x, y, z] = h; if (y < -0.155 || (y < -0.095 && z < 0.0)) return wNeck(p); const ax = Math.abs(x), j = jawShare(f, x, y, z), g = Math.exp(-((ax - f.mouthW) ** 2 + (y - seam(f, f.mouthW)) ** 2 + (z - 0.088) ** 2) / (2 * 0.011 ** 2)) * 0.8, br = z > 0.03 ? ss(0.006, 0.016, y) * ss(0.062, 0.030, y) : 0, w0 = wNeck(p), out: [number, number][] = [[B.jaw, j], [x > 0 ? B.cornL : B.cornR, g], [B.brow, br]], rest = 1 - j - g - br;
    for (let i = 0; i < w0.length; i += 2) out.push([w0[i]!, w0[i + 1]! * rest]); return slide(out);
  };
  const ident = (w: number) => (): Weights => [w, 1];
  // ---- skin of the head
  const lipC: V = mix3(mixV(c.skin, [0.36, 0.105, 0.085], 0.62), [0.40, 0.06, 0.06], f.fem > 0.5 && f.age < 0.9 && f.age > 0.1 ? 0.45 : 0), browC = mixV(c.hair.colour, c.hair.second, 0.25), man = f.fem < 0.5 && f.kid < 0.5;
  const tone = (h: V, n: V): V => {
    const [x, y, z] = h, ax = Math.abs(x); let col: V = c.skin; const g = (cx: number, cy: number, cz: number, r: number) => Math.exp(-((ax - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) / (2 * r * r));
    const blood = clamp(0.55 * g(0.044, -0.030, 0.066, 0.016) + 0.75 * g(0, -0.036, 0.108, 0.011) + 0.25 * g(0, -0.100, 0.085, 0.014) + 0.30 * g(0, 0.03, 0.09, 0.02)) * (0.8 + 0.5 * f.fat); col = mix3(col, [c.skin[0] * 1.02, c.skin[1] * 0.66, c.skin[2] * 0.62], blood * 0.75);
    { const m = fbm3(x * 55, y * 55, z * 55, 3, c.hair.seed + 17) - 0.5, r = fbm3(x * 140, y * 140, z * 140, 2, c.hair.seed + 19) - 0.5; col = [col[0] * (1 + 0.10 * m + 0.05 * r), col[1] * (1 + 0.13 * m - 0.03 * r), col[2] * (1 + 0.14 * m - 0.03 * r)]; }   // skin is never one flat tone: blotches and small red patches
    col = mix3(col, mul(c.skin, 0.52), 0.55 * g(0.030, -0.002, 0.078, 0.0105) + (0.18 + 0.22 * f.age) * g(0.028, -0.0135, 0.082, 0.006));
    if (z > 0.02 && man) col = mix3(col, [0.13, 0.105, 0.095], ss(-0.002, 0.010, beardMask(f, x, y, z)) * (c.hair.beard ? 0.75 : f.age > 0.5 ? 0.24 : 0.18));
    col = mix3(col, lipC, lipMask(f, x, y, z) * 0.85); const sl = z > 0.06 && ax < f.mouthW ? seam(f, ax) : 1; if (sl < 1 && z < 0.091 && y < sl + 0.004 && y > sl - 0.0125 && n[2] < 0.75) col = mix3(col, [0.055, 0.012, 0.010], ss(0.092, 0.087, z));
    col = mix3(col, browC, browMask(f, x, y, z) * (0.72 + 0.25 * (fbm3(x * 900, y * 300, z * 300, 1, 3) - 0.5)));
    // the scalp shows through before the hair starts
    const hl = hairline(c.hair, x, y, z); if (z < 0.095) col = mix3(col, browC, ss(-0.007, 0.004, hl + (fbm3(x * 500, y * 120, z * 200, 1, 9) - 0.5) * 0.007) * 0.85); return col;
  };
  const hq = q, head = trim(headMesh((x, y, z) => skinF(H[0] + x * hs, H[1] + y * hs, H[2] + z * hs) / hs, hq * 0.89, -0.150), (x, y, z) => (z < 0.05 || y > 0.03 ? hairline(c.hair, x, y, z) - 0.020 : -1)), skinDat = (p: V, n: V, h: V, wet = 0): number[] => { const ao = occlusion(all, p, n, 0.022); const eye = ss(0.042, 0.022, Math.abs(h[1])) * ss(0.040, 0.058, h[2]), mouth = ss(0.022, 0.010, Math.abs(h[1] + 0.065)) * ss(0.050, 0.066, h[2]); return [clamp(wet), 0, 0, Math.max(ao, 0.2 + 0.42 * eye, 0.2 + 0.30 * mouth)]; };
  S.piel.net(head, base, (p) => wFace(p), (h, n) => [tone(h, n), c.skin, skinDat(fromH(h), n, h, lipMask(f, h[0], h[1], h[2]))], fromH);
  // ---- lids, eyes, ears, teeth
  for (const sd of [1, -1] as const) {
    for (const d of [1, -1] as const) { const l = lid(f, d, sd, hq * 1.2); let i = 0; S.piel.net(l, base, ident(d > 0 ? B.lids : B.head), (h, n) => { const r = l.rim[i++]!, dk: V = d > 0 ? mixV(browC, [0.03, 0.018, 0.014], 0.6) : [0.30, 0.13, 0.11]; return [mix3(mul(tone(h, n), d > 0 ? 0.93 : 0.97), dk, r * (d > 0 ? 1.1 : 0.75)), c.skin, [r > 0.9 ? 0.9 : 0.0, 0, 0, Math.min(0.9, skinDat(fromH(h), n, h)[3]!)]]; }, fromH); }   // lids take the face's own tone and occlusion, so no patch shows round the eye
    const e = eyeball(f, sd, hq * 1.2); let i = 0; S.brillo.net(e, base, ident(sd > 0 ? B.eyeL : B.eyeR), (p) => { const v = at3(e.loc, i++), a = Math.acos(Math.min(1, v[2])), an = Math.atan2(v[1], v[0]), fib = 0.75 + 0.5 * fbm3(Math.cos(an) * 7, Math.sin(an) * 7, a * 3, 2, c.hair.seed), top2 = ss(0.0062, 0.0015, p[1]) * 0.4 + 0.6; let col: V = a < 0.165 ? [0.004, 0.004, 0.004] : a < 0.43 ? mul(mixV(mul(c.iris, 1.5), c.iris, ss(0.2, 0.40, a)), fib) : a < 0.50 ? mul(c.iris, 0.30) : mixV([0.37, 0.33, 0.30], [0.15, 0.085, 0.07], ss(0.62, 1.05, a)); col = mul(col, top2); return [col, col, [0.10, 1, 0, 0.75]]; }, fromH);
    if (f.fem > 0.5 || f.kid) S.piel.net(lashes(f, sd, f.age > 0.9 ? 0.0028 : 0.0048), base, ident(B.lids), () => [[0.012, 0.009, 0.008], [0, 0, 0], [0, 0, 0, 0.8]], fromH);
    const er = ear(hq * 1.7), pl = earPlace(f, sd); let j = 0; S.piel.net(er.g, base, ident(B.head), () => { const ao = er.ao[j++]!; return [mix3(c.skin, [c.skin[0], c.skin[1] * 0.60, c.skin[2] * 0.55], 0.45), c.skin, [0.1, 0, 0.6, 0.25 + 0.75 * ao]]; }, (p) => fromH(pl.p(p)), pl.n, sd < 0);
  }
  { const t = teeth(f, 0.0085); let i = 0; S.brillo.net(t, base, ident(B.head), () => { const v = at3(t.loc, i++), gap = Math.abs(v[0] - Math.round(v[0])) > 0.44 ? 0.6 : 1, col = mul([0.42, 0.37, 0.29], gap * ss(1.25, 0.2, Math.abs(v[0]) / 5) * 0.8); return [col, col, [0.25, 0.5, 0, 0.6]]; }, fromH); }
  // ---- hair, with loose strands that break the outline
  const { g: hg0 } = hairNet(f, c.hair, hq * (c.hair.style === 'largo' ? 1.7 : 1.4)), under = openFace(f), hg = trim(hg0, (x, y, z) => -0.0016 - under(x, y, z)), hairW = (p: V): Weights => { const h = toH(p); if (h[1] > -0.10 || (c.hair.beard && h[2] > 0)) return h[2] > 0.02 ? wFace(p) : [B.head, 1]; const t = ss(-0.10, -0.24, h[1]); return top4([[B.head, 1 - t], [B.neck, t * (1 - t) * 1.2], [B.chest, t]]); };
  const hairX = (h: V, n: V, tip: number, u?: number): number[][] => { const [a, v] = strand(c.hair, h[0], h[1], h[2]), beardy = h[1] < -0.03 && h[2] > 0.02 && !!(c.hair.beard || c.hair.moustache), m = clamp(c.hair.mix + (fbm3(a * 160, v * 5, 1.7, 2, c.hair.seed + 40) - 0.5) * 1.5 + tip * 0.25), col = mixV(c.hair.colour, c.hair.second, m), ao = u === undefined ? 0.35 + 0.65 * occlusion(all, fromH(h), n, 0.03) : 0.85; return [mul(col, 1), flow(c.hair, h, n), [a, v, beardy ? 1 : 0, ao]]; };
  S.pelo.net(hg, base, hairW, (h, n) => hairX(h, n, 0), fromH);
  if (c.hair.strands) { const st = strands(c.hair, hg, Math.round(c.hair.strands * 0.6 / q), c.hair.strandL, 0.0016, (p) => (p[1] < -0.03 && p[2] > 0.02 ? (p[2] > 0.035 ? 0 : 1.5) : 1) * (p[2] > 0.045 && p[1] > 0 ? (c.hair.style === 'jopo' || c.hair.style === 'flequillo' ? 0.5 : 0) : 1)); let i = 0; S.pelo.net(st, base, () => hairW(fromH(st.root[i++]!)), (h, n) => { const r = st.root[i]!, x = hairX(r, n, st.uv[i * 2 + 1]!, 1); void h; return x; }, fromH); }
  // ---- skin of the body that clothes leave bare: neck, chest, arms
  const lo: V = [9, 9, 9], hi: V = [-9, -9, -9], grow = (p: V, r: number) => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i]!, p[i]! - r); hi[i] = Math.max(hi[i]!, p[i]! + r); } }, P = k.p[B.pelvis]!;
  const armY = 0.085 * s * b.arm, cell = 0.0165 * q * s;
  { grow(fromH([0, -0.105, 0]), 0.03); for (const i of [0, 1]) { grow(k.S[i]!, 0.09 * s); if (c.top.sleeve < 1.9) { grow(k.E[i]!, 0.06 * s); grow(k.W[i]!, 0.045 * s); } }
    const chest = mad(P, k.u, 0.30 * s); grow([0, chest[1], chest[2] + 0.12 * s], 0.02); grow([0, chest[1], chest[2] - 0.10 * s], 0.02); hi[1] = Math.min(hi[1]!, fromH([0, -0.112, 0])[1]);
    const past = (p: V): number => { let m = -1; for (const i of [0, 1]) { const F = L.fore[i]!; m = Math.max(m, Math.min(0.062 * s - dot(sub(p, k.W[i]!), F.Z), 0.06 - Math.hypot(...sub(p, k.W[i]!)) + 0.06)); } return m; };
    const g = trim(nets((x, y, z) => skinF(x, y, z), axis(lo[0]!, hi[0]!, cell), axis(lo[1]!, hi[1]!, cell), axis(lo[2]!, hi[2]!, cell), 0.012), (x, y, z) => Math.max(-0.007 - top.plain(x, y, z), past([x, y, z])));
    S.piel.net(g, base, wFace, (p, n) => { const fz = fbm3(p[0] * 9, p[1] * 9, p[2] * 9, 2, 3); return [mul(mix3(c.skin, [c.skin[0], c.skin[1] * 0.75, c.skin[2] * 0.7], fz * 0.4), 0.98), c.skin, [0, 0, 0, occlusion(all, p, n, 0.03)]]; }); void armY; }
  // ---- hands: one net per shape, bent at the wrist so it meets the forearm
  c.hands.forEach((h, i) => {
    const net = handNet(h.shape, q * 1.95), R = L.hand[i]!, Rf = L.fore[i]!, W = k.W[i]!, sc = b.hand, sa = b.arm * s; let j = 0; const bend = (z: number) => ss(-0.012, 0.045, z);
    const pl = (p: V): V => { const m = MIR(p, i), t = bend(p[2]), a = apply(R, mul(m, sc)), g = apply(Rf, [m[0] * sa, m[1] * sa, m[2] * s]); return add(W, mixV(a, g, t)); };
    const nr: V[] = []; for (let n = 0; n < net.n; n++) { const m = MIR(at3(net.nor, n), i), t = bend(net.pos[n * 3 + 2]!); nr.push(norm(mixV(apply(R, m), apply(Rf, m), t))); }
    let nn = 0; const zs = net.pos; let w = 0;
    S.piel.net(net, base, () => { const z = zs[w++ * 3 + 2]!, t = ss(-0.010, 0.030, z), fi = ss(-0.080, -0.104, z); return top4([[B.farL + i, t], [B.hanL + i, (1 - t) * (1 - fi)], [B.finL + i, (1 - t) * fi]]); }, () => { const red = net.tone[j * 2]!, nail = net.tone[j * 2 + 1]!; j++; return [mix3(mix3(mul(c.skin, 0.96), [c.skin[0] * 1.05, c.skin[1] * 0.62, c.skin[2] * 0.58], red * 0.6), [0.52, 0.32, 0.25], nail * 0.7), c.skin, [nail * 0.5, 0, 0, 0.92]]; }, pl, () => nr[nn++]!, i === 0);
  });
  // ---- upper clothes
  const cloth = (cl: Person['topCloth'], pat: number, u: number, v: number, ao: number): number[][] => [cl.a, cl.b, [u, v, pat, ao]];
  { lo.fill(9); hi.fill(-9); const Q = (t: number, r: number) => { const m = mad(P, k.u, t * s); grow([r, m[1], m[2] + r], 0.02); grow([-r, m[1], m[2] - r], 0.02); }; Q(c.top.hem, 0.21 * s); Q(0.1, (0.2 + 0.09 * (b.belly ?? 0)) * s); Q(0.5, 0.17 * s); for (const i of [0, 1]) { grow(k.S[i]!, 0.075 * s); if (c.top.sleeve > 0.05) { grow(mixV(k.S[i]!, k.E[i]!, Math.min(1, c.top.sleeve)), 0.085 * s); if (c.top.sleeve > 1) grow(mixV(k.E[i]!, k.W[i]!, c.top.sleeve - 1), 0.07 * s); } }
    const cz = 0.0168 * q * (0.85 + 0.15 * s), g = split(nets(top.f, axis(lo[0]!, hi[0]!, cz), axis(lo[1]!, hi[1]!, cz), axis(lo[2]!, hi[2]!, cz), 0.010, 0.0012), top.open)[1];
    // every panel (trunk, upper sleeve, lower sleeve, cardigan) has its own weave, cut along the seam
    const map = (p: V, pn: number): [number, number] => { if (!pn) return [Math.sign(p[0]) * (Math.abs(p[0]) + Math.max(0, 0.06 * s - wAt(p))), B0.along(...p) * s]; const i = p[0] > 0 ? 0 : 1, E = k.E[i]!, O = pn === 2 ? E : k.S[i]!, D = norm(sub(pn === 2 ? k.W[i]! : E, O)), X = norm(cross(D, L.fore[i]!.Y)), Y = cross(X, D), d = sub(p, O); return [Math.atan2(dot(d, X), dot(d, Y)) * 0.052, 0.43 * s - dot(d, D) - (pn === 2 ? k.lu : 0)]; }, wAt = (p: V) => (p[1] - P[1]) * k.f[1] + (p[2] - P[2]) * k.f[2];
    const seamF: Field = (x, y, z) => { const i = x > 0 ? 0 : 1; return Math.min(Math.min(cone(x, y, z, k.S[i]!, k.E[i]!, 0.05 * s, 0.04 * s), cone(x, y, z, k.E[i]!, k.W[i]!, 0.04 * s, 0.027 * s)) - B0.torso(x, y, z) + 0.004, (b.shoulder + 0.012) * s - Math.abs(x)); };
    const elbowF: Field = (x, y, z) => { const i = x > 0 ? 0 : 1, E = k.E[i]!; return dot(sub([x, y, z], E), norm(add(norm(sub(k.W[i]!, E)), norm(sub(E, k.S[i]!))))); };
    const lay = (n: Net, pn: number, knit: boolean): void => S.tela.net(n, base, wBody, (p, m) => { let ao = 0.30 + 0.70 * occlusion(all, p, m, 0.045); const f1 = top.f(p[0] + m[0] * 0.012, p[1] + m[1] * 0.012, p[2] + m[2] * 0.012); ao *= clamp(0.55 + f1 * 38, 0.45, 1); const [u, v] = map(p, pn); return knit ? cloth({ ...c.topCloth, a: c.topCloth.b }, PAT.tejido, u, v, ao) : cloth(c.topCloth, PAT[c.topCloth.pat], u, v, ao); });
    const saco = c.over === 'saco', [sleeves, trunk] = c.top.sleeve > 0.05 ? split(g, seamF) : [null, g]; if (saco) { const [shirt, knit] = split(trunk, (x, y, z) => Math.max(Math.abs(x) - sacoX(B0.along(x, y, z), s), 0.02 - wAt([x, y, z]))); lay(shirt, 0, false); lay(knit, 0, true); } else lay(trunk, 0, false);
    if (sleeves) { if (c.top.sleeve > 1) { const [u, l] = split(sleeves, elbowF); lay(u, 1, saco); lay(l, 2, saco); } else lay(sleeves, 1, saco); }
    trims(L, S, base, top, (i, p) => B0.arm(i, ...p) - c.top.grow * s * 1.05 - (c.top.sleeve <= 1 ? 0.004 : 0), wBody);
  }
  // ---- legs, skirt or trousers; bare calves and shoes
  { lo.fill(9); hi.fill(-9); grow(add(P, [0.17 * s, 0.09 * s, 0]), 0.03); grow(add(P, [-0.17 * s, -0.13 * s, -0.16 * s]), 0.03); const skirt = c.bottom.kind === 'pollera', e = c.bottom.end; for (const i of [0, 1]) { grow(mixV(k.H[i]!, k.K[i]!, Math.min(1, e)), 0.105 * s); if (e > 1) grow(skirt ? [k.K[i]![0], k.K[i]![1] - 0.40 * s * (e - 1), k.K[i]![2]] : k.A[i]!, 0.10 * s); }
    const cz = 0.0300 * q, g = nets(bot, axis(lo[0]!, hi[0]!, cz), axis(lo[1]!, hi[1]!, cz), axis(lo[2]!, hi[2]!, cz), 0.010, 0.0015), wl = legWeights(k, s);
    S.tela.net(trim(g, (x, y, z) => (B0.along(x, y, z) > c.top.hem + 0.05 ? -0.010 - top.plain(x, y, z) : -1)), base, wl, (p, n) => { const i = p[0] > 0 ? 0 : 1, K = k.K[i]!, low = p[1] < K[1] - 0.05, o = low ? K : k.H[i]!; return cloth(c.bottomCloth, PAT[c.bottomCloth.pat], p[0] + (p[0] > 0 ? 1 : -1) * 0.7 * (low ? o[2] + 0.05 - p[2] : o[1] + 0.05 - p[1]), p[1] - p[2], 0.35 + 0.65 * occlusion((x, y, z) => Math.min(bot(x, y, z), top.plain(x, y, z)), p, n, 0.05)); });
    if (skirt) hem(S.tela, base, bot, [0, (b.sit ? k.K[0]![1] + 0.004 - 0.26 * s * (e - 1) - 0.06 : k.K[0]![1] - 0.02 * s - 0.40 * s * (e - 1)) + 0.008, b.sit ? k.K[0]![2] + 0.03 : 0.02], [0, 1, 0], 0.45, wl, () => [c.bottomCloth.a, c.bottomCloth.b, [0, 0, PAT[c.bottomCloth.pat], 0.8]], 40);
    else for (const i of [0, 1]) { const K = k.K[i]!, d = norm(e > 1 ? sub(k.A[i]!, K) : sub(K, k.H[i]!)); hem(S.tela, base, bot, e > 1 ? add(k.A[i]!, [0, 0.012, 0]) : mad(mixV(k.H[i]!, K, e), d, -0.006), d, 0.14, wl, () => [c.bottomCloth.a, c.bottomCloth.b, [0, 0, 0, 0.8]], 22, 0.0045); }
    if (c.over === 'delantal') apron(L, S, base, (x, y, z) => Math.min(top.plain(x, y, z), bot(x, y, z)), wBody, wl, q); }
  for (const i of [0, 1]) {
    const K = k.K[i]!, A = k.A[i]!, lg = b.leg * s;
    if (c.bottom.kind === 'pollera' || c.bottom.end <= 1) { const path: V[] = []; for (let t = 0; t <= 10; t++) path.push(add(mixV(add(K, [0, 0.01 * s, -0.026]), [A[0], A[1] - 0.02, A[2]], t / 10), [0, 0, -0.012 * lg * Math.sin(Math.min(1, t / 7) * Math.PI)])); const r = [0.050, 0.052, 0.053, 0.054, 0.053, 0.049, 0.043, 0.037, 0.033, 0.032, 0.036]; S.piel.net(tube(path, (t) => { const w = r[Math.round(t * 10)]! * lg; return [w * 0.94, w]; }, [0, 0, 1], 12), base, legWeights(k, s), (p, n) => [mul(c.skin, 0.93), c.skin, [0, 0, 0, 0.55 + 0.35 * clamp(n[1] + 0.8)]]); }
    const z = s * (0.6 + 0.4 * b.hand), T = (p: V): V => [A[0] + p[0] * z, A[1] - 0.085 * s + p[1] * z, A[2] + p[2] * z], sh = shoeNet(q); S.brillo.net(sh, base, ident(B.footL + i), (p, n) => { const sole = p[1] < 0.022; return [sole ? mul(c.shoe, 0.35) : c.shoe, c.shoe, [sole ? 0.9 : 0.45, 0, 0, 0.45 + 0.55 * clamp(n[1] + 0.6)]]; }, T);
  }
  extras(L, S, base, q); return pack(S);
}
/** Only what the hand holds: all that is left to see of a guest who wears an avatar. */
export function buildHeld(c: Person, q: number, base: number): Parts { const L = layout(c), S = Object.fromEntries(MATS.map((m) => [m, new Soup(['ca', 'cb', 'dat'], [3, 3, 4])])) as Record<MatId, Soup>; extras({ ...L, c: { ...c, glasses: undefined, boina: undefined } as Person }, S, base, q); return pack(S); }
function pack(S: Record<MatId, Soup>): Parts {
  return Object.fromEntries(MATS.map((m) => { const o = S[m]; wind(o); return [m, { pos: Float32Array.from(o.pos), nor: Float32Array.from(o.nor), si: Uint16Array.from(o.si), sw: Float32Array.from(o.sw), ca: Float32Array.from(o.ex[0]!), cb: Float32Array.from(o.ex[1]!), dat: Float32Array.from(o.ex[2]!), idx: Uint32Array.from(o.idx) }]; })) as Parts;
}
let shoeC: { q: number; g: Net } | null = null;
function shoeNet(q: number): Net {
  if (shoeC?.q === q) return shoeC.g; const F: Field = (x, y, z) => { let d = smin(ell(x, y, z, 0, 0.034, 0.125, 0.047, 0.036, 0.085), ell(x, y, z, 0, 0.046, -0.022, 0.036, 0.050, 0.046), 0.05); d = smin(d, ell(x, y, z, 0, 0.060, 0.045, 0.036, 0.040, 0.075), 0.04); d = Math.max(d, y - 0.094); return Math.max(smin(d, Math.max(ell(x, y, z, 0, 0.010, 0.062, 0.050, 0.030, 0.150), y - 0.022), 0.004), 0.002 - y); };
  const c = 0.0165 * q, g = nets(F, axis(-0.07, 0.07, c), axis(-0.016, 0.115, c), axis(-0.10, 0.235, c), 0.01); shoeC = { q, g }; return g;
}
/** Half width of the opening of a cardigan at height h of the back. */
const sacoX = (h: number, s: number): number => (0.030 + 0.10 * clamp(0.42 - h)) * s;
/** Cuts a net along the zero line of a field: first the part where it is negative, then the rest. */
function split(g: Net, F: Field): [Net, Net] {
  const f = new Float32Array(g.n); for (let i = 0; i < g.n; i++) f[i] = F(...at3(g.pos, i)); const out: Net[] = [0, 1].map(() => ({ pos: [], nor: [], idx: [], n: 0 })), ids = [new Map<number, number>(), new Map<number, number>()];
  const vert = (s: number, a: number, b: number): number => { const key = a < b ? a * g.n + b : b * g.n + a, o = out[s]!, old = ids[s]!.get(key); if (old !== undefined) return old; const t = a === b ? 0 : f[a]! / (f[a]! - f[b]!); o.pos.push(...mixV(at3(g.pos, a), at3(g.pos, b), t)); o.nor.push(...norm(mixV(at3(g.nor, a), at3(g.nor, b), t))); ids[s]!.set(key, o.n); return o.n++; };
  for (let t = 0; t < g.idx.length; t += 3) { const T = [g.idx[t]!, g.idx[t + 1]!, g.idx[t + 2]!]; for (const s of [0, 1]) { const poly: number[] = []; for (let i = 0; i < 3; i++) { const a = T[i]!, b = T[(i + 1) % 3]!, ia = f[a]! < 0 === (s === 0), ib = f[b]! < 0 === (s === 0); if (ia) poly.push(vert(s, a, a)); if (ia !== ib) poly.push(vert(s, a, b)); } for (let i = 2; i < poly.length; i++) out[s]!.idx.push(poly[0]!, poly[i - 1]!, poly[i]!); } }
  return out as [Net, Net];
}
/** The stitched edge where cloth ends: finds the outline of a garment on a plane and runs a flat cord along it. */
function hem(o: Soup, base: number, F: Field, at: V, n: V, R: number, w: (p: V) => Weights, ex: (p: V, n: V) => number[][], m = 24, r = 0.0042): void {
  const X = norm(cross(n, Math.abs(n[1]) > 0.7 ? [0, 0, 1] : [0, 1, 0])), Y = cross(n, X), path: V[] = []; for (let i = 0; i < m; i++) { const a = (i / m) * Math.PI * 2, d = add(mul(X, Math.cos(a)), mul(Y, Math.sin(a))); let t = R; for (let j = 0; j < 40 && t > 0.01; j++) { const v = F(...mad(at, d, t)); if (v < 0.0005) break; t -= Math.max(0.001, v * 0.8); } path.push(mad(at, d, t)); }
  o.net(tube(path, () => [r * 0.8, r * 1.9], n, 6, true), base, w, ex);
}
/** Collars, cuffs, hems, buttons and the edge of a cardigan. */
function trims(L: Layout, S: Record<MatId, Soup>, base: number, top: { plain: Field; cut: [V, V][]; neck: V[] }, arm: (i: 0 | 1, p: V) => number, w: (p: V) => Weights): void {
  const { c, k, b } = L, s = b.scale, t = c.top, cl = c.topCloth, P = k.p[B.pelvis]!, saco = c.over === 'saco', A = saco ? cl.b : cl.a, pt = saco ? PAT.tejido : cl.pat === 'camiseta' || cl.pat === 'rayas' ? 0 : PAT[cl.pat], edge = cl.pat === 'camiseta' || cl.pat === 'rayas' ? cl.b : A, ex = (): number[][] => [edge, cl.b, [0, 0, pt === PAT.cuadros ? 0 : pt, 0.85]];
  const grad = (p: V): V => { const e = 0.002, F = top.plain; return norm([F(p[0] + e, p[1], p[2]) - F(p[0] - e, p[1], p[2]), F(p[0], p[1] + e, p[2]) - F(p[0], p[1] - e, p[2]), F(p[0], p[1], p[2] + e) - F(p[0], p[1], p[2] - e)]); }, lay = (p: V, off: number): V => { let x = p; for (let i = 0; i < 3; i++) x = mad(x, grad(x), off - top.plain(...x)); return x; };
  if (t.sleeve > 0.05) for (const i of [0, 1] as const) { const [o, n] = top.cut[i]!, sl: Field = (x, y, z) => arm(i, [x, y, z]); hem(S.tela, base, sl, mad(o, n, -0.007), n, 0.12, w, ex, 22, t.sleeve > 1.1 && t.sleeve < 1.9 ? 0.0085 : 0.0042); if (t.sleeve > 1.1 && t.sleeve < 1.9) hem(S.tela, base, sl, mad(o, n, -0.030), n, 0.12, w, ex, 22, 0.0085); }
  const N = top.neck, m = N.length, c0: V = mul(N.reduce((a, p) => add(a, p), [0, 0, 0] as V), 1 / m);
  if (cl.pat === 'cuadros' || c.over === 'delantal') {
    // shirt collar: stands up round the neck, folds over and lies down on the shoulders, open in front
    const g: Net & { uv: number[] } = { pos: [], nor: [], idx: [], n: 0, uv: [] }, at = Math.floor(m / 2), rows = 5, a0 = 2, M = m - 2 * a0; void at;
    for (let i = 0; i <= M; i++) { const p = N[(i + a0) % m]!, o = norm([p[0] - c0[0] * 0, 0.0, p[2] - c0[2]] as V), e = Math.min(1, Math.min(i, M - i) / 4), hgt = 0.020 * (0.45 + 0.55 * e) * s, wide = (0.040 + 0.016 * (1 - e)) * s, foot = mad(p, k.u, 0.001), topE = add(mad(p, k.u, hgt), mul(o, -0.003)), out = lay(add(mad(p, o, wide), mul(k.u, -0.004)), 0.0055), midp = add(mixV(topE, out, 0.25), mul(k.u, 0.004)); const col = [foot, topE, midp, mixV(midp, out, 0.6), out]; col.forEach((v, r) => { g.pos.push(...v); g.nor.push(0, 1, 0); g.uv.push(i * 0.014, r * 0.012); g.n++; }); }
    for (let i = 0; i < M; i++) for (let r = 0; r < rows - 1; r++) { const a = i * rows + r, d = a + rows; g.idx.push(a, d, a + 1, a + 1, d, d + 1); } smooth(g, k.u); let j = 0; S.tela.net(g, base, w, () => { const u = g.uv[j * 2]!, v = g.uv[j * 2 + 1]!; j++; return [A, cl.b, [u, v, PAT[cl.pat], j % rows === 1 ? 0.45 : 0.95]]; });
  } else S.tela.net(tube(N, () => [0.0042, 0.0085], k.u, 6, true), base, w, ex);
  const front = (h: number, x: number, off: number): V => { let p = mad(mad([x, P[1], P[2]], k.u, h * s), k.f, 0.34 * s); for (let i = 0; i < 44; i++) { const v = top.plain(...p); if (v < 0.0006) break; p = mad(p, k.f, -Math.max(0.0012, v * 0.8)); } return mad(p, k.f, off); }, h1 = t.neck - 0.01 - t.neckV;
  if (cl.pat === 'cuadros' || saco) for (let h = h1 - 0.02; h > t.hem + 0.04; h -= 0.082) { const p = front(h, saco ? sacoX(h, s) + 0.006 : 0, 0.002), n = k.f; S.brillo.net(tube([mad(p, n, -0.002), mad(p, n, 0.0012), mad(p, n, 0.0022)], (u) => (u < 0.9 ? [0.0056, 0.0056] : [0.0005, 0.0005]), [0, 1, 0], 9), base, w, () => [[0.45, 0.41, 0.34], [0, 0, 0], [0.35, 0.3, 0, 0.9]]); }
  if (saco) for (const sd of [1, -1]) { const path: V[] = []; for (let i = 0; i <= 14; i++) { const h = t.hem + 0.012 + (h1 + 0.045 - t.hem) * (i / 14); path.push(front(h, sd * sacoX(h, s), 0.0015)); } S.tela.net(tube(path, () => [0.0095, 0.0042], k.f, 6), base, w, ex); }
  hem(S.tela, base, top.plain, mad(mad(P, k.u, (t.hem + 0.012) * s), k.f, 0.01), k.u, 0.36, w, ex, 34, 0.0045);
}
/** Normals of a loose sheet from its triangles, turned toward `up`. */
function smooth(g: Net, up: V): void { const N = g.nor; N.fill(0); for (let t = 0; t < g.idx.length; t += 3) { const [a, b, c] = [g.idx[t]!, g.idx[t + 1]!, g.idx[t + 2]!], n = cross(sub(at3(g.pos, b), at3(g.pos, a)), sub(at3(g.pos, c), at3(g.pos, a))); for (const v of [a, b, c]) for (let i = 0; i < 3; i++) N[v * 3 + i] = N[v * 3 + i]! + n[i]!; } let s = 0; for (let i = 0; i < g.n; i++) s += dot(at3(N, i), up); for (let i = 0; i < g.n; i++) { const n = norm(at3(N, i)); for (let j = 0; j < 3; j++) N[i * 3 + j] = n[j]! * (s < 0 ? -1 : 1); } }
/** A bib apron: one sheet of striped cotton that rests on whatever is under it and hangs free below. */
function apron(L: Layout, S: Record<MatId, Soup>, base: number, F: Field, wt: (p: V) => Weights, wl: (p: V) => Weights, q: number): void {
  const { k, b } = L, s = b.scale, P = k.p[B.pelvis]!, y1 = mad(P, k.u, 0.375 * s)[1], y0 = k.K[0]![1] + 0.04, waist = mad(P, k.u, 0.115 * s)[1], ny = Math.round(34 / q), nx = Math.round(16 / q), g: Net = { pos: [], nor: [], idx: [], n: 0 }, uv: number[] = [];
  for (let j = 0; j <= ny; j++) { const y = y1 + (y0 - y1) * (j / ny), hw = (y > waist ? 0.082 + 0.085 * ss(y1 - 0.03, waist, y) : 0.167 + 0.03 * ss(waist, y0, y)) * s, row: number[] = []; for (let i = 0; i <= nx; i++) { const x = ((i / nx) * 2 - 1) * hw; let z = 0.40; for (let n = 0; n < 44; n++) { const v = F(x, y, z); if (v < 0.0006) break; z -= Math.max(0.0015, v * 0.75); } row.push(Math.max(z, -0.02)); }
    // cloth bridges hollows instead of sinking into them, and swings out in soft folds near the hem
    for (let r = 0; r < 3; r++) for (let i = 1; i < nx; i++) row[i] = Math.max(row[i]!, (row[i - 1]! + row[i + 1]!) / 2); const low = ss(waist, y0, y); row.forEach((z, i) => { const x = ((i / nx) * 2 - 1) * hw; g.pos.push(x, y, z + 0.006 + 0.012 * low * Math.sin(x * 46 + 1.2 + low * 0.8) * low + 0.010 * low); g.nor.push(0, 0, 1); uv.push(x, y); g.n++; }); }
  // nothing above pokes through: each row hangs from the one before it
  const w = nx + 1; for (let j = 1; j <= ny; j++) for (let i = 0; i < w; i++) { const a = ((j - 1) * w + i) * 3 + 2, o = (j * w + i) * 3 + 2; if (g.pos[o - 1]! < waist) g.pos[o] = Math.max(g.pos[o]!, g.pos[a]! - 0.012); }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * w + i; g.idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); } smooth(g, [0, 0, 1]); let n = 0; S.tela.net(g, base, (p) => { const t = ss(P[1] + 0.05, P[1] - 0.05, p[1]); return t <= 0 ? wt(p) : wl(p); }, (p) => { const u = uv[n * 2]!, v = uv[n * 2 + 1]!; n++; void p; return [[0.6, 0.56, 0.47], [0.1, 0.14, 0.2], [u, v, PAT.delantal, 0.95]]; });
  const strap = (p: V[]): void => S.tela.net(tube(p, () => [0.009, 0.0022], [0, 0, 1], 6), base, wt, () => [[0.6, 0.56, 0.47], [0, 0, 0], [0, 0, 0, 0.9]]); for (const sd of [1, -1]) { const p: V[] = []; for (let i = 0; i <= 6; i++) { const t = i / 6, x = sd * (0.078 - 0.006 * t) * s, y = y1 - 0.005 + 0.085 * s * t; let z = 0.4; for (let n2 = 0; n2 < 44; n2++) { const v = F(x, y, z); if (v < 0.0006) break; z -= Math.max(0.0015, v * 0.75); } p.push([x, y, Math.max(-0.06, z) + 0.004]); } strap(p); }
}
/** What each one wears or holds that is not cloth: glasses, beret, mate, tumbler, bread. */
function extras(L: Layout, S: Record<MatId, Soup>, base: number, q: number): void {
  const { c, k, hs } = L, H = k.head, fromH = (h: V): V => [H[0] + h[0] * hs, H[1] + h[1] * hs, H[2] + h[2] * hs];
  if (c.glasses) { const m = (t: Net): void => S.brillo.net(t, base, (): Weights => [B.head, 1], () => [[0.16, 0.10, 0.045], [0, 0, 0], [0.25, 0.4, 0, 0.9]], fromH); for (const sd of [1, -1]) { const ring: V[] = []; for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; ring.push([sd * (0.0325 + Math.cos(a) * 0.0215), -0.004 + Math.sin(a) * 0.0165, 0.0985 - 0.004 * Math.cos(a)]); } m(tube(ring, () => [0.0010, 0.0010], [0, 0, 1], 5, true)); m(tube([[sd * 0.0535, 0.002, 0.095], [sd * 0.070, 0.003, 0.055], [sd * 0.0735, 0.000, 0.004], [sd * 0.072, -0.012, -0.012]], () => [0.0011, 0.0011], [0, 1, 0], 5)); } m(tube([[-0.0115, 0.000, 0.0985], [0, 0.002, 0.1015], [0.0115, 0.000, 0.0985]], () => [0.0010, 0.0010], [0, 1, 0], 5)); }
  if (c.boina) { const F: Field = (x, y, z) => { const x1 = x + 0.010, y1 = y - 0.062 - z * 0.10 + x * 0.10, d = ell(x1, y1, z + 0.016, 0, 0.034, 0, 0.108, 0.034, 0.112), band = Math.max(ell(x, y1, z + 0.008, 0, 0.0, 0, 0.0835, 0.045, 0.1035), y1 - 0.02, -0.004 - y1), w = (fbm3(x * 16, y * 16, z * 16, 2, 12) - 0.5) * 0.010; return smin(d - w, band, 0.012); }, g = nets(F, axis(-0.13, 0.12, 0.0085 * q), axis(0.040, 0.150, 0.0065 * q), axis(-0.145, 0.115, 0.0085 * q), 0.012); S.tela.net(g, base, (): Weights => [B.head, 1], (p, n) => [c.boina!, mul(c.boina!, 0.7), [p[0], p[2], PAT.tejido, 0.6 + 0.4 * clamp(n[1] + 0.7)]], fromH); }
  if (c.holds !== 'nada') {
    const o = k.p[B.prop]!, turn = (r: [number, number][], ex: (y: number, i: number) => number[][], ox = 0): void => { const n = r.length - 1; let i = 0; S.brillo.net(tube(r.map(([, y]): V => [o[0] + ox, o[1] + y, o[2]]), (t) => { const w = r[Math.round(t * n)]![0]; return [w, w]; }, [0, 0, 1], 18), base, (): Weights => [B.prop, 1], (p) => ex(p[1] - o[1], Math.floor(i++ / 19))); };
    if (c.holds === 'mate') { turn([[0.012, -0.044], [0.026, -0.041], [0.036, -0.026], [0.0385, -0.008], [0.036, 0.010], [0.0315, 0.024], [0.0300, 0.030]], (y) => [mixV([0.10, 0.040, 0.016], [0.19, 0.085, 0.034], ss(-0.03, 0.02, y)), [0, 0, 0], [0.34, 0.5, 0, 0.9]]); turn([[0.0300, 0.028], [0.0325, 0.030], [0.0325, 0.036], [0.0290, 0.037], [0.0285, 0.031], [0.0005, 0.033]], (y, i) => (i > 3 ? [[0.13, 0.15, 0.03], [0, 0, 0], [0.9, 0, 0, 0.9]] : [[0.62, 0.62, 0.60], [0, 0, 0], [0.22, 0.6, 0, 1]])); S.brillo.net(tube([[o[0], o[1] + 0.02, o[2]], [o[0] + 0.008, o[1] + 0.05, o[2] - 0.010], [o[0] + 0.020, o[1] + 0.088, o[2] - 0.026], [o[0] + 0.026, o[1] + 0.104, o[2] - 0.036]], () => [0.0026, 0.0026], [1, 0, 0], 7), base, (): Weights => [B.prop, 1], () => [[0.62, 0.61, 0.58], [0, 0, 0], [0.2, 0.7, 0, 1]]); }
    else if (c.holds === 'pan') { const F: Field = (x, y, z) => ell(x, y, z, 0, 0, 0, 0.030, 0.026, 0.052) + (fbm3(x * 60, y * 60, z * 60, 2, 8) - 0.5) * 0.008, g = nets(F, axis(-0.045, 0.045, 0.007 * q), axis(-0.04, 0.04, 0.007 * q), axis(-0.065, 0.065, 0.008 * q), 0.01); S.brillo.net(g, base, (): Weights => [B.prop, 1], (p) => [p[2] > 0.036 ? [0.62, 0.50, 0.32] : mixV([0.30, 0.13, 0.04], [0.52, 0.29, 0.10], fbm3(p[0] * 40, p[1] * 40, p[2] * 40, 2, 2)), [0, 0, 0], [0.85, 0, 0, 0.9]], (p) => add(o, p)); }
    else { const wine = c.holds === 'vino', h1 = wine ? 0.004 : 0.040; turn([[0.0005, -0.050], [0.0300, -0.050], [0.0310, -0.044], [0.0335, h1 - 0.012], [0.0338, h1], [0.0340, h1 + 0.001], [0.0365, 0.049], [0.0375, 0.0505], [0.0350, 0.0500], [0.0335, h1 + 0.002], [0.0005, h1 + 0.001]], (y, i) => { const liq = i <= 4 && i > 1, foam = !wine && (i >= 9 || (i >= 3 && i <= 4)); return [i < 2 ? [0.30, 0.32, 0.32] : foam ? [0.42, 0.30, 0.17] : i >= 9 ? [0.12, 0.008, 0.012] : liq ? (wine ? [0.075, 0.005, 0.010] : [0.030, 0.012, 0.006]) : [0.30, 0.33, 0.33], [0, 0, 0], [foam ? 0.6 : 0.06, foam ? 0 : 1, 0, 0.95]]; }); }
  }
}
