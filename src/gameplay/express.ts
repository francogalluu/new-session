import * as THREE from 'three/webgpu';
import type { View } from '../render/view';
import type { AudioEngine } from '../audio/engine';
import type { SimClient } from '../sim/client';
import type { Snapshot } from '../shared/protocol';
import type { CutKind, Piece } from '../shared/cuts';
import { makeSpec } from '../shared/cuts';
import { BOARD, FIREBOX, GRILL } from '../config/layout';
import { clamp, Rng } from '../shared/rng';
import { isReady, judge } from './cuts';
import { freeSpot, ON_BOARD, ON_GRILL, type Cut } from './piece';
import type { CameraRig } from './rig';
import { NAMES, type CharacterId } from './dialogue/types';
import { ExpressHud, type Ring, type Tone } from '../ui/express';
import { propPart } from '../render/props';
import { Walker } from '../render/people/walker';
import { asset, light } from '../render/ligero';
import { sunday, type Sunday } from './domingos';

/**
 * The express asado: three or four minutes in which there is always something for the hands. Short steps, each with its mark at once;
 * trouble you can see coming and answer with a tap; a different mix every run. The meat and the fire are the same simulation as the long game.
 */
export type Beat = 'intro' | 'avivar' | 'poner' | 'cocinar' | 'chori' | 'fin';
/** What the game lends the express run. */
export interface Host {
  v: View; rig: CameraRig; sim: SimClient; audio: () => AudioEngine | null; cuts: Cut[];
  setView(w: 'parrilla' | 'brasas' | 'tabla'): void; setTool(t: 'pinza' | 'abanico' | 'sal' | 'cuchillo'): void; setSpeed(x: 1 | 2): void; crank(dh: number): void;
  send(c: Cut, place: 'parrilla' | 'tabla' | 'aire'): void; turn(c: Cut): void; lose(c: Cut): void; others(c: Cut, place: 'parrilla' | 'tabla'): Cut[]; restack(): void;
  floorOf(c: Cut): number; grillH(): number; aim(x: number, y: number): void; carry(c: Cut, to: { x: number; z: number; yaw: number }, done: () => void): void; dip(): void; fanStroke(): void; applause(): void; drink(): void; shot(k: 'parrilla' | 'tabla' | 'brasas' | 'vistazo' | 'perro' | 'poner'): void;
  /** The family's state for this frame: who talks, how they feel. */
  family(speaking: CharacterId | null, clap: number, laugh: number): void;
}
/** Pieces for a run: always chorizos for the choripán, and one or two others. The last SECOND go on halfway through. */
export const SECOND = 2;
export function expressOrder(seed: number, level = 3): Piece[] {
  const r = new Rng(seed * 17 + 5), kinds: CutKind[] = ['chorizo', 'chorizo', 'chorizo'], day = sunday(level);
  if (r.next() < 0.6 || day.mollejas) kinds.push(day.mollejas ? 'molleja' : 'morcilla');   // from the fourth Sunday the mollejas take the morcilla's place if (r.next() < 0.7 || kinds.length < 4) kinds.push('provoleta');
  if (day.bife) kinds.push('bife');   // from the second Sunday, a thin bife: it asks for its salt before the first turn
  // the second round, which waits on the counter: always a chorizo, and a morcilla or another chorizo
  kinds.push('chorizo', r.next() < 0.5 ? 'morcilla' : 'chorizo');
  return kinds.map((k, i) => ({ id: i, spec: k === 'bife' ? makeSpec(k, r, 0.95, { thickness: 0.022, fatCap: 0.014 }) : makeSpec(k, r) }));
}
type Trouble = 'pelota' | 'tincho' | 'pancho';
/** Where Pancho stands to put his paws on the counter's far edge (his paws land 18 cm ahead of him), and what he eyes. */
const DOG_X = 1.06, DOG_Z = -0.50, BOARD_FAR = new THREE.Vector3(1.02, 1.0, 0.0);
/** Pancho's way in: down the open tiles past the right end of the counter, then behind it. */
const DOG_ROUTE = [new THREE.Vector3(1.95, 0, -1.30), new THREE.Vector3(1.90, 0, -0.62)];
const DOG_END = new THREE.Vector3(1.84, 0, 0.02);   // up at the counter's right end, on the open tiles, where nothing hides him   // down the open tiles right of the counter, in sight
interface Face { start: number; t: number }
/** A roll for the choripán: toasted on the front of the grill, then waiting on the board for its chorizo. */
interface Bread { o: THREE.Object3D; mats: THREE.MeshStandardMaterial[]; base: THREE.Color[]; t: number; at: 'parrilla' | 'tabla' | 'chori' | 'ido'; x: number; z: number; tx: number; tz: number; y: number; id: number; burnt: number }
interface Gauge { v: number; dir: number; speed: number; zone: [number, number]; on: Cut | null; kind: 'chimi' | 'oregano' | 'sal'; t: number }
const COOK_MAX = 200, BOTH = 0.97, TOAST = 6.5, BALL_R = 0.105;
const GUESTS: CharacterId[] = ['viejo', 'vieja', 'ruben', 'abuela', 'tincho', 'caro', 'primo'];

export class Express {
  beat: Beat = 'intro'; private t = 0; private total = 0; private T = 0; readonly ui: ExpressHud; private rng: Rng;
  private rows: Record<string, number> = { 'El fuego': 0, 'A la parrilla': 0, 'Las vueltas': 0, 'El punto': 0, 'Los líos': 0, 'Choripanes': 0, 'Los pedidos': 0 };
  private max: Record<string, number> = { 'El fuego': 100, 'A la parrilla': 0, 'Las vueltas': 0, 'El punto': 0, 'Los líos': 0, 'Choripanes': 0, 'Los pedidos': 0 };
  private taps = 0; private faces = new Map<Cut, Face>(); private ready = new Map<Cut, number>(); private done = new Set<Cut>(); private oregano = false; private salted = false;
  /** Pieces in the tongs on their way to the grill, and the spot each goes to. */
  private going = new Map<Cut, number>();
  private plan: { at: number; kind: Trouble }[] = []; private trouble: { kind: Trouble; t: number; c: Cut | null; out: boolean } | null = null;
  private ball: THREE.Mesh | null = null; private bp = new THREE.Vector3(); private bv = new THREE.Vector3(); private bhit = false;
  private gauge: Gauge | null = null; private choris: Cut[] = []; private breads = 9; private rolls: Bread[] = []; private toastAt = 50 + 0; private toasting = false; private wave: Cut[] = []; private waveT = 0; private waveAt = 60; private waveState: 'espera' | 'poner' | 'listo' = 'espera'; private line: { who: CharacterId; until: number } | null = null; private laugh = 0; private clapT = -1;
  private readonly finger: boolean; readonly guests: CharacterId[]; private walker: Walker | null = null; private wish: { who: CharacterId; kind: 'oregano' | 'mucho' | 'poco'; text: string } | null = null;
  constructor(private h: Host, private seed: number, parent: HTMLElement, onAgain: () => void, onMenu: () => void, /** A finger on a phone: bigger controls, a pause button, and the hand steps back after each tap. */ onPause: (() => void) | null = null, /** Which Sunday this is: how busy and how quick. */ readonly day: Sunday = sunday(3), /** Keeps the record and moves to the next Sunday; what changed goes on the end screen. */ private onEnd: ((total: number, stars: number) => { record: boolean; best: number; news: string | null }) | null = null) {
    this.finger = !!onPause; this.rng = new Rng(seed * 7 + 3); this.ui = new ExpressHud(parent, onAgain, onMenu, onPause);
    const g = GUESTS.filter((id) => (!light.on || light.cast.includes(id)) && day.guests.includes(id)).sort(() => this.rng.next() - 0.5); this.guests = g.slice(0, 3 + this.rng.int(2)); if (!this.guests.includes('tincho')) this.guests[0] = 'tincho';
    // trouble: three or four, shuffled, never the same twice in a row, spaced so there is a breath between them
    const [t0, t1] = day.troubles, pool: Trouble[] = (['pelota', 'tincho', 'pancho', 'pelota', 'tincho', 'pancho', 'pelota', 'tincho', 'pancho'] as Trouble[]).sort(() => this.rng.next() - 0.5).slice(0, t0 + this.rng.int(t1 - t0 + 1));
    for (let i = 1; i < pool.length; i++) if (pool[i] === pool[i - 1]) [pool[i], pool[(i + 1) % pool.length]] = [pool[(i + 1) % pool.length]!, pool[i]!];
    let at = 14 + this.rng.range(0, 6); for (const k of pool) { this.plan.push({ at, kind: k }); at += day.gap + this.rng.range(0, 7); }
    { const W: { kind: 'oregano' | 'mucho' | 'poco'; text: string }[] = [{ kind: 'mucho', text: 'El mío, que chorree chimichurri.' }, { kind: 'poco', text: 'A mí poquito chimi, que después repito.' }, { kind: 'oregano', text: 'La provoleta con mucho orégano, como la hacía tu abuelo.' }];
      const can = W.filter((w) => w.kind !== 'oregano' || this.h.cuts.some((c) => c.kind === 'provoleta')), w = can[this.rng.int(can.length)]!, who = this.guests.filter((g) => g !== 'tincho')[this.rng.int(this.guests.length - 1)] ?? this.guests[0]!; this.wish = { who, ...w }; }
    h.v.people?.only([...this.guests, 'pancho']); void Walker.create(asset('models/people/tincho.glb'), 1.80, 'tincho', seed).then((w) => { this.walker = w; h.v.scene.add(w.root); }).catch((e: unknown) => console.warn('tincho a pie', e));
    this.breads = this.h.cuts.filter((c) => c.kind === 'chorizo').length; this.wave = this.h.cuts.slice(-SECOND); this.waveAt = 50 + this.rng.range(0, 12); this.toastAt = this.waveAt + 22 + this.rng.range(0, 14); this.ui.points(0);
  }
  dispose(): void { if (this.walker) { this.walker.root.removeFromParent(); this.h.v.people?.away('tincho', false); } this.ui.dispose(); if (this.ball) this.ball.visible = false; for (const b of this.rolls) b.o.removeFromParent(); }
  private get audio(): AudioEngine | null { return this.h.audio(); }
  /** Every mark as it was given: game second, row, points, word. For the bot and the critic. */
  readonly marks: [number, string, number, string][] = []; private turned = new Map<Cut, number>();
  private score(row: string, pts: number, max: number, text: string, tone: Tone, at?: [number, number]): void {
    this.marks.push([Math.round(this.T * 10) / 10, row, pts, text]);
    this.rows[row] = (this.rows[row] ?? 0) + pts; this.max[row] = (this.max[row] ?? 0) + max; this.total += pts; this.ui.points(this.total); this.ui.pop(text, pts, tone, at?.[0], at?.[1]);
    if (tone === 'top') this.audio?.play('click', 0.3, 1.3, 0.3, 0.9);
  }
  private say(who: CharacterId, text: string): void { if (!this.guests.includes(who) && who !== 'pancho') who = this.guests[0]!; this.ui.line(NAMES[who], text); this.line = { who, until: this.T + 1.6 + text.length * 0.05 }; }
  /** Screen position (0..1) of a world point; null behind the camera. */
  private project(x: number, y: number, z: number): [number, number] | null { const p = _v.set(x, y, z).project(this.h.v.camera); return p.z > 1 ? null : [(p.x + 1) / 2, (1 - p.y) / 2]; }
  private at(c: Cut): [number, number] | null {
    // chorizos side by side on the board are closer than a fingertip: on a phone their rings stand alternately towards one end and the other
    let dz = 0; if (this.finger && this.beat === 'chori' && c.kind === 'chorizo') { const row = this.h.cuts.filter((q) => q.kind === 'chorizo' && q.pose.place === 'tabla').sort((a, b) => a.pose.x - b.pose.x), i = row.indexOf(c); if (i >= 0) dz = i % 2 ? 0.045 : -0.045; }
    return this.project(c.sx.x, this.h.floorOf(c) + c.spec.thickness * 0.6, c.sz.x + dz);
  }
  /** The piece nearest the tap, if it is close enough on screen. Generous, for fingers. */
  private near(x: number, y: number, ok: (c: Cut) => boolean, r = 0.085): Cut | null {
    r = Math.max(r, 46 / Math.max(1, innerHeight));   // never less than a fingertip
    const asp = innerWidth / Math.max(1, innerHeight); let best: Cut | null = null, bd = r;
    for (const c of this.h.cuts) { if (!ok(c)) continue; const p = this.at(c); if (!p) continue; const d = Math.hypot((p[0] - x) * asp, p[1] - y); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  // ------------------------------------------------------------------ input
  tap(x: number, y: number): void {
    if (this.finger && this.beat !== 'avivar') { this.restAt = this.T + 0.45; }
    if (this.beat === 'avivar') return this.fan(x, y);
    if (this.gauge) return this.stopGauge();
    if (this.trouble && this.answer(x, y)) return;
    if (this.beat === 'poner' || (this.beat === 'cocinar' && this.waveState === 'poner')) { const c = this.near(x, y, (q) => q.pose.place === 'tabla' && !this.going.has(q) && !this.done.has(q) && (this.beat === 'cocinar' || !this.wave.includes(q))); if (c) this.place(c); return; }
    if (this.beat === 'cocinar') {
      const asp = innerWidth / Math.max(1, innerHeight); let rb: Bread | null = null, rd = Math.max(0.08, 46 / Math.max(1, innerHeight)); for (const b of this.rolls) { if (b.at !== 'parrilla') continue; const p = this.rollAt(b); if (!p) continue; const d = Math.hypot((p[0] - x) * asp, p[1] - y); if (d < rd) { rd = d; rb = b; } }
      const c = this.near(x, y, (q) => q.pose.place === 'parrilla' && q.flipT < 0); const pc = c ? this.at(c) : null, dc = pc ? Math.hypot((pc[0] - x) * asp, pc[1] - y) : 9;
      if (rb && rd < dc) return this.takeRoll(rb, this.rollAt(rb) ?? [x, y]); if (c) this.handle(c); return;
    }
    if (this.beat === 'chori') { const c = this.near(x, y, (q) => q.kind === 'chorizo' && q.pose.place === 'tabla' && !this.choris.includes(q), 0.12); if (c) this.startChori(c); }
  }
  // ------------------------------------------------------------------ steps
  private fan(x: number, y: number): void {
    this.taps++; this.h.fanStroke(); const r = this.h.v.camera, ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(x * 2 - 1, 1 - y * 2), r); const p = new THREE.Vector3(); ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -FIREBOX.floorY - 0.05), p);
    const px = clamp(p.x, GRILL.x0, GRILL.x1), pz = clamp(p.z, -0.25, 0.25); this.h.sim.send({ t: 'blow', x: px, z: pz, strength: 1 }); this.h.v.vfx.spark(px, FIREBOX.floorY + 0.06, pz, 6 + (this.taps % 3) * 3, 1.1);
    this.audio?.play('soplar', px, 1, pz, 0.35 + Math.min(0.4, this.taps * 0.02)); if (this.taps % 6 === 0) this.ui.pop(['¡Vamos!', '¡Fuerza!', '¡Eso!'][(this.taps / 6) % 3]!, 0, 'ok', x, y - 0.08);
  }
  private place(c: Cut): void {
    // over the fire first: the coals lie under the left and the middle, the right end is cooler
    const n = this.h.cuts.filter((q) => q.pose.place === 'parrilla').length, o = this.h.others(c, 'parrilla');
    let s: { x: number; z: number; yaw: number } | null = null; const room = (x: number) => o.every((q) => Math.abs(q.pose.x - x) > 0.075 || Math.abs(q.pose.z) > 0.2);
    const taken = (x: number) => [...this.going.values()].some((q) => Math.abs(q - x) < 0.075);
    const from = this.at(c) ?? undefined, two = this.finger && innerHeight > innerWidth;   // upright phone: two staggered rows, so each piece has room for a fingertip
    for (const [i, x] of [-0.33, -0.23, -0.13, -0.03, 0.07, 0.17, 0.27, 0.37].entries()) { if (!room(x) || taken(x)) continue; s = freeSpot(c, x, two ? (i % 2 ? 0.055 : -0.085) : 0.0, Math.PI / 2, o, ON_GRILL, 0.03); if (s) break; }
    s ??= freeSpot(c, 0, 0.0, Math.PI / 2, o, ON_GRILL, 0.45); if (!s) return;
    // the tongs take it there: it travels in their jaws and is set down on the bars
    this.going.set(c, s.x); this.h.carry(c, s, () => { this.going.delete(c); this.h.restack(); }); this.faces.set(c, { start: 0, t: 0 });
    const quick = this.beat === 'cocinar' ? this.waveT < 2.5 + (SECOND - this.wave.filter((q) => q.pose.place === 'tabla').length) * 1.2 : this.t < 1.4 + n * 1.3; this.score('A la parrilla', quick ? 40 : 25, 40, quick ? '¡Adentro!' : 'Adentro', quick ? 'ok' : 'meh', from); this.audio?.play('apoyar', 0, 1.05, 0, 0.9);
  }
  /** A tap on a piece on the grill: turn it, take it off, or slide it out of a flare. */
  private handle(c: Cut): void {
    const p = this.at(c) ?? [0.5, 0.5];
    if (this.flareUnder(c) > 0.3) { const s = freeSpot(c, c.pose.x + (c.pose.x > 0 ? -0.12 : 0.12), c.pose.z, c.pose.yaw, this.h.others(c, 'parrilla'), ON_GRILL, 0.3); if (s) { Object.assign(c.pose, s); this.h.send(c, 'parrilla'); this.score('Los líos', 60, 60, '¡Salvado!', 'top', p); this.say(this.pick(['viejo', 'ruben']), '¡Reflejos de arquero!'); return; } }
    if (this.isDone(c)) return this.takeOff(c, p);
    if (c.kind === 'provoleta') { if (!this.oregano && c.stats && (c.stats.melt ?? 0) > 0.25) this.startGauge(c, 'oregano'); else this.ui.pop('Todavía no', 0, 'meh', p[0], p[1]); return; }
    const f = this.faces.get(c)!, dn = c.pose.flipped ? 1 : 0, gain = c.stats.brown[dn]! - f.start, ch = c.stats.char[dn]!, g = want(f.start), both = Math.min(...c.stats.brown) > BOTH;
    let pts = 16, text = 'Apurado', tone: Tone = 'meh';
    if (both) { pts = 0; text = 'Ya está dorado: esperá el verde'; tone = 'meh'; } else if (ch > 0.12 || gain > g * 1.9) { pts = 12; text = 'Pasado'; tone = 'bad'; } else if (gain >= g * this.day.turn[0] && gain <= g * this.day.turn[1]) { pts = 80; text = '¡Justo!'; tone = 'top'; } else if (gain >= g * 0.5) { pts = 48; text = 'Bien'; tone = 'ok'; }
    if (both && ch > 0.12) { this.h.crank(0.04); this.ui.pop('Parrilla arriba', 0, 'ok', p[0], p[1]); return; }
    if (both) { this.ui.pop(text, 0, tone, p[0], p[1]); return; }
    /* two turns a piece count: the rest still turn it, but add nothing, so turning a lot is not the way to win */ const k = (this.turned.get(c) ?? 0) + 1; this.turned.set(c, k);
    if (k <= 2) this.score('Las vueltas', pts, 80, text, tone, p); else this.ui.pop('Otra vuelta', 0, 'ok', p[0], p[1]); this.h.turn(c); const nd = 1 - dn; this.faces.set(c, { start: c.stats.brown[nd]!, t: 0 });
    if (tone === 'top' && this.rng.next() < 0.25) this.say(this.pick(this.guests), this.pick(['¡Eso es vuelta!', 'Como un reloj.', 'Mirá esa piel.']));
    else if (tone === 'bad' && this.rng.next() < 0.5) { this.say(this.pick(this.guests), this.pick(['¡Eso es carbón, no chorizo!', '¿Lo estás cocinando o velando?', 'Se le hizo de noche a ese.'])); this.laugh = 1; }
    else if (tone === 'meh' && this.rng.next() < 0.3) { this.say(this.pick(this.guests), this.pick(['¡Pará, que no es un panqueque!', 'Dejalo vivir un poco, che.', 'Tanta vuelta lo mareás.'])); this.laugh = 0.7; }
  }
  private isDone(c: Cut): boolean { return isReady(c.kind, c.stats) && (c.kind === 'provoleta' || Math.min(...c.stats.brown) > 0.42); }
  private takeOff(c: Cut, p: [number, number]): void {
    const j = judge(c.kind, c.stats, c.peak), late = this.T - (this.ready.get(c) ?? this.T), pts = Math.round(j.score * 10 * (late < 6 ? 1 : clamp(1 - (late - 6) / 20, 0.5, 1)));
    const row = this.finger ? [-0.15, -0.05, 0.05, 0.15][this.done.size % 4]! : 0, s = freeSpot(c, BOARD.x + row, BOARD.z, c.pose.yaw, this.h.others(c, 'tabla'), ON_BOARD, 0.4, 0.05) ?? { x: BOARD.x + this.rng.range(-0.1, 0.1), z: BOARD.z, yaw: c.pose.yaw };
    Object.assign(c.pose, s, { place: 'tabla' }); c.cooked = true; c.lift.v = 1.4; this.h.send(c, 'tabla'); this.h.restack(); this.done.add(c);
    const tone: Tone = j.score >= 8.5 ? 'top' : j.score >= 6.5 ? 'ok' : j.score >= 4 ? 'meh' : 'bad';
    this.score('El punto', pts, 100, tone === 'top' ? '¡A punto!' : tone === 'ok' ? 'Rico' : tone === 'meh' ? 'Zafa' : '¡Uy!', tone, p); this.audio?.play('apoyar', 1, 1, 0, 0.5);
    if (tone === 'top') { this.h.v.vfx.spark(c.sx.x, this.h.floorOf(c) + 0.05, c.sz.x, 30, 1.5); this.clapT = 0; this.laugh = 0.7; }
    this.say(this.pick(this.guests), j.note);
  }
  /** The rolls go on the front of the grill: tap each one when it is golden. */
  private async toast(): Promise<void> {
    this.toasting = true; const src = await propPart('pan.glb', 'pan'); if (!src) return; const n = Math.min(3, this.breads), y = FIREBOX.floorY + this.h.grillH() + 0.024;
    for (let i = 0; i < n; i++) {
      const o = new THREE.Group(); o.add(src.clone(true)); /* the scan keeps its own scale (its vertices are packed): only the wrapper is resized */ const mats: THREE.MeshStandardMaterial[] = [], base: THREE.Color[] = []; o.traverse((q) => { const m = q as THREE.Mesh; if (!m.isMesh) return; const mt = (m.material as THREE.MeshStandardMaterial).clone(); m.material = mt; mats.push(mt); base.push(mt.color.clone()); m.castShadow = true; });
      o.scale.setScalar(0.78); const x = -0.22 + i * 0.24, z = 0.225; o.position.set(x, y + 0.25, z); o.rotation.set(0, 0.08 * (i - 1), 0); this.h.v.scene.add(o);
      this.rolls.push({ o, mats, base, t: -0.4 * i, at: 'parrilla', x, z, tx: x, tz: z, y, id: 900 + i, burnt: 0 });
    }
    this.ui.say('¡Tostá el pan!', 'Sacalo cuando esté dorado'); this.audio?.play('apoyar', 0, 1.05, 0.22, 0.7); this.after(() => { if (this.beat === 'cocinar') this.ui.say(''); }, 2.5);
  }
  private rollFrame(dt: number): void {
    for (const b of this.rolls) {
      if (b.at === 'parrilla') { b.t += dt; const k = clamp(b.t / TOAST), burn = clamp((b.t - TOAST * 1.25) / 4); b.burnt = burn; b.mats.forEach((m, i) => m.color.copy(b.base[i]!).multiplyScalar(1 - 0.35 * k - 0.55 * burn).lerp(_toast, 0.25 * k * (1 - burn))); if (b.t > TOAST * 1.25 && b.t - dt <= TOAST * 1.25) this.h.v.vfx.puff(b.x, b.y + 0.04, b.z, 0.4, 0.06, 0.4, 0); }
      const p = b.o.position; p.x += (b.tx - p.x) * Math.min(1, dt * 8); p.z += (b.tz - p.z) * Math.min(1, dt * 8); p.y += (b.y - p.y) * Math.min(1, dt * 10);
    }
  }
  private takeRoll(b: Bread, at: [number, number]): void {
    const k = b.t / TOAST, inW = k >= 0.8 && k <= 1.2, close = k >= 0.6 && k <= 1.3, burnt = k > 1.35, pts = inW ? 100 : close ? 60 : burnt ? 10 : 25, tone: Tone = inW ? 'top' : close ? 'ok' : 'bad';
    this.h.dip(); this.score('Choripanes', pts, 100, inW ? '¡Crocante!' : close ? 'Tostadito' : burnt ? '¡Carbón!' : 'Pan blando', tone, at);
    const i = this.rolls.filter((q) => q.at === 'tabla').length; b.at = 'tabla'; b.tx = BOARD.x - 0.15 + i * 0.07; b.tz = BOARD.z + 0.10; b.y = BOARD.y + 0.022; b.o.rotation.y = Math.PI / 2 + 0.1 * i; this.audio?.play('apoyar', 1, 1, 0, 0.4);
  }
  private rollAt(b: Bread): [number, number] | null { return this.project(b.o.position.x, b.o.position.y + 0.03, b.o.position.z); }
  private flareUnder(c: Cut): number { let m = 0; for (const f of this.h.sim.latest.flares) if (Math.hypot(f.x - c.pose.x, f.z - c.pose.z) < 0.09) m = Math.max(m, f.s); return m; }
  /** The choripán whose chimichurri was asked for: the first one. */
  private get wished(): boolean { const w = this.wish; return !!w && (w.kind === 'oregano' ? this.gauge?.kind === 'oregano' : this.gauge?.kind === 'chimi' && this.choris.length === 1); }
  private startGauge(c: Cut | null, kind: Gauge['kind']): void {
    if (kind === 'chimi' && this.chori) { const p = this.at(this.chori.c); if (p) this.h.aim(p[0], p[1] - 0.05); }   // the tongs wait over the open bread for the chimichurri
    this.gauge = { v: 0, dir: 1, speed: (kind === 'chimi' ? 1.5 + this.choris.length * 0.25 : 1.2) * this.day.gauge, zone: kind === 'chimi' ? [0.62 + this.day.narrow, 0.8 - this.day.narrow] : [0.4 + this.day.narrow, 0.6 - this.day.narrow], on: c, kind, t: 0 }; const w = this.wish;
    if (this.wished && w) { this.gauge.zone = w.kind === 'mucho' ? [0.8, 0.96] : w.kind === 'poco' ? [0.16, 0.32] : [0.7, 0.88]; this.ui.say(kind === 'chimi' ? (w.kind === 'mucho' ? '¡Mucho chimi!' : '¡Poquito chimi!') : '¡Mucho orégano!', `Es para ${NAMES[w.who]}`); return; }
    this.ui.say(kind === 'chimi' ? '¡Chimichurri!' : kind === 'sal' ? '¡Salá el bife!' : '¡Orégano!', 'Tocá cuando esté en el verde');
  }
  private stopGauge(): void {
    const g = this.gauge!, asked = this.wished ? this.wish : null; this.gauge = null; this.ui.gauge(null); const inZ = g.v >= g.zone[0] && g.v <= g.zone[1], close = g.v >= g.zone[0] - 0.08 && g.v <= g.zone[1] + 0.08;
    const pts = inZ ? 100 : close ? 60 : 20, tone: Tone = inZ ? 'top' : close ? 'ok' : 'bad'; if (asked) { this.score('Los pedidos', inZ ? 150 : 0, 150, inZ ? `¡Como lo pidió ${NAMES[asked.who]}!` : `${NAMES[asked.who]} lo pidió distinto`, inZ ? 'top' : 'bad'); this.say(asked.who, inZ ? '¡Así! Vos sí me escuchás.' : 'Te lo pedí clarito, eh.'); }
    if (g.kind === 'sal') { this.salted = true; this.score('El punto', pts, 100, inZ ? '¡Sal justa!' : close ? 'Bien' : g.v > g.zone[1] ? '¡Salado!' : 'Sosito', tone, g.on ? this.at(g.on) ?? undefined : undefined); this.audio?.play('sal', g.on?.sx.x ?? 0, 1, 0, 0.8); this.ui.say(''); if (inZ) this.say(this.pick(this.guests), this.pick(['Sal gruesa, como corresponde.', 'Ese bife ya huele a domingo.'])); return; }
    if (g.kind === 'oregano') { this.oregano = true; this.score('El punto', pts, 100, inZ ? '¡Perfumado!' : close ? 'Bien' : g.v > g.zone[1] ? '¡Medio frasco!' : 'Tres hojitas', tone); this.audio?.play('sal', g.on?.sx.x ?? 0, 1, 0, 0.8); this.ui.say(''); return; }
    this.score('Choripanes', pts, 100, inZ ? '¡Chimi justo!' : g.v > g.zone[1] ? '¡Ahogado en chimi!' : close ? 'Rico' : 'Seco como galleta', tone);
    const who = this.guests[this.choris.length % this.guests.length]!; this.say(who, inZ ? this.pick(['¡Esto es un choripán, señores!', 'Me caso con este chori.', 'Diez puntos. Once.']) : g.v > g.zone[1] ? 'Le pusiste chimi o lo bautizaste?' : 'Está rico, pero le falta alegría.'); this.laugh = 1; this.audio?.play('cuchillo', BOARD.x, BOARD.y, 0, 0.6);
    this.ui.say('');
    const ch = this.chori; if (ch) { this.chori = null; this.after(() => { ch.c.view.group.visible = false; ch.b.o.visible = false; this.h.lose(ch.c); this.h.v.vfx.puff(ch.b.o.position.x, ch.b.o.position.y + 0.05, ch.b.o.position.z, 0.3, 0.05, 0.3, 0); }, 0.9); }
  }
  private startChori(c: Cut): void {
    this.choris.push(c); const b = this.rolls.find((q) => q.at === 'tabla');
    if (b) { b.at = 'chori'; b.tx = c.sx.x; b.tz = c.sz.x; b.y = BOARD.y + 0.012; b.o.rotation.y = c.yaw.x + Math.PI / 2; c.pose.place = 'tabla'; c.base = 0.03; c.lift.v = 1.1; this.chori = { c, b, t: 0 }; }
    else { c.view.group.visible = false; this.h.lose(c); }
    this.audio?.play('cuchillo', BOARD.x, BOARD.y, 0, 0.8); this.startGauge(c, 'chimi');
  }
  /** When the hand goes back to the corner, so it does not cover the meat on a small screen. */
  private restAt = Infinity;
  private chori: { c: Cut; b: Bread; t: number } | null = null;
  // ------------------------------------------------------------------ trouble
  private begin(k: Trouble): void {
    const on = this.h.cuts.filter((c) => c.pose.place === 'parrilla'), board = this.h.cuts.filter((c) => c.pose.place === 'tabla' && this.done.has(c));
    const c = k === 'pancho' ? board[this.rng.int(board.length)]! : k === 'tincho' ? (on.filter((q) => q.kind === 'chorizo')[0] ?? on[0] ?? null) : null;
    this.trouble = { kind: k, t: 0, c, out: false };
    if (k === 'pelota') { this.ball ??= this.makeBall(); this.ball.visible = true; this.bhit = false; this.bp.set(2.6, 0.7, -1.6); const x = this.rng.range(GRILL.x0 + 0.15, GRILL.x1 - 0.1), T = 1.9, y = FIREBOX.floorY + this.h.grillH() + BALL_R; this.bv.set((x - this.bp.x) / T, (y - this.bp.y + 4.9 * T * T) / T, (0.0 - this.bp.z) / T); this.say('primo', '¡Cuidadoooo!'); }
    if (k === 'tincho') { const done = this.h.cuts.filter((q) => q.pose.place === 'tabla' && this.done.has(q)); this.trouble.c = done.find((q) => q.kind === 'chorizo') ?? done[0] ?? null; this.walkIn();
      this.say('tincho', this.trouble.c ? this.pick(['Che, ¿probamos uno? Para control de calidad.', 'Yo me sacrifico y pruebo uno.', 'Ese chorizo me está mirando.']) : this.pick(['¿Y ese fernet? ¿Es de alguien?', 'Me sirvo un traguito, ¿eh?', 'Qué sed que da mirar el fuego.'])); }
    if (k === 'pancho') { this.say('pancho', '¡Guau!'); this.dogIn(); }
  }
  /** Pancho gets up from his spot in the yard and runs to the far side of the counter. The cook's head turns to look. */
  private dogIn(): void {
    const D = this.h.v.people?.pancho; if (!D) return; this.prevShot = this.beat === 'cocinar' ? 'parrilla' : 'tabla'; this.h.shot('perro'); D.stand(); D.watch(BOARD_FAR);
    const c = this.trouble?.c, dx = c && this.h.cuts.includes(c) ? clamp(c.sx.x, 0.86, 1.18) : DOG_X; this.dogX = dx; if (c) D.watch(new THREE.Vector3(c.sx.x, BOARD.y + 0.03, c.sz.x));
    // along the open tiles right of the counter, where he is seen whole, then round behind it
    this.after(() => { if (this.trouble?.kind === 'pancho' && !this.trouble.out) D.go([...DOG_ROUTE, DOG_END], 'correr', () => this.dogUp()); void dx; }, 0.45);
  }
  /** At the counter: up on his hind legs, front paws on the edge, nose over the board. If nobody shoos him he takes something. */
  private dogUp(): void {
    const T = this.trouble, D = this.h.v.people?.pancho; if (!D || !T || T.kind !== 'pancho' || T.out) return; D.yaw = -Math.PI / 2; D.jump(); this.dogUpAt = this.T;
    this.after(() => { if (this.trouble !== T || T.out) return; D.bite(); }, 1.7);
    this.after(() => { if (this.trouble !== T || T.out) return; T.out = true; const c = T.c && this.h.cuts.includes(T.c) && this.h.cuts.length > 1 ? T.c : null;
      if (c) { this.h.lose(c); this.done.delete(c); this.faces.delete(c); } else this.breads = Math.max(1, this.breads - 1);
      D.watch(null); D.carry(this.loot(c)); this.score('Los líos', 0, 100, c ? '¡Pancho se lo llevó!' : '¡Pancho se llevó el pan!', 'bad'); this.say('vieja', c ? 'Ese perro come mejor que nosotros.' : 'Un pan menos. Alguno va a comer el chori al plato.'); this.laugh = 1; this.dogOut(true); }, 2.0);
  }
  private dogUpAt = -1; private dogX = DOG_X;
  /** Back down and home at a run; what he took goes with him. */
  private dogOut(caught: boolean): void {
    const D = this.h.v.people?.pancho, home = this.h.v.people?.home; if (!D || !home) return; const T = this.trouble;
    const go = () => D.go([...[...DOG_ROUTE].reverse(), home.p], 'correr', () => { D.sit(home.p, home.yaw); D.carry(null); });
    if (D.up) { D.down(); this.after(go, 0.75); } else go(); void caught;
    this.after(() => { if (this.trouble === T || !this.trouble || this.trouble.kind !== 'tincho') this.h.shot(this.backShot()); if (this.trouble === T) this.trouble = null; }, 1.4);
  }
  /** What hangs from his mouth on the way out: a copy of the piece, or a bread roll. */
  private loot(c: Cut | null): THREE.Object3D {
    // a stand-in, not a copy of the piece (the piece's own meshes are placed for the grill, not for a mouth)
    if (c) { const k = c.kind, flat = k === 'provoleta', g = flat ? new THREE.CylinderGeometry(0.045, 0.045, 0.018, 20).rotateX(Math.PI / 2) : new THREE.CapsuleGeometry(k === 'morcilla' ? 0.028 : 0.025, 0.13, 4, 10).rotateZ(Math.PI / 2);
      return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: flat ? 0xc98a3a : k === 'morcilla' ? 0x2a1210 : 0x9a3a1c, roughness: 0.45 })); }
    const b = this.rolls.find((q) => q.at === 'tabla'); if (b) { b.o.visible = false; b.at = 'ido'; const o = b.o.clone(); o.visible = true; return o; } return new THREE.Group();
  }
  /** Tincho gets up from the table and walks round the back of the counter, to the board or to the cook's glass. The cook's head turns to look. */
  private walkIn(): void {
    const W = this.walker, seat = this.h.v.people?.seat('tincho'); if (!W || !seat) return;
    const start = seat.p.clone().add(_v.set(1.8 - seat.p.x, 0, -1.0 - seat.p.z).setLength(0.45)); this.h.v.people?.away('tincho', true); W.place(start, Math.atan2(1.2 - start.x, -0.66 - start.z));
    W.walk([new THREE.Vector3(1.80, 0, -1.10), new THREE.Vector3(1.30, 0, -0.70)], 'camina', () => this.arrive()); this.prevShot = this.beat === 'cocinar' ? 'parrilla' : 'tabla'; this.h.shot('vistazo');
  }
  private prevShot: 'parrilla' | 'tabla' = 'parrilla';
  /** Where the head goes back to after looking at trouble. */
  private backShot(): 'parrilla' | 'tabla' | 'poner' { return this.beat === 'poner' || this.waveState === 'poner' ? 'poner' : this.beat === 'chori' ? 'tabla' : this.prevShot; }
  /** He got there: takes what he came for, then goes back to his chair. */
  private arrive(): void {
    const T = this.trouble, W = this.walker; if (!W) return; if (!T || T.kind !== 'tincho' || T.out) return; T.out = true; const c = T.c && this.h.cuts.includes(T.c) ? T.c : null;
    W.reach(c ? new THREE.Vector3(c.sx.x, BOARD.y + 0.03, c.sz.x) : new THREE.Vector3(1.19, 1.02, -0.25));
    this.after(() => {
      if (c && this.h.cuts.length > 1) { this.h.lose(c); this.done.delete(c); this.faces.delete(c); } else if (!c) this.h.drink();
      this.score('Los líos', 0, 100, c ? '¡Se lo llevó!' : '¡Se tomó tu fernet!', 'bad'); this.say('tincho', c ? 'Estaba bárbaro. Te lo digo con conocimiento.' : 'Ahh. Estaba en su punto, como el chori.'); this.laugh = 1;
      W.reach(null); this.walkOut(); this.trouble = null;
    }, 0.9);
  }
  private walkOut(): void {
    const W = this.walker, seat = this.h.v.people?.seat('tincho'); if (!W || !seat) return; const back = seat.p.clone().add(_v.set(1.8 - seat.p.x, 0, -1.0 - seat.p.z).setLength(0.45));
    W.walk([new THREE.Vector3(1.75, 0, -1.05), back], 'anda', () => { W.hide(); this.h.v.people?.away('tincho', false); });
    this.after(() => { if (!this.trouble || this.trouble.kind !== 'tincho') this.h.shot(this.backShot()); }, 0.7);
  }
  /** Where the trouble is on screen, for the warning and the tap. */
  private troubleAt(): [number, number] {
    const T = this.trouble!; if (T.kind === 'pelota') return this.project(this.bp.x, this.bp.y, this.bp.z) ?? [0.9, 0.2];
    if (T.kind === 'tincho') { if (this.walker?.root.visible) { const p = this.walker.head(_h); return this.project(p.x, p.y - 0.35, p.z) ?? [1.02, 0.45]; } return [1.02, 0.45]; }
    const D = this.h.v.people?.pancho; if (D?.root.visible) { const p = D.head(_h); return this.project(p.x, p.y + 0.38, p.z) ?? [0.6, 0.5]; } return [-0.02, 0.75];   // the warning floats over his head, not on it
  }
  private answer(x: number, y: number): boolean {
    const T = this.trouble!; if (T.out) return false; const [ax, ay] = this.troubleAt(), [cx, cy] = this.ui.warnSpot(ax, ay), asp = innerWidth / Math.max(1, innerHeight);
    if (Math.hypot((cx - x) * asp, cy - y) > Math.max(T.kind === 'pelota' ? 0.11 : 0.14, 48 / Math.max(1, innerHeight)) && !this.ui.onWarn(x, y)) return false;
    const fast = T.t < (T.kind === 'pelota' ? 0.9 : T.kind === 'pancho' ? 2.2 : 1.6); T.out = true;
    if (T.kind === 'pelota') { this.bv.set(-this.bv.x * 0.6, 3.2, -2.4); this.score('Los líos', fast ? 100 : 70, 100, '¡Atajada!', fast ? 'top' : 'ok', [cx, cy]); this.say('primo', this.pick(['¡Qué atajada!', 'Uy, perdón. ¡Pero qué reflejos!'])); this.audio?.play('apoyar', this.bp.x, this.bp.y, this.bp.z, 0.7); }
    if (T.kind === 'tincho') { this.score('Los líos', fast ? 100 : 70, 100, '¡Fuera, Tincho!', fast ? 'top' : 'ok', [cx, cy]); this.say('tincho', this.pick(['Bueno, bueno. Era un chiste.', 'Me voy, pero me llevo el olor.', 'Qué carácter, che.'])); this.laugh = 1; this.walkOut(); }
    if (T.kind === 'pancho') { this.score('Los líos', fast ? 100 : 70, 100, '¡Pancho, no!', fast ? 'top' : 'ok', [cx, cy]); this.say('vieja', '¡Pancho, a tu lugar!'); if (this.h.v.people?.pancho) { this.dogOut(false); return true; } }
    this.after(() => { if (this.trouble === T) this.trouble = null; }, T.kind === 'pelota' ? 1.2 : 0.3); return true;
  }
  private troubleFrame(dt: number): void {
    const T = this.trouble; if (!T) { this.ui.warn(null); return; } T.t += dt;
    if (T.kind === 'pelota' && this.ball) {
      const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let i = 0; i < n; i++) { this.bv.y -= 9.8 * h; this.bp.addScaledVector(this.bv, h); const over = this.bp.x > GRILL.x0 && this.bp.x < GRILL.x1 && Math.abs(this.bp.z) < GRILL.z1 + 0.05, fl = over ? FIREBOX.floorY + this.h.grillH() + BALL_R : BALL_R;
        if (this.bp.y < fl && this.bv.y < 0) { const sp = -this.bv.y; this.bp.y = fl; this.bv.y = sp * 0.55; this.bv.x *= 0.7; this.bv.z *= 0.6; if (over && !this.bhit && !T.out) this.bang(); } }
      this.ball.position.copy(this.bp); this.ball.rotateOnWorldAxis(_ax.set(this.bv.z, 0, -this.bv.x).normalize(), this.bv.length() / BALL_R * dt * 0.6);
      if (T.t > 3.6) { this.ball.visible = false; this.trouble = null; this.ui.warn(null); return; }
    }
    if (!T.out) { const [x, y] = this.troubleAt(); this.ui.warn(T.kind === 'pelota' ? '¡Pelota!' : T.kind === 'tincho' ? '¡El Tincho!' : '¡Pancho!', x, y); } else this.ui.warn(null);
    if (!T.out && T.kind !== 'pelota' && T.t > ((T.kind === 'tincho' && this.walker?.root.visible) || (T.kind === 'pancho' && this.h.v.people?.pancho) ? 99 : 3.4)) {
      T.out = true; const c = T.c; if (c && this.h.cuts.includes(c) && this.h.cuts.length > 1) { this.h.lose(c); this.done.delete(c); this.faces.delete(c); }
      const bread = T.kind === 'pancho' && !c; if (bread) this.breads = Math.max(1, this.breads - 1);
      this.score('Los líos', 0, 100, T.kind === 'tincho' ? '¡Se lo llevó!' : bread ? '¡Pancho se llevó el pan!' : '¡Pancho comió!', 'bad');
      this.say(T.kind === 'tincho' ? 'tincho' : 'vieja', T.kind === 'tincho' ? 'Estaba bárbaro. Te lo digo con conocimiento.' : bread ? 'Un pan menos. Alguno va a comer el chori al plato.' : 'Ese perro come mejor que nosotros.'); this.laugh = 1; this.trouble = null;
    }
  }
  private bang(): void {
    this.bhit = true; this.h.rig.kick(0.1); this.h.rig.shake = 0.5; this.audio?.play('apoyar', this.bp.x, 1, this.bp.z, 1); this.h.v.vfx.spark(this.bp.x, FIREBOX.floorY + 0.1, this.bp.z, 60, 1.2);
    for (const c of this.h.cuts) if (c.pose.place === 'parrilla' && c.flipT < 0) { const d = Math.hypot(c.sx.x - this.bp.x, c.sz.x - this.bp.z), k = clamp(1.2 - d * 1.6); if (k <= 0) continue; c.lift.v += 0.9 * k; c.slapped = false; c.squash.v += 3 * k; c.pose.yaw += (this.rng.next() - 0.5) * 0.7 * k; this.h.send(c, 'parrilla'); }
    this.score('Los líos', 0, 100, '¡Gol en contra!', 'bad'); this.say('primo', 'Le dio sabor. A pelota, pero sabor.'); this.laugh = 1;
  }
  private makeBall(): THREE.Mesh { const o = (this.h.v.scene.getObjectByName('pelota') as THREE.Mesh | undefined) ?? new THREE.Mesh(new THREE.IcosahedronGeometry(BALL_R, 3), new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 0.6 })); if (!o.parent) { o.name = 'pelota'; this.h.v.scene.add(o); } o.frustumCulled = false; return o; }
  private timers: { t: number; f: () => void }[] = [];
  /** Runs `f` after `sec` seconds of game time (the capture tools step time frame by frame). */
  private after(f: () => void, sec: number): void { this.timers.push({ t: this.T + sec, f }); }
  private pick<T>(l: T[]): T { return l[this.rng.int(l.length)]!; }
  // ------------------------------------------------------------------ frame
  update(dt: number, s: Snapshot): void {
    this.t += dt; this.T += dt; this.ui.frame(dt); if (this.timers.length) { const due = this.timers.filter((q) => q.t <= this.T); this.timers = this.timers.filter((q) => q.t > this.T); for (const q of due) q.f(); }
    if (this.line && this.T > this.line.until) { this.line = null; this.ui.line(null); }
    this.laugh = Math.max(0, this.laugh - dt * 0.5); if (this.clapT >= 0) { this.clapT += dt; if (this.clapT > 2.5) this.clapT = -1; }
    this.h.family(this.line?.who === 'pancho' ? null : this.line?.who ?? null, this.clapT >= 0 ? 1 : 0, this.laugh);
    if (this.gauge) { const g = this.gauge; g.t += dt; g.v += g.dir * g.speed * dt; if (g.v > 1) { g.v = 1; g.dir = -1; } else if (g.v < 0) { g.v = 0; g.dir = 1; } this.ui.gauge(g.v, g.zone, 0.5, 0.72); if (g.t > 6) this.stopGauge(); }
    switch (this.beat) {
      case 'intro': this.ui.say('Choripaneada express', `${this.day.level === 1 ? 'Primer domingo' : `Domingo ${this.day.level}`}. Hoy vienen: ${this.guests.map((g) => NAMES[g]).join(', ')}`); this.ui.time(null); if (this.wish && this.t > 0.6 && this.t - dt <= 0.6) this.say(this.wish.who, this.wish.text); if (this.t > 3.6) this.go('avivar'); break;
      case 'avivar': { const k = 1 - this.t / 7; this.ui.time(k); if (this.t < 0.3) this.ui.hint(0.5, 0.62); else if (this.taps > 2) this.ui.noHint();
        if (this.t > 7) { const n = this.taps, pts = Math.min(100, n * 6), tone: Tone = n >= 16 ? 'top' : n >= 10 ? 'ok' : n >= 5 ? 'meh' : 'bad'; this.ui.noHint(); this.score('El fuego', pts, 0, tone === 'top' ? '¡Fuegazo!' : tone === 'ok' ? 'Buen fuego' : tone === 'meh' ? 'Flojito' : 'Ni una brasa', tone); this.h.crank(GRILL.startH - 0.05 - this.h.grillH()); this.go('poner'); }
        break; }
      case 'poner': { const left = this.h.cuts.filter((c) => c.pose.place === 'tabla' && !this.wave.includes(c)).length; this.ui.time(1 - this.t / 14); const first = this.h.cuts.find((c) => c.pose.place === 'tabla' && !this.wave.includes(c)); if (first && this.t < 3) { const p = this.at(first); if (p) this.ui.hint(p[0], p[1]); } else this.ui.noHint();
        if (!left || this.t > 14) { for (const c of this.h.cuts) if (c.pose.place === 'tabla' && !this.wave.includes(c)) { this.place(c); } this.ui.noHint(); this.go('cocinar'); } break; }
      case 'cocinar': this.cook(dt, s); break;
      case 'chori': { const left = this.choris.length >= this.breads ? [] : this.h.cuts.filter((c) => c.kind === 'chorizo' && c.pose.place === 'tabla' && !this.choris.includes(c)); this.ui.time(null);
        if (!this.gauge) { if (!left.length || this.t > 25) { this.go('fin'); break; } this.ui.say('¡Armá los choripanes!', 'Tocá cada chorizo'); const p = this.at(left[0]!); if (p && this.choris.length === 0) this.ui.hint(p[0], p[1]); else this.ui.noHint(); }
        break; }
      case 'fin': if (this.t > 0.6 && this.t - dt <= 0.6) this.finish(); break;
    }
    if (this.T > this.restAt) { this.restAt = Infinity; this.h.aim(0.75, 0.95); }
    this.troubleFrame(dt); this.walker?.update(dt);
    this.rings();
  }
  private go(b: Beat): void {
    this.beat = b; this.t = 0;
    if (b === 'avivar') { this.h.setView('brasas'); this.h.setTool('abanico'); this.ui.say('¡Avivá el fuego!', 'Tocá las brasas, rápido'); }
    if (b === 'poner') { this.h.setView('tabla'); this.h.shot('poner'); this.h.setTool('pinza'); this.ui.say('¡A la parrilla!', 'Tocá cada pieza'); }
    if (b === 'cocinar') { this.h.sim.send({ t: 'speed', scale: 1 }); this.h.setView('parrilla'); this.ui.say('¡Dale vuelta cuando brille!', 'Y sacalo cuando esté verde'); }
    if (b === 'chori') { this.h.sim.send({ t: 'speed', scale: 1 }); this.h.setView('tabla'); this.ui.noHint(); }
    if (b === 'fin') { this.ui.say(''); this.h.applause(); }
  }
  private cook(dt: number, s: Snapshot): void {
    this.ui.time(1 - this.t / COOK_MAX); if (this.t > 4 && this.t - dt <= 4) this.ui.say('');
    for (const c of this.h.cuts) { if (c.pose.place !== 'parrilla') continue; const f = this.faces.get(c); if (f) f.t += dt; if (!this.ready.has(c) && this.isDone(c)) { this.ready.set(c, this.T); const p = this.at(c); this.ui.pop(c.kind === 'provoleta' ? '¡Lista!' : '¡Listo!', 0, 'ok', p?.[0], (p?.[1] ?? 0.5) - 0.06); } }
    if (!this.salted) { const bf = this.h.cuts.find((c) => c.kind === 'bife' && c.pose.place === 'parrilla'); if (bf && (this.faces.get(bf)?.t ?? 0) > 3 && !this.gauge && !this.trouble) this.startGauge(bf, 'sal'); }
    if (!this.oregano) { const pv = this.h.cuts.find((c) => c.kind === 'provoleta' && c.pose.place === 'parrilla'); if (pv && (pv.stats.melt ?? 0) > 0.3 && !this.gauge && !this.trouble) this.startGauge(pv, 'oregano'); }
    if (this.waveState === 'espera' && this.t >= this.waveAt && !this.gauge && !this.trouble) { this.waveState = 'poner'; this.waveT = 0; this.h.setView('tabla'); this.h.shot('poner'); this.ui.say('¡Segunda tanda!', 'Mandalos a la parrilla'); this.say(this.pick(this.guests), this.pick(['¡Que no pare! Van más chorizos.', 'Esos dos también, que somos muchos.', 'Traje refuerzos, campeón.'])); }
    if (this.waveState === 'poner') { this.waveT += dt; const left = this.wave.filter((c) => this.h.cuts.includes(c) && c.pose.place === 'tabla'); if (!left.length || this.waveT > 9) { for (const c of left) this.place(c); this.waveState = 'listo'; this.h.setView('parrilla'); this.ui.say(''); } }
    if (!this.toasting && this.t >= this.toastAt && !this.gauge && !this.trouble && this.waveState !== 'poner') void this.toast();
    this.rollFrame(dt);
    const next = this.plan[0]; if (next && this.t >= next.at && !this.trouble && !this.gauge) { this.plan.shift(); this.begin(next.kind); }
    const on = this.h.cuts.filter((c) => c.pose.place === 'parrilla');
    if ((!on.length && this.waveState === 'listo') || this.t > COOK_MAX) {
      for (const c of on) { this.score('El punto', 0, 100, 'Se quedó en la parrilla', 'bad'); c.view.group.visible = false; this.h.lose(c); }
      for (const b of this.rolls) if (b.at === 'parrilla') this.takeRoll(b, [0.5, 0.6]);
      if (this.trouble) { this.trouble = null; if (this.ball) this.ball.visible = false; } this.go(this.h.cuts.some((c) => c.kind === 'chorizo' && c.pose.place === 'tabla') ? 'chori' : 'fin');
    }
    void s;
  }
  private rings(): void {
    const list: Ring[] = [];
    if (this.beat === 'poner') for (const c of this.h.cuts) if (c.pose.place === 'tabla' && !this.wave.includes(c)) { const p = this.at(c); if (p) list.push({ id: c.id, x: p[0], y: p[1], fill: 1, state: 'idle', label: '' }); }
    if (this.beat === 'cocinar' && this.waveState !== 'poner') for (const c of this.h.cuts) {
      if (c.pose.place !== 'parrilla' || c.flipT >= 0) continue; const p = this.at(c); if (!p) continue; const dn = c.pose.flipped ? 1 : 0, f = this.faces.get(c), fl = this.flareUnder(c);
      if (fl > 0.3) { list.push({ id: c.id, x: p[0], y: p[1], fill: 1, state: 'quema', label: '¡Correlo!' }); continue; }
      if (this.isDone(c)) { const late = this.T - (this.ready.get(c) ?? this.T); list.push({ id: c.id, x: p[0], y: p[1], fill: 1, state: late > 10 ? 'quema' : 'listo', label: '¡Sacalo!' }); continue; }
      if (c.kind === 'provoleta') { list.push({ id: c.id, x: p[0], y: p[1], fill: clamp((c.stats.melt ?? 0) / 0.9), state: 'cook', label: '' }); continue; }
      const gain = f ? c.stats.brown[dn]! - f.start : 0, ch = c.stats.char[dn]!, both = Math.min(...c.stats.brown) > BOTH, g = want(f?.start ?? 0);
      const st: Ring['state'] = both ? (ch > 0.12 ? 'quema' : 'idle') : ch > 0.12 || gain > g * 1.9 ? 'quema' : gain >= g * this.day.turn[0] ? 'ya' : 'cook';
      list.push({ id: c.id, x: p[0], y: p[1], fill: both ? clamp(c.stats.coreC / 70) : clamp(gain / g), state: st, label: st === 'ya' ? '¡Vuelta!' : st === 'quema' ? (both ? '¡Subí la parrilla!' : '¡Se quema!') : '' });
    }
    if (this.beat === 'cocinar' && this.waveState === 'poner') for (const c of this.wave) if (this.h.cuts.includes(c) && c.pose.place === 'tabla') { const p = this.at(c); if (p) list.push({ id: c.id, x: p[0], y: p[1], fill: 1, state: 'ya', label: '' }); }
    if (this.beat === 'cocinar' && this.waveState !== 'poner') for (const b of this.rolls) { if (b.at !== 'parrilla' || b.t < 0) continue; const p = this.rollAt(b); if (!p) continue; const k = b.t / TOAST; list.push({ id: b.id, x: p[0], y: p[1], fill: clamp(k), state: k > 1.25 ? 'quema' : k >= 0.8 ? 'listo' : 'cook', label: k > 1.25 ? '¡Se quema!' : k >= 0.8 ? '¡Ya!' : '' }); }
    if (this.beat === 'chori' && !this.gauge) for (const c of this.h.cuts) if (c.kind === 'chorizo' && c.pose.place === 'tabla' && !this.choris.includes(c)) { const p = this.at(c); if (p) list.push({ id: c.id, x: p[0], y: p[1], fill: 1, state: 'listo', label: '' }); }
    this.ui.setRings(list.filter((r) => r.x > 0.02 && r.x < 0.98 && r.y > 0.02 && r.y < 0.98));
  }
  private finish(): void {
    const pct = this.total / Math.max(1, Object.values(this.max).reduce((a, b) => a + b, 0)), stars = pct > 0.92 ? 3 : pct > 0.70 ? 2 : pct > 0.42 ? 1 : 0;   // three stars ask for nearly everything on time; a slow but careful run gets two
    this.result = { pct: Math.round(pct * 1000) / 1000, stars, rows: { ...this.rows }, max: { ...this.max } };   // for the bot and the critic
    const lost = this.rows['Los líos']! < this.max['Los líos']! * 0.4;
    const title = stars === 3 ? 'Maestro del chori' : stars === 2 ? 'Parrillero de ley' : stars === 1 ? 'Ayudante de parrilla' : 'Pidamos pizza';
    const line = lost ? 'El Tincho y Pancho comieron mejor que nadie.' : ['Pidamos una pizza, ¿no?', 'Se comió. Que no es poco.', 'Bien ahí. El tío ya te pide la receta.', 'La familia aplaude de pie. Bueno, sentada.'][stars]!;   // one line for each result
    const end = this.onEnd?.(this.total, stars), day = this.day.level === 1 ? 'Primer domingo' : `Domingo ${this.day.level}`, note = end ? [`${day} · ${end.record ? '¡Nuevo récord!' : `Récord: ${end.best}`}`, ...(end.news ? [end.news] : [])] : [];
    this.ui.tally({ rows: Object.entries(this.rows).filter(([k]) => this.max[k]! > 0) as [string, number][], total: this.total, stars, title, line, note, record: !!end?.record }); if (stars >= 2) this.clapT = 0;
    this.audio?.play('aplauso', 2, 1, -1.5, stars >= 2 ? 1 : 0.4);
  }
  /** For tests and the bot: everything that decides the next tap. */
  result: { pct: number; stars: number; rows: Record<string, number>; max: Record<string, number> } | null = null;
  get state(): { beat: Beat; t: number; T: number; total: number; trouble: string | null; gauge: number | null; zone: [number, number] | null } { return { beat: this.beat, t: this.t, T: this.T, total: this.total, trouble: this.trouble && !this.trouble.out ? this.trouble.kind : null, gauge: this.gauge?.v ?? null, zone: this.gauge?.zone ?? null }; }
  /** Screen spots of what can be tapped now (0..1), for the bot. */
  targets(): { kind: string; x: number; y: number; id?: number }[] {
    const out: { kind: string; x: number; y: number; id?: number }[] = [];
    if (this.trouble && !this.trouble.out) { const [x, y] = this.ui.warnSpot(...this.troubleAt()); out.push({ kind: 'lio', x, y }); }
    for (const c of this.h.cuts) { const p = this.at(c); if (p) out.push({ kind: `${c.kind}:${c.pose.place}`, x: p[0], y: p[1], id: c.id }); }
    return out;
  }
}
const _v = new THREE.Vector3(), _h = new THREE.Vector3(), _ax = new THREE.Vector3(), _toast = new THREE.Color(0.55, 0.30, 0.10);
/** How much colour one visit of a face to the coals should add: browning slows as it builds, so the next turn comes on its own time. */
const want = (start: number): number => Math.max(0.025, 0.27 * (1 - start));
