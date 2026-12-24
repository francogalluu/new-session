import { SKIN_H, SKIN_W, VOX_X, VOX_Y, VOX_Z } from '../shared/protocol';
import { clamp, fbm3, hash3, smooth, vnoise3 } from '../shared/rng';
import { fatAt, fatCapAt, outline, thicknessAt, type CutSpec } from '../shared/vacio';

export const COLS = VOX_X * VOX_Y;
export const CELLS = SKIN_W * SKIN_H;
/** Thinnest column the thermal solver resolves; the rounded rim is geometrically thinner. */
export const MIN_THICK = 0.006;

/** Static geometry of a cut sampled on the voxel and skin grids. Built once per cut and shared. */
export interface CutGrid {
  spec: CutSpec;
  // voxel columns, index x + VOX_X*y
  thick: Float32Array; active: Uint8Array; nearCol: Int32Array; cols: Int32Array;
  fat: Float32Array;                       // z + VOX_Z*(x + VOX_X*y)
  // skin cells, index x + SKIN_W*y
  inside: Uint8Array; near: Int32Array; cells: Int32Array; out: Int32Array; rim: Float32Array;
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

const cache = new Map<CutSpec, CutGrid>();
export function cutGrid(spec: CutSpec): CutGrid {
  const hit = cache.get(spec);
  if (hit) return hit;
  const thick = new Float32Array(COLS), active = new Uint8Array(COLS), fat = new Float32Array(COLS * VOX_Z);
  const inside = new Uint8Array(CELLS), rim = new Float32Array(CELLS);
  const surfFat: [Float32Array, Float32Array] = [new Float32Array(CELLS), new Float32Array(CELLS)];
  const tex: [Float32Array, Float32Array] = [new Float32Array(CELLS), new Float32Array(CELLS)];
  const press: [Float32Array, Float32Array] = [new Float32Array(CELLS), new Float32Array(CELLS)];

  for (let y = 0; y < VOX_Y; y++) for (let x = 0; x < VOX_X; x++) {
    const c = x + VOX_X * y; let s = 0, n = 0;
    for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
      const t = thicknessAt(spec, (x + 0.25 + 0.5 * a) / VOX_X, (y + 0.25 + 0.5 * b) / VOX_Y);
      if (t > 0) { s += t; n++; }
    }
    if (n >= 2) { active[c] = 1; thick[c] = Math.max(MIN_THICK, s / n); }
  }
  const nearCol = nearestMap(active, VOX_X, VOX_Y);
  for (let c = 0; c < COLS; c++) {
    if (!active[c]) { thick[c] = thick[nearCol[c]!]!; continue; }
    const u = ((c % VOX_X) + 0.5) / VOX_X, v = (Math.floor(c / VOX_X) + 0.5) / VOX_Y;
    for (let z = 0; z < VOX_Z; z++) fat[z + VOX_Z * c] = fatAt(spec, u, v, (z + 0.5) / VOX_Z);
  }
  for (let y = 0; y < SKIN_H; y++) for (let x = 0; x < SKIN_W; x++) {
    const i = x + SKIN_W * y, u = (x + 0.5) / SKIN_W, v = (y + 0.5) / SKIN_H;
    const o = outline(spec, u, v); rim[i] = o;
    if (o <= 0) continue;
    inside[i] = 1;
    surfFat[0][i] = fatAt(spec, u, v, 0.03) * 0.9;
    const cap = fatCapAt(spec, u, v);
    surfFat[1][i] = Math.max(smooth(0.0004, 0.0022, cap), cap > 0.001 ? 0 : 0.6 * fatAt(spec, u, v, 0.97));
    for (let f = 0; f < 2; f++) {
      const big = fbm3(u * 5, v * 3, 11 + f * 9, 3, spec.seed + 71), mid = fbm3(u * 17, v * 11, 3 + f * 5, 3, spec.seed + 73);
      const strand = vnoise3(u * 14, v * 70 + 3 * big, f * 7, spec.seed + 77), grain = hash3(x, y, f, spec.seed + 79);
      tex[f]![i] = clamp(1 + 1.5 * (big - 0.5) + 1.5 * (mid - 0.5) + 0.36 * (strand - 0.5) + 0.14 * (grain - 0.5), 0.3, 1.8);
      const sag = fbm3(u * 7 + 3, v * 5, 21 + f * 4, 3, spec.seed + 83);
      press[f]![i] = smooth(0.0, 0.13, o) * (0.42 + 0.58 * smooth(0.27, 0.45, sag));
    }
  }
  const near = nearestMap(inside, SKIN_W, SKIN_H);
  const cells: number[] = [], out: number[] = [];
  const cellCol = new Int32Array(CELLS), colCells = new Float32Array(COLS);
  for (let i = 0; i < CELLS; i++) {
    if (!inside[i]) { out.push(i); continue; }
    cells.push(i);
    const cx = Math.floor(((i % SKIN_W) + 0.5) / SKIN_W * VOX_X), cy = Math.floor((Math.floor(i / SKIN_W) + 0.5) / SKIN_H * VOX_Y);
    const c = nearCol[cx + VOX_X * cy]!;
    cellCol[i] = c; colCells[c]!++;
  }
  const cols: number[] = [];
  for (let c = 0; c < COLS; c++) if (active[c]) { cols.push(c); if (!colCells[c]) colCells[c] = 1; }
  const g: CutGrid = {
    spec, thick, active, nearCol, cols: Int32Array.from(cols), fat, inside, near, cells: Int32Array.from(cells), out: Int32Array.from(out), rim,
    cellCol, colCells, surfFat, tex, press, areaM2: cells.length * (spec.length / SKIN_W) * (spec.width / SKIN_H),
  };
  cache.set(spec, g);
  return g;
}

const row = new Float32Array(VOX_X);
const ux = new Int32Array(SKIN_W), ufx = new Float32Array(SKIN_W), uy = new Int32Array(SKIN_H), ufy = new Float32Array(SKIN_H);
for (let x = 0; x < SKIN_W; x++) { const p = clamp((x + 0.5) / SKIN_W * VOX_X - 0.5, 0, VOX_X - 1.0001); ux[x] = Math.floor(p); ufx[x] = p - Math.floor(p); }
for (let y = 0; y < SKIN_H; y++) { const p = clamp((y + 0.5) / SKIN_H * VOX_Y - 0.5, 0, VOX_Y - 1.0001); uy[y] = Math.floor(p); ufy[y] = p - Math.floor(p); }
/** Bilinear upsampling of a per-column field to the skin grid. */
export function upsample(src: Float32Array, dst: Float32Array): void {
  for (let y = 0, i = 0; y < SKIN_H; y++) {
    const a = VOX_X * uy[y]!, b = a + VOX_X, f = ufy[y]!;
    for (let x = 0; x < VOX_X; x++) { const p = src[a + x]!; row[x] = p + (src[b + x]! - p) * f; }
    for (let x = 0; x < SKIN_W; x++, i++) { const k = ux[x]!, p = row[k]!; dst[i] = p + (row[k + 1]! - p) * ufx[x]!; }
  }
}
/** Copies the nearest active column into the inactive ones, so bilinear sampling never reads garbage. */
export function fillCols(g: CutGrid, f: Float32Array): void {
  for (let c = 0; c < COLS; c++) if (!g.active[c]) f[c] = f[g.nearCol[c]!]!;
}
