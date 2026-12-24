import { clamp, fbm3, lerp, Rng, smooth, vnoise3 } from './rng';
import * as V from './vacio';

/**
 * Every cut the game knows, as pure geometry and composition. The solver and the renderer both sample these functions,
 * so the piece you buy is the piece you see and the piece you cook. Coordinates as in vacio.ts: u,v over the bounding
 * rectangle, w through the thickness (w=1 top face / fat side, w=0 bottom / bone side).
 */
export type CutKind = 'vacio' | 'tira' | 'matambre' | 'chorizo' | 'morcilla' | 'molleja' | 'provoleta';
export const CUT_KINDS: readonly CutKind[] = ['tira', 'vacio', 'matambre', 'chorizo', 'morcilla', 'molleja', 'provoleta'];
/** Solver and skin-map resolution. Voxels ~7 mm in plan, skin cells ~2.5 mm; small pieces stay cheap. */
export interface CutRes { vx: number; vy: number; vz: number; sw: number; sh: number; }
export interface CutSpec {
  kind: CutKind; seed: number; length: number; width: number; thickness: number;
  fatCap: number;                 // metres of fat on the w=1 face
  marbling: number;               // 0..1
  massKg: number;
  bones: number;                  // ribs crossing the piece (tira), 0 for the rest
  freshness: number;              // 0..1, 1 = today's
  fatHue: number;                 // 0 white (young animal) .. 1 yellow (old, grass-fed)
  res: CutRes;
}
/** A bought, physical piece. `id` is unique in a run. */
export interface Piece { id: number; spec: CutSpec; }

/** What was bought to make fire. Bad wood is wet: it smokes, takes long and gives few embers. */
export interface FuelLoad { logs: number; wood: 'quebracho' | 'comun' | 'humeda'; paper: number; kindling: number; charcoalKg: number; }
export const RES: Record<CutKind, CutRes> = {
  vacio: { vx: 60, vy: 34, vz: 14, sw: 176, sh: 100 }, tira: { vx: 48, vy: 18, vz: 12, sw: 144, sh: 52 }, matambre: { vx: 56, vy: 36, vz: 8, sw: 168, sh: 108 },
  chorizo: { vx: 24, vy: 8, vz: 12, sw: 72, sh: 24 }, morcilla: { vx: 24, vy: 8, vz: 12, sw: 72, sh: 24 }, molleja: { vx: 20, vy: 14, vz: 12, sw: 60, sh: 40 }, provoleta: { vx: 20, vy: 20, vz: 8, sw: 56, sh: 56 },
};
const R = (length: number, width: number, thickness: number, fatCap: number, marbling: number, bones = 0) => ({ length, width, thickness, fatCap, marbling, bones });
/** Typical piece of each kind; makePiece() varies around it. */
export const TYPICAL: Record<CutKind, { length: number; width: number; thickness: number; fatCap: number; marbling: number; bones: number }> = {
  vacio: R(0.44, 0.25, 0.043, 0.0065, 0.35), tira: R(0.33, 0.115, 0.036, 0.0045, 0.45, 6), matambre: R(0.40, 0.255, 0.017, 0.0035, 0.2),
  chorizo: R(0.150, 0.039, 0.037, 0, 0.3), morcilla: R(0.145, 0.042, 0.040, 0, 0.15), molleja: R(0.135, 0.090, 0.034, 0.0008, 0.1), provoleta: R(0.128, 0.128, 0.021, 0, 0),
};
export const DENSITY: Record<CutKind, number> = { vacio: 1050, tira: 1120, matambre: 1050, chorizo: 1020, morcilla: 1040, molleja: 1040, provoleta: 1080 };

type Shape = {
  outline(c: CutSpec, u: number, v: number): number; thick(c: CutSpec, u: number, v: number): number;
  fat(c: CutSpec, u: number, v: number, w: number): number; cap?(c: CutSpec, u: number, v: number): number;
  bone?(c: CutSpec, u: number, v: number, w: number): number; lower?(c: CutSpec, u: number, v: number, th: number): number;
};
const rimOf = (o: number, k: number, p: number) => Math.pow(clamp(o / k), p);

/** Distance to the bent axis of a sausage in radii, 0 on the axis, 1 at the casing. */
function tube(c: CutSpec, u: number, v: number): number {
  const r = c.width * 0.42, x = (u - 0.5) * c.length, h = c.length / 2 - r * 0.92, k = x / (c.length / 2);
  const bend = c.width * 0.09 * (1 - 2.2 * k * k) * (0.6 + 0.8 * vnoise3(c.seed, 1.5, 0.5, 3)), z = (v - 0.5) * c.width - bend * 0.5, ex = Math.max(0, Math.abs(x) - h);
  const swell = 1 + 0.07 * (fbm3(u * 3.1, 0.4, 1.1, 2, c.seed + 3) - 0.5) - 0.05 * smooth(0.55, 1, Math.abs(k));
  return Math.hypot(ex, z) / (r * swell);
}
const sausage = (speck: number, lo: number, hi: number, amount: number): Shape => ({
  outline: (c, u, v) => 1 - tube(c, u, v),
  thick: (c, u, v) => { const d = tube(c, u, v); return d >= 1 ? 0 : c.thickness * Math.sqrt(1 - d * d) * 0.985; },
  lower: (c, _u, _v, th) => (c.thickness - th) * 0.44,                                    // rests on a slightly flattened belly
  // coarse grind: fat cubes of a few millimetres
  fat: (c, u, v, w) => { const s = 1 / speck, x = u * c.length * s, y = v * c.width * s, z = w * c.thickness * s; return smooth(lo, hi, vnoise3(x, y, z, c.seed + 5) * 0.75 + vnoise3(x * 2.1, y * 2.1, z * 2.1, c.seed + 6) * 0.25) * amount; },
});

const SHAPES: Record<CutKind, Shape> = {
  vacio: { outline: V.outline, thick: V.thicknessAt, fat: V.fatAt, cap: V.fatCapAt },
  tira: {
    // sawn across the ribs: straight long sides, ragged short ends
    outline: (c, u, v) => {
      const x = (u - 0.5) * 2, y = (v - 0.5) * 2, n = 5.5, wob = (fbm3(u * 5, v * 1.5, 0.7, 3, c.seed) - 0.5);
      return 1 - Math.pow(Math.pow(Math.abs(x) / (0.965 + 0.05 * wob), n) + Math.pow(Math.abs(y) / (0.93 + 0.10 * wob), n), 1 / n);
    },
    thick: (c, u, v) => {
      const o = SHAPES.tira.outline(c, u, v); if (o <= 0) return 0;
      const rib = c.bones ? ribAt(c, u) : 0;                                                    // meat swells between the bones
      return c.thickness * rimOf(o, 0.10, 0.36) * (0.86 + 0.10 * rib + 0.30 * (fbm3(u * 4, v * 2.4, 1.9, 3, c.seed + 5) - 0.4));
    },
    cap: (c, u, v) => { const n = fbm3(u * 5, v * 2.2, 5.5, 4, c.seed + 21); return c.fatCap * smooth(0.34, 0.60, n + 0.10) * (0.5 + 0.8 * fbm3(u * 11, v * 6, 2.2, 3, c.seed + 33)); },
    fat: (c, u, v, w) => {
      const t = thicknessAt(c, u, v); if (t <= 0) return 0;
      const cap = fatCapAt(c, u, v), depth = (1 - w) * t, f0 = cap > 1e-5 ? 1 - smooth(cap * 0.75, cap * 1.15 + 0.0004, depth) : 0;
      const layer = (a: number, k: number) => (1 - smooth(0.018, 0.065, Math.abs(w - a - 0.16 * (fbm3(u * 4, v * 2, k, 3, c.seed + k) - 0.5)))) * smooth(0.36, 0.54, fbm3(u * 5, v * 3, k + 2, 3, c.seed + 47 + k));
      const m = vnoise3(u * 22, v * 12, w * 8, c.seed + 51) * 0.6 + vnoise3(u * 50, v * 24, w * 18, c.seed + 57) * 0.4;
      return clamp(Math.max(f0, layer(0.52, 1) * 0.9, layer(0.74, 4) * 0.8, smooth(0.74 - 0.2 * c.marbling, 0.9 - 0.12 * c.marbling, m) * 0.8)) * (1 - boneAt(c, u, v, w));
    },
    bone: (c, u, v, w) => { if (!c.bones) return 0; const t = thicknessAt(c, u, v); if (t <= 0) return 0; const { d } = ribAxis(c, u), y = w * t - 0.0068; return smooth(1.12, 0.88, Math.hypot(d / 0.0098, y / 0.0056)); },
  },
  matambre: {
    outline: (c, u, v) => {
      const x = (u - 0.5) * 2, y = (v - 0.5) * 2, a = Math.atan2(y, x), wob = (fbm3(Math.cos(a) * 2.2 + 7, Math.sin(a) * 2.2 + 7, 0.5, 4, c.seed) - 0.5) * 0.34, n = 3.6;
      return 1 - Math.pow(Math.pow(Math.abs(x) / 0.95, n) + Math.pow(Math.abs(y - 0.05 * Math.sin(x * 2.3)) / 0.90, n), 1 / n) + wob - 0.05;
    },
    thick: (c, u, v) => { const o = SHAPES.matambre.outline(c, u, v); return o <= 0 ? 0 : c.thickness * rimOf(o, 0.06, 0.42) * (0.66 + 0.62 * fbm3(u * 4.5, v * 3.2, 2.7, 3, c.seed + 5)); },
    cap: (c, u, v) => c.fatCap * smooth(0.40, 0.58, fbm3(u * 3.4, v * 3.0, 6.1, 5, c.seed + 21) + 0.03) * (0.4 + 0.9 * fbm3(u * 10, v * 8, 3.1, 3, c.seed + 33)),
    fat: (c, u, v, w) => {
      const t = thicknessAt(c, u, v); if (t <= 0) return 0; const cap = fatCapAt(c, u, v), f0 = cap > 1e-5 ? 1 - smooth(cap * 0.75, cap * 1.15 + 0.0004, (1 - w) * t) : 0;
      return clamp(Math.max(f0, smooth(0.84 - 0.2 * c.marbling, 0.95 - 0.12 * c.marbling, vnoise3(u * 40, v * 8, w * 6, c.seed + 51)) * 0.7));
    },
  },
  chorizo: sausage(0.0034, 0.60, 0.74, 0.85), morcilla: sausage(0.0060, 0.70, 0.80, 0.8),
  molleja: {
    // sweetbread: a cluster of soft lobes
    outline: (c, u, v) => {
      const x = (u - 0.5) * c.length, z = (v - 0.5) * c.width; let s = 0;
      for (let i = 0; i < 5; i++) { const a = vnoise3(i * 7.3, c.seed, 0.5, 11), b = vnoise3(i * 5.1, c.seed, 1.5, 12), q = (i - 2) / 2, r = c.width * (0.25 + 0.10 * a), dx = x - q * c.length * 0.30, dz = z - (b - 0.5) * c.width * 0.42; s += Math.exp(-(dx * dx + dz * dz) / (r * r)); }
      return clamp((s - 0.46) * 1.15, -1, 1);
    },
    thick: (c, u, v) => { const o = SHAPES.molleja.outline(c, u, v); return o <= 0 ? 0 : c.thickness * rimOf(o, 0.55, 0.42) * (0.78 + 0.44 * fbm3(u * 7, v * 5, 3.3, 3, c.seed + 5)); },
    lower: (c, _u, _v, th) => Math.max(0, c.thickness - th) * 0.30,
    cap: (c, u, v) => c.fatCap * smooth(0.5, 0.66, fbm3(u * 6, v * 5, 4.4, 4, c.seed + 21)),
    fat: (c, u, v, w) => 0.16 + 0.55 * smooth(0.62, 0.78, vnoise3(u * 12, v * 9, w * 4, c.seed + 9)),
  },
  provoleta: {
    outline: (c, u, v) => 1 - Math.hypot((u - 0.5) * 2, (v - 0.5) * 2) / (0.965 + 0.012 * vnoise3(u * 5, v * 5, 0.5, c.seed)),
    thick: (c, u, v) => { const o = SHAPES.provoleta.outline(c, u, v); return o <= 0 ? 0 : c.thickness * rimOf(o, 0.07, 0.38) * (0.97 + 0.05 * vnoise3(u * 6, v * 6, 1.5, c.seed + 5)); },
    fat: () => 0.30,
  },
};
/** Signed distance to the nearest rib axis in metres along u, and its index. */
export function ribAxis(c: CutSpec, u: number): { d: number; i: number } {
  let d = 1e9, i = 0; for (let k = 0; k < c.bones; k++) { const a = (k + 0.5 + 0.30 * (vnoise3(k * 3.7, c.seed, 0.5, 17) - 0.5)) / c.bones, q = (u - a) * c.length; if (Math.abs(q) < Math.abs(d)) { d = q; i = k; } } return { d, i };
}
const ribAt = (c: CutSpec, u: number) => smooth(0.006, 0.020, Math.abs(ribAxis(c, u).d));

/** Signed "insideness": >0 inside, 0 at the rim. */
export const outline = (c: CutSpec, u: number, v: number): number => SHAPES[c.kind].outline(c, u, v);
/** Thickness in metres; 0 outside. */
export const thicknessAt = (c: CutSpec, u: number, v: number): number => SHAPES[c.kind].thick(c, u, v);
/** Metres of fat below the w=1 face. */
export const fatCapAt = (c: CutSpec, u: number, v: number): number => SHAPES[c.kind].cap?.(c, u, v) ?? 0;
/** Fat fraction 0..1 of the volume (not counting bone). */
export const fatAt = (c: CutSpec, u: number, v: number, w: number): number => SHAPES[c.kind].fat(c, u, v, w);
/** Bone fraction 0..1 of the volume. */
export const boneAt = (c: CutSpec, u: number, v: number, w: number): number => SHAPES[c.kind].bone?.(c, u, v, w) ?? 0;
/** Height of the bottom face over the resting plane, metres (looks and flip clearance; the solver ignores it). */
export function lowerAt(c: CutSpec, u: number, v: number): number {
  const s = SHAPES[c.kind], o = Math.max(0, s.outline(c, u, v)); if (s.lower) return s.lower(c, u, v, s.thick(c, u, v));
  const e = rimOf(o, 0.13, 0.46); return 0.40 * c.thickness * 0.92 * Math.pow(1 - e, 1.5) + (fbm3(u * 6, v * 9, 4.4, 3, c.seed + 71) - 0.5) * 0.004 * e;
}
/** Mass from the actual volume, so a thicker or wider piece weighs and costs more. */
export function massOf(c: CutSpec): number {
  let s = 0; const nx = 48, ny = 32; for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) s += thicknessAt(c, (x + 0.5) / nx, (y + 0.5) / ny);
  return (s / (nx * ny)) * c.length * c.width * DENSITY[c.kind];
}
export interface PieceWish { length?: number; thickness?: number; fatCap?: number; }   // what the customer asked the butcher for
/** A unique piece of a kind. `size` scales length and width (1 = typical). */
export function makeSpec(kind: CutKind, rng: Rng, size = 1, wish: PieceWish = {}): CutSpec {
  const t = TYPICAL[kind], j = (a: number) => 1 + a * (rng.next() * 2 - 1), k = lerp(1, size, 0.9), length = wish.length ?? t.length * j(0.08) * k;
  const c: CutSpec = {
    kind, seed: 1 + Math.floor(rng.next() * 9973), length, width: t.width * j(0.07) * (kind === 'tira' ? 1 : k), thickness: wish.thickness ?? t.thickness * j(kind === 'vacio' || kind === 'tira' ? 0.16 : 0.07),
    fatCap: wish.fatCap ?? t.fatCap * j(0.55), marbling: clamp(t.marbling + 0.35 * (rng.next() - 0.5)), massKg: 0,
    bones: t.bones ? Math.max(2, Math.round(t.bones * length / t.length)) : 0, freshness: clamp(0.55 + 0.5 * rng.next()), fatHue: rng.next() ** 2, res: RES[kind],
  };
  if (kind === 'provoleta') c.width = c.length;
  c.massKg = massOf(c); return c;
}
