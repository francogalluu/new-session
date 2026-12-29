import * as THREE from 'three/webgpu';
import { asset } from '../render/ligero';
import { tsl, type N } from '../render/tsl';
import type { Materials } from '../render/materials';
import { SUN_DIR } from '../render/lighting';
import { BRASERO, FIREBOX, GRILL } from '../config/layout';
import type { Snapshot } from '../shared/protocol';
import { Rng } from '../shared/rng';
import { Tongues, type Hearth } from './tongues';
import { Columns, Film, Puffs } from './smoke';
import { Sparks } from './sparks';
const { vec2, vec3, float, mix, smoothstep, positionWorld, cameraPosition, uniform, dot } = tsl;

const PUFFS = 64, SPARKS = 260, FLARES = 3, RAIN = 1400, PER = 2, MEATS = 8, WOOD = MEATS * PER, IDLE = WOOD + 2;
/** Scales printed by tools/fuego/humo_atlas.py. */
const COLUMN = { tau: 0.0495, step: 0.0323 }, BREATH = { step: 0.08199 };
/** Where the logs lie in the basket when nobody says better. */
const BASKET = { x: (BRASERO.x0 + BRASERO.x1) / 2, z: (BRASERO.z0 + BRASERO.z1) / 2 };

/** Transparent effects, rendered at reduced resolution after TAA and composited premultiplied. */
export class Vfx {
  readonly scene = new THREE.Scene();
  readonly wind = new THREE.Vector3(-0.10, 0, 0.05);
  private flares = Array.from({ length: FLARES }, () => ({ s: 0, x: 0, z: 0 })); private small = 0; private hearths: Hearth[] = [];
  /** The fire itself. It belongs to the main scene, where it is drawn sharp; the rest of this class lives in the reduced one. */
  readonly fire: Tongues;
  /** Burning logs as they lie in the picture; the yard keeps it up to date. */
  wood: readonly Hearth[] = [];
  /** Standing smoke over the meat and the logs, single breaths of it, and everything small that flies. */
  readonly columns: Columns; readonly puffs: Puffs; readonly sparks: Sparks; private flick = 0; private spans = new Map<number, number>();
  private rng = new Rng(4242); smokeScale = 1;
  /** Drizzle, 0..1, set by the game. The streaks live in the main scene so the table and the grill hide them. */
  rain = 0; readonly rainMesh: THREE.LineSegments; private rainP: Float32Array; private uRain = uniform(0); private rainAt = new THREE.Vector3();

  /** viewZ: linear view-space depth (negative) of the opaque scene at screenUV. */
  constructor(private mats: Materials, time: N, sceneViewZ: N, steps: number) {
    this.fire = new Tongues(mats, time, sceneViewZ, steps > 30 ? 120 : 84);
    const gobo = (p: N) => this.gobo(p);
    this.columns = new Columns(new Film(asset('vfx/humo_columna.webp'), COLUMN.tau, COLUMN.step, false), sceneViewZ, time, mats.noise.tile, gobo, IDLE + 1); this.puffs = new Puffs(new Film(asset('vfx/humo_bocanada.webp'), 1, BREATH.step, false), sceneViewZ, gobo, PUFFS); this.sparks = new Sparks(sceneViewZ, this.rng, SPARKS); this.scene.add(this.columns.mesh, this.puffs.mesh, this.sparks.mesh);
    { // drizzle: fine streaks in a box that follows the camera, wrapped so it never runs out
      const n = RAIN, g2 = new THREE.BufferGeometry(); this.rainP = new Float32Array(n * 6); for (let i = 0; i < n; i++) { const x = this.rng.range(-2, 2), y = this.rng.range(-0.5, 3), z = this.rng.range(-2, 2); this.rainP.set([x, y, z, x, y, z], i * 6); }
      g2.setAttribute('position', new THREE.BufferAttribute(this.rainP, 3).setUsage(THREE.DynamicDrawUsage)); const lm = new THREE.LineBasicNodeMaterial(); lm.transparent = true; lm.depthWrite = false; lm.fog = false;
      lm.colorNode = vec3(0.62, 0.66, 0.70); lm.opacityNode = this.uRain.mul(0.45).mul(smoothstep(0.3, 1.2, positionWorld.sub(cameraPosition).length())); this.rainMesh = new THREE.LineSegments(g2, lm); this.rainMesh.frustumCulled = false; this.rainMesh.visible = false; this.rainMesh.renderOrder = 4;
    }
  }
  private gobo(p: N): N {
    const s = SUN_DIR, a = new THREE.Vector3(0, 1, 0).cross(s).normalize(), b = s.clone().cross(a), q = vec2(dot(p, vec3(a.x, a.y, a.z)), dot(p, vec3(b.x, b.y, b.z))), tile = this.mats.noise.tile;
    const n1 = tsl.texture(tile, q.mul(0.21).add(vec2(0.13, 0.41))).level(3).r, n2 = tsl.texture(tile, q.mul(0.62)).level(2.6).g; return mix(float(0.16), 1, smoothstep(0.31, 0.50, n1.mul(0.75).add(n2.mul(0.35))));
  }
  /** One breath of smoke: opacity `dens`, first width `size`, rising at `up` m/s. */
  puff(x: number, y: number, z: number, dens: number, size: number, up = 0.35, warm = 0): void {
    const r = this.rng; this.puffs.add({ life: r.range(2.2, 4.2), x, y, z, vx: r.gauss() * 0.02, vy: up * r.range(0.8, 1.25), vz: r.gauss() * 0.02, size: size * 1.3, grow: r.range(0.12, 0.22), seed: r.next(), dens, warm });
  }
  spark(x: number, y: number, z: number, n: number, v: number): void { this.sparks.spark(x, y, z, n, v); }
  /** Coarse salt leaving the fingers at (x,y,z), landing at height `floor`. */
  salt(x: number, y: number, z: number, n: number, floor: number): void { this.sparks.salt(x, y, z, n, floor); }

  /** Mean side of a piece, metres. The skin maps have about 400 texels per metre whatever the cut. */
  private span(id: number, skin: Uint8Array | null): number { if (skin) this.spans.set(id, Math.sqrt(skin.length / 8) / 400); return this.spans.get(id) ?? 0.3; }
  update(dt: number, t: number, s: Snapshot): void {
    const r = this.rng, H = this.hearths; H.length = 0;
    /* a young fire is mostly flame for its size: the sim's level climbs slowly, so the picture shows it on a gentler curve or the first minute reads as glowing sticks with nothing on them */
    const show = (l: number): number => (l > 0.03 ? Math.min(1, Math.pow(l, 0.55)) : 0);
    for (const w of this.wood) H.push({ ...w, level: show(w.level) });
    // paper and sticks burn at the bottom of the basket
    this.small += (s.fire.small - this.small) * Math.min(1, dt * 3); if (this.small > 0.03) for (let k = 0; k < 3; k++) H.push({ x: BASKET.x + (k - 1) * 0.085, y: BRASERO.barsY + 0.035, z: BASKET.z + (k % 2 ? 0.05 : -0.04), yaw: k, half: 0.07, level: show(this.small), size: 0.80 });
    for (let i = 0; i < FLARES; i++) { const f = this.flares[i]!, src = s.flares[i]; f.s += ((src ? src.s : 0) - f.s) * Math.min(1, dt * 7); if (src) { f.x = src.x; f.z = src.z; } /* burning fat leaps from the embers up through the bars: tall enough to lick the meat, or the player hears the warning and sees nothing */ if (f.s > 0.02) H.push({ x: f.x, y: FIREBOX.floorY + 0.035, z: f.z, yaw: i * 1.3, half: 0.075, level: show(Math.min(1, f.s * 0.95)), size: 1.9 }); }
    this.fire.update(dt, this.wind, H);
    for (const e of s.events) {
      if (e.type === 'drip') { this.puff(e.x, FIREBOX.floorY + 0.06, e.z, 0.10 + 0.18 * e.s, 0.05, 0.45, 1); }
      else if (e.type === 'pop' || e.type === 'spark') this.spark(e.x, e.y, e.z, 2 + ((e.s * 9) | 0), 0.7 + e.s * 0.6);
      else if (e.type === 'flare') this.spark(e.x, FIREBOX.floorY + 0.07, e.z, 10, 1);
    }
    // steady smoke: a thin veil off every piece, more where it burns; grey and heavy when fat catches fire
    const K = this.smokeScale, G = FIREBOX.floorY + s.grillH, gust = 1 + 0.6 * Math.sin(t * 0.5) + 0.3 * Math.sin(t * 1.27 + 1), wx = this.wind.x * gust, wz = this.wind.z * gust; let on = 0;
    s.meats.forEach((m, i) => {
      if (m.pose.place !== 'parrilla' || i >= MEATS) return; on++; const q = m.stats, burnt = (q.charArea[0] + q.charArea[1]) / 2, big = Math.min(1.2, 0.30 + 2.1 * this.span(m.id, m.skinA)), half = 0.10 * big; let near = 0; for (const f of s.flares) near = Math.max(near, f.s * Math.exp(-((f.x - m.pose.x) ** 2 + (f.z - m.pose.z) ** 2) / 0.03));
      const dens = (1.1 + 1.6 * m.rates.evap + 14 * m.rates.smoke + 18 * burnt + 13 * near) * K, soot = Math.min(1, 0.7 * near + 1.1 * burnt), c = Math.cos(m.pose.yaw), n = Math.sin(m.pose.yaw);
      for (let k = 0; k < PER; k++) { const d = k ? half : -half; this.columns.set(i * PER + k, m.pose.x + d * c, G + 0.004, m.pose.z - d * n - 0.012 * k, big * (k ? 0.80 : 0.95), dens * (k ? 0.7 : 1), soot, 0.62 + 0.10 * k + 0.25 * near); }
    });
    // logs: clean fire hardly smokes; wood that is only getting hot, or paper, gives thick white smoke
    if (s.fire.lit) {
      let raw = 0, fl = s.fire.small * 0.6; for (const l of s.fire.logs) { raw += (1 - l.flame) * Math.max(0, 1 - l.burnt * 4); fl = Math.max(fl, l.flame); } const dens = (1.6 + 1.8 * fl + 9 * Math.min(1.6, raw * 0.6) * (1 - 0.6 * fl) + 7 * s.fire.small) * K, y = BRASERO.barsY + 0.05 + 0.34 * fl;
      if (raw + fl > 0.02) { this.columns.set(WOOD, BASKET.x - 0.05, y, BASKET.z - 0.03, 1.05, dens, 0.12, 0.95); this.columns.set(WOOD + 1, BASKET.x + 0.07, y - 0.03, BASKET.z + 0.04, 0.80, dens * 0.6, 0.12, 1.05); }
    }
    if (!on && s.fire.lit) this.columns.set(IDLE, (GRILL.x0 + GRILL.x1) / 2, G - 0.05, 0, 1.25, 0.6 * K, 0, 0.6);
    this.columns.update(dt, wx * 0.7, wz * 0.7, this.rainAt.x || this.rainAt.z ? this.rainAt : null); this.puffs.update(dt, t, wx, wz);
    // the fire ticks and spits on its own
    const F = s.fire.lit ? Math.max(s.bed.flame, 0.6 * s.fire.small) : 0; this.flick -= dt * (0.25 + 5 * F); if (s.fire.lit && this.flick < 0) { this.flick = -Math.log(1 - r.next() * 0.98); this.sparks.spark(BASKET.x + r.gauss() * 0.08, 0.97 + 0.05 * r.next(), BASKET.z + r.gauss() * 0.08, 1 + r.int(3), 0.7); if (r.next() < 0.10 * F) this.sparks.ash(BASKET.x + r.gauss() * 0.07, 1.08, BASKET.z + r.gauss() * 0.07); }
    this.sparks.update(dt, t, wx, wz, F);
    this.uRain.value = this.rain; this.rainMesh.visible = this.uRain.value > 0.01;
    if (this.rainMesh.visible) { const P = this.rainP, c = this.rainAt, vy = 3.2, len = 0.2, wx = this.wind.x * 4, wz = this.wind.z * 4; for (let i = 0; i < RAIN; i++) { const o = i * 6; let x = P[o]! + wx * dt, y = P[o + 1]! - vy * dt, z = P[o + 2]! + wz * dt;
        if (y < -0.5) y += 3.5; x = c.x + ((((x - c.x + 2) % 4) + 4) % 4) - 2; z = c.z + ((((z - c.z + 2) % 4) + 4) % 4) - 2; P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = x - wx * len / vy; P[o + 4] = y + len; P[o + 5] = z - wz * len / vy; }
      (this.rainMesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true; }
  }
  /** Keeps the drizzle box around the viewer. */
  rainAround(p: THREE.Vector3): void { this.rainAt.set(p.x, 0, p.z); }
}
