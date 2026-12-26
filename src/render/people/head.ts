import { axis, clamp, cone, cross, ell, fbm3, lerp, nets, norm, occlusion, smax, smin, ss, sub, type Field, type Net, type V } from './sdf';

/**
 * Heads. Local frame, metres at adult size: origin between the eyes and level with them, +z out of the face, +y up, skull centred on z = 0.
 * The mouth is modelled slightly open, because a slit cannot be opened later; the jaw bone closes it. `closing` tells how far each point travels.
 */
export interface Face {
  wide: number; long: number;          // whole face, 1 = average man
  jaw: number; chin: number;           // width at the jaw corners, chin projection (m, added)
  fat: number;                         // 0 lean .. 1 full cheeks and double chin
  age: number;                         // 0 child, 0.3 young adult, 0.6 mature, 1 very old
  fem: number; kid: number;
  noseL: number; noseW: number; hump: number; tipUp: number;
  lips: number; mouthW: number; brow: number;           // lip fullness, half width, ridge strength
  open: number; tilt: number;                             // eyelid opening, outer-corner lift
  browArch: number; browThick: number; browY: number;
  smile: number; neck: number; ears: number; asym: number;
}
export const FACE: Face = { wide: 1, long: 1, jaw: 0, chin: 0, fat: 0.3, age: 0.4, fem: 0, kid: 0, noseL: 1, noseW: 1, hump: 0, tipUp: 0, lips: 1, mouthW: 0.0245, brow: 1, open: 1, tilt: 0.04, browArch: 0.4, browThick: 1, browY: 0, smile: 0.35, neck: 0.056, ears: 1, asym: 1 };
export const EYE: V = [0.0318, 0, 0.0700], EYE_R = 0.0122, LID_R = 0.0135, GAP = 0.0075, SEAM_Y = -0.0660;

/** Height of the line between the lips. */
export const seam = (f: Face, ax: number): number => SEAM_Y * f.long + (0.0012 + 0.0042 * f.smile) * Math.min(1.6, (ax / f.mouthW) ** 2) - 0.0006 * Math.exp(-((ax / 0.004) ** 2));
const slit = (f: Face, ax: number): number => Math.sqrt(Math.max(0, 1 - (ax / f.mouthW) ** 2));
/** Share of the jaw's travel taken by a point, measured in the closed face. */
export function jawShare(f: Face, x: number, y: number, z: number): number {
  const ax = Math.abs(x), d = y - seam(f, Math.min(ax, f.mouthW)), out = ss(f.mouthW - 0.002, f.mouthW + 0.022, ax), low = ss(-0.001, -lerp(0.020, 0.040, out), d);
  if (d > 0) return 0; const lip = slit(f, ax) * (1 - out), front = ss(-0.004, 0.052, z) * ss(-0.150, -0.112, y);
  return lerp(lip, 1, low) * front;
}

/** The face with the lips together. */
export function closedFace(f: Face): Field {
  const W = f.wide, neckR = f.neck, kid = f.kid, old = ss(0.55, 1, f.age), mid = ss(0.35, 0.7, f.age), sag = 0.004 * old + 0.002 * mid, fatK = f.fat;
  const jx = 0.0485 + f.jaw, jy = -0.072 + 0.006 * f.fem, chz = 0.0800 + f.chin, chy = -0.1010 - 0.002 * (1 - f.fem), nT = f.noseL, tipY = -0.0350 * lerp(1, nT, 0.6) + f.tipUp * 0.004 - old * 0.003, tipZ = 0.0880 + 0.0245 * nT - 0.010 * kid, nw = f.noseW;
  const seamAt = (ax: number) => seam({ ...f, long: 1 }, ax), mz = 0.0660 - 0.002 * old, lipK = f.lips, mw = f.mouthW, seams = [seamAt(0), seamAt(mw * 0.45), seamAt(mw * 0.92)] as V;
  const by = 0.0170 + f.browY * 0.3; const fold = 0.0006 + 0.0030 * mid + 0.0020 * old + 0.0010 * f.smile * f.age; const zf = (q: number) => mz + 0.0300 * Math.sqrt(Math.max(0.05, 1 - (q / 0.0330) ** 2)), z0f = zf(0), z1f = zf(mw * 0.45), z2f = zf(mw * 0.92), thin = lerp(1, 0.72, old) * lipK;
  const K0: V = [jx, jy, 0.010], K1: V = [0.014 + f.jaw * 0.4, chy + 0.006, chz - 0.012], K2: V = [0, -0.060, -0.020], K3: V = [0, -0.200, -0.036], K4: V = [0.0560, -0.055, -0.012], K5: V = [0.0130, -0.205, 0.016], K6: V = [0.0100, by, 0.0815], K7: V = [0.0440, by + 0.003, 0.0655], K8: V = [0, 0.0070, 0.0790], K9: V = [0, tipY + 0.008, tipZ - 0.0095], K10: V = [0, tipY - 0.0066, tipZ - 0.0110], K11: V = [0, -0.0470, 0.0905], K12: V = [0.0185 * nw, tipY + 0.002, tipZ - 0.0200], K13: V = [0.0165 * nw, tipY - 0.0085, tipZ - 0.0215], K14: V = [0.0024, seams[0] + 0.0040 * thin, z0f - 0.0014], K15: V = [mw * 0.45, seams[1] + 0.0036 * thin, z1f - 0.0014], K16: V = [mw * 0.94, seams[2] + 0.0008, z2f - 0.0022], K17: V = [0, seams[0] - 0.0050 * thin, z0f - 0.0026], K18: V = [mw * 0.42, seams[1] - 0.0046 * thin, z1f - 0.0026], K19: V = [mw * 0.94, seams[2] - 0.0012, z2f - 0.0026], K20: V = [0, -0.0500, 0.1000], K21: V = [0, seams[0] + 0.0100, 0.1005], K22: V = [0, -0.0840, 0.1010], K23: V = [0.0150, -0.0825, 0.0960], K24: V = [0.0195, -0.0400, 0.0965], K25: V = [0.0345, -0.0660, 0.0870], K26: V = [0.0290, -0.0750, 0.0880], K27: V = [0.0275, -0.0930, 0.0860], K28: V = [0.0165, -0.0115, 0.0850], K29: V = [0.0330, -0.0205, 0.0860];
  return (x0, y0, z0) => {
    // a hint of asymmetry, then the overall proportions
    const x1 = x0 / W - f.asym * (0.0010 * Math.sin(y0 * 31 + 0.7)) * ss(0.02, 0.07, z0), y1 = (y0 < 0 ? y0 / f.long : y0) + f.asym * x0 * 0.010 * ss(0.02, 0.07, z0), z = z0, ax = Math.abs(x1), x = ax, y = y1;
    let d = ell(x, y, z, 0, 0.034 + 0.006 * kid, -0.012, 0.0755, 0.083, 0.0955);
    d = smin(d, ell(x, y, z, 0, 0.042, 0.030, 0.0610, 0.052, 0.0575 + 0.003 * kid), 0.030);
    d = smin(d, ell(x, y, z, 0, -0.030, 0.036, 0.0560, 0.062, 0.0520), 0.026);
    d = smin(d, cone(x, y, z, K0, K1, 0.0145, 0.0140), 0.030);
    d = smin(d, ell(x, y, z, 0, -0.080, 0.040, 0.0400, 0.028, 0.0420), 0.020);
    d = smin(d, ell(x, y, z, 0, chy, chz, 0.0165 + 0.004 * (1 - f.fem), 0.0135, 0.0155), 0.018);
    // cheekbones and the soft cheek below them, which sinks with age
    d = smin(d, ell(x, y, z, 0.0480, -0.0200, 0.0520, 0.0170, 0.0130, 0.0190), 0.022);
    d = smin(d, ell(x, y, z, 0.0370 + 0.004 * fatK, -0.0440 - sag * 2, 0.0560 + 0.004 * fatK + 0.004 * kid, 0.0200, 0.0220, 0.0190 + 0.005 * fatK), 0.028);
    d = smax(d, -ell(x, y, z, 0.0760, 0.022, 0.052, 0.012, 0.026, 0.026), 0.022);                                          // temples
    if (fatK < 0.4) d = smax(d, -ell(x, y, z, 0.0640, -0.0520, 0.060, 0.013, 0.022, 0.022), 0.026 * (1 - fatK));        // hollow cheek
    if (fatK > 0.45) { d = smin(d, ell(x, y, z, 0, -0.108, 0.036, 0.046, 0.017 + 0.014 * (fatK - 0.45), 0.040), 0.022); d = smin(d, ell(x, y, z, 0.050, -0.070, 0.034, 0.016, 0.022, 0.026), 0.024); }
    if (old > 0) d = smin(d, ell(x, y, z, 0.0330, -0.0870, 0.0660, 0.0110, 0.0110, 0.0110), 0.014 * old + 0.002);       // jowls
    // neck with its two cords
    const nk = cone(x, y, z, K2, K3, neckR, neckR + 0.002), cord = cone(x, y, z, K4, K5, 0.0100, 0.0070);
    d = smin(d, smin(nk, cord, 0.016), 0.020 + 0.012 * fatK); if (f.fem < 0.5 && kid < 0.5) d = smin(d, ell(x, y, z, 0, -0.147, 0.026, 0.0075, 0.012, 0.0085), 0.014);
    if (z < -0.035) return d * Math.min(1, W);
    // brow ridge, then the sockets
    d = smin(d, cone(x, y, z, K6, K7, 0.0062 + 0.0016 * f.brow, 0.0058 + 0.0012 * f.brow), 0.014);
    d = smax(d, -ell(x, y, z, 0.0335, -0.0008, 0.0960, 0.0180, 0.0108 + 0.0008 * f.fem, 0.0190), 0.0095); d = smax(d, -ell(x, y, z, 0.0165, 0.0030, 0.0905, 0.0060, 0.0085, 0.0100), 0.010);
    // lid tissue: rim of the socket hugging the eye, hood of old age above, bag below
    const ex = x - EYE[0], ey = y, ez = z - EYE[2], er = Math.hypot(ex, ey, ez); const hood = ell(x, y, z, 0.0350, 0.0098 - 0.0022 * old, 0.0735 + 0.0015 * old, 0.0150, 0.0052, 0.0085); d = smin(d, hood, 0.006); const bag = ell(x, y, z, 0.0320, -0.0118, 0.0720 + 0.0010 * mid, 0.0140, 0.0048, 0.0085 + 0.0005 * mid); d = smin(d, bag, 0.0065);
    d = smax(d, -(er - LID_R - 0.0002), 0.0022);
    // nose
    d = smin(d, cone(x, y, z, K8, K9, 0.0072, 0.0082 * nw), 0.0150); if (f.hump) d = smin(d, ell(x, y, z, 0, -0.0100, 0.0900, 0.0055, 0.0110, 0.0060 + 0.0045 * f.hump), 0.008);
    let ns = ell(x, y, z, 0, tipY, tipZ - 0.0100, 0.0092 * nw, 0.0088, 0.0100); ns = smin(ns, ell(x, y, z, 0.0118 * nw, tipY - 0.0040, tipZ - 0.0215, 0.0064 * nw, 0.0068, 0.0098), 0.0062); ns = smin(ns, cone(x, y, z, K10, K11, 0.0038, 0.0050), 0.006);
    d = smin(d, ns, 0.0068); d = smax(d, -ell(x, y, z, 0.0062 * nw, tipY - 0.0118, tipZ - 0.0165, 0.0029 * nw, 0.0040, 0.0044), 0.0030);
    d = smax(d, -cone(x, y, z, K12, K13, 0.0016, 0.0014), 0.005);
    // muzzle, lips
    d = smin(d, ell(x, y, z, 0, -0.0640, mz, 0.0330, 0.0250, 0.0300), 0.013);
    
    const up = smin(cone(x, y, z, K14, K15, 0.0044 * thin, 0.0040 * thin), cone(x, y, z, K15, K16, 0.0040 * thin, 0.0020), 0.003);
    const lo = smin(cone(x, y, z, K17, K18, 0.0058 * thin, 0.0052 * thin), cone(x, y, z, K18, K19, 0.0052 * thin, 0.0020), 0.003);
    d = smin(d, up, 0.0042); d = smin(d, lo, 0.0042); d = smax(d, -cone(x, y, z, K20, K21, 0.0026, 0.0030), 0.005);          // philtrum
    d = smax(d, -cone(x, y, z, K22, K23, 0.0048, 0.0040), 0.011);                                                                // under the lower lip
    d = smax(d, -ell(x, y, z, mw + 0.0030, seams[2] + 0.0004, z2f + 0.0020, 0.0030, 0.0042, 0.0050), 0.0050 + 0.002 * f.smile);                                               // corners
    // folds that come with the years and with smiling
    d = smax(d, -cone(x, y, z, K24, K25, fold * 0.7, fold), 0.0050 + 0.004 * (1 - mid)); if (old > 0.2) d = smax(d, -cone(x, y, z, K26, K27, 0.0012, 0.0022 * old), 0.006);
    if (mid > 0) d = smax(d, -cone(x, y, z, K28, K29, 0.0010, 0.0024 * mid), 0.006);                                                 // tear trough
    return d * Math.min(1, W);
  };
}
/** The modelled face: lips parted by GAP, lower face carried down with them. */
export function openFace(f: Face): Field {
  const c = closedFace(f); return (x, y, z) => {
    const ax = Math.abs(x), g = GAP * slit(f, ax) * ss(0.045, 0.066, z), s = seam(f, Math.min(ax, f.mouthW)); if (y > s) { const d = c(x, y, z); return ax < f.mouthW && z > 0.05 ? smax(d, -mouth(f, x, y, z), 0.0034) : d; }
    // two fixed-point steps invert "closed point + travel = open point"
    let q = y + GAP * jawShare(f, x, y, z); q = y + GAP * jawShare(f, x, Math.min(q, s - 1e-5), z); q = Math.min(q, s); void g; const d = c(x, q, z);
    return z > 0.05 && ax < f.mouthW + 0.004 ? smax(d, -mouth(f, x, y, z), 0.0034) : d;
  };
}
/** Inside of the mouth: a lens between the lips, deeper than it looks. */
function mouth(f: Face, x: number, y: number, z: number): number { const ax = Math.abs(x), s = seam(f, Math.min(ax, f.mouthW)), g = GAP * slit(f, ax); const zl = 0.0660 + 0.0300 * Math.sqrt(Math.max(0.05, 1 - (ax / 0.0330) ** 2)); return Math.max(Math.abs(y - (s - g / 2)) - g / 2 - ss(zl - 0.004, zl - 0.014, z) * 0.004 * slit(f, ax), ax - f.mouthW, 0.0700 - z); }

/** Skin of the head, from `cut` upward, fine round eyes, nose and mouth. */
export function headMesh(F: Field, q: number, cut: number): Net {
  const h = 0.0037 * q; return nets(F, axis(-0.098, 0.098, 0.0098 * q, [[-0.046, 0.046, h]]), axis(cut, 0.130, 0.0098 * q, [[-0.086, 0.024, h * 0.95]]), axis(-0.118, 0.130, 0.0110 * q, [[0.072, 0.124, h * 1.4]]), 0.006, 0.0006);
}
/** Where the lips are, 0..1, in closed-face coordinates of an open point. */
export function lipMask(f: Face, x: number, y: number, z: number): number {
  if (z < 0.07) return 0; const ax = Math.abs(x), k = ax / f.mouthW; if (k > 1.04) return 0; const s = seam(f, Math.min(ax, f.mouthW)), th = f.lips * lerp(1, 0.75, ss(0.55, 1, f.age)), t = Math.max(0, 1 - k * k), g = GAP * slit(f, ax), up = (0.0078 * Math.pow(t, 0.62) - 0.0014 * Math.exp(-((ax / 0.0035) ** 2))) * th + 0.0004, lo = 0.0098 * Math.pow(t, 0.55) * th + 0.0004;
  return y > s ? ss(up + 0.0009, up - 0.0009, y - s) : y > s - g ? 1 : ss(lo + 0.0011, lo - 0.0011, s - g - y);
}
/** Eyebrow density, 0..1. */
export function browMask(f: Face, x: number, y: number, z: number): number {
  if (z < 0.05) return 0; const ax = Math.abs(x), t = (ax - 0.0095) / 0.0385; if (t < -0.08 || t > 1.05) return 0; const c = 0.0165 + f.browY + f.browArch * 0.0075 * Math.sin(Math.min(1, Math.max(0, t) * 1.05) * 2.35) - 0.0030 * ss(0.65, 1.0, t), w = 0.0040 * f.browThick * lerp(1, 0.42, ss(0.45, 1, t)) * ss(-0.08, 0.10, t);
  return ss(1.35, 0.55, Math.abs(y - c) / Math.max(w, 0.0004)) * ss(1.05, 0.90, t);
}

/** One eyelid: a spherical patch with an almond edge. dir +1 upper, -1 lower. Returns rim flag in uv.x (1 at the wet edge). */
export function lid(f: Face, dir: 1 | -1, side: 1 | -1, q: number): Net & { rim: number[] } {
  const nA = Math.max(12, Math.round(24 / q)), rows = [0, 0.06, 0.16, 0.34, 0.6, 1.0, 1.3], g: Net & { rim: number[] } = { pos: [], nor: [], idx: [], n: 0, rim: [] };
  for (let r = -1; r < rows.length; r++) for (let i = 0; i <= nA; i++) {
    const a = -2.05 + 4.0 * (i / nA), e0 = lidEdge(f, dir, a), t = r < 0 ? 0 : rows[r]!, el = lerp(e0, dir * 1.35, t), R = r < 0 ? EYE_R - 0.0002 : LID_R + 0.0006 * Math.exp(-((t - 0.05) ** 2) / 0.004), n: V = [Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el)];
    g.pos.push(side * (EYE[0] * f.wide + n[0] * R), n[1] * R, EYE[2] + n[2] * R); const m = r < 0 ? norm([n[0] * 0.5, -dir * 0.9, n[2] * 0.5]) : r === 0 ? norm([n[0], n[1] - dir * 0.45, n[2]]) : n; g.nor.push(side * m[0], m[1], m[2]); g.rim.push(r < 0 ? 1 : r === 0 ? 0.65 : r === 1 ? 0.22 : 0); g.n++;
  }
  const w = nA + 1; for (let r = 0; r < rows.length; r++) for (let i = 0; i < nA; i++) { const a = r * w + i, b = a + 1, c = a + w, d = c + 1; if (dir * side > 0) g.idx.push(a, b, c, b, d, c); else g.idx.push(a, c, b, b, c, d); }
  return g;
}
/** Elevation of the lid edge at azimuth a (0 = straight ahead, + = outward). */
export function lidEdge(f: Face, dir: 1 | -1, a: number): number {
  const i = -1.12, o = 1.06, t = clamp((a - i) / (o - i)), old = ss(0.55, 1, f.age), arch = Math.pow(Math.sin(Math.PI * Math.pow(t, dir > 0 ? 0.88 : 1.18)), dir > 0 ? 0.72 : 0.80);
  return f.tilt * Math.sin(a) * 1.6 + dir * arch * (dir > 0 ? 0.385 * f.open - 0.05 * old : 0.40 - 0.10 * f.smile) - 0.05;
}
/** Dark fringe on the lid edge. */
export function lashes(f: Face, side: 1 | -1, L: number): Net {
  const n = 16, g: Net = { pos: [], nor: [], idx: [], n: 0 }; for (let i = 0; i <= n; i++) { const a = lerp(-0.90, 1.02, i / n), e = lidEdge(f, 1, a) + 0.01, l = L * Math.sin(Math.min(1, 0.25 + (i / n) * 0.95) * 2.4) ; for (const k of [0, 1, 2]) { const R = LID_R + 0.0002 + l * (k / 2), el = e + 0.09 * k * k * 0.35 - 0.03 * k, n0: V = [Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el)]; g.pos.push(side * (EYE[0] * f.wide + n0[0] * R), n0[1] * R, EYE[2] + n0[2] * R); g.nor.push(side * n0[0], n0[1] * 0.4 + 0.5, n0[2]); g.n++; } }
  for (let i = 0; i < n; i++) for (const k of [0, 1]) { const a = i * 3 + k, b = a + 1, c = a + 3, d = c + 1; g.idx.push(a, c, b, b, c, d); } return g;
}
/** Ball with a corneal bulge; `loc` holds the eye's own direction for painting the iris. */
export function eyeball(f: Face, side: 1 | -1, q: number): Net & { loc: number[] } {
  const g: Net & { loc: number[] } = { pos: [], nor: [], idx: [], n: 0, loc: [] }, R = [0, 0.10, 0.20, 0.32, 0.44, 0.52, 0.62, 0.85, 1.15, 1.6], nS = Math.max(12, Math.round(24 / q));
  for (const t of R) for (let i = 0; i <= nS; i++) { const p = (i / nS) * Math.PI * 2, n: V = [Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p), Math.cos(t)], r = EYE_R + 0.0009 * ss(0.56, 0.12, t); g.pos.push(side * EYE[0] * f.wide + n[0] * r, n[1] * r, EYE[2] + n[2] * r); const m = norm([n[0] * (1 + 0.5 * ss(0.6, 0.3, t)), n[1] * (1 + 0.5 * ss(0.6, 0.3, t)), n[2]]); g.nor.push(...m); g.loc.push(...n); g.n++; }
  const w = nS + 1; for (let r = 0; r < R.length - 1; r++) for (let i = 0; i < nS; i++) { const a = r * w + i, b = a + 1, c = a + w, d = c + 1; g.idx.push(a, c, b, b, c, d); } return g;
}
/** Upper teeth: a shallow arch behind the lip. loc.x runs along the arch. */
export function teeth(f: Face, drop: number): Net & { loc: number[] } {
  const g: Net & { loc: number[] } = { pos: [], nor: [], idx: [], n: 0, loc: [] }, n = 24, y0 = seam(f, 0) + 0.0065; for (let i = 0; i <= n; i++) { const u = (i / n) * 2 - 1, a = u * 1.05, x = Math.sin(a) * 0.0195, z = 0.0655 + Math.cos(a) * 0.0205; for (const k of [0, 0.5, 1]) { g.pos.push(x, y0 - drop * k * (1 - 0.18 * u * u), z + 0.0012 * k); const m = norm([Math.sin(a), -0.1, Math.cos(a)]); g.nor.push(...m); g.loc.push(u * 5, k, 0); g.n++; } }
  for (let i = 0; i < n; i++) for (const k of [0, 1]) { const a = i * 3 + k, b = a + 1, c = a + 3, d = c + 1; g.idx.push(a, b, c, b, d, c); } return g;
}

/** One ear, right side, in its own plane: x forward, y up, z away from the skull. */
let earCache: { q: number; g: Net; ao: number[] } | null = null;
export function ear(q: number): { q: number; g: Net; ao: number[] } {
  if (earCache?.q === q) return earCache;
  const poly = (P: [number, number, number][], x: number, y: number, z: number, r0: number, r1: number) => { let d = 1; for (let i = 0; i < P.length - 1; i++) { const a = P[i]!, b = P[i + 1]!, n = P.length - 1; d = Math.min(d, cone(x, y, z, a, b, lerp(r0, r1, i / n), lerp(r0, r1, (i + 1) / n))); } return d; };
  const helix: V[] = [[0.0030, -0.0030, 0.0010], [0.0085, 0.0040, 0.0030], [0.0118, 0.0135, 0.0045], [0.0100, 0.0235, 0.0060], [0.0030, 0.0300, 0.0080], [-0.0070, 0.0300, 0.0095], [-0.0145, 0.0235, 0.0105], [-0.0180, 0.0130, 0.0110], [-0.0175, 0.0010, 0.0105], [-0.0140, -0.0110, 0.0090], [-0.0090, -0.0200, 0.0070]], anti: V[] = [[0.0010, 0.0215, 0.0045], [-0.0065, 0.0150, 0.0080], [-0.0098, 0.0050, 0.0090], [-0.0090, -0.0060, 0.0085], [-0.0035, -0.0140, 0.0070]];
  const F: Field = (x, y, z) => {
    const tilt = z - 0.0045 - (-x) * 0.28; let d = Math.max(ell(x, y, tilt, -0.0025, 0.0060, 0, 0.0155, 0.0250, 0.0036), -1);
    d = smin(d, ell(x, y, z, -0.0015, -0.0235, 0.0045, 0.0088, 0.0100, 0.0042), 0.008); d = smin(d, poly(helix, x, y, z, 0.0026, 0.0024), 0.0030); d = smin(d, poly(anti, x, y, z, 0.0022, 0.0026), 0.0040);
    d = smax(d, -ell(x, y, z, -0.0010, -0.0020, 0.0128, 0.0072, 0.0098, 0.0080), 0.0030); d = smin(d, ell(x, y, z, 0.0095, -0.0060, 0.0040, 0.0036, 0.0052, 0.0042), 0.0035);
    return smin(d, ell(x, y, z, 0.0010, -0.0010, -0.0060, 0.0110, 0.0190, 0.0080), 0.004);
  };
  const h = 0.0024 * q, g = nets(F, axis(-0.026, 0.020, h), axis(-0.038, 0.038, h * 1.1), axis(-0.010, 0.020, h), 0.004, 0.0004), ao: number[] = []; for (let i = 0; i < g.n; i++) ao.push(occlusion(F, [g.pos[i * 3]!, g.pos[i * 3 + 1]!, g.pos[i * 3 + 2]!], [g.nor[i * 3]!, g.nor[i * 3 + 1]!, g.nor[i * 3 + 2]!], 0.010));
  return (earCache = { q, g, ao });
}
/** Ear plane -> head: x forward, slightly turned out and leaning back. */
export function earPlace(f: Face, side: 1 | -1): { p: (v: V) => V; n: (v: V) => V } {
  const out = 0.12, l = 0.14, k = f.ears, fw = norm([-side * Math.sin(out), Math.sin(l), Math.cos(out)]), oW0: V = [side * Math.cos(out), 0, Math.sin(out)], c = fw[0] * oW0[0] + fw[1] * oW0[1] + fw[2] * oW0[2], oW = norm(sub(oW0, [fw[0] * c, fw[1] * c, fw[2] * c])), upv = cross(fw, oW), up: V = upv[1] < 0 ? [-upv[0], -upv[1], -upv[2]] : upv, o: V = [side * 0.0690 * f.wide, -0.0170 * f.long, -0.0030];
  const t = (v: V, s: number): V => [fw[0] * v[0] * s + up[0] * v[1] * s + oW[0] * v[2] * s, fw[1] * v[0] * s + up[1] * v[1] * s + oW[1] * v[2] * s, fw[2] * v[0] * s + up[2] * v[1] * s + oW[2] * v[2] * s];
  return { p: (v) => { const q = t(v, k); return [o[0] + q[0], o[1] + q[1], o[2] + q[2]]; }, n: (v) => norm(t(v, 1)) };
}
export const wob = (x: number, y: number, z: number, k: number, s: number): number => fbm3(x * k + 7, y * k + 3, z * k + 11, 3, s) - 0.5;
