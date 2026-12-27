import { boneAt, fatAt, hasBone as boneOf, fatCapAt, outline, thicknessAt, type CutKind, type CutRes, type CutSpec } from '../shared/cuts';
import { clamp, fbm3, hash3, smooth, vnoise3 } from '../shared/rng';

/** Thinnest column the thermal solver resolves; the rounded rim is geometrically thinner. */
export const MIN_THICK = 0.006;

/** How the outline turns into bar contact and into a rim that faces sideways: a sausage touches the bars along a line, a flat cut almost everywhere. */
const CURVE: Record<CutKind, { press: [number, number]; rim: number; strand: number }> = {
  vacio: { press: [0, 0.13], rim: 0.12, strand: 0.36 }, tira: { press: [0, 0.13], rim: 0.12, strand: 0.30 }, matambre: { press: [0, 0.10], rim: 0.08, strand: 0.40 }, bife: { press: [0, 0.12], rim: 0.10, strand: 0.12 },
  chorizo: { press: [0.34, 0.72], rim: 0.60, strand: 0 }, morcilla: { press: [0.34, 0.72], rim: 0.60, strand: 0 },
  molleja: { press: [0.05, 0.45], rim: 0.30, strand: 0 }, provoleta: { press: [0, 0.10], rim: 0.07, strand: 0 },
};

/** Static geometry of a cut sampled on the voxel and skin grids of its own resolution. Built once per cut and shared. */
export interface CutGrid extends Upsampler {
  spec: CutSpec;
  // voxel columns, index x + vx*y
  thick: Float32Array; active: Uint8Array; nearCol: Int32Array; cols: Int32Array;
  fat: Float32Array; bone: Float32Array;   // z + vz*(x + vx*y)
  hasBone: boolean;
  // skin cells, index x + sw*y
  inside: Uint8Array; near: Int32Array; cells: Int32Array; out: Int32Array; rim: Float32Array;
  rimWidth: number;                        // `rim` value from which the surface faces straight up or down
  cellCol: Int32Array;                     // nearest active voxel column
  colCells: Float32Array;                  // number of skin cells per column
  surfFat: [Float32Array, Float32Array];   // fat fraction right at each face
  tex: [Float32Array, Float32Array];       // organic variation of the browning response, ~0.55..1.45
  press: [Float32Array, Float32Array];     // how firmly each spot can sit on a bar, 0..1
  areaM2: number;                          // one face
}

/** Nearest masked cell for every cell, by sweeping propagation of the source index. */
function nearestMap(mask: Uint8Array, w: number, h: number): Int32Array {
  const src = new Int32Array(w * h).fill(-1);
  for (let i = 0; i < w * h; i++) if (mask[i]) src[i] = i;
  const d2 = (i: number, x: number, y: number) => { const a = (i % w) - x, b = Math.floor(i / w) - y; return a * a + b * b; };
  const relax = (x: number, y: number, dx: number, dy: number) => {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) return;
    const s = src[nx + w * ny]!; if (s < 0) return;
    const c = src[x + w * y]!;
    if (c < 0 || d2(s, x, y) < d2(c, x, y)) src[x + w * y] = s;
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { relax(x, y, -1, 0); relax(x, y, 0, -1); relax(x, y, -1, -1); relax(x, y, 1, -1); }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { relax(x, y, 1, 0); relax(x, y, 0, 1); relax(x, y, 1, 1); relax(x, y, -1, 1); }
  }
  return src;
}

const cache = new WeakMap<CutSpec, CutGrid>();
export function cutGrid(spec: CutSpec): CutGrid {
  const hit = cache.get(spec);
  if (hit) return hit;
  const { vx: VX, vy: VY, vz: VZ, sw: SW, sh: SH } = spec.res, COLS = VX * VY, CELLS = SW * SH, curve = CURVE[spec.kind];
  const thick = new Float32Array(COLS), active = new Uint8Array(COLS), fat = new Float32Array(COLS * VZ), bone = new Float32Array(COLS * VZ), hasBone = boneOf(spec);
  const inside = new Uint8Array(CELLS), rim = new Float32Array(CELLS);
  const surfFat: [Float32Array, Float32Array] = [new Float32Array(CELLS), new Float32Array(CELLS)];
  const tex: [Float32Array, Float32Array] = [new Float32Array(CELLS), new Float32Array(CELLS)];
  const press: [Float32Array, Float32Array] = [new Float32Array(CELLS), new Float32Array(CELLS)];

  for (let y = 0; y < VY; y++) for (let x = 0; x < VX; x++) {
    const c = x + VX * y; let s = 0, n = 0;
    for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
      const t = thicknessAt(spec, (x + 0.25 + 0.5 * a) / VX, (y + 0.25 + 0.5 * b) / VY);
      if (t > 0) { s += t; n++; }
    }
    if (n >= 2) { active[c] = 1; thick[c] = Math.max(MIN_THICK, s / n); }
  }
  const nearCol = nearestMap(active, VX, VY);
  for (let c = 0; c < COLS; c++) {
    if (!active[c]) { thick[c] = thick[nearCol[c]!]!; continue; }
    const u = ((c % VX) + 0.5) / VX, v = (Math.floor(c / VX) + 0.5) / VY;
    for (let z = 0; z < VZ; z++) { fat[z + VZ * c] = fatAt(spec, u, v, (z + 0.5) / VZ); if (hasBone) bone[z + VZ * c] = boneAt(spec, u, v, (z + 0.5) / VZ); }
  }
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
    const i = x + SW * y, u = (x + 0.5) / SW, v = (y + 0.5) / SH;
    const o = outline(spec, u, v); rim[i] = o;
    if (o <= 0) continue;
    inside[i] = 1;
    surfFat[0][i] = fatAt(spec, u, v, 0.03) * 0.9;
    const cap = fatCapAt(spec, u, v);
    surfFat[1][i] = Math.max(smooth(0.0004, 0.0022, cap), cap > 0.001 ? 0 : 0.6 * fatAt(spec, u, v, 0.97));
    for (let f = 0; f < 2; f++) {
      const big = fbm3(u * 5, v * 3, 11 + f * 9, 3, spec.seed + 71), mid = fbm3(u * 17, v * 11, 3 + f * 5, 3, spec.seed + 73);
      const strand = vnoise3(u * 14, v * 70 + 3 * big, f * 7, spec.seed + 77), grain = hash3(x, y, f, spec.seed + 79);
      tex[f]![i] = clamp(1 + 1.5 * (big - 0.5) + 1.5 * (mid - 0.5) + curve.strand * (strand - 0.5) + 0.14 * (grain - 0.5), 0.3, 1.8);
      const sag = fbm3(u * 7 + 3, v * 5, 21 + f * 4, 3, spec.seed + 83);
      if (f === 0 && hasBone) tex[0][i]! *= 1 - 0.45 * boneAt(spec, u, v, 0.08);              // bone and membrane hardly brown
      press[f]![i] = smooth(curve.press[0], curve.press[1], o) * (0.42 + 0.58 * smooth(0.27, 0.45, sag));
    }
  }
  if (spec.kind === 'chorizo' || spec.kind === 'morcilla') for (let i = 0; i < CELLS; i++) { surfFat[0][i]! *= 0.5; surfFat[1][i]! *= 0.8; }   // seen through the casing
  const near = nearestMap(inside, SW, SH);
  const cells: number[] = [], out: number[] = [];
  const cellCol = new Int32Array(CELLS), colCells = new Float32Array(COLS);
  for (let i = 0; i < CELLS; i++) {
    if (!inside[i]) { out.push(i); continue; }
    cells.push(i);
    const cx = Math.floor(((i % SW) + 0.5) / SW * VX), cy = Math.floor((Math.floor(i / SW) + 0.5) / SH * VY);
    const c = nearCol[cx + VX * cy]!;
    cellCol[i] = c; colCells[c]!++;
  }
  const cols: number[] = [];
  for (let c = 0; c < COLS; c++) if (active[c]) { cols.push(c); if (!colCells[c]) colCells[c] = 1; }
  const g: CutGrid = {
    ...upsampler(spec.res), spec, thick, active, nearCol, cols: Int32Array.from(cols), fat, bone, hasBone, rimWidth: curve.rim, inside, near, cells: Int32Array.from(cells), out: Int32Array.from(out), rim,
    cellCol, colCells, surfFat, tex, press, areaM2: cells.length * (spec.length / SW) * (spec.width / SH),
  };
  cache.set(spec, g);
  return g;
}

interface Upsampler { ux: Int32Array; ufx: Float32Array; uy: Int32Array; ufy: Float32Array; row: Float32Array; }
const tables = new Map<string, Upsampler>();
/** Bilinear weights from voxel columns to skin cells, one table per resolution. */
function upsampler(r: CutRes): Upsampler {
  const key = `${r.vx},${r.vy},${r.sw},${r.sh}`, hit = tables.get(key); if (hit) return hit;
  const ux = new Int32Array(r.sw), ufx = new Float32Array(r.sw), uy = new Int32Array(r.sh), ufy = new Float32Array(r.sh);
  for (let x = 0; x < r.sw; x++) { const p = clamp((x + 0.5) / r.sw * r.vx - 0.5, 0, r.vx - 1.0001); ux[x] = Math.floor(p); ufx[x] = p - Math.floor(p); }
  for (let y = 0; y < r.sh; y++) { const p = clamp((y + 0.5) / r.sh * r.vy - 0.5, 0, r.vy - 1.0001); uy[y] = Math.floor(p); ufy[y] = p - Math.floor(p); }
  const t = { ux, ufx, uy, ufy, row: new Float32Array(r.vx) }; tables.set(key, t); return t;
}
/** Bilinear upsampling of a per-column field to the skin grid. */
export function upsample(g: CutGrid, src: Float32Array, dst: Float32Array): void {
  const { ux, ufx, uy, ufy, row } = g, VX = row.length, SW = ux.length, SH = uy.length;
  for (let y = 0, i = 0; y < SH; y++) {
    const a = VX * uy[y]!, b = a + VX, f = ufy[y]!;
    for (let x = 0; x < VX; x++) { const p = src[a + x]!; row[x] = p + (src[b + x]! - p) * f; }
    for (let x = 0; x < SW; x++, i++) { const k = ux[x]!, p = row[k]!; dst[i] = p + (row[k + 1]! - p) * ufx[x]!; }
  }
}
/** Copies the nearest active column into the inactive ones, so bilinear sampling never reads garbage. */
export function fillCols(g: CutGrid, f: Float32Array): void {
  const { active, nearCol } = g, n = active.length;
  for (let c = 0; c < n; c++) if (!active[c]) f[c] = f[nearCol[c]!]!;
}
