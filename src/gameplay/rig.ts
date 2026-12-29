import * as THREE from 'three/webgpu';
import { fbm3 } from '../shared/rng';
import { calm } from '../ui/teclas';
import type { View as ViewName } from '../ui/hud';
import { BOARD, FIREBOX, GRILL } from '../config/layout';

/** Shots are framed for 16:9. In a narrower window keep the same width of view (taller picture) so nothing at the sides ends up under the HUD; capped so a portrait window does not turn into a fisheye. */
export const fitFov = (fov: number, aspect: number): number => aspect >= 16 / 9 ? fov : Math.min(72, 2 * Math.atan(Math.tan((fov * Math.PI) / 360) * (16 / 9) / aspect) * (180 / Math.PI));
interface Shot { p: [number, number, number]; t: [number, number, number]; fov: number; bokeh: number; }
/** First-person stations. The head leans between them; nothing teleports. */
export const SHOTS: Record<ViewName | 'titulo' | 'corte' | 'brasero' | 'veredicto' | 'camino' | 'mesa' | 'libre' | 'vistazo' | 'perro' | 'poner', Shot> = {
  parrilla: { p: [0.065, 1.39, 0.55], t: [0.055, 1.045, 0.005], fov: 42, bokeh: 1.9 },
  brasas: { p: [-0.10, 1.19, 0.86], t: [-0.16, 0.86, 0.02], fov: 46, bokeh: 2.0 },
  brasero: { p: [-0.60, 1.42, 0.66], t: [-0.72, 0.965, -0.02], fov: 42, bokeh: 1.4 },
  tabla: { p: [1.15, 1.52, 0.56], t: [1.19, 0.975, 0.035], fov: 46, bokeh: 1.8 },
  titulo: { p: [-0.10, 1.26, 0.74], t: [0.16, 1.02, -0.06], fov: 40, bokeh: 3.4 },
  camino: { p: [1.12, 1.52, 0.66], t: [1.12, 0.98, 0.0], fov: 50, bokeh: 1.6 },
  mesa: { p: [2.42, 1.50, -1.12], t: [3.30, 0.90, -2.50], fov: 46, bokeh: 1.4 },
  veredicto: { p: [1.14, 1.20, 0.43], t: [1.13, 0.985, 0.0], fov: 36, bokeh: 3.4 },
  corte: { p: [1.03, 1.20, 0.40], t: [1.03, 0.99, 0.0], fov: 33, bokeh: 3.4 },
  /** A glance over the right shoulder at the counter and the table: somebody is coming. */
  vistazo: { p: [0.72, 1.60, 1.02], t: [1.70, 0.95, -0.85], fov: 58, bokeh: 0.8 },
  // express, sending the meat over: the board and the grill's middle in one view, so the tongs carry each piece without the head turning
  poner: { p: [0.42, 1.56, 0.80], t: [0.42, 0.96, 0.0], fov: 60, bokeh: 0.8 },
  // over the counter's far edge toward the yard, where Pancho comes from
  perro: { p: [0.98, 1.55, 0.95], t: [1.92, 0.30, 0.04], fov: 58, bokeh: 0.8 },   // the counter's far edge and the open tiles to its right, where Pancho runs
  /** Debug and capture only: asador.look(p, t, fov) puts the camera anywhere. */
  libre: { p: [2.42, 1.50, -1.12], t: [3.30, 0.90, -2.50], fov: 40, bokeh: 0.6 },
};
/**
 * The express run on an upright phone. A shot framed for 16:9 shows half a grill there, so these stand further back and look down more steeply:
 * `t` lands in the middle of the picture, `from` is the way back to the eyes, `w` the metres that must fit across, `fov` the vertical angle.
 */
const TALL: Partial<Record<keyof typeof SHOTS, { t: [number, number, number]; from: [number, number, number]; w: number; fov: number }>> = {
  parrilla: { t: [-0.02, 0.93, -0.04], from: [0, 1, 0.66], w: 0.96, fov: 62 },   // wide enough that a ring on the leftmost piece is not cut
  brasas: { t: [-0.06, 0.88, -0.02], from: [0, 0.62, 1], w: 0.95, fov: 62 },
  tabla: { t: [1.06, 0.96, -0.02], from: [0, 1, 0.62], w: 0.74, fov: 58 },
  poner: { t: [0.66, 0.95, 0.02], from: [0, 1, 0.70], w: 1.12, fov: 62 },   // the right half of the grill and the board with what goes on, both whole
  vistazo: { t: [1.62, 1.00, -0.85], from: [-0.98, 0.72, 1.87], w: 1.75, fov: 62 },
};
export function tallShot(shot: keyof typeof SHOTS, aspect: number): Shot | null {
  const s = TALL[shot]; if (!s || aspect >= 1) return null; const k = s.w / 2 / (Math.tan((s.fov * Math.PI) / 360) * aspect) / Math.hypot(...s.from);
  return { p: [s.t[0] + s.from[0] * k, s.t[1] + s.from[1] * k, s.t[2] + s.from[2] * k], t: s.t, fov: s.fov, bokeh: SHOTS[shot].bokeh };
}
export class CameraRig {
  /** Set by the express run on a phone: upright screens get their own framing. */
  tall = false; private get station(): Shot { return (this.tall ? tallShot(this.shot, this.cam.aspect) : null) ?? SHOTS[this.shot]; }
  private p = new THREE.Vector3(); private t = new THREE.Vector3(); private vp = new THREE.Vector3(); private vt = new THREE.Vector3(); private fov = 42; private vf = 0;
  private lx = 0; private ly = 0; shot: keyof typeof SHOTS = 'titulo'; bokeh = 2; focus = 1; sens = 1; shake = 0; private kv = 0; private ky = 0; private step = 0; private roll = 0; /** No shake, sway, dips or roll: captures, and people whose system asks for less motion. */ still = calm();
  /** The head is swinging from one place to another. */
  get turning(): boolean { return this.vt.length() > 1.0; }   // a real swing, not the slow settling at the end
  constructor(private cam: THREE.PerspectiveCamera) { this.snap(); }
  snap(): void { const s = this.station; this.p.set(...s.p); this.t.set(...s.t); this.fov = s.fov; this.bokeh = s.bokeh; this.vp.set(0, 0, 0); this.vt.set(0, 0, 0); this.vf = 0; }
  /** Guided walk: `path` = [x, y, z, how far the eyes have turned toward the table 0..1]. */
  path(path: [number, number, number, number][], k: number): void {
    const u = Math.min(0.9999, k) * (path.length - 1), i = Math.floor(u), f = u - i, e = f * f * (3 - 2 * f), a = path[i]!, b = path[i + 1]!, m = a.map((v, j) => v + (b[j]! - v) * e) as [number, number, number, number], w = m[3], S = SHOTS.camino;
    S.p = [m[0], m[1], m[2]]; const ahead = SHOTS.mesa.t; S.t = [(m[0] + 0.25 * (1 - w)) * (1 - w) + ahead[0] * w, 0.98 * (1 - w) + 0.88 * w, (m[2] - 0.7) * (1 - w) + ahead[2] * w];
  }
  /** A thump through the counter: the head dips and settles. `v` in m/s, 0.05 is a light tap. */
  kick(v: number): void { this.kv -= v; }
  /** mx,my: cursor in -1..1, used as a slight look-around. */
  update(dt: number, time: number, mx: number, my: number, focusOn: THREE.Vector3 | null): void {
    const s0 = this.station, fx = !focusOn ? 0 : this.shot === 'parrilla' ? Math.sign(mx) * Math.max(0, Math.abs(mx) - 0.12) * 0.32 : this.shot === 'corte' ? focusOn.x - 1.03 : 0, s = fx ? { ...s0, p: [s0.p[0] + fx, s0.p[1], s0.p[2]], t: [s0.t[0] + fx, s0.t[1], s0.t[2]] } : s0, k = 26, c = 2 * Math.sqrt(k) * 0.96, st = (x: number, v: number, g: number) => v + (k * (g - x) - c * v) * dt;
    for (const a of ['x', 'y', 'z'] as const) { const i = a === 'x' ? 0 : a === 'y' ? 1 : 2; this.vp[a] = st(this.p[a], this.vp[a], s.p[i]!); this.p[a] += this.vp[a] * dt; this.vt[a] = st(this.t[a], this.vt[a], s.t[i]!); this.t[a] += this.vt[a] * dt; }
    this.vf = st(this.fov, this.vf, s.fov); this.fov += this.vf * dt; this.bokeh += (s.bokeh - this.bokeh) * (1 - Math.exp(-dt * 3));
    const e = (1 - Math.exp(-dt * 4)), q = this.still ? 0 : this.sens; this.lx += (mx * 0.055 * q - this.lx) * e; this.ly += (my * 0.035 * q - this.ly) * e;
    // breathing: slow sway of head height and pitch, never a loop you can count
    const b = this.still ? 0 : 1, br = Math.sin(time * 1.35) * 0.0028 * b, sw = (Math.sin(time * 0.43) + Math.sin(time * 0.71 + 1.3)) * 0.0022 * b; this.shake = Math.max(0, Math.min(1, this.shake) - dt * 1.6); const tr = this.still ? 0 : this.shake * this.shake, nz = (k: number) => (fbm3(time * 15, k * 9.7, 0, 2, 3) - 0.5) * 2;
    this.cam.position.set(this.p.x + sw + this.lx * 0.35 + nz(1) * tr * 0.006, this.p.y + br - this.ly * 0.2 + nz(2) * tr * 0.006, this.p.z);
    // weight changes: dip after a thump, steps while walking along the counter, lean into the move
    if (!this.still) { const h = Math.min(dt, 0.033) / 2; for (let i = 0; i < 2; i++) { this.kv += (-260 * this.ky - 11 * this.kv) * h; this.ky += this.kv * h; } const w = Math.hypot(this.vp.x, this.vp.z), g = Math.min(1, w / 0.7); this.step += w * dt * 7.5; this.cam.position.y += this.ky - Math.abs(Math.sin(this.step)) * 0.011 * g; this.cam.position.x += Math.cos(this.step) * 0.004 * g; this.roll += (-this.vp.x * 0.016 - this.roll) * (1 - Math.exp(-dt * 7)); } else { this.ky = this.kv = this.roll = 0; }
    _t.set(this.t.x + this.lx + sw * 0.6, this.t.y + br * 0.4 - this.ly, this.t.z); this.cam.lookAt(_t); this.cam.rotateZ(this.roll + nz(3) * tr * 0.03); this.cam.rotateX(nz(4) * tr * 0.015); const fov = this.tall && this.cam.aspect < 1 && TALL[this.shot] ? this.fov : fitFov(this.fov, this.cam.aspect); if (Math.abs(this.cam.fov - fov) > 1e-3) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); }
    const d = this.cam.position.distanceTo(focusOn ?? this.t); this.focus += (d - this.focus) * (1 - Math.exp(-dt * 5));
  }
}
const _t = new THREE.Vector3(); void BOARD; void FIREBOX; void GRILL;
