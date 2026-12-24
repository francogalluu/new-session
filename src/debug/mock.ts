import type { Snapshot } from '../shared/protocol';
import { EMBER_STRIDE, HEAT_H, HEAT_W, SKIN_H, SKIN_W } from '../shared/protocol';
import { Rng, fbm3, smooth, clamp } from '../shared/rng';
import { barContact, FIREBOX } from '../config/layout';
import { VACIO, outline } from '../shared/vacio';

/** Painted snapshot for shader look-development only (?mock=0..1). The game itself always runs on the real solver. */
export function mockSnapshot(cook: number): Snapshot {
  const r = new Rng(5), N = 1500, e = new Float32Array(N * EMBER_STRIDE), W = 80, H = 34, hm = new Float32Array(W * H);
  for (let i = 0; i < N; i++) {
    const under = r.next() < 0.68; let x = 0, z = 0; do { x = under ? r.range(-0.46, 0.54) : r.range(-0.98, -0.52); z = r.gauss() * 0.13; } while (Math.abs(z) > 0.29 || r.next() > (under ? 1.05 - (x + 0.46) * 0.6 : 1));
    const rad = 0.008 + 0.014 * Math.pow(r.next(), 2.2), cx = clamp(((x - FIREBOX.x0) / 0.02) | 0, 0, W - 1), cz = clamp(((z - FIREBOX.z0) / 0.02) | 0, 0, H - 1); let h = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) h = Math.max(h, hm[clamp(cx + a, 0, W - 1) + W * clamp(cz + b, 0, H - 1)]! * (a || b ? 0.55 : 0.9));
    const y = FIREBOX.floorY + 0.003 + h + rad * 0.65; hm[cx + W * cz] = h + rad * 1.0; const o = i * EMBER_STRIDE; e.set([x, y, z, rad, 640 + 230 * fbm3(x * 5, z * 5, 1, 3, 3) * r.range(0.8, 1.25), r.range(0.15, 0.85), 0, r.next()], o);
  }
  const heat = new Float32Array(HEAT_W * HEAT_H); for (let j = 0; j < HEAT_H; j++) for (let i = 0; i < HEAT_W; i++) heat[i + j * HEAT_W] = 34000 * Math.max(0, 1 - Math.abs(j / 6.5 - 1) ** 3) * (0.7 + 0.5 * fbm3(i * 0.3, j * 0.3, 0, 2, 1));
  const A = new Uint8Array(SKIN_W * SKIN_H * 8), B = new Uint8Array(SKIN_W * SKIN_H * 8);
  for (let f = 0; f < 2; f++) for (let y = 0; y < SKIN_H; y++) for (let x = 0; x < SKIN_W; x++) { const u = (x + 0.5) / SKIN_W, v = (y + 0.5) / SKIN_H, q = (x + (y + f * SKIN_H) * SKIN_W) * 4, n = fbm3(u * 5, v * 4, f, 4, 9), o = outline(VACIO, u, v), k = clamp(cook * 2 - (f ? 0 : 0)), c = barContact((u - 0.5) * VACIO.length + 0.08), br = clamp(k * (0.6 + n * 0.7) - 0.1 + smooth(0.3, 0, o) * 0.15 * k), ch = clamp((cook - 0.75) * 3 * (0.5 + n));
    A[q] = (35 + 150 * k) / 2; A[q + 1] = 255 * clamp(0.8 - k * 0.6); A[q + 2] = br * 255; A[q + 3] = ch * 255; B[q] = 255 * k * 0.7; B[q + 1] = 255 * k * 0.6 * n; B[q + 2] = c * k * 255; B[q + 3] = 255 * 0.45 * clamp(n * 1.5 - 0.2) * (k > 0 ? 1 : 0); }
  const stats = { coreC: 20, surfC: [20, 20], brown: [0, 0], char: [0, 0], charArea: [0, 0], moisture: 1, fatLeft: 1, shrink: 1 - cook * 0.14, plump: 1 + cook * 0.05, curl: cook * 0.006, collagen: 1, fracRaw: 1, fracJugoso: 0, fracPunto: 0, fracCocido: 0, saltG: 0, restedS: 0, melt: 0, burst: 0 } as Snapshot['meat'];
  const pose = { x: 0.08, z: 0, yaw: 0.08, flipped: false, place: 'parrilla' as const }, rates = { evap: 0.5, drip: 0.3, smoke: cook > 0 ? 0.4 : 0.1, sizzle: 0.6 };
  return { t: 'snap', tick: 0, simTime: 0, embers: e, emberCount: N, heat, skinA: A, skinB: B, flares: [], events: [], meat: stats, pose, grillH: 0.24, bed: { massUnderGrill: 1, massTotal: 2, meanTempC: 720, logsBurning: 3, flame: 0.8 }, rates, gridFlux: heat,
    meats: [{ id: 0, stats, pose, skinA: A, skinB: B, rates }], fire: { paper: 0, kindling: 0, small: 0, lit: true, logs: [], logsLeft: 0, paperLeft: 0, kindlingLeft: 0 } };
}
