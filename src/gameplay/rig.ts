import * as THREE from 'three/webgpu';
import type { View as ViewName } from '../ui/hud';
import { BOARD, FIREBOX, GRILL } from '../config/layout';

interface Shot { p: [number, number, number]; t: [number, number, number]; fov: number; bokeh: number; }
/** First-person stations. The head leans between them; nothing teleports. */
export const SHOTS: Record<ViewName | 'titulo' | 'corte' | 'brasero' | 'veredicto', Shot> = {
  parrilla: { p: [0.065, 1.39, 0.55], t: [0.055, 1.045, 0.005], fov: 42, bokeh: 1.9 },
  brasas: { p: [-0.10, 1.19, 0.86], t: [-0.16, 0.86, 0.02], fov: 46, bokeh: 2.0 },
  brasero: { p: [-0.60, 1.42, 0.66], t: [-0.72, 0.965, -0.02], fov: 42, bokeh: 1.4 },
  tabla: { p: [1.15, 1.52, 0.56], t: [1.19, 0.975, 0.035], fov: 46, bokeh: 1.8 },
  titulo: { p: [-0.10, 1.26, 0.74], t: [0.16, 1.02, -0.06], fov: 40, bokeh: 3.4 },
  veredicto: { p: [1.14, 1.20, 0.43], t: [1.13, 0.985, 0.0], fov: 36, bokeh: 3.4 },
  corte: { p: [1.03, 1.20, 0.40], t: [1.03, 0.99, 0.0], fov: 33, bokeh: 3.4 },
};
export class CameraRig {
  private p = new THREE.Vector3(); private t = new THREE.Vector3(); private vp = new THREE.Vector3(); private vt = new THREE.Vector3(); private fov = 42; private vf = 0;
  private lx = 0; private ly = 0; shot: keyof typeof SHOTS = 'titulo'; bokeh = 2; focus = 1; sens = 1; shake = 0; still = false;
  constructor(private cam: THREE.PerspectiveCamera) { this.snap(); }
  snap(): void { const s = SHOTS[this.shot]; this.p.set(...s.p); this.t.set(...s.t); this.fov = s.fov; this.bokeh = s.bokeh; this.vp.set(0, 0, 0); this.vt.set(0, 0, 0); this.vf = 0; }
  /** mx,my: cursor in -1..1, used as a slight look-around. */
  update(dt: number, time: number, mx: number, my: number, focusOn: THREE.Vector3 | null): void {
    const s0 = SHOTS[this.shot], fx = !focusOn ? 0 : this.shot === 'parrilla' ? Math.sign(mx) * Math.max(0, Math.abs(mx) - 0.12) * 0.32 : this.shot === 'corte' ? focusOn.x - 1.03 : 0, s = fx ? { ...s0, p: [s0.p[0] + fx, s0.p[1], s0.p[2]], t: [s0.t[0] + fx, s0.t[1], s0.t[2]] } : s0, k = 26, c = 2 * Math.sqrt(k) * 0.96, st = (x: number, v: number, g: number) => v + (k * (g - x) - c * v) * dt;
    for (const a of ['x', 'y', 'z'] as const) { const i = a === 'x' ? 0 : a === 'y' ? 1 : 2; this.vp[a] = st(this.p[a], this.vp[a], s.p[i]!); this.p[a] += this.vp[a] * dt; this.vt[a] = st(this.t[a], this.vt[a], s.t[i]!); this.t[a] += this.vt[a] * dt; }
    this.vf = st(this.fov, this.vf, s.fov); this.fov += this.vf * dt; this.bokeh += (s.bokeh - this.bokeh) * Math.min(1, dt * 3);
    const e = Math.min(1, dt * 4), q = this.still ? 0 : this.sens; this.lx += (mx * 0.055 * q - this.lx) * e; this.ly += (my * 0.035 * q - this.ly) * e;
    // breathing: slow sway of head height and pitch, never a loop you can count
    const b = this.still ? 0 : 1, br = Math.sin(time * 1.35) * 0.0028 * b, sw = (Math.sin(time * 0.43) + Math.sin(time * 0.71 + 1.3)) * 0.0022 * b; this.shake *= Math.exp(-dt * 5);
    this.cam.position.set(this.p.x + sw + this.lx * 0.35 + Math.sin(time * 61) * this.shake * 0.004, this.p.y + br - this.ly * 0.2 + Math.sin(time * 53) * this.shake * 0.004, this.p.z);
    _t.set(this.t.x + this.lx + sw * 0.6, this.t.y + br * 0.4 - this.ly, this.t.z); this.cam.lookAt(_t); if (Math.abs(this.cam.fov - this.fov) > 1e-3) { this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); }
    const d = this.cam.position.distanceTo(focusOn ?? this.t); this.focus += (d - this.focus) * Math.min(1, dt * 5);
  }
}
const _t = new THREE.Vector3(); void BOARD; void FIREBOX; void GRILL;
