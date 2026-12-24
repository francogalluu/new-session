import { axis, cone, cross, ell, fbm3, nets, norm, smin, ss, sub, type Net, type V } from './sdf';

/** Hands of the family: the cook's distance-field hand (hands.ts) at a coarser grain, already joined to a stretch of forearm. Right hand, fingers toward -z, back +y, thumb on -x, forearm toward +z. */
type Curl = [number, number, number, number?];
interface Pose { fingers: [Curl, Curl, Curl, Curl]; thumb: [V, V, V]; }
export type HandShape = 'suelta' | 'vaso';
const POSES: Record<HandShape, Pose> = {
  suelta: { fingers: [[0.22, 0.34, 0.20, 0.10], [0.20, 0.36, 0.22, 0.02], [0.24, 0.40, 0.24, -0.06], [0.30, 0.42, 0.26, -0.16]], thumb: [[-0.043, -0.018, -0.043], [-0.060, -0.027, -0.069], [-0.064, -0.034, -0.095]] },
  // round a glass or a mate of about 35 mm radius standing against the palm
  vaso: { fingers: [[0.42, 0.78, 0.55, 0.03], [0.46, 0.80, 0.55, 0.0], [0.52, 0.82, 0.55, -0.03], [0.60, 0.84, 0.55, -0.08]], thumb: [[-0.034, -0.036, -0.036], [-0.030, -0.066, -0.050], [-0.022, -0.090, -0.072]] },
};
const MCP: V[] = [[-0.0245, 0.0035, -0.090], [-0.003, 0.0065, -0.094], [0.0175, 0.0045, -0.088], [0.0355, -0.0015, -0.078]];
const LEN: V[] = [[0.043, 0.026, 0.019], [0.047, 0.029, 0.020], [0.044, 0.027, 0.020], [0.034, 0.020, 0.018]];
const RAD = [[0.0102, 0.0090, 0.0081, 0.0068], [0.0104, 0.0092, 0.0083, 0.0070], [0.0098, 0.0087, 0.0078, 0.0066], [0.0087, 0.0075, 0.0067, 0.0057]] as const;
/** Forearm section (half width, half depth) at z metres from the wrist, adult man. */
export const foreR = (z: number): [number, number] => { const k = Math.max(0, z) / 0.25; return [0.0268 + 0.0185 * Math.pow(k, 0.9) * (k > 0.8 ? 1 - (k - 0.8) * 0.5 : 1), 0.0190 + 0.0210 * Math.pow(k, 0.8)]; };
/** Where the axis of a held glass passes, and the knuckle hinge. */
export const HOLD: V = [-0.004, -0.050, -0.076], KNUCKLES: V = [0.004, 0.000, -0.084];

export interface HandNet extends Net { tone: number[]; }
const cache = new Map<string, HandNet>();
export function handNet(shape: HandShape, q: number): HandNet {
  const key = shape + q, old = cache.get(key); if (old) return old; const pose = POSES[shape], cell = 0.0042 * q;
  const chains = pose.fingers.map((c, i) => { const s = c[3] ?? 0, j: V[] = [MCP[i]!]; let a = 0, up: V = [0, 1, 0]; for (let k = 0; k < 3; k++) { a += c[k] as number; const l = LEN[i]![k]!, f = Math.cos(a), p = j[k]!; j.push([p[0] - Math.sin(s) * f * l, p[1] - Math.sin(a) * l, p[2] - Math.cos(s) * f * l]); up = [-Math.sin(s) * Math.sin(a), Math.cos(a), -Math.cos(s) * Math.sin(a)]; } return { j, up, r: RAD[i]! as readonly number[] }; });
  const tj: V[] = [[-0.021, -0.008, -0.016], ...pose.thumb], td = norm(sub(tj[3]!, tj[2]!)), tUp = norm(cross(cross(td, norm(sub(tj[2]!, [0, -0.03, -0.085]))), td)); chains.push({ j: tj, up: tUp, r: [0.0165, 0.0128, 0.0108, 0.0086] });
  const field = (x: number, y: number, z: number): number => {
    let p = 1; for (let i = 0; i < 4; i++) { const m = MCP[i]!; p = smin(p, cone(x, y, z, [-0.013 + i * 0.0095, -0.002, -0.004], [m[0], m[1] - 0.003, m[2] + 0.002], 0.0165, 0.0128 - i * 0.0006), 0.014); }
    p = smin(p, cone(x, y, z, [-0.020, -0.010, -0.020], [-0.027, -0.016, -0.056], 0.0165, 0.0125), 0.014); p = smin(p, cone(x, y, z, [0.018, -0.008, -0.014], [0.029, -0.010, -0.062], 0.0160, 0.0125), 0.014); p = smin(p, cone(x, y, z, [-0.026, -0.008, -0.070], tj[1]!, 0.0075, 0.0085), 0.014);
    for (let i = 0; i < 4; i++) { const m = MCP[i]!; p = smin(p, cone(x, y, z, [-0.006 + i * 0.004, 0.0125, -0.010], [m[0], m[1] + 0.0080, m[2] + 0.004], 0.0016, 0.0030), 0.006); p = smin(p, Math.hypot(x - m[0], y - m[1] - 0.0035, z - m[2]) - 0.0100, 0.006); }
    const [rx, ry] = foreR(z), a = x / rx, b = y / ry, k0 = Math.hypot(a, b), k1 = Math.hypot(a / rx, b / ry), arm = Math.max(k1 < 1e-6 ? -ry : (k0 * (k0 - 1)) / k1, -0.012 - z, z - 0.100); p = smin(p, arm, 0.016);
    let d = p; for (let i = 0; i < 5; i++) { const c = chains[i]!; let f = 1; for (let k = 0; k < 3; k++) f = smin(f, cone(x, y, z, c.j[k]!, c.j[k + 1]!, c.r[k]!, c.r[k + 1]!), 0.0035); const o = i < 4 ? MCP[i]! : tj[1]!, near = Math.hypot(x - o[0], y - o[1], z - o[2]); d = smin(d, f, near < 0.030 ? 0.0100 * (1 - near / 0.030) + 0.0007 : 0.0007); }
    return d + (fbm3(x * 110, y * 110, z * 110, 2, 5) - 0.5) * 0.0006;
  };
  const g = nets(field, axis(-0.100, 0.066, cell), axis(-0.112, 0.036, cell), axis(-0.200, 0.106, 0.02 * q, [[-0.200, 0.004, cell]]), 0.005, 0.0006), tone: number[] = [];
  for (let i = 0; i < g.n; i++) {
    const x = g.pos[i * 3]!, y = g.pos[i * 3 + 1]!, z = g.pos[i * 3 + 2]!; let red = 0, nail = 0, dark = 0;
    for (const c of chains) { const t = c.j[3]!, d = norm(sub(t, c.j[2]!)), v = sub([x, y, z], t), al = v[0] * d[0] + v[1] * d[1] + v[2] * d[2], u = v[0] * c.up[0] + v[1] * c.up[1] + v[2] * c.up[2], s = Math.sqrt(Math.max(0, v[0] ** 2 + v[1] ** 2 + v[2] ** 2 - al * al - u * u)), r = c.r[3]!; if (u > 0) nail = Math.max(nail, ss(1.15, 0.75, Math.hypot((al - 0.001) / r, s / (r * 0.8)))); if (Math.hypot(...v) < r * 2.2) red = Math.max(red, 0.7 * ss(-0.006, 0.004, al)); for (let k = 1; k < 3; k++) { const j = c.j[k]!, l = Math.hypot(x - j[0], y - j[1], z - j[2]); red = Math.max(red, 0.7 * ss(c.r[k]! * 1.9, c.r[k]! * 0.9, l)); dark = Math.max(dark, 0.5 * ss(c.r[k]! * 1.5, c.r[k]! * 1.0, l)); } }
    for (const m of MCP) red = Math.max(red, 0.5 * ss(0.014, 0.004, Math.hypot(x - m[0], y - m[1] - 0.012, z - m[2]))); void ell; void dark; tone.push(red, nail);
  }
  const out = { ...g, tone }; cache.set(key, out); return out;
}
