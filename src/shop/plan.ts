/** Where everything stands. Shop-local metres: x to the right, y up, z toward the customer. The scene root is moved to x = +40. */
import type { CutKind } from '../shared/cuts';
import type { GiScene, V } from './gi';
export const AT = 40;
export const ROOM = { x0: -2.9, x1: 2.9, y1: 3.0, z0: -2.7, z1: 2.3 };
export const DOOR = { z0: -0.5, z1: 0.5, y1: 2.15 };
export const TRANSOM = { z0: -0.5, z1: 0.5, y0: 2.27, y1: 2.82 };
export const WINDOW = { z0: 0.85, z1: 2.1, y0: 0.9, y1: 2.55 };
/** The glass counter: front pane leans back, deck slopes toward the customer. */
export const CASE = { x0: -1.62, x1: 1.02, zf: -0.34, zb: -1.16, base: 0.74, top: 1.27, zt: -0.60, deckF: 0.80, deckB: 0.90 };
export const deckY = (z: number): number => CASE.deckF + ((CASE.zf - 0.06 - z) / (CASE.zf - 0.06 - CASE.zb)) * (CASE.deckB - CASE.deckF);
export const SCALE = { x: 1.32, z: -0.72, pan: 1.36, dial: 1.88 };
export const BLOCK = { x: -1.55, z: -2.05, top: 0.90, w: 0.82, d: 0.62 };
export const SAW = { x: 2.15, z: -2.2 };
export const SHELF = { x: 2.44, z0: -0.55, z1: 1.55, ys: [0.08, 0.80, 1.22, 1.62] };
export const CACHO = { x: 0.0, z: -1.72 };
export const SUN: V = (() => { const v: V = [-0.86, 0.40, 0.27], l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; })();
export const TUBES: [V, V][] = [[[-0.62, 2.9, 0.42], [0.62, 2.9, 0.42]], [[-0.62, 2.9, 0.56], [0.62, 2.9, 0.56]], [[-0.75, 2.9, -1.78], [0.49, 2.9, -1.78]], [[-0.75, 2.9, -1.92], [0.49, 2.9, -1.92]]];
/** Light budget, in the same units as the backyard sun (7.6). Tubes are a cold 5000 K, the street is a warm afternoon. */
export const LIGHT = { sun: [7.4, 5.3, 3.35] as V, down: [0.92, 1.0, 1.03] as V, tube: [0.95, 1.05, 1.08] as V, sky: [1.9, 1.72, 1.5] as V, street: [1.5, 1.25, 0.95] as V };

export function giScene(): GiScene {
  const white: V = [0.74, 0.74, 0.71], steel: V = [0.52, 0.53, 0.53], wood: V = [0.30, 0.19, 0.11], C = CASE, box = (a: V, b: V, c: V, e?: V) => ({ a, b, c, e }), glow: V = [0.55, 0.62, 0.66];
  return {
    lo: [ROOM.x0, 0, ROOM.z0], hi: [ROOM.x1, ROOM.y1, ROOM.z1], sunDir: SUN, sun: LIGHT.sun, down: LIGHT.down, sky: LIGHT.sky, street: LIGHT.street,
    walls: { floor: [0.30, 0.285, 0.26], ceil: [0.72, 0.71, 0.68], left: white, right: white, back: white, front: [0.62, 0.60, 0.55] },
    holes: [{ lo: [ROOM.x0, 0, DOOR.z0], hi: [ROOM.x0, DOOR.y1, DOOR.z1], tint: 0.72 }, { lo: [ROOM.x0, TRANSOM.y0, TRANSOM.z0], hi: [ROOM.x0, TRANSOM.y1, TRANSOM.z1], tint: 0.9 }, { lo: [ROOM.x0, WINDOW.y0, WINDOW.z0], hi: [ROOM.x0, WINDOW.y1, WINDOW.z1], tint: 0.8 }],
    tubes: TUBES.map(([p, q]) => ({ p: [p[0], p[1] - 0.05, p[2]] as V, q: [q[0], q[1] - 0.05, q[2]] as V, i: LIGHT.tube })),
    boxes: [
      box([C.x0, 0.06, C.zb], [C.x1, C.base, C.zf], white), box([C.x0, C.base, C.zb], [C.x1, 0.86, C.zf - 0.06], [0.50, 0.30, 0.27], glow),                       // counter, and the lit meat in it
      box([C.x1 + 0.02, 0, C.zb], [2.0, 1.0, C.zf], steel), box([BLOCK.x - BLOCK.w / 2, 0.2, BLOCK.z - BLOCK.d / 2], [BLOCK.x + BLOCK.w / 2, BLOCK.top, BLOCK.z + BLOCK.d / 2], wood),
      box([SAW.x - 0.3, 0, SAW.z - 0.25], [SAW.x + 0.3, 1.75, SAW.z + 0.25], steel), box([SHELF.x, 0, SHELF.z0], [ROOM.x1, 0.72, SHELF.z1], [0.26, 0.17, 0.11]), box([SHELF.x + 0.08, 0.74, SHELF.z0], [ROOM.x1, 1.95, SHELF.z1], [0.30, 0.20, 0.13]),
      box([CACHO.x - 0.2, 0, CACHO.z - 0.13], [CACHO.x + 0.2, 1.45, CACHO.z + 0.13], [0.66, 0.65, 0.63]), box([-2.3, 1.1, -2.6], [-0.75, 2.0, -2.35], [0.42, 0.20, 0.16]),
      box([0.62, 1.42, -2.68], [1.62, 2.42, -2.64], [0.05, 0.055, 0.05]),
    ],
  };
}
/** Slots in the counter, left to right. Pieces lie on trays; `yaw` turns the long side. */
export interface Slot { kind: CutKind; x: number; z: number; yaw: number; }
export interface Tray { kind: CutKind; x0: number; x1: number; z0: number; z1: number; }
export const TRAYS: Tray[] = (() => {
  const w: [CutKind, number][] = [['tira', 0.39], ['vacio', 0.42], ['bife', 0.21], ['matambre', 0.45], ['molleja', 0.20], ['chorizo', 0.31], ['morcilla', 0.20], ['provoleta', 0.20]], gap = 0.021; /* eight trays: the bifes lie with their long side toward the customer */ let x = CASE.x0 + 0.055; const out: Tray[] = [];
  for (const [kind, k] of w) { out.push({ kind, x0: x, x1: x + k, z0: -1.10, z1: -0.46 }); x += k + gap; } return out;
})();
export function slots(kind: CutKind, n: number): Slot[] {
  const t = TRAYS.find((q) => q.kind === kind)!, cx = (t.x0 + t.x1) / 2, cz = (t.z0 + t.z1) / 2, W = t.x1 - t.x0, D = t.z1 - t.z0, out: Slot[] = [], j = (i: number, a: number) => (((i * 73 + kind.length * 31) % 17) / 17 - 0.5) * a;
  for (let i = 0; i < n; i++) {
    if (kind === 'tira') out.push({ kind, x: cx + j(i, 0.02), z: t.z1 - 0.085 - i * ((D - 0.16) / (n - 1)), yaw: j(i + 3, 0.10) });
    else if (kind === 'vacio' || kind === 'matambre') out.push({ kind, x: cx + j(i, 0.02), z: cz + (i ? -1 : 1) * D * 0.245, yaw: j(i + 1, 0.10) + (i ? Math.PI : 0) });
    else if (kind === 'bife') out.push({ kind, x: cx + j(i, 0.012), z: cz + (i ? -1 : 1) * D * 0.225, yaw: Math.PI / 2 + j(i + 2, 0.12) + (i ? Math.PI : 0) });
    else if (kind === 'molleja' || kind === 'provoleta') out.push({ kind, x: cx + (i % 2 ? 1 : -1) * (n > 3 ? 0.030 : 0) + j(i, 0.012), z: t.z1 - D * ((i + 0.55) / (n + 0.1)), yaw: j(i, 1.2) });
    else { const c = Math.max(2, Math.ceil(n / 2)), r = Math.floor(i / c), m = i % c; out.push({ kind, x: t.x0 + 0.018 + (W - 0.036) * ((m + 0.5) / c) + j(i + 5, 0.006), z: cz + (r ? -0.165 : 0.115) + j(i + 9, 0.03), yaw: Math.PI / 2 + j(i, 0.10) }); }
  }
  return out;
}
