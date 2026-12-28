import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { View } from '../render/view';
import type { Hud } from '../ui/hud';
import type { AudioEngine } from '../audio/engine';
import type { CameraRig } from './rig';
import { FIREBOX, GRILL } from '../config/layout';
import { INFO, cap, isReady, lo, the } from './cuts';
import type { Cut } from './piece';
import { NAMES, type CharacterId } from './dialogue/types';
import { clamp, Rng } from '../shared/rng';

export type EventKind = 'rueda' | 'humo' | 'manoteo' | 'pelota' | 'llovizna' | 'suegro' | 'abuela';
/** What an event may touch. The game owns the pieces; events only ask. */
export interface Stage {
  view: View; hud: Hud; rig: CameraRig; audio: AudioEngine | null; cuts: Cut[]; held: Cut | null; grillY: number; tableView: boolean;
  lose(c: Cut, who: 'pancho' | 'tincho'): void; nudge(c: Cut): void; note(t: string): void; rain(k: number): void;
  /** A flare-up is burning right now. */
  flaring: boolean;
}
/** What the table brings: its own trouble first, then the rest, and who is there to say things. */
export interface Bill { first: EventKind; kinds: readonly EventKind[]; cast: readonly CharacterId[] }
interface Pace { first: number; gap: [number, number]; kinds: EventKind[] }
const PACE: Record<'facil' | 'normal' | 'dificil', Pace> = {
  facil: { first: 150, gap: [130, 190], kinds: ['humo', 'pelota'] }, normal: { first: 95, gap: [70, 115], kinds: ['humo', 'pelota', 'rueda', 'manoteo', 'llovizna'] }, dificil: { first: 60, gap: [42, 75], kinds: ['humo', 'pelota', 'rueda', 'manoteo', 'llovizna'] },
};
const BALL_R = 0.105;

/**
 * Paces trouble: calm, problem, relief. One thing at a time, never two losses in a row, nothing while a piece is burning or the player is already in trouble.
 * Every event is announced, gives a fair window to react, and can be beaten.
 */
export class EventDirector {
  active: EventKind | null = null; private t = 0; private next: number; private rng: Rng; private last: EventKind | null = null; private losses = 0; private target: Cut | null = null; private phase = 0; private lastLost = false;
  private ball: THREE.Mesh; private p = new THREE.Vector3(); private v = new THREE.Vector3(); private hits = 0; private puffT = 0; readonly log: EventKind[] = [];
  /** Points the table's own trouble left on the verdict: Don Héctor watching, the abuela's picada. Small, so nothing is lost or won on it alone. */
  bonus = 0; readonly said: string[] = []; private flipping = new Set<Cut>(); private sins = 0; private onTable = 0; private bill: Bill; /** tries at the table's own trouble that found no moment for it: after a few the others may come */ private waited = 0;
  constructor(seed: number, private level: keyof typeof PACE, view: View, bill?: Bill) {
    this.bill = bill ?? { first: 'pelota', kinds: PACE[level].kinds, cast: ['vieja', 'viejo', 'ruben', 'abuela', 'tincho', 'caro', 'primo', 'pancho'] };
    this.rng = new Rng(seed * 101 + 13); this.next = PACE[level].first + this.rng.next() * 20;
    const old = view.scene.getObjectByName('pelota') as THREE.Mesh | undefined; this.ball = old ?? makeBall(view); this.ball.visible = false; if (!old) view.scene.add(this.ball);
  }
  /** `calm`: nothing on fire, nobody holding food over it. Real seconds. */
  update(dt: number, S: Stage, cooking: boolean, calm: boolean): void {
    if (this.active) { this.t += dt; this[this.active](dt, S); return; }
    if (!cooking) return; this.next -= dt; if (this.next > 0 || !calm || S.held) return;
    // the table's own trouble always comes first; after it, what this table can bring, gentler on the easy setting
    this.waited += this.log.includes(this.bill.first) ? 0 : 1; const B = this.bill, firstDone = this.log.includes(B.first) || this.waited > 25, pool = firstDone ? B.kinds.filter((k) => this.level !== 'facil' || (k !== 'rueda' && k !== 'manoteo') || k === B.first) : [B.first];
    /* a guest's own scene twice at most: the third time it is a chore, not a surprise */ const can = pool.filter((k) => (k !== this.last || pool.length === 1) && !((k === 'suegro' || k === 'abuela') && this.log.filter((q) => q === k).length >= 2) && this.possible(k, S) && !(this.lastLost && (k === 'rueda' || k === 'manoteo'))); if (!can.length) { this.next = 8; return; }
    this.start(can[this.rng.int(can.length)]!, S);
  }
  start(k: EventKind, S: Stage): void { this.active = k; this.last = k; this.t = 0; this.phase = 0; this.hits = 0; this.puffT = 0; this.log.push(k); this.lastLost = false; if (k === 'rueda') this.beginRoll(S); else if (k === 'manoteo') this.beginGrab(S); else if (k === 'pelota') this.beginBall(S); else if (k === 'llovizna') this.beginRain(S); else if (k === 'suegro') this.beginWatch(S); else if (k === 'abuela') this.beginPicada(S); else this.beginSmoke(S); }
  /** Ends whatever is running, from outside (the meal is served). */
  stop(): void { if (this.active) this.end(); }
  private end(): void { this.active = null; this.target = null; this.ball.visible = false; const [a, b] = PACE[this.level].gap; this.next = a + (b - a) * this.rng.next(); }
  private possible(k: EventKind, S: Stage): boolean {
    if (k === 'suegro') return S.cuts.some((c) => c.pose.place === 'parrilla') && !S.flaring;
    if (k === 'abuela') return S.cuts.some((c) => c.pose.place === 'parrilla' && (isReady(c.kind, c.stats) || c.grilled > 70)) && !S.cuts.some((c) => c.pose.place !== 'parrilla' && c.grilled === 0);   // once everything has been on the fire
    if (k === 'pelota' && !this.bill.cast.includes('primo')) return false;
    if (this.losses >= 2 && (k === 'rueda' || k === 'manoteo')) return false; if (k === 'rueda') return !S.tableView && this.rollers(S).length > 0; if (k === 'manoteo') return this.tasty(S).length > 0 && S.cuts.length > 2; if (k === 'llovizna') return !this.log.includes('llovizna') && S.cuts.some((c) => c.pose.place === 'parrilla'); return !S.tableView;
  }
  private rollers(S: Stage): Cut[] { return S.cuts.filter((c) => c.pose.place === 'parrilla' && (c.kind === 'chorizo' || c.kind === 'morcilla') && c.flipT < 0 && c.grilled > 20 && S.cuts.length > 1 && Math.abs(Math.sin(c.pose.yaw)) < 0.6); }
  private tasty(S: Stage): Cut[] { return S.cuts.filter((c) => c.cooked && c.pose.place === 'tabla' && !INFO[c.kind].beef && c.kind !== 'provoleta'); }
  private say(S: Stage, who: CharacterId, text: string): void { if (!this.bill.cast.includes(who)) return; this.said.push(text); S.hud.say({ who: NAMES[who], text, interrupt: true }); }

  // ---- a sausage starts to roll toward the edge
  private beginRoll(S: Stage): void { const l = this.rollers(S); this.target = l.reduce((a, c) => (c.sz.x > a.sz.x ? c : a)); S.note(`¡Se va rodando ${the(this.target.kind)}! Agarra${lo(this.target.kind)} con la pinza.`); }
  private rueda(dt: number, S: Stage): void {
    const c = this.target!; if (S.held === c) { this.say(S, 'tincho', 'Uf. Ese era el mío.'); return this.end(); } if (c.pose.place !== 'parrilla') return this.end();
    // it wobbles first, then goes; about four seconds from the first wobble to the grass
    const go = clamp((this.t - 0.9) / 1.6), edge = GRILL.z1 + 0.03; if (this.t < 0.9) { c.sz.x = c.pose.z + Math.sin(this.t * 14) * 0.004; return; }
    c.pose.z += dt * (0.035 + 0.17 * go * go); c.pose.x += dt * 0.01; c.sz.set(c.pose.z); c.sx.set(c.pose.x); c.roll += (dt * (0.035 + 0.17 * go * go)) / (c.spec.width * 0.5);
    if (c.pose.z > edge) { this.losses++; this.lastLost = true; S.lose(c, 'pancho'); this.end(); }
  }
  // ---- wind turns the smoke round into the cook's face
  private beginSmoke(S: Stage): void { S.audio?.play('soplar', 0, 1.2, 0.2, 1); this.say(S, 'ruben', 'Te sigue porque sos feo. Es científico.'); }
  private humo(dt: number, S: Stage): void {
    const cam = S.view.camera.position, k = Math.sin(Math.PI * clamp(this.t / 7)); this.puffT -= dt; if (this.puffT < 0) { this.puffT = 0.07; const x = cam.x + this.rng.gauss() * 0.22, y = cam.y - 0.30 + this.rng.gauss() * 0.10, z = cam.z - 0.42 + this.rng.gauss() * 0.10; S.view.vfx.puff(x, y, z, 0.34 * k, 0.16, 0.18, 0.1); }
    S.view.post.sting.value = Math.max(S.view.post.sting.value, 0.10 * k); if (this.t > 7) { this.end(); }
  }
  // ---- a passing drizzle: the open coals lose heat for a minute; gathering them and lowering the grill keeps the cooking going
  private beginRain(S: Stage): void { S.note('Empieza a lloviznar: las brasas pierden calor. Juntalas debajo de la carne y bajá un poco la parrilla.'); this.say(S, 'abuela', '¿Llueve? Traigan la ropa. Y la carne no, que siga.'); }
  private llovizna(_dt: number, S: Stage): void {
    const T = 75, k = clamp(this.t / 8) * clamp((T - this.t) / 12); S.rain(k);
    if (this.t > T) { S.rain(0); this.say(S, 'viejo', 'Paró. Ni se mojó el fuego, mirá.'); this.end(); }
  }
  // ---- somebody "just tasting" from the board
  private beginGrab(S: Stage): void { const l = this.tasty(S); this.target = l[this.rng.int(l.length)]!; S.note('Alguien anda cerca de la tabla. Pegá una mirada (E).'); S.audio?.play('click'); }
  private manoteo(_dt: number, S: Stage): void {
    const c = this.target!; if (c.pose.place !== 'tabla' || S.held === c) return this.end();
    if (S.tableView) { this.say(S, 'tincho', 'Estaba controlando la calidad. Pasó el control.'); return this.end(); }
    if (this.t > 8) { this.losses++; this.lastLost = true; S.lose(c, 'tincho'); this.end(); }
  }
  // ---- Don Héctor comes to the grill to watch: forty seconds in which a second turn or a flare-up costs, and keeping calm pays
  private beginWatch(S: Stage): void {
    this.sins = 0; this.flipping = new Set(S.cuts.filter((c) => c.flipT >= 0));
    S.note('Don Héctor se acerca a mirar. Mientras esté al lado: a lo sumo una vuelta por pieza y ni una llamarada. Medio minuto, nada más.');
    this.say(S, 'suegro', this.log.filter((k) => k === 'suegro').length > 1 ? 'Vuelvo un ratito. No me hagas caso.' : 'A ver, a ver. Seguí, como si yo no estuviera.');
  }
  private turned = new Map<Cut, number>();
  private suegro(_dt: number, S: Stage): void {
    if (this.phase === 0) { this.phase = 1; this.turned.clear(); }
    for (const c of S.cuts) { if (c.flipT >= 0 && !this.flipping.has(c)) { this.flipping.add(c); const n = (this.turned.get(c) ?? 0) + 1; this.turned.set(c, n); if (n === 2) { this.sins++; this.say(S, 'suegro', this.sins > 1 ? 'Otra vez. La carne no es un panqueque, querido.' : 'Dos vueltas en un minuto. Mm.'); } } else if (c.flipT < 0) this.flipping.delete(c); }
    if (S.flaring && this.phase === 1) { this.phase = 2; this.sins++; this.say(S, 'suegro', '¿Eso que se prendió era la grasa o era tu futuro?'); }
    if (this.t > 32) { const ok = this.sins === 0; this.bonus += ok ? 0.3 : -0.2 * Math.min(2, this.sins); this.say(S, 'suegro', ok ? 'Bien. No le toqué nada y no hizo falta. Me vuelvo a la mesa.' : 'Bueno. Ya vamos a hablar en la mesa.'); this.end(); }
  }
  // ---- the abuela wants something to pick at: anything cooked on the board within a minute and a half
  private beginPicada(S: Stage): void {
    this.onTable = S.cuts.filter((c) => c.pose.place === 'tabla' && c.cooked && isReady(c.kind, c.stats)).length;
    S.note('La abuela pide algo para picar. Pasá a la tabla algo que ya esté hecho en la parrilla. Tenés un minuto y medio.');
    this.say(S, 'abuela', '¿Para picar no hay nada? Un chorizo, una morcilla, lo que sea. A mi edad se come de a poco y seguido.');
  }
  private abuela(_dt: number, S: Stage): void {
    if (S.cuts.filter((c) => c.pose.place === 'tabla' && c.cooked && isReady(c.kind, c.stats)).length > this.onTable) { this.bonus += 0.25; this.say(S, 'abuela', '¡Eso! Dios te bendiga las manos. Seguí, seguí, que yo pico.'); return this.end(); }
    if (this.t > 90) { this.bonus -= 0.2; this.say(S, 'abuela', 'Bueno. Me como un pancito. Duro, pero pancito.'); this.end(); }
  }
  // ---- the ball
  private beginBall(S: Stage): void {
    this.ball.visible = true; this.p.set(3.4, 0.5, -1.9); const x = this.rng.range(GRILL.x0 + 0.15, GRILL.x1 - 0.1), T = 1.05, y = S.grillY + BALL_R; this.v.set((x - this.p.x) / T, (y - this.p.y + 4.9 * T * T) / T, (0.0 - this.p.z) / T); this.say(S, 'primo', '¡Cuidadoooo!');
  }
  private pelota(dt: number, S: Stage): void {
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n, spin = this.v.length() / BALL_R;
    for (let i = 0; i < n; i++) {
      this.v.y -= 9.8 * h; this.p.addScaledVector(this.v, h); const over = this.p.x > GRILL.x0 && this.p.x < GRILL.x1 && Math.abs(this.p.z) < GRILL.z1 + 0.05, fl = over ? S.grillY + BALL_R : BALL_R;
      if (this.p.z > GRILL.z0 && this.p.z < FIREBOX.z1 && this.v.z > 0 && this.hits === 0 && !over && this.p.x < FIREBOX.x1 + 0.2) this.p.z = Math.min(this.p.z, 0);
      if (this.p.y < fl && this.v.y < 0) { const sp = -this.v.y; this.p.y = fl; this.v.y = sp * 0.55; this.v.x *= 0.7; this.v.z *= 0.6; if (over && sp > 0.7) this.bang(S, sp); }
      if (this.hits && this.p.z < 0.2) this.v.z += 1.4 * h;
    }
    this.ball.position.copy(this.p); this.ball.rotateOnWorldAxis(_ax.set(this.v.z, 0, -this.v.x).normalize(), spin * dt * 0.6);
    if (this.t > 4.2) { this.end(); }
  }
  private bang(S: Stage, sp: number): void {
    const first = !this.hits++; S.rig.kick(0.10); S.rig.shake = Math.max(S.rig.shake, clamp(sp / 5)); S.audio?.play('apoyar', this.p.x, S.grillY, this.p.z, 1); S.view.vfx.spark(this.p.x, FIREBOX.floorY + 0.1, this.p.z, first ? 60 : 14, 1.2);
    for (const c of S.cuts) if (c.pose.place === 'parrilla' && c.flipT < 0 && c !== S.held) { const d = Math.hypot(c.sx.x - this.p.x, c.sz.x - this.p.z), k = clamp(1.2 - d * 1.6) * clamp(sp / 4); if (k <= 0) continue; c.lift.v += 0.9 * k; c.slapped = false; c.squash.v += 3 * k; if (first) { c.pose.yaw += (this.rng.next() - 0.5) * 0.7 * k; S.nudge(c); } }
    if (first) this.say(S, 'primo', this.rng.next() < 0.5 ? '¡Perdón! ¡Fue al ángulo!' : 'Le dio sabor. A pelota, pero sabor.'); 
  }
  /** Line for a piece that is gone. */
  static lostLine(c: Cut, who: 'pancho' | 'tincho'): { who: CharacterId; text: string } { return who === 'tincho' ? { who: 'tincho', text: `${cap(the(c.kind))} estaba perfect${INFO[c.kind].art === 'el' ? 'o' : 'a'}. Te lo digo con conocimiento.` } : { who: 'tincho', text: `¿Se cayó algo? Yo no vi nada. Pancho sí.` }; }
}
const _ax = new THREE.Vector3();
/** An old leather ball: thirty-two panels from the nearest of twelve pentagon centres, scuffed. */
function makeBall(v: View): THREE.Mesh {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const T = TSL as any, { vec3, float, mix, smoothstep, positionGeometry, texture, max } = T, m = v.mats, d = positionGeometry.normalize(), f = (1 + Math.sqrt(5)) / 2, l = Math.hypot(1, f);
  let a = float(0); for (const s of [1, -1]) for (const c of [[0, 1, f * s], [1, f * s, 0], [f * s, 0, 1]] as const) a = max(a, d.dot(vec3(c[0] / l, c[1] / l, c[2] / l)).abs());
  const n = texture(m.noise.tile, positionGeometry.xy.mul(9).add(positionGeometry.z.mul(5))).r, fine = texture(m.noise.fine, positionGeometry.xz.mul(5)).r, dark = smoothstep(0.928, 0.934, a), seam = smoothstep(0.006, 0.001, a.sub(0.931).abs());
  const mat = m.make({ color: mix(mix(vec3(0.62, 0.58, 0.50), vec3(0.028, 0.027, 0.027), dark), vec3(0.16, 0.10, 0.05), smoothstep(0.52, 0.72, n).mul(0.75)).mul(mix(float(0.7), 1.15, fine)).mul(seam.mul(0.7).oneMinus()), rough: float(0.55) });
  const o = new THREE.Mesh(new THREE.IcosahedronGeometry(BALL_R, 5), mat); o.castShadow = o.receiveShadow = true; o.name = 'pelota'; o.frustumCulled = false; return o;
}
