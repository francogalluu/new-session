import { clamp, fbm3, smooth, vnoise3, lerp } from './rng';

/**
 * Procedural vacío (flank). ONE definition used by both the thermal solver and the renderer, so the piece you see is
 * the piece you cook. Meat-local coordinates: u,v in 0..1 over the bounding rectangle (u = long axis = local x,
 * v = local z), w in 0..1 through the thickness. w=1 is the fat-cap face, w=0 the lean face.
 */
import type { CutSpec } from './cuts';
export type { CutSpec };
/** The reference vacío: tests and debug presets are calibrated on it. */
export const VACIO: CutSpec = { kind: 'vacio', bones: 0, freshness: 1, fatHue: 0.35, res: { vx: 60, vy: 34, vz: 14, sw: 176, sh: 100 }, seed: 7, length: 0.44, width: 0.25, thickness: 0.043, fatCap: 0.0065, marbling: 0.35, massKg: 2.6 };

/** Signed "insideness": >0 inside the outline, 0 at the rim, in units of roughly half the width. */
export function outline(c: CutSpec, u: number, v: number): number {
  const x = (u - 0.5) * 2, y = (v - 0.5) * 2;
  const a = Math.atan2(y, x);
  // flank: long rounded trapezoid, one end tapered, wobbly edge
  const taper = lerp(0.93, 0.74, smooth(-0.6, 1, x)) + 0.05 * Math.sin(x * 2.2 + c.seed);
  const yy = (y - 0.07 * Math.sin(x * 1.9 + 0.6)) / taper;
  const xx = x / 0.955;
  const n = 3.1;
  const r = Math.pow(Math.pow(Math.abs(xx), n) + Math.pow(Math.abs(yy), n), 1 / n);
  const wob = (fbm3(Math.cos(a) * 1.8 + 4, Math.sin(a) * 1.8 + 4, 0.5, 4, c.seed) - 0.5) * 0.25;
  return 1 - r + wob - 0.045;
}
/** Thickness in metres at (u,v); 0 outside the outline. */
export function thicknessAt(c: CutSpec, u: number, v: number): number {
  const o = outline(c, u, v);
  if (o <= 0) return 0;
  const edge = Math.pow(clamp(o / 0.13), 0.46);                      // rounded, fairly steep rim
  const body = lerp(1.06, 0.72, smooth(0.45, 1, u)) * (0.72 + 0.56 * fbm3(u * 3.6, v * 2.6, 2.2, 3, c.seed + 5));
  const strands = 1 + 0.035 * (vnoise3(u * 5, v * 34 + 2 * vnoise3(u * 3, v * 3, 1, c.seed), 0, c.seed + 9) - 0.5);
  return c.thickness * edge * body * strands;
}
/** Depth in metres of the fat cap below the w=1 face at (u,v). Patchy: butchers never trim it evenly. */
export function fatCapAt(c: CutSpec, u: number, v: number): number {
  const n = fbm3(u * 4.2 + 1.3, v * 2.6, 7.7, 5, c.seed + 21);
  const cover = smooth(0.36, 0.56, n + 0.16 * smooth(0.6, 0.0, u) + 0.05);
  return c.fatCap * cover * (0.45 + 0.9 * fbm3(u * 9, v * 6, 3.1, 3, c.seed + 33));
}
/** Fat fraction 0..1 inside the volume (cap + intermuscular seams + marbling). */
export function fatAt(c: CutSpec, u: number, v: number, w: number): number {
  const t = thicknessAt(c, u, v);
  if (t <= 0) return 0;
  const cap = fatCapAt(c, u, v);
  const depth = (1 - w) * t;
  let f = cap > 1e-5 ? 1 - smooth(cap * 0.75, cap * 1.15 + 0.0004, depth) : 0;
  // one seam splitting the two flank muscles
  const seamW = 0.42 + 0.16 * fbm3(u * 3, v * 3, 0, 3, c.seed + 41);
  const seam = (1 - smooth(0.012, 0.05, Math.abs(w - seamW))) * smooth(0.42, 0.6, fbm3(u * 4, v * 4, 1.5, 3, c.seed + 47));
  // marbling: thin streaks along the grain
  const m = vnoise3(u * 7, v * 40, w * 9, c.seed + 51) * 0.6 + vnoise3(u * 15, v * 90, w * 20, c.seed + 57) * 0.4;
  const marb = smooth(0.80 - 0.18 * c.marbling, 0.92 - 0.1 * c.marbling, m) * 0.8;
  f = Math.max(f, seam * 0.85, marb);
  return clamp(f);
}
