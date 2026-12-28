/** Shared world layout, metres, y up. The player stands at +z looking toward -z. Single source of truth. */
export const FIREBOX = { x0: -1.02, x1: 0.58, z0: -0.34, z1: 0.34, floorY: 0.80 } as const;
/** Brasero (fire basket) footprint: logs burn here, embers fall through onto the floor below it. */
export const BRASERO = { x0: -0.98, x1: -0.58, z0: -0.24, z1: 0.20, barsY: 0.915 } as const;
/** Grill (parrilla) footprint; it moves vertically with the crank. */
export const GRILL = {
  x0: -0.44, x1: 0.54, z0: -0.30, z1: 0.30,
  minH: 0.12, maxH: 0.42, startH: 0.24,          // height of the bar tops above FIREBOX.floorY
  pitch: 0.0245, vWidth: 0.0155, lip: 0.0022,      // V channels run along z; meat touches the two lips of each V
} as const;
/** Worktop to the right of the grill, with the wooden board. */
export const BOARD = { x: 1.02, y: 0.985, z: 0.04, w: 0.46, d: 0.32 } as const;
/** Enamelled dish to the right of the board, for what waits its turn. */
export const TRAY = { x: 1.445, y: 0.967, z: 0.05, w: 0.36, d: 0.44 } as const;
/** The family table in the garden: top centre, and each person's plate in the table's own axes (x along it). */
export const TABLE = { x: 3.25, y: 0.782, z: -2.45, rot: -0.2 } as const;
/** One place per guest. The near left corner stays free: that is where the cook stands to serve, and where the bottles go. */
export const SEATS: Partial<Record<string, readonly [number, number]>> = { viejo: [-0.55, -0.27], vieja: [0, 0.27], caro: [0.55, -0.27], abuela: [-0.72, 0], primo: [0, -0.27], tincho: [0.55, 0.27], ruben: [0.72, 0], suegro: [0.72, 0] };
/** Which way a guest faces from a plate: ends of the table look along it, the rest across it. Radians, 0 = +z in table axes. */
export const seatYaw = ([x, z]: readonly [number, number]): number => (Math.abs(z) < 0.01 ? (x < 0 ? Math.PI / 2 : -Math.PI / 2) : z < 0 ? 0 : Math.PI);
/** Height of whatever lies on the counter at world x. */
export const counterY = (x: number): number => (x > (BOARD.x + BOARD.w / 2 + TRAY.x - TRAY.w / 2) / 2 ? TRAY.y : BOARD.y);

/** 0..1 contact weight of the V lips at world x (bars are fixed in x). */
export function barContact(x: number): number {
  if (x < GRILL.x0 || x > GRILL.x1) return 0;
  const p = GRILL.pitch;
  const f = (((x - GRILL.x0) % p) + p) % p - p / 2;          // -p/2..p/2, V centred at 0
  const d = Math.abs(Math.abs(f) - GRILL.vWidth / 2);         // distance to nearest lip
  const w = GRILL.lip;
  return d < w ? 1 : d < w * 2 ? 1 - (d - w) / w : 0;
}
