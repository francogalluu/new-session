import type { MeatView } from '../render/meat';
import type { MeatPose, MeatStats } from '../shared/protocol';
import type { CutKind, CutSpec, Piece } from '../shared/cuts';
import { outline } from '../shared/cuts';
import { BOARD, GRILL, TRAY } from '../config/layout';
import { clamp } from '../shared/rng';

/** Critically damped spring: the hand and the tool have weight. */
export class Spring { x = 0; v = 0; constructor(public k = 90, public z = 1) {} to(g: number, dt: number): number { const c = 2 * Math.sqrt(this.k) * this.z; const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (this.k * (g - this.x) - c * this.v) * h; this.x += this.v * h; } return this.x; } set(x: number): void { this.x = x; this.v = 0; } }

export interface Rect { x0: number; x1: number; z0: number; z1: number; }
export const ON_GRILL: Rect = GRILL;
export const ON_BOARD: Rect = { x0: BOARD.x - BOARD.w / 2, x1: BOARD.x + BOARD.w / 2, z0: BOARD.z - BOARD.d / 2, z1: BOARD.z + BOARD.d / 2 };
export const ON_TRAY: Rect = { x0: TRAY.x - TRAY.w / 2, x1: TRAY.x + TRAY.w / 2, z0: TRAY.z - TRAY.d / 2, z1: TRAY.z + TRAY.d / 2 };

/** One piece of the run as the player handles it. The solver owns its temperature; this owns where it is and what was done to it. */
export class Cut {
  readonly id: number; readonly spec: CutSpec; readonly kind: CutKind; stats!: MeatStats;
  pose: MeatPose = { x: BOARD.x, z: BOARD.z, yaw: 0, flipped: false, place: 'tabla' };
  readonly sx = new Spring(70, 0.8); readonly sz = new Spring(70, 0.8); readonly lift = new Spring(95, 0.85); readonly yaw = new Spring(60, 0.8); readonly rest = new Spring(120);
  readonly droop = new Spring(150, 0.24); readonly swing = new Spring(55, 0.26); readonly squash = new Spring(620, 0.30); lastV = 0; roll = 0; gone = false; touched = -99; slapped = true;
  /** How floppy it is raw: a flap of vacío folds over the tongs, a rack of ribs barely gives. */
  get slack(): number { const raw: Partial<Record<CutKind, number>> = { vacio: 0.42, matambre: 0.55, tira: 0.10, bife: 0.12, chorizo: 0.14, morcilla: 0.20, molleja: 0.22, provoleta: 0.02 }; return (raw[this.kind] ?? 0.2) * (1 - 0.45 * clamp(Math.max(...(this.stats?.brown ?? [0])))); }
  base = 0;                      // height over the board when it lies on top of others
  flipT = -1; flipFrom = false; turn = 0; flips = 0; grilled = 0; peak = 0; saltedG = 0; cooked = false; restStart = 0; rested = 0; cutX: number | null = null; open = 0; view!: MeatView;
  constructor(p: Piece) { this.id = p.id; this.spec = p.spec; this.kind = p.spec.kind; }
  snap(): void { this.sx.set(this.pose.x); this.sz.set(this.pose.z); this.yaw.set(this.pose.yaw); this.rest.set(this.base); this.lift.set(0); }
  get shrink(): number { return this.stats?.shrink ?? 1; }
  toUV(x: number, z: number): [number, number] { const s = this.shrink, dx = x - this.sx.x, dz = z - this.sz.x, c = Math.cos(this.yaw.x), n = Math.sin(this.yaw.x), lx = dx * c - dz * n, lz = (dx * n + dz * c) * (this.pose.flipped ? -1 : 1); return [lx / (this.spec.length * s) + 0.5, lz / (this.spec.width * s) + 0.5]; }
  /** Forgiving hit test: small pieces get a wider margin. */
  hit(x: number, z: number, pad: number): { u: number; v: number; d: number } | null {
    const [u, v] = this.toUV(x, z), s = this.shrink, ex = Math.max(0, Math.abs(u - 0.5) - 0.5) * this.spec.length * s, ez = Math.max(0, Math.abs(v - 0.5) - 0.5) * this.spec.width * s, d = Math.hypot(ex, ez);
    return d > pad || (d === 0 && this.spec.width > 0.1 && outline(this.spec, u, v) < -0.16) ? null : { u: clamp(u), v: clamp(v), d };
  }
}
type Foot = { x: number; z: number; yaw: number; l: number; w: number };
const foot = (c: Cut, x: number, z: number, yaw: number): Foot => { const s = c.shrink, dish = c.kind === 'provoleta' ? 0.020 : 0; return { x, z, yaw, l: (c.spec.length * s * (dish ? 1 : 0.95) + dish) / 2, w: (c.spec.width * s * (dish ? 1 : 0.92) + dish) / 2 }; };
/** Overlap depth of two rotated boxes (separating axes); <= 0 when apart. */
function overlap(a: Foot, b: Foot): number {
  let m = 9; for (const f of [a, b]) for (const q of [0, Math.PI / 2]) {
    const ax = Math.cos(f.yaw + q), az = -Math.sin(f.yaw + q), r = (o: Foot) => o.l * Math.abs(Math.cos(o.yaw) * ax - Math.sin(o.yaw) * az) + o.w * Math.abs(Math.sin(o.yaw) * ax + Math.cos(o.yaw) * az);
    m = Math.min(m, r(a) + r(b) - Math.abs((a.x - b.x) * ax + (a.z - b.z) * az));
  } return m;
}
const inside = (f: Foot, r: Rect, over: number): boolean => { const ex = f.l * Math.abs(Math.cos(f.yaw)) + f.w * Math.abs(Math.sin(f.yaw)), ez = f.l * Math.abs(Math.sin(f.yaw)) + f.w * Math.abs(Math.cos(f.yaw)); return f.x - ex >= r.x0 - over && f.x + ex <= r.x1 + over && f.z - ez >= r.z0 - over && f.z + ez <= r.z1 + over; };
/** Nearest free spot to (x,z) in a rectangle, or null. The piece keeps its angle if it can, else it turns a quarter. */
export function freeSpot(c: Cut, x: number, z: number, yaw: number, others: Cut[], r: Rect, reach = 0.45, over = 0.03): { x: number; z: number; yaw: number } | null {
  for (const y of [yaw, yaw + Math.PI / 2]) for (let d = 0; d <= reach; d += 0.014) for (let k = 0, n = d ? 14 : 1; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + d * 9, f = foot(c, x + Math.cos(a) * d, z + Math.sin(a) * d, y);
    if (inside(f, r, over) && others.every((o) => overlap(f, foot(o, o.pose.x, o.pose.z, o.pose.yaw)) <= 0.002)) return { x: f.x, z: f.z, yaw: y };
  } return null;
}
/** Height at which a piece ends up lying on the ones already there. */
export function stackHeight(c: Cut, others: Cut[]): number { let h = 0; const f = foot(c, c.pose.x, c.pose.z, c.pose.yaw); for (const o of others) if (overlap(f, foot(o, o.pose.x, o.pose.z, o.pose.yaw)) > 0.006) h = Math.max(h, o.base + o.spec.thickness * 0.86); return h; }
/** Something lies on top of most of it: no hand, salt or tongs gets to it before that is moved. */
export const covered = (c: Cut, others: Cut[]): boolean => { const f = foot(c, c.pose.x, c.pose.z, c.pose.yaw); return others.some((o) => o !== c && o.base > c.base && overlap(f, foot(o, o.pose.x, o.pose.z, o.pose.yaw)) > Math.min(c.spec.width, c.spec.length) * 0.4); };
/** Raw pieces waiting on the counter: big ones on the board, the rest in the tray. */
export function layOut(cuts: Cut[]): void {
  const done: Cut[] = [];
  for (const c of [...cuts].sort((a, b) => b.spec.length * b.spec.width - a.spec.length * a.spec.width)) {
    const turn = c.spec.length > c.spec.width * 1.5, at = (r: Rect, yaw: number, over: number) => freeSpot(c, r.x0 + 0.05, r.z0 + 0.05, yaw, done, r, 0.6, over);
    const s = at(ON_BOARD, 0.05, 0.0) ?? at(ON_TRAY, turn ? Math.PI / 2 : 0, 0.0) ?? (done.length ? null : { x: BOARD.x, z: BOARD.z, yaw: 0.05 });
    if (!done.length) Object.assign(c.pose, { x: BOARD.x, z: BOARD.z, yaw: 0.05 }); else if (s) Object.assign(c.pose, s); else Object.assign(c.pose, { x: TRAY.x + ((c.id % 3) - 1) * 0.05, z: TRAY.z + ((c.id % 5) - 2) * 0.05, yaw: turn ? 1.35 : 0.2 });
    c.pose.place = 'tabla'; c.pose.flipped = false; c.base = stackHeight(c, done); c.snap(); done.push(c);
  }
}
