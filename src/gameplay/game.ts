import { GRIPS, backRoll } from '../render/hands';
import * as THREE from 'three/webgpu';
const _sh = new THREE.Vector3(), _she = new THREE.Euler();
import type { View } from '../render/view';
import type { SimClient } from '../sim/client';
import type { AudioEngine } from '../audio/engine';
import type { Fuel, Hud, StatusRow, Tool, Verdict, View as ViewName } from '../ui/hud';
import { keyOf, notches, shortcut } from '../ui/teclas';
import { CameraRig } from './rig';
import { Service } from './service';
import { EventDirector, type Stage } from './events';
import { NAMES, readMs, type CharacterId } from './dialogue/types';
import { showOf, type Show } from './tables';
/** Display name back to the character, to tell the family at the table who is talking. */
const WHO = Object.fromEntries(Object.entries(NAMES).map(([id, name]) => [name, id])) as Record<string, CharacterId>;
import { DialogueDirector } from './dialogue/director';
import { makeFeast, settle } from './dialogue/verdict';
import { kilosFor } from './career';
import { Cut, covered, ON_BOARD, ON_GRILL, ON_TRAY, Spring, freeSpot, layOut, stackHeight } from './piece';
import { INFO, cap, faceWord, g, plural, inner, innerWord, isRaw, isReady, limits, lo, the } from './cuts';
import { BOARD, FIREBOX, GRILL, counterY } from '../config/layout';
import { HEAT_H, HEAT_W, type MeatPose, type Snapshot } from '../shared/protocol';
import type { Piece } from '../shared/cuts';
import { clamp, smooth } from '../shared/rng';
import type { Express, Host } from './express';

export type Phase = 'titulo' | 'previa' | 'cocinando' | 'reposo' | 'cortando' | 'final';
const TOOL_VIEW: Partial<Record<Tool, ViewName>> = { pala: 'brasas', abanico: 'brasas', cuchillo: 'tabla' };
const EDGE = 0.66;               // world x where the grill ends and the counter begins

/** Player verbs and the run's state machine. Talks to the sim only through messages, to the picture only through View. */
export class Game {
  phase: Phase = 'titulo'; tool: Tool = 'pinza'; view3: ViewName = 'parrilla'; grillH: number = GRILL.startH; paused = false; speed: 1 | 2 = 1;
  readonly rig: CameraRig; private dir: DialogueDirector; audio: AudioEngine | null = null;
  readonly cuts: Cut[]; private order: Cut[]; held: Cut | null = null; private last: Cut; private hover: Cut | null = null;
  private mx = 0; private my = 0; down = false; private keys = new Set<string>();
  private hx = new Spring(120); private hy = new Spring(140); private hz = new Spring(120); private gh = new Spring(60);
  private grab = new THREE.Vector2(); private lastRake: THREE.Vector3 | null = null; private saltAcc = 0; /** The shaker's lid: -1 still on, 0..2 s the cook screws it back, 9 done for the day. */ private lidT = -1; /** Tongs: seconds swung too fast with a heavy piece, and how far the slipping has gone (1 warned, 2 dropped). */ private slipA = 0; private slips = 0; private picada: THREE.Object3D | null | undefined; private rainSent = 0; private blowAcc = 0; private handT = -1;
  private ray = new THREE.Raycaster(); private hit = new THREE.Vector3(); private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  time = 0; private realT = 0; private lastAct = 0; private flares = 0; private flaring = false; private acts: string[] = []; private hintKey = ''; private finalT = -1; private cutT = 0; private queueFlip: { c: Cut; t: number }[] = []; private off_ = new Map<Cut, number>(); private started = false;
  constructor(private v: View, private sim: SimClient, private hud: Hud, private seed: number, pieces: Piece[], private table: { target: 'jugoso' | 'punto' | 'cocido'; hurry: number; guests: number; id?: string } = { target: 'punto', hurry: 1, guests: 6 }, private onVerdict: (v: Verdict) => Verdict = (v) => v) {
    this.cuts = pieces.map((p) => new Cut(p)); layOut(this.cuts); this.order = [...this.cuts].sort((a, b) => a.base - b.base);
    this.last = this.cuts.reduce((a, c) => (c.spec.massKg > a.spec.massKg ? c : a)); for (const c of this.cuts) { c.view = v.meats.get(c.id)!; c.view.setCut(null); c.stats = sim.latest.meats.find((m) => m.id === c.id)!.stats; }
    hud.onLine = (l) => { const id = WHO[l.who]; if (id && id !== 'pancho') this.audio?.mumble(id, l.text); };
    this.rig = new CameraRig(v.camera); this.show = showOf(table.id ?? 'familia'); this.intro = [...this.show.intro]; this.dir = new DialogueDirector(seed, new Set(this.show.cast), table.id ?? 'familia'); v.only(this.show.cast); this.gh.set(this.grillH); this.hx.set(0.9); this.hy.set(1.1); this.hz.set(0.3);
  }
  /** Who came, how it opens, what goes wrong: this table's own Sunday. */
  /** Don Cacho's tip for this table, and whether the bags followed it. */
  dato: { label: string; met: boolean } | null = null;
  readonly show: Show; private intro: [CharacterId, string][]; private introT = 2.2;
  /** This table's trouble on the verdict, and its host saying it. */
  private turn(v: Verdict): Verdict {
    const b = this.events?.bonus ?? 0, here = new Set(this.show.cast.map((c) => NAMES[c])), out = { ...v, items: [...v.items] };
    if (b) { out.total = clamp(Math.round((v.total + b) * 10) / 10, 1, 10); out.items.push({ label: this.show.first === 'suegro' ? 'Don Héctor, al lado de la parrilla' : 'La picada de la abuela', score: b > 0 ? 9 : 4, note: this.show.first === 'suegro' ? (b > 0 ? 'Miró y no tuvo nada que decir' : 'Miró, y algo vio') : b > 0 ? 'Picó a tiempo' : 'Se quedó con el pan' }); }
    if (this.dato?.met) { out.total = clamp(Math.round((out.total + 0.3) * 10) / 10, 1, 10); out.items.push({ label: this.dato.label, score: 9, note: 'El dato de Don Cacho' }); }
    if (this.show.host === 'suegro') { out.who = NAMES.suegro; out.phrase = out.total >= 8 ? 'Bueno. La Caro tiene buen ojo. Pasame la receta, que el domingo que viene lo hacés en casa.' : out.total >= 6 ? 'Correcto. Se nota que practicaste. Se nota también lo que falta.' : 'Bueno. El domingo que viene lo hago yo, y vos mirás.'; }
    else if (!here.has(out.who)) out.who = NAMES[this.show.host];
    if (out.facts) out.facts = { ...out.facts, total: out.total };
    return out;
  }
  /** The piece the family talks about: the biggest one. */
  get main(): Cut { return this.cuts.reduce((a, c) => (c.spec.massKg > a.spec.massKg ? c : a)); }
  get pose(): MeatPose { return this.main.pose; }

  /** Takes over a sim that is already mid-run (debug presets). */
  adopt(s: Snapshot, preset: string): void {
    this.grillH = s.grillH; this.gh.set(s.grillH);
    // a fresh run starts from the game's own layout: raw pieces wait on the counter
    if (preset === 'inicio') { layOut(this.cuts); for (const c of this.cuts) this.sendPose(c, 'tabla'); return; }
    this.phase = 'cocinando'; this.view3 = 'parrilla'; this.started = true; layOut(this.cuts);
    for (const c of this.cuts) { const m = s.meats.find((q) => q.id === c.id)!; c.stats = m.stats; if (m.pose.place !== 'parrilla') { this.sendPose(c, 'tabla'); continue; } c.pose = { ...m.pose }; c.base = 0; c.snap(); c.grilled = preset === 'crudo' ? 1 : 150; c.flips = preset === 'crudo' ? 0 : 1; c.saltedG = 20; c.cooked = preset !== 'crudo'; }
  }
  // ------------------------------------------------------------ input
  private off = new AbortController(); private wheelAt = -1e4;
  /** Drizzle level 0..1 everywhere it shows: streaks, cloud, grade, sound and the coals. */
  private setRain(k: number): void { this.v.vfx.rain = k; (this.v.overcast as unknown as { value: number }).value = k; (this.v.post.gloom as unknown as { value: number }).value = k; if (Math.abs(k - this.rainSent) > 0.03 || (k === 0 && this.rainSent !== 0)) { this.rainSent = k; this.audio?.setRain(k); this.sim.send({ t: 'rain', k }); } }
  dispose(): void { this.rainSent = 1; this.setRain(0); (this.v.yard.wet as unknown as { value: number }).value = 0; this.off.abort(); this.service?.dispose(); for (const c of this.gone) c.view.group.visible = true; const b = this.v.scene.getObjectByName('pelota'); if (b) b.visible = false; }
  bind(el: HTMLElement): void {
    const signal = this.off.signal, O = { signal };
    window.addEventListener('pointermove', (e) => this.pointer(e, el), O); // also over the HUD, or the view would freeze next to the tools
    el.addEventListener('pointermove', (e) => { this.pointer(e, el); if (e.button === 2 && e.buttons & 2) this.flip(); else if (e.button === 0 && !(e.buttons & 1)) this.release(); }, O); el.addEventListener('pointerdown', (e) => { this.pointer(e, el); if (this.x) { if (!this.paused) { const r = el.getBoundingClientRect(); this.x.tap((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); } return; } el.setPointerCapture?.(e.pointerId); if (e.button === 2) this.flip(); else this.press(); }, O); const up = () => this.release(); el.addEventListener('pointerup', up, O); el.addEventListener('pointercancel', up, O); el.addEventListener('contextmenu', (e) => e.preventDefault(), O);
    el.addEventListener('wheel', (e) => { e.preventDefault(); const n = notches(e, e.timeStamp - this.wheelAt); this.wheelAt = e.timeStamp; if (!this.playing) return; if (this.held) { this.held.pose.yaw += n * 0.16; } else this.crank(-n * 0.0125); }, { passive: false, signal });
    window.addEventListener('keydown', (e) => { if (this.service && !this.paused && !e.repeat && !shortcut(e)) { const k = keyOf(e); this.keys.add(k); if (k >= '1' && k <= '9') this.hud.orderKey(+k); return; } if (this.x || e.repeat || !this.playing || shortcut(e)) return; const k = keyOf(e), T: Tool[] = ['pinza', 'pala', 'sal', 'abanico', 'mano', 'cuchillo']; if (k >= '1' && k <= '6') this.setTool(T[+k - 1]!); else if (k === 'f') this.flip(); else if (k === 'c' && this.view3 === 'tabla') this.choripan(); else if (k === 'p' && (this.view3 === 'brasas' || this.cold)) this.fuel('fosforo'); else if ((this.view3 === 'brasas' || this.cold) && (k === 'd' || k === 'a')) this.fuel(k === 'd' ? 'diario' : 'astillas'); else if (k === 'g') this.flipAll(); else if (k === 'q' || k === 'e' || k === 'arrowleft' || k === 'arrowright') { const V: ViewName[] = ['brasas', 'parrilla', 'tabla'], i = V.indexOf(this.view3) + (k === 'q' || k === 'arrowleft' ? -1 : 1); this.setView(V[clamp(i, 0, 2)]!); } else if (k === 'l') this.fuel('lenio'); else if (k === 'enter') this.askServe(); this.keys.add(k); }, O);
    window.addEventListener('keyup', (e) => this.keys.delete(keyOf(e)), O); window.addEventListener('blur', () => { this.keys.clear(); this.release(); }, O);
  }
  private pointer(e: PointerEvent, el: HTMLElement): void { const r = el.getBoundingClientRect(); this.aim(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1); }
  aim(x: number, y: number): void { this.mx = clamp(x, -1, 1); this.my = clamp(y, -1, 1); }
  get playing(): boolean { return !this.paused && this.phase !== 'titulo' && this.phase !== 'final'; }
  /** Everything is off the fire and something was cooked. */
  /** Enter: serves. With something still on the fire it says so first, and a second Enter leaves it behind. */
  askServe(): void {
    if (this.held || !this.playing) return; const raw = this.cuts.filter((c) => !c.cooked).length; if (this.canServe && !raw) return this.serve(); const on = this.cuts.filter((c) => c.pose.place === 'parrilla');
    if (!this.cuts.some((c) => c.cooked && c.pose.place === 'tabla')) { this.note('Todavía no hay nada para servir: llevá a la tabla lo que ya esté.'); return; }
    if (this.realT - this.askedT < 6) return this.serve(); this.askedT = this.realT;
    this.note(on.length === 1 ? `Queda ${the(on[0]!.kind)} en la parrilla. Enter otra vez y servís igual.` : on.length ? `Quedan ${on.length} cosas en la parrilla. Enter otra vez y servís igual.` : `${raw === 1 ? 'Queda una cosa' : `Quedan ${raw} cosas`} sin cocinar. Enter otra vez y servís igual.`);
  }
  private askedT = -99; private rakedT = -99; private bedOk = false;
  get canServe(): boolean { return this.playing && !this.held && this.cuts.some((c) => c.cooked) && this.cuts.every((c) => c.pose.place === 'tabla'); }
  private point(y: number): THREE.Vector3 { this.ray.setFromCamera(_v2.set(this.mx, -this.my), this.v.camera); this.plane.constant = -y; this.ray.ray.intersectPlane(this.plane, this.hit); this.hit.y = y; return this.hit; } // looking above the horizon keeps the last point
  /** What the cursor is on; near misses count, and the piece on top wins. */
  private pick(pad: number, ok: (c: Cut) => boolean = () => true): { c: Cut; u: number; v: number } | null {
    let best: { c: Cut; u: number; v: number } | null = null, bs = 1e9;
    for (const c of this.cuts) { if (!ok(c)) continue; const p = this.point(this.floorOf(c) + c.rest.x + c.spec.thickness * 0.6), h = c.hit(p.x, p.z, pad); if (h) { const s = h.d * 10 - c.base * 4 + Math.hypot(p.x - c.sx.x, p.z - c.sz.x) * 0.5; if (s < bs) { bs = s; best = { c, u: h.u, v: h.v }; } } }
    return best;
  }
  private act(a: string): void { this.acts.push(a); this.lastAct = this.realT; }

  // ------------------------------------------------------------ verbs
  start(): void { this.setTool('pinza'); if (this.phase === 'titulo') { this.phase = 'previa'; this.setView(this.cold ? 'brasas' : 'tabla'); } else this.setView('parrilla'); this.hud.play(); this.hud.setSpeed(this.speed); }
  setTool(t: Tool): void { if (this.held) this.drop(); this.handT = -1; this.tool = t; this.hud.setTool(t); this.audio?.play('click'); const w = TOOL_VIEW[t] ?? (this.view3 === 'brasas' ? 'parrilla' : undefined); if (w && w !== this.view3) this.setView(w); else if (this.rig.shot === 'corte') this.setView(this.view3); this.lastRake = null; }
  setView(w: ViewName): void { this.view3 = w; this.rig.shot = w; this.hud.setView(w); }
  crank(dh: number): void { const h = clamp(this.grillH + dh, GRILL.minH, GRILL.maxH); if (h === this.grillH) return; this.acts.push(h > this.grillH ? 'crank_up' : 'crank_down'); this.lastAct = this.realT; this.grillH = h; this.sim.send({ t: 'grill', h }); this.audio?.play('manivela', 0.69, 1.4, 0.3, 0.7); }
  /** Nothing burns and there is no glow left. */
  get cold(): boolean { const s = this.sim.latest; return !s.fire.lit && s.bed.massTotal < 0.15; }
  fuel(f: Fuel): void {
    if (!this.playing) return; const F = this.sim.latest.fire, B = this.sim.latest.bed;
    if (this.view3 !== 'brasas') this.setView('brasas');
    if (f === 'diario') { if (F.paper > 0.99) return this.note('Con ese diario alcanza.'); if (!F.paperLeft) return this.lend(); this.sim.send({ t: 'paper' }); this.audio?.play('soplar', -0.78, 1, 0, 0.4); }
    else if (f === 'astillas') { if (F.kindling > 0.99) return this.note('Ya hay astillas de sobra.'); if (!F.kindlingLeft) return this.lend(); this.sim.send({ t: 'kindling' }); this.audio?.play('leno', -0.78, 1, 0, 0.35); }
    else if (f === 'lenio') { if (F.logs.length >= 8) return this.note('No entra más leña en el brasero. Esperá que baje.'); if (!F.logsLeft) return this.lend(); this.sim.send({ t: 'log' }); this.audio?.play('leno', -0.78, 1.0, 0); if (F.lit) this.v.vfx.spark(-0.78, 1.02, 0, 14, 1.1); }
    else { if (F.small > 0.02 || F.logs.some((l) => l.flame > 0.02)) return this.note('Ya está prendido. Dale tiempo.'); if (F.paper <= 0) return this.note(F.kindling > 0 ? 'La astilla sola no agarra con un fósforo. Metele diario abajo.' : 'No hay nada para prender. Primero el diario (D) y las astillas (A).'); this.sim.send({ t: 'match' }); this.audio?.play('crujido', -0.78, 0.95, 0.05, 0.9); this.v.vfx.spark(-0.76, 0.95, 0.05, 8, 0.6); }
    this.act('log'); void B;
  }
  /** Out of something: the neighbour hands it over the wall, so a run never gets stuck. */
  private lend(): void { this.sim.send({ t: 'fuel', paper: 2, kindling: 2, logs: 4 }); this.note('No quedaba más. El vecino te pasó diario, astillas y leña por la medianera.'); }
  /** The step that is due to get the fire going. */
  private fuelNext(s: Snapshot): Fuel | null {
    const F = s.fire; if (F.small > 0.02 || s.bed.logsBurning > 0 || s.bed.massTotal > 0.7) return null;
    return F.paper < 0.99 && F.paperLeft ? 'diario' : F.kindling < 0.99 && F.kindlingLeft ? 'astillas' : F.logs.length < 5 && F.logsLeft ? 'lenio' : F.paper > 0 ? 'fosforo' : 'diario';
  }
  setSpeed(x: 1 | 2): void { this.speed = x; this.sim.send({ t: 'speed', scale: x }); this.hud.setSpeed(x); }
  /** Surface under a piece: bar tops or counter. */
  private floorOf(c: Cut): number { return c.pose.place === 'tabla' ? counterY(c.sx.x) : FIREBOX.floorY + this.gh.x; }
  private sendPose(c: Cut, place: MeatPose['place']): void { this.sim.send({ t: 'pose', id: c.id, pose: { ...c.pose, place } }); }
  private others(c: Cut, place: MeatPose['place']): Cut[] { return this.order.filter((o) => o !== c && o !== this.held && o.pose.place === place); }
  private restack(): void { const done: Cut[] = []; for (const c of this.order) if (c.pose.place === 'tabla' && c !== this.held) { c.base = stackHeight(c, done); done.push(c); } else c.base = 0; }

  press(): void {
    if (this.service) this.down = true; if (!this.playing) return; this.down = true;
    if (this.tool === 'pinza') {
      const h = this.pick(0.035, (c) => c.flipT < 0 && c.cutX === null); if (!h) return; const c = h.c, p = this.point(this.floorOf(c) + 0.02);
      this.from = { ...c.pose }; this.held = this.last = c; this.grab.set(c.sx.x - p.x, c.sz.x - p.z); this.audio?.play('tenazas', p.x, p.y, p.z, 0.8); this.act('lift'); this.heldT = 0; c.squash.v += 1.1; const kg = c.spec.massKg; c.lift.k = 95 / (1 + 0.5 * kg); c.sx.k = c.sz.k = 70 / (1 + 0.35 * kg); this.sendPose(c, 'aire'); this.restack();
    } else if (this.tool === 'mano' && this.pick(0.01)) this.touch(this.pick(0.01)!.c);
    else if (this.tool === 'mano' && this.view3 !== 'tabla') { this.handT = 0; this.act('hand'); }
    else if (this.tool === 'cuchillo') this.cut();
  }
  /** The oldest thermometer: press with a finger and compare with your own cheek, chin and forehead. */
  private touch(c: Cut): void {
    this.touchT = 0; this.touched = c; c.touched = this.realT; c.squash.v += 2.2; const k = c.kind, v = inner(k, c.stats), i = limits(k, this.table.target);
    this.audio?.play('apoyar', c.sx.x, this.floorOf(c), c.sz.x, 0.15); this.act('hand');
    this.note(!c.cooked && c.pose.place === 'tabla' ? `${cap(the(k))} está ${g(k, 'frío y blando', 'fría y blanda')}: todavía no pasó por el fuego.` : k === 'provoleta' ? (v < i.ready ? 'El queso todavía hace fuerza. Un ratito más.' : 'Se hunde el dedo: sacala antes de que se vaya.') : v < i.low ? `Se hunde como un cachete: ${the(k)} está ${g(k, 'crudo', 'cruda')}.` : v < i.ready ? `Cede y vuelve despacio, como la pera: a ${the(k)} le falta poco.` : v < i.over ? `Firme y con rebote, como la punta de la nariz: ${the(k)} está ${g(k, 'listo', 'lista')}.` : `Duro como la frente: ${the(k)} se pasó.`);
  }
  private heldT = 0; private touchT = -1; private touched: Cut | null = null;
  release(): void { this.down = false; this.lastRake = null; if (this.held) this.drop(); if (this.handT >= 0) { const h = this.handT; this.handT = -1; if (h > 0.4) this.hud.handTest(Math.round(h * 10) / 10); } }
  private drop(): void {
    const c = this.held!; this.held = null; this.hy.v += 0.35; c.lift.k = 95; c.sx.k = c.sz.k = 70; const x = c.sx.x, z = c.sz.x, toCounter = x > EDGE, f = this.from;
    this.order = [...this.order.filter((o) => o !== c), c];
    if (toCounter) {
      const r = x > ON_BOARD.x1 + 0.03 ? ON_TRAY : ON_BOARD, o = this.others(c, 'tabla'), s = freeSpot(c, clamp(x, r.x0, r.x1), clamp(z, r.z0, r.z1), c.pose.yaw, o, r, 0.40, c.spec.width > 0.2 ? 0.07 : 0.02) ?? { x: clamp(x, r.x0 + 0.1, r.x1 - 0.1), z: clamp(z, r.z0 + 0.1, r.z1 - 0.1), yaw: c.pose.yaw };
      Object.assign(c.pose, s, { place: 'tabla' }); const was = c.cooked; c.cooked = c.grilled > 20; if (c.cooked && f.place !== 'tabla') { c.restStart = this.sim.latest.simTime; if (!was) this.hud.clearLines(); }
      this.restack(); if (this.cuts.every((q) => q.pose.place === 'tabla')) this.setView('tabla'); this.act('board'); this.audio?.play('apoyar', x, BOARD.y, z, 0.45);
    } else {
      const s = freeSpot(c, clamp(x, ON_GRILL.x0, ON_GRILL.x1), clamp(z, ON_GRILL.z0, ON_GRILL.z1), c.pose.yaw, this.others(c, 'parrilla'), ON_GRILL);
      if (!s) { c.pose = { ...f, flipped: c.pose.flipped }; this.note(`Ahí no entra. Corre${lo(c.kind)} un poco o sacá algo primero.`); this.restack(); this.sendPose(c, c.pose.place); return; }
      Object.assign(c.pose, s, { place: 'parrilla' }); c.base = 0; this.started = true; this.act('place'); this.audio?.play('apoyar', x, 1.05, z, 0.9);
      if (this.view3 === 'tabla' && !this.cuts.some((q) => q.pose.place === 'tabla' && !q.cooked)) this.setView('parrilla');
    }
    this.sendPose(c, c.pose.place);
  }
  flip(): void {
    if (!this.playing) return; const c = this.held ?? this.pick(0.07, (q) => q.flipT < 0 && q.cutX === null)?.c; if (!c) { this.note('Apuntale a lo que querés dar vuelta y apretá F.'); return; }
    if (this.tool !== 'pinza') this.setTool('pinza'); this.turnOver(c);
  }
  /** Everything on the grill, one after the other. */
  flipAll(): void { if (!this.playing || this.held) return; const l = this.cuts.filter((c) => c.pose.place === 'parrilla' && c.flipT < 0).sort((a, b) => a.sx.x - b.sx.x); if (!l.length) return; if (this.tool !== 'pinza') this.setTool('pinza'); this.queueFlip = l.map((c, i) => ({ c, t: i * 0.42 })); }
  private turnOver(c: Cut): void { if (c.flipT >= 0 || c.cutX !== null) return; this.last = c; c.flipT = this.x ? PRE : 0; /* the express skips the reach: the piece jumps at once */ c.flipFrom = c.pose.flipped; if (c.pose.place !== 'tabla') { c.flips++; this.act('flip'); } this.sendPose(c, 'aire'); }
  cut(): void {
    const h = this.pick(0.02, (q) => q.pose.place === 'tabla'), c = h?.c; if (!h || !c) { if (this.cuts.every((q) => q.pose.place !== 'tabla')) this.note('Primero traé algo de la parrilla a la tabla.'); return; }
    if (!c.cooked) { this.note(`${cap(the(c.kind))} está sin cocinar: el cuchillo es para el final.`); return; } if (c.kind === 'provoleta') { this.note('La provoleta va entera a la mesa, con pan.'); return; } if (c.cutX !== null) return;
    this.hud.clearLines(); const L = c.spec.length; c.cutX = clamp((h.u - 0.5) * L, -0.27 * L, 0.29 * L); c.rested = this.sim.latest.simTime - c.restStart; this.last = c; this.act('cut'); this.audio?.play('cuchillo', c.sx.x, BOARD.y, c.sz.x, 1); c.open = 0; this.cutT = 0;
    void this.sim.vox(c.id).then((x) => { if (c.cutX === null) return; c.view.setVox(x); c.view.setCut(c.cutX); this.rig.shot = 'corte'; });
  }
  serve(): void { if (this.phase === 'final') return; this.events?.stop(); this.setRain(0); const t = this.sim.latest.simTime; for (const c of this.cuts) if (c.cooked && c.cutX === null) c.rested = t - c.restStart; if (this.held) this.drop(); this.phase = 'final'; this.finalT = -1; this.hud.serve(false); this.hud.status([]); this.hud.piece(null); this.hint(null); this.noteT = -1;
    // everything cooked gets arranged on the board; whatever is still on the fire stays there
    const o: Cut[] = []; for (const c of [...this.cuts].filter((q) => q.cooked && q.pose.place === 'tabla').sort((a, b) => b.spec.massKg - a.spec.massKg)) { const at = freeSpot(c, clamp(c.sx.x, ON_BOARD.x0, ON_BOARD.x1), c.sz.x, c.pose.yaw, o, ON_BOARD, 0.55, 0.03) ?? { x: BOARD.x + ((o.length % 3) - 1) * 0.08, z: BOARD.z, yaw: c.pose.yaw }; Object.assign(c.pose, at); c.base = stackHeight(c, o); o.push(c); }
    this.service = new Service(this.v, this.hud, this.rig, o, this.audio, this.seed, this.show.cast); this.hud.setServing(true); }
  service: Service | null = null;
  /** Trouble, paced. Null until the first piece goes on. */
  events: EventDirector | null = null; readonly gone: Cut[] = [];
  private trouble(dt: number): void {
    if (this.x) return; if (this.paused || !this.playing || !this.started) return; this.events ??= new EventDirector(this.seed, (['facil', 'normal', 'dificil'] as const).find((d) => d === this.hud.settings.dificultad) ?? 'normal', this.v, this.show);
    const S: Stage = { view: this.v, hud: this.hud, rig: this.rig, audio: this.audio, cuts: this.cuts, held: this.held, grillY: FIREBOX.floorY + this.gh.x, tableView: this.view3 === 'tabla', lose: (c, who) => this.lose(c, who), nudge: (c) => this.sendPose(c, c.pose.place), note: (t) => this.note(t), rain: (k) => this.setRain(k), flaring: this.flaring };
    this.events.update(dt, S, true, !this.flaring && !this.queueFlip.length && this.cuts.every((c) => c.flipT < 0));
  }
  /** Chorizos that went to the table early, in bread: they still count in the verdict, and the family waits better. */
  readonly choris: Cut[] = []; private fedAt = 0; /** Seconds since the table started applauding, -1 when it is not. */ private applauseT = -1;
  /** How hungry the table is, 0..1: it grows with the wait (faster for an impatient table) and a choripán takes most of it away. Shown on their faces, never as a bar. */
  get hunger(): number { return clamp(((this.realT - this.fedAt) * this.table.hurry - 150) / 600, 0, 1); }
  /** C on the board: a done chorizo becomes a choripán for the table, before the rest. */
  choripan(): void {
    if (!this.playing || this.held) return; const h = this.pick(0.04, (q) => q.pose.place === 'tabla' && q.kind === 'chorizo'), c = h?.c ?? this.cuts.find((q) => q.pose.place === 'tabla' && q.kind === 'chorizo' && q.cooked && q.cutX === null);
    if (!c) { this.note('Para un choripán, primero traé un chorizo cocido a la tabla.'); return; }
    if (!c.cooked || !isReady('chorizo', c.stats)) { this.note('Ese chorizo todavía no está: crudo en el pan, nunca.'); return; }
    if (this.choris.length >= 2) { this.note('Ya salieron dos choripanes. El resto, con el asado.'); return; }
    const i = this.cuts.indexOf(c); if (i < 0 || this.cuts.length < 2) return; this.cuts.splice(i, 1); this.order = this.order.filter((o) => o !== c); this.choris.push(c); c.view.group.visible = false; if (this.last === c) this.last = this.main; if (this.hover === c) this.hover = null;
    this.sendPose(c, 'aire'); this.restack(); this.act('choripan'); this.audio?.play('cuchillo', c.sx.x, BOARD.y, c.sz.x, 0.6);
    this.fedAt = this.realT - (this.realT - this.fedAt) * 0.25;
    const L: [CharacterId, string][] = [['tincho', '¡Choripán! Ahora sí, tomate tu tiempo con el resto.'], ['primo', '¡Gracias! ¿Me guardás otro?'], ['viejo', 'Así se arranca. Con chimichurri hubiera sido perfecto, pero bueno.'], ['caro', 'Uno a medias, que después no me entra el vacío.']];
    const [who, text] = L[(this.choris.length * 3 + this.seed) % L.length]!; this.voice({ who: NAMES[who], text, interrupt: true });
    this.note(`Salió un choripán para la mesa${this.choris.length === 1 ? ': la familia aguanta mejor la espera' : ''}.`);
  }
  /** A piece leaves the run for good: eaten by somebody who was not invited to it yet. */
  private lose(c: Cut, who: 'pancho' | 'tincho'): void {
    const i = this.cuts.indexOf(c); if (i < 0 || this.cuts.length < 2) return; this.cuts.splice(i, 1); this.order = this.order.filter((o) => o !== c); this.gone.push(c); c.gone = true; c.view.group.visible = false; if (this.last === c) this.last = this.main; if (this.hover === c) this.hover = null;
    this.sendPose(c, 'aire'); this.restack(); const l = EventDirector.lostLine(c, who); this.voice({ who: NAMES[l.who], text: l.text, interrupt: true }); this.note(who === 'pancho' ? `Perdiste ${the(c.kind)}. Pancho, no.` : `Alguien se comió ${the(c.kind)} de la tabla.`);
  }
  serveTo(id: string): void { this.service?.give(id); }
  /** The express run, when this game is one; it takes the taps and the frame. */
  /** 0 once somebody drank the cook's fernet. */
  fernet = 1;
  /** Express: the tongs take a piece from where it lies to `to` on the grill, held the whole way (start, then a lift, travel and set-down). */
  private carryJob: { c: Cut; to: { x: number; z: number; yaw: number }; t: number; dur: number; x0: number; z0: number; done: () => void } | null = null; private carryQ: { c: Cut; to: { x: number; z: number; yaw: number }; done: () => void }[] = [];
  carry(c: Cut, to: { x: number; z: number; yaw: number }, done: () => void): void { this.carryQ.push({ c, to, done }); }
  /** Express: one stroke of the fan, led by the wrist. */
  private fanT = -1;
  fanStroke(): void { this.fanT = 0; }
  x: Express | null = null; private xFam: { speaking: CharacterId | null; clap: number; laugh: number } = { speaking: null, clap: 0, laugh: 0 };
  /** What the express run may touch: the same verbs as the long game, without the drag and the menus. */
  host(): Host {
    return { v: this.v, rig: this.rig, sim: this.sim, audio: () => this.audio, cuts: this.cuts,
      setView: (w) => this.setView(w), setTool: (t) => this.setTool(t), setSpeed: (k) => this.setSpeed(k), crank: (dh) => this.crank(dh),
      send: (c, place) => this.sendPose(c, place), turn: (c) => { if (this.tool !== 'pinza') this.setTool('pinza'); this.turnOver(c); },
      lose: (c) => { const i = this.cuts.indexOf(c); if (i < 0) return; this.cuts.splice(i, 1); this.order = this.order.filter((o) => o !== c); this.gone.push(c); c.gone = true; c.view.group.visible = false; if (this.last === c) this.last = this.cuts[0] ?? c; if (this.hover === c) this.hover = null; this.sendPose(c, 'aire'); this.restack(); },
      others: (c, place) => this.others(c, place), restack: () => this.restack(), floorOf: (c) => this.floorOf(c), grillH: () => this.grillH, aim: (x, y) => this.aim(x, y), carry: (c, to, done) => this.carry(c, to, done), fanStroke: () => this.fanStroke(), dip: () => { this.dipT = 0; },
      drink: () => { this.fernet = 0.03; }, shot: (k) => { this.rig.shot = k; },
      applause: () => { this.applauseT = 0; this.audio?.play('aplauso', 2, 1, -1.5, 0.8); },
      family: (speaking, clap, laugh) => { this.xFam.speaking = speaking; this.xFam.clap = clap; this.xFam.laugh = laugh; } };
  }

  // ------------------------------------------------------------ frame
  /** A short answer to something the player just tried; the tutorial waits for it. */
  note(t: string, sec = Math.max(3.2, 1 + t.length * 0.045)): void { this.hint(null); this.hint(t); this.noteT = this.realT + sec; }
  private hint(t: string | null): void { if (this.realT < this.noteT) return; const k = t ?? ''; if (k !== this.hintKey) { this.hintKey = k; this.hud.hint(t); } }
  /** One line: the most urgent thing first. */
  private advice(s: Snapshot): string | null {
    const on = this.cuts.filter((c) => c.pose.place === 'parrilla'), raw = this.cuts.filter((c) => c.pose.place === 'tabla' && !c.cooked && c !== this.held), dn = (c: Cut) => (c.pose.flipped ? 1 : 0), n = (c: Cut) => cap(the(c.kind)), beef = this.main, next = this.fuelNext(s), dry = raw.find((c) => INFO[c.kind].salt && !salty(c) && !covered(c, raw)), idle = !on.length && s.bed.massTotal < 2;
    if (next && (idle || !s.fire.lit) && s.bed.massTotal < 0.7) return `${on.length ? 'Se murió el fuego. ' : ''}${{ diario: 'Primero el fuego: hacé bollos de diario y ponelos en el brasero (D).', astillas: 'Encima del diario, dos puñados de astillas (A).', lenio: `Arriba, la leña: ${s.fire.logs.length === 0 ? 'cinco leños' : s.fire.logs.length === 4 ? 'un leño más' : `${['', 'cuatro', 'tres', 'dos'][s.fire.logs.length]} más`} (L).`, fosforo: 'Listo el armado. Prendé el fósforo (P).' }[next]}`;
    /* BED: kilos of embers worth starting with, by how much there is to cook; they halve in some three minutes. Once there was enough to start with it stays "ready": otherwise a player who takes his time would be sent back to the shovel for ever while the embers burn out */
    const under = s.bed.massUnderGrill, left = s.bed.massLoose ?? s.bed.massTotal - under, high = s.bed.massTotal - under - left, BED = clamp(0.8 + 0.6 * raw.reduce((a, c) => a + c.spec.massKg, 0), 1.2, 2.5); if (under >= BED || (this.realT > 240 && under > 1) || (under > 1.5 && left < 0.9)) this.bedOk = true; else if (under < 1.2) this.bedOk = false;
    if (this.phase === 'previa' && !this.bedOk) {
      if (dry && s.bed.massTotal < 1.2) return this.view3 === 'tabla' ? `Con la sal (3), mantené apretado sobre ${the(dry.kind)}.` : 'Está agarrando. Mientras, andá a la tabla (E) y salá la carne.';
      if (s.bed.massTotal < Math.min(2.2, BED) && (s.bed.massTotal < 1.2 || s.bed.logsBurning)) return s.bed.logsBurning || s.fire.small > 0.05 ? 'Todavía es pura llama: se cocina con brasas, no con fuego. Aguantá un cachito, o poné ×2.' : 'Son pocas brasas: echale otro leño (L).';
      if (s.bed.massTotal < BED + 0.1 && s.fire.logs.length < 2) return `Se van consumiendo antes de empezar: echá ${s.fire.logs.length ? 'otro leño' : 'dos leños'} (L) y arrastrá lo que ya hay.`;
      /* the shovel only reaches what has fallen to the floor: asking for it before then is a hint nobody can follow */ if (left < 0.25 && high > 0.4) return 'Las brasas todavía están arriba, en el brasero: en un ratito caen y las arrastrás. Si no querés esperar, poné ×2.';
      const part = under / BED; return `Ya hay brasas. Con la pala (2), arrastralas desde el brasero hasta abajo de la parrilla${part < 0.15 ? '' : part < 0.5 ? ': vas por la cuarta parte' : part < 0.8 ? ': vas por la mitad' : ': falta poquito'}. Alcanza con una capa pareja que tape el fondo.`;
    }
    if (this.phase === 'previa') return dry ? `Con esa brasa alcanza. Elegí la sal (3) y mantené apretado sobre ${the(dry.kind)}. O arrancá directo.` : 'Con esa brasa alcanza para empezar. Con la pinza (1), arrastrá la carne hasta la parrilla, a la izquierda.';
    if (s.flares.length && s.flares[0]!.s > 0.35) return '¡Se prendió la grasa! Subí la parrilla (rueda o W) o corré la carne.';
    const burnt = on.find((c) => c.stats.char[0] > 0.18 && c.stats.char[1] > 0.18); if (burnt) return `${n(burnt)} se quemó de los dos lados: saca${lo(burnt.kind)} ya.`;
    /* only when turning it helps: the side on top has to be the less burnt one, or the cook flips for ever */ const burn = on.find((c) => c.stats.char[dn(c)]! > 0.20 && c.stats.char[1 - dn(c)]! < c.stats.char[dn(c)]! - 0.05); if (burn) return `${n(burn)} se está quemando abajo: apuntale y da${lo(burn.kind)} vuelta con F.`;
    const ready = on.filter((c) => isReady(c.kind, c.stats, this.table.target)), done = ready.find((c) => c.kind === 'provoleta' || (c.flips > 0 && tan(c) > 0.20) || inner(c.kind, c.stats) > limits(c.kind, this.table.target).over - 6); if (done) return `${n(done)} ya está: arrastra${lo(done.kind)} a la derecha, hasta la tabla.`;
    if (on.length && s.bed.massTotal < 0.7 && s.bed.logsBurning === 0 && !s.fire.logs.length) return 'Se está muriendo el fuego: echá dos leños (L) y esperá las brasas.';
    /* a log takes about a minute to become embers, so the warning comes while there is still something to cook with */ if (on.length + raw.length > 0 && s.bed.massTotal < 3.2 && s.fire.logs.length < 2) return `El fuego se va consumiendo: echá ${s.fire.logs.length ? 'otro leño' : 'dos leños'} (L), que tardan un rato en hacerse brasa.`;
    const turn = on.find((c) => c.kind !== 'provoleta' && ((c.stats.brown[dn(c)]! > 0.42 && c.stats.brown[1 - dn(c)]! < 0.30) || (c.flips === 0 && inner(c.kind, c.stats) > limits(c.kind, this.table.target).low - 6))); if (turn) return `${n(turn)} ${turn.stats.brown[dn(turn)]! > 0.42 ? 'ya tomó color abajo' : 'ya pide vuelta'}: apuntale y apretá F. Con G das vuelta todo.`;
    const pale = ready[0]; if (pale) return `${n(pale)} está ${g(pale.kind, 'cocido', 'cocida')} pero ${g(pale.kind, 'pálido', 'pálida')}: ${this.grillH > GRILL.minH + 0.015 ? 'bajá la parrilla (rueda o S) para que tome color' : left > 0.3 ? 'arrimale brasa con la pala (2)' : `con esta brasa no toma más color. Lleva${lo(pale.kind)} a la derecha, hasta la tabla`}.`;
    /* how much is "few" depends on what is cooking; after a pass of the shovel it waits half a minute, so a player who did what it said is not told again at once while the brasero drops more */
    const load = on.reduce((a, c) => a + c.spec.massKg, 0), need = clamp(0.9 + 0.3 * load, 1.1, 1.8);
    if (on.length && under < need && left > 0.4 && this.realT - this.rakedT > 30) return 'Quedan pocas brasas abajo de la carne: con la pala (2), arrastrá las que quedaron en el brasero, también las de los bordes.';
    const slow = this.grillH > 0.175 ? on.find((c) => c.flipT < 0 && c.grilled > 45 && c.flips === 0 && c.stats.brown[dn(c)]! < 0.16) : undefined; if (slow) return `A ${the(slow.kind)} no le agarra color: bajá un poco la parrilla (rueda o S).`.replace('A el ', 'Al ');
    const chori = this.choris.length < 2 && !this.canServe ? this.cuts.find((c) => c.kind === 'chorizo' && c.pose.place === 'tabla' && c.cooked && isReady('chorizo', c.stats) && c.cutX === null) : undefined;
    if (chori && this.hunger > 0.15) return `${this.view3 === 'tabla' ? 'La mesa tiene hambre: apuntale al chorizo y apretá C' : 'La mesa tiene hambre: en la tabla (E), apretá C sobre el chorizo'} y sale un choripán.`;
    if (raw.length && this.started) return on.length ? `Falta poner ${raw.length === 1 ? the(raw[0]!.kind) : raw.length + ' cosas'}. ${dry ? `Antes, sal (3) sobre ${the(dry.kind)}.` : 'Lo grande va primero, lo chico tarda menos.'}` : `La parrilla quedó vacía y falta cocinar ${raw.length === 1 ? the(raw[0]!.kind) : raw.length + ' cosas'}: con la pinza (1), ${raw.length === 1 ? 'lleva' + lo(raw[0]!.kind) : 'llevalas'} al fuego.`;
    if (on.length && this.cuts.every((c) => c.grilled < 14)) return 'Con la rueda (o W y S) subís y bajás la parrilla. Con la mano (5) medís el calor.';
    if (this.canServe) { const r = this.cuts.filter((c) => c.cooked && INFO[c.kind].beef && c.cutX === null && s.simTime - c.restStart < 150); return r.length ? 'Dejá descansar la carne un cachito, que se acomodan los jugos.' : this.cuts.some((c) => c.cutX !== null) ? 'Mirá ese corte. Enter para servir en la mesa.' : 'Agarrá el cuchillo (6) y cortá por donde quieras. O Enter para servir.'; }
    return null;
  }
  private setPhase(): void {
    if (this.phase === 'titulo' || this.phase === 'final') return; const on = this.cuts.some((c) => c.pose.place !== 'tabla') || this.held;
    this.phase = !this.started ? 'previa' : on || !this.cuts.some((c) => c.cooked) ? 'cocinando' : this.cuts.some((c) => c.cutX !== null) ? 'cortando' : 'reposo';
  }
  private fireRow(s: Snapshot): StatusRow {
    const m = s.bed.massUnderGrill, F = s.fire, burning = s.bed.logsBurning > 0, r = (text: string, tone: string) => ({ name: 'Fuego', text, tone, k: clamp(m / 3) });
    if (m > 3.6) return r('brasas bravas', 'ojo'); if (m > 0.9) return r(m > 1.9 ? 'buenas brasas' : 'brasas justas', 'bien');
    if (s.bed.massTotal > 1.2) return r('brasas para arrastrar', 'ojo'); if (burning) return r('pura llama', 'nada'); if (F.small > 0.02) return r('agarrando', 'nada'); return m > 0.3 ? r('pocas brasas', 'mal') : r('apagado', 'mal');
  }
  private panels(s: Snapshot): void {
    const hard = this.hud.settings.dificultad === 'dificil', easy = this.hud.settings.dificultad === 'facil', kinds = [...new Set(this.cuts.map((c) => c.kind))];
    this.hud.fuel({ diario: s.fire.paperLeft > 90 ? null : s.fire.paperLeft, astillas: s.fire.kindlingLeft > 90 ? null : s.fire.kindlingLeft, lenio: s.fire.logsLeft, fosforo: s.fire.paperLeft > 90 ? null : 1 }, this.fuelNext(s));
    this.hud.status([this.fireRow(s), ...kinds.flatMap((k) => { const l = this.cuts.filter((c) => c.kind === k && c.pose.place === 'parrilla'); if (!l.length) return []; const w = l.map((c) => Math.max(...c.stats.char) > 0.2 ? faceWord(k, 1, Math.max(...c.stats.char)) : easy ? innerWord(k, c.stats, this.table.target) : isReady(k, c.stats, this.table.target) && !hard ? { text: 'para mirar', tone: 'bien' as const } : { text: '', tone: 'nada' as const }), r = { mal: 3, ojo: 2, bien: 1, nada: 0 }; const t = w.reduce((a, b) => (r[b.tone] > r[a.tone] ? b : a)); if (t.tone === 'nada' && !easy) return []; return [{ name: l.length > 1 ? `${INFO[k].many} ×${l.length}` : cap(INFO[k].name), text: l.length > 1 ? plural(t.text) : t.text, tone: t.tone, k: !easy ? 0 : clamp(inner(k, l.reduce((a, c) => (inner(k, c.stats) < inner(k, a.stats) ? c : a)).stats) / limits(k, this.table.target).ready) }]; })]);
    const c = this.hover; if (!c || c.cutX !== null || this.tool === 'pala' || this.tool === 'abanico') { this.hud.piece(null); } else {
      const dn = c.pose.flipped ? 1 : 0, up = 1 - dn, m = c.stats, rows: [string, string, string][] = c.grilled > 0 || c.pose.place === 'parrilla' ? [['Abajo', faceWord(c.kind, m.brown[dn]!, m.char[dn]!).text, faceWord(c.kind, m.brown[dn]!, m.char[dn]!).tone], ['Arriba', faceWord(c.kind, m.brown[up]!, m.char[up]!).text, faceWord(c.kind, m.brown[up]!, m.char[up]!).tone], ...(!easy && !(this.realT - c.touched < 25) ? [] : [['Adentro', innerWord(c.kind, m, this.table.target).text, innerWord(c.kind, m, this.table.target).tone] as [string, string, string]])] : INFO[c.kind].salt ? [['Sal', salty(c) ? 'puesta' : c.saltedG > 0 ? 'poca' : 'ninguna', c.saltedG > 0 ? 'bien' : 'nada']] : [];
      _tip.set(c.sx.x, this.floorOf(c) + 0.06, c.sz.x - c.spec.width * 0.5 - 0.02).project(this.v.camera); this.hud.piece({ name: cap(INFO[c.kind].name), rows, x: _tip.x * 0.5 + 0.5, y: 0.5 - _tip.y * 0.5 });
    }
    this.hud.serve(this.canServe && (this.phase === 'cortando' || this.cuts.every((q) => !q.cooked || s.simTime - q.restStart > 60)));
  }
  update(dt: number, s: Snapshot, fresh: boolean): void {
    this.time += dt; if (!this.paused) this.realT += dt; const play = this.playing, V = this.v, Y = V.yard;
    if (fresh) for (const m of s.meats) { const c = this.cuts.find((q) => q.id === m.id); if (c) { c.stats = m.stats; c.peak = Math.max(c.peak, m.stats.coreC); } }
    // crank
    if (play) { const k = (this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0) - (this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0); if (k) this.crank(k * dt * 0.07); if (this.held && this.keys.has('r')) this.held.pose.yaw += dt * 1.9; }
    this.gh.to(this.grillH, dt); Y.setGrill(this.gh.x);
    // while the fire is being laid the basket is the subject; once there are embers to move, the whole floor is
    if (this.view3 === 'brasas' && (this.rig.shot === 'brasas' || this.rig.shot === 'brasero')) this.rig.shot = this.tool !== 'pala' && this.tool !== 'abanico' && s.bed.massTotal < 1.2 ? 'brasero' : 'brasas';
    // hand target
    if (!this.carryJob && this.carryQ.length && !this.held) { const q = this.carryQ.shift()!; if (this.cuts.includes(q.c)) { const c = q.c; this.last = c; this.hx.set(c.sx.x); this.hz.set(c.sz.x); this.carryJob = { c, to: q.to, t: this.x ? -0.001 : -0.18, dur: 0.62, x0: c.sx.x, z0: c.sz.x, done: q.done }; } }   // the tongs go to it and close first, then lift
    if (this.carryJob && this.carryJob.t < 0) { const J0 = this.carryJob, c = J0.c; J0.t += dt; this.hx.set(c.sx.x); this.hz.set(c.sz.x); if (J0.t >= 0) { this.from = { ...c.pose }; this.held = this.last = c; this.grab.set(0, 0); this.heldT = 0; c.squash.v += 1.1; const kg = c.spec.massKg; c.lift.k = 95 / (1 + 0.5 * kg); c.sx.k = c.sz.k = 70 / (1 + 0.35 * kg); this.sendPose(c, 'aire'); this.restack(); this.audio?.play('tenazas', c.sx.x, 1, c.sz.x, 0.8); J0.t = 0; } }
    const J = this.carryJob; let planeY = this.view3 === 'tabla' ? BOARD.y + 0.03 : this.tool === 'pala' ? FIREBOX.floorY + 0.012 : this.tool === 'abanico' ? FIREBOX.floorY + 0.10 : FIREBOX.floorY + this.gh.x + 0.03; const p = this.point(planeY).clone(); let tx = clamp(p.x, -1.0, 1.66), tz = clamp(p.z, -0.32, 0.5); const held = this.held;
    if (J && J.t >= 0 && this.held === J.c) { J.t += dt; const u = smooth(0, 1, J.t / J.dur); tx = J.x0 + (J.to.x - J.x0) * u; tz = J.z0 + (J.to.z - J.z0) * u; planeY = counterY(J.x0) + (FIREBOX.floorY + this.gh.x + 0.03 - counterY(J.x0)) * u; p.set(tx, planeY, tz);
      if (J.t >= J.dur + 0.08) { this.carryJob = null; const c = J.c; if (this.held === c) { this.held = null; c.lift.k = 95; c.sx.k = c.sz.k = 70; Object.assign(c.pose, J.to, { place: 'parrilla' }); c.base = 0; this.started = true; this.audio?.play('apoyar', c.pose.x, 1.05, c.pose.z, 0.9); this.sendPose(c, 'parrilla'); this.order = [...this.order.filter((o) => o !== c), c]; } J.done(); } }
    // hx/hz follow faster than the meat, which hangs from them; in the express the hand keeps to the middle of the screen while the head turns
    if (this.x && !held && !J) { this.hx.set(tx); this.hz.set(tz); } else { this.hx.to(tx, dt); this.hz.to(tz, dt); } const raised = held ? (J ? 0.10 * Math.sin(Math.PI * clamp(J.t / J.dur)) + 0.03 : 0.10) : this.down ? 0 : 0.05; this.hy.to(planeY + raised, dt);
    if (held) { held.sx.to(this.hx.x + this.grab.x, dt); held.sz.to(this.hz.x + this.grab.y, dt); held.pose.place = held.sx.x > EDGE ? 'tabla' : 'parrilla'; this.heldT += dt; held.lift.to(this.heldT < 0.13 ? 0.002 : 0.085, dt);
      // the tongs slip on a heavy piece swung fast: it falls back where it is, once a game at most, after a first warning wobble
      { const kg = held.spec.massKg, sp = Math.hypot(this.hx.v, this.hz.v); if (kg > 0.75 && this.heldT > 0.4 && this.slips < 2 && this.hud.settings.dificultad !== 'facil') { this.slipA = sp > 1.0 + 0.5 / kg ? this.slipA + dt : Math.max(0, this.slipA - dt * 2); if (this.slipA > 0.12 && this.slips === 0) { this.slips = 1; this.slipA = -0.6; held.squash.v += 1.6; this.audio?.play('tenazas', held.sx.x, 1, held.sz.x, 0.5); this.note('Ojo, se resbala de la pinza: con las piezas pesadas, más despacio.'); } else if (this.slipA > 0.35 && this.slips === 1) { this.slips = 2; this.slipA = 0; this.note(`Se te resbaló ${the(held.kind)} de la pinza.`); const h0 = held; queueMicrotask(() => { if (this.held === h0) this.drop(); }); } } }
      // carrying it to the edge of the screen walks you over to the board, or back to the grill
      const side = J ? 0 : this.view3 !== 'tabla' ? (this.mx > 0.72 ? 1 : 0) : this.mx < -0.62 ? -1 : 0; this.edgeT = side ? this.edgeT + dt : 0; if (this.edgeT > 0.22) { this.edgeT = 0; this.setView(side > 0 ? 'tabla' : 'parrilla'); } }
    if (play) this.hover = held ?? this.pick(0.02)?.c ?? null; else this.hover = null;
    for (const q of this.queueFlip) { q.t -= dt; if (q.t <= 0 && q.c.pose.place === 'parrilla' && q.c !== held) this.turnOver(q.c); } this.queueFlip = this.queueFlip.filter((q) => q.t > 0);
    if (this.cutT >= 0 && this.cuts.some((c) => c.cutX !== null)) { this.cutT += dt; if (this.cutT > 6 && this.rig.shot === 'corte' && this.cuts.some((c) => c.cooked && c.cutX === null && c.kind !== 'provoleta')) { this.cutT = -1; this.rig.shot = 'tabla'; } }
    for (const c of this.cuts) this.movePiece(c, dt, s);
    this.tools(dt, s, p, play);
    // hard: gusts fan the coals where they please, so they flare hot and burn out sooner
    if (this.hud.settings.dificultad === 'dificil' && this.phase === 'cocinando') { this.gustT -= dt; if (this.gustT < 0) { const n = Math.floor(this.realT * 7) * 0.618; this.gustX = GRILL.x0 + (n % 1) * (GRILL.x1 - GRILL.x0); this.gustN = 14; this.gustT = 9 + ((n * 3.7) % 1) * 12; this.audio?.play('soplar', this.gustX, 1, 0.1, 0.8); } if (this.gustN > 0 && fresh) { this.gustN--; this.sim.send({ t: 'blow', x: this.gustX, z: 0, strength: 1 }); } }
    this.trouble(dt);
    const fl = s.flares.some((f) => f.s > 0.3); if (fl && !this.flaring) { this.flares++; this.rig.shake = 0.5; } this.flaring = fl;
    // camera + lens
    this.hud.holding(!!held && play);
    const L = held ?? (this.hover && this.view3 === 'parrilla' ? this.hover : this.last), g = this.phase === 'final' ? this.main : L, f = this.view3 === 'brasas' ? _f.set(this.hx.x * 0.4, 0.86, 0.12) : _f.set(this.view3 === 'parrilla' ? clamp(g.sx.x, GRILL.x0, GRILL.x1) : g.sx.x, this.floorOf(g) + 0.03, g.sz.x + 0.03); this.rig.update(dt, this.time, this.x ? 0 : this.mx, this.x ? 0 : this.my, this.phase === 'titulo' ? _f.set(0.1, 1.06, 0) : this.service ? this.service.focus : f); V.post.focus.value = this.rig.focus; V.post.bokeh.value = this.rig.bokeh; V.post.focusRange.value = 0.55 + this.rig.focus * 0.35;
    const c = V.camera; c.getWorldDirection(_d); this.audio?.setListener(c.position.x, c.position.y, c.position.z, _d.x, _d.y, _d.z);
    if (this.phase === 'titulo' || this.paused) return;
    if (this.x) { if (!this.paused) this.x.update(dt, s); } else
    // talk, clock, tutorial
    if (fresh) {
      const m = this.main; this.setPhase(); this.hud.setClock(s.simTime); if (this.playing) { this.hint(this.advice(s)); this.panels(s); } this.hud.setThermometer(this.hud.settings.dificultad === 'facil' ? (this.hover ?? this.last).stats.coreC : null);
      // the family comments on the main piece only
      if (this.intro.length && this.playing) { if (this.realT >= this.introT) { const [w, t] = this.intro.shift()!; this.voice({ who: NAMES[w], text: t, ms: readMs(t) }); this.introT = this.realT + readMs(t) / 1000 + 0.5; } this.dtTalk = 0; this.acts = []; } else {
      const line = this.dir.update({ snap: { ...s, meat: m.stats, pose: { ...m.pose, place: m === held ? 'aire' : m.pose.place } }, phase: this.phase as Exclude<Phase, 'titulo'>, sinceAction: this.realT - this.lastAct, flips: m.flips, tool: this.tool, upFace: m.pose.flipped ? 0 : 1, grillH: this.grillH, placedAt: m.grilled > 0 ? m.grilled : null, actions: this.acts, kinds: this.cuts.map((c) => c.kind), main: m.kind }, this.dtTalk); this.dtTalk = 0; this.acts = []; if (line) this.voice(line); }
    }
    this.dtTalk += dt;
    // the family at the table: who talks, what is left on each plate, and they keep an eye on the cook
    const F = V.family, S0 = this.service, now = this.x ? this.xFam.speaking : S0 ? S0.speaking : this.time < this.talkUntil ? this.talker : null; F.speaking = now === 'pancho' ? null : now; F.plates = S0 ? S0.plates : {}; F.look?.copy(V.camera.position); F.clap = this.x ? this.xFam.clap : this.applauseT >= 0 && this.applauseT < 7 ? 1 : 0; { const k = this.time - this.talkUntil; F.laugh = this.x ? this.xFam.laugh : !S0 && this.jokeT > 0 && k > -0.3 && k < 2.2 ? this.jokeT * Math.sin(Math.PI * (k + 0.3) / 2.5) : 0; } if (this.applauseT >= 0) this.applauseT += dt;
    { const w = V.yard.wet as unknown as { value: number }; w.value += (this.rainSent - w.value) * Math.min(1, dt / (this.rainSent > w.value ? 25 : 150)); }   // paving wets in half a minute and dries over minutes
    V.yard.setFernet(this.fernet * (1 - clamp(this.realT / 1800)));   // the cook's own glass: the afternoon, without a clock
    // the picada goes as they wait: most of it inside the first few minutes, the last cube sits there
    { const pk = this.picada === undefined ? (this.picada = V.scene.getObjectByName('picada') ?? null) : this.picada, left = 1 - clamp((this.realT * this.table.hurry) / 420) * 0.92; if (pk) for (const o of pk.children) if (o instanceof THREE.InstancedMesh) o.count = Math.max(1, Math.ceil((o.userData.n as number) * left)); }
    const mood = S0 ? 0.6 : 0.62 - 0.5 * this.hunger; F.mood ??= {}; for (const id of Object.keys(NAMES) as CharacterId[]) if (id !== 'pancho') (F.mood as Record<string, number>)[id] = mood;
    if (this.service) { const S = this.service; S.walk = this.down || this.keys.has('w') || this.keys.has('arrowup'); if (!this.paused) S.update(dt, this.mx, this.my); if (S.state === 'listo' && this.finalT < 0 && !S.done) { S.done = true; this.finalT = 0; } }
    if (this.finalT >= 0) { this.finalT += dt; if (this.finalT > 1.4 && this.finalT - dt <= 1.4) { this.hud.setServing(false); const S1 = this.service!, ate = [...S1.board.filter((c) => !S1.fell.includes(c)), ...this.choris], v = settle(makeFeast([...this.cuts, ...this.choris], { target: this.table.target, hurry: this.table.hurry, realSeconds: Math.max(0, this.realT - Math.min(240, 130 * this.choris.length)), flares: this.flares, hard: this.hud.settings.dificultad === 'dificil' }), { served: S1.served, lost: S1.lost, stolen: this.gone.length, kg: ate.reduce((a, c) => a + (c.kind === 'provoleta' ? 0 : c.spec.massKg), 0), need: kilosFor(this.table.guests) }); v.facts = { total: v.total, flares: this.flares, fell: S1.lost, choris: this.choris.length, seconds: this.realT, table: S1.score, items: v.items.map((i) => ({ label: i.label, score: i.score })) }; this.hud.verdict(this.onVerdict(this.turn(v))); if (v.applause) { this.audio?.play('aplauso'); this.applauseT = 0; } } }
  }
  private movePiece(c: Cut, dt: number, s: Snapshot): void {
    const S = this.service; if (S) { const f = S.fixed.get(c); if (f) return; const q = S.poseOf(c); if (q) { c.sx.to(c.pose.x, dt); c.sz.to(c.pose.z, dt); c.rest.to(c.base, dt); c.view.flex(0, 0, 0); c.view.place(q.y + BOARD.y + c.rest.x, 0, c.pose.flipped ? 1 : 0, c.yaw.x + q.yaw, q.x, q.z, q.tilt); return; } }
    const held = c === this.held;
    if (!held) { c.sx.to(c.pose.x, dt); c.sz.to(c.pose.z, dt); c.lift.to(0, dt); if (c.lift.x < 0) { if (!c.slapped) this.land(c, -c.lift.v); c.lift.x = 0; c.lift.v = 0; } } else c.slapped = false;
    c.yaw.to(c.pose.yaw, dt); c.rest.to(held ? 0 : c.base, dt);
    // stepping from grill to counter must not make it jump
    const y0 = this.floorOf(c), was = this.floors.get(c) ?? y0, crank = c.pose.place === 'parrilla' && Math.abs(y0 - was) < 0.01; let o = (this.off_.get(c) ?? 0) + (crank ? 0 : was - y0); o *= Math.exp(-dt * 10); this.off_.set(c, o); this.floors.set(c, y0);
    // flip: the tongs settle, peel the edge up slowly and then gravity takes it. Heavy cuts take longer; the slap is heard as it lands
    if (held) c.roll *= Math.exp(-dt * 7);
    let hop = 0, roll = c.pose.flipped ? 1 : 0; if (c.flipT >= 0) { const T = flipTime(c), t0 = c.flipT; c.flipT += dt; if (t0 <= T - 0.36 && c.flipT > T - 0.36) this.audio?.play('girar', c.sx.x, y0, c.sz.x, c.spec.massKg > 0.6 ? 0.9 : 0.5); const a = clamp((c.flipT - PRE) / (T - PRE)), pre = c.flipT < PRE && c.flipT > PRE - 0.09 ? -0.018 * Math.sin(((c.flipT - PRE + 0.09) / 0.09) * Math.PI) : 0, e = Math.pow(a, 1.75) + pre; c.turn = Math.max(0, e); hop = 0.07 * 4 * a * (1 - a) * (0.6 + 0.4 * clamp(c.spec.massKg)); /* the tongs reach it and pinch first (PRE), then lift it clear and roll it */ roll = c.flipFrom ? 1 + e : e; if (a >= 1) { c.flipT = -1; this.letGo = { c, until: this.time + 0.28 }; c.pose.flipped = !c.flipFrom; roll = c.pose.flipped ? 1 : 0; this.land(c, 1.1); if (!held) this.sendPose(c, c.pose.place); } }
    c.view.place(y0 + o + c.rest.x, c.lift.x + hop, roll + c.roll / Math.PI, c.yaw.x, c.sx.x, c.sz.x, c.swing.to(held ? clamp(-c.sx.v * 0.10, -0.22, 0.22) : 0, dt));
    // hanging from the tongs it droops, and every tug of the hand travels down to the loose end
    const acc = dt > 0 ? clamp((c.lift.v - c.lastV) / dt / 9.8, -1, 1.5) : 0, side = Math.min(0.10, c.spec.length * 0.23), far = c.spec.length / 2 + side, air = held || c.flipT >= 0; c.lastV = c.lift.v;
    c.droop.to(air ? c.slack * (c.flipT >= 0 ? 0.45 * Math.sin(Math.PI * clamp(c.turn)) : 1 + 0.6 * acc) : 0, dt); const room = (c.lift.x + (c.flipT >= 0 ? 0.05 : 0.004)) * (far + 0.08) / (far * far); if (c.droop.x > room) { c.droop.x = room; c.droop.v *= 0.4; }
    c.view.flex(c.droop.x, side * (c.spec.length > 0.2 ? 1 : 0), clamp(c.squash.to(0, dt), -0.08, 0.24));
    if (c.cutX !== null && (this.cutT < 0 || this.cutT > 0.95 || c !== this.last)) { c.open = Math.min(1, c.open + dt * 0.9); c.view.setOpen(1 - Math.pow(1 - c.open, 3)); }
    // rested meat keeps its juice; cut in a hurry, it ends up on the board
    c.view.spill(!c.cooked || c.pose.place !== 'tabla' || held || !INFO[c.kind].beef ? 0 : 0.22 * clamp((s.simTime - c.restStart) / 240) + (c.cutX !== null ? c.open * (0.25 + 0.55 * (1 - clamp(c.rested / 260))) : 0));
    if (c.pose.place === 'parrilla' && !held && this.playing) c.grilled += dt;
  }
  /** Weight arriving on the bars or the board: it squashes, the head feels it, and hot iron answers with smoke. */
  private land(c: Cut, v: number): void {
    c.slapped = true; const m = clamp(c.spec.massKg / 1.2, 0.08, 1), k = clamp(v / 1.1, 0.25, 1); c.squash.v += k * (c.kind === 'tira' ? 1.6 : 4.2) * (0.5 + 0.5 * m); c.droop.v -= k * 1.2 * c.slack; c.yaw.v += (c.id % 2 ? 1 : -1) * 0.5 * k; this.rig.kick(0.11 * m * k); if (m > 0.4) this.rig.shake = Math.max(this.rig.shake, 0.22 * k);
    if (c.pose.x < EDGE && c.pose.place !== 'tabla') { const n = Math.round(2 + 5 * m), y = this.floorOf(c) + 0.004; for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + c.id, X = c.sx.x + Math.cos(a) * c.spec.length * 0.45, Z = c.sz.x + Math.sin(a) * c.spec.width * 0.5; this.v.vfx.puff(X, y, Z, 0.16 * k, 0.035 + 0.03 * m, 0.30, 0.2); } if (this.v.time.value > 0) this.v.vfx.spark(c.sx.x, y - 0.05, c.sz.x, Math.round(1 + 4 * m * k), 0.6); }
  }
  private floors = new Map<Cut, number>();
  private aimAt = new THREE.Vector3(); private lower = 0;   /* 0..1: the express hand slides down out of view while the head turns to Pancho or Tincho */ private dtTalk = 0; private noteT = -1; private jaw = 0; private bend = 0; /** the tongs' turn round their own length, following the hand */ private roll = 1.38; /** after a turn the tongs stay a moment on the piece, opening, before they leave */ private letGo: { c: Cut; until: number } | null = null; /** a quick dip of the tongs (into the chimichurri), seconds since it began */ private dipT = -1; private tip = new THREE.Vector3(1, 1, 0); private from: MeatPose = { x: 0, z: 0, yaw: 0, flipped: false, place: 'tabla' }; private gustT = 12; private gustX = 0; private gustN = 0;
  reply(id: string): void { const l = this.dir.reply(id); if (l) this.voice(l); }
  /** Say a line and let the one who says it move their mouth and hands at the table for about as long as it takes to read. */
  private talker: CharacterId | null = null; private talkUntil = 0; /** how funny the table found the last line, 0..1 */ private jokeT = 0;
  private voice(l: Parameters<Hud['say']>[0]): void { this.hud.say(l); const id = WHO[l.who]; if (id) { this.talker = id; this.talkUntil = this.time + 1.2 + l.text.length * 0.055; this.jokeT = l.interrupt || /[!¡]|quem|llama|fuego!/i.test(l.text) ? 0 : 0.45 + 0.55 * ((l.text.length * 7) % 10) / 10; } }

  private tools(dt: number, s: Snapshot, p: THREE.Vector3, play: boolean): void {
    const gripped = this.held ?? this.cuts.find((c) => c.flipT >= 0) ?? null, planeFloor = this.view3 === 'tabla' ? counterY(this.hx.x) : FIREBOX.floorY + this.gh.x;
    const Y = this.v.yard, x = this.hx.x, y = this.hy.x, z = this.hz.x; Y.restTools(); let sting = 0; const H = this.v.hands, cam = this.v.camera; H.hide();
    if (!this.x && (this.rig.shot === 'vistazo' || this.rig.shot === 'perro')) return;   // the head turned away: hands out of sight
    if (!this.x && this.rig.turning && !gripped && !this.carryJob && this.tool !== 'abanico') return;   // while the head swings from the fire to the board, the arm stays down out of sight
    if (play && this.tool === 'pinza' && (gripped || this.view3 !== 'brasas')) {
      const rel = !gripped && this.letGo && this.time < this.letGo.until && this.cuts.includes(this.letGo.c) ? this.letGo.c : null, pinch = gripped && gripped.flipT >= 0 && gripped.flipT < PRE - 0.07 ? 0 : 1;
      const reach = this.carryJob && this.carryJob.t < 0 ? this.carryJob : null, T = Y.tongs, grip = gripped ? pinch : reach ? (reach.t > -0.07 ? 1 : 0) : this.down ? 0.8 : 0, c = gripped ?? rel ?? this.last, turning = c.flipT >= 0, W = c.spec.width, r = W * 0.31;
      // while turning, the tongs hold the near edge up and over, then let it fall and pull back
      const th = turning ? Math.PI * c.turn : 0, on = th < 1.9, A = Math.min(th, 1.9), lie = Math.sin(th) * W * 0.43;
      const on2 = on || !!rel, ex = gripped || rel ? c.sx.x + Math.min(0.10, c.spec.length * 0.23) : x, ez = gripped ? c.sz.x + r * Math.cos(A) + (on ? 0 : (th - 1.9) * 0.10) : rel ? c.sz.x + r * 0.6 : z + 0.02, ey = gripped ? this.floorOf(c) + c.rest.x + c.lift.x + c.spec.thickness * 0.6 + (on ? lie + r * Math.sin(A) : 0.15) : rel ? this.floorOf(c) + c.rest.x + c.spec.thickness * 0.6 + 0.012 : y;
      if (this.dipT >= 0) { this.dipT += dt; if (this.dipT > 0.45) this.dipT = -1; } _tip.set(ex, ey - (this.dipT >= 0 ? 0.045 * Math.sin(Math.PI * Math.min(1, this.dipT / 0.45)) : 0), ez); if (this.held === c && !turning) T.position.copy(_tip); else T.position.copy(this.tip.lerp(_tip, 1 - Math.exp(-dt * (turning ? (c.flipT < PRE ? 22 : on ? 45 : 16) : rel ? 14 : 9))));   /* reaches the piece in the pinch time, rides it, then leaves without a jump */ this.tip.copy(T.position); this.bend += ((turning && on ? Math.sin(A) * 0.18 : 0) - this.bend) * (1 - Math.exp(-dt * 20));
      /* the express keeps the tongs still in the corner of the view, like a held tool: the pieces jump by themselves, so no reach ever looks broken */ if (this.x) { const y0 = this.view3 === 'tabla' ? BOARD.y + 0.07 : FIREBOX.floorY + this.gh.x + 0.09, away = (this.lower += ((this.rig.shot === 'perro' || this.rig.shot === 'vistazo' ? 1 : 0) - this.lower) * (1 - Math.exp(-dt * 6))), d = _tip.set(0.25, -0.12 - away * 1.6, 0.5).unproject(cam).sub(cam.position).normalize(), k = d.y < -0.05 ? clamp((y0 - cam.position.y) / d.y, 0.35, 1.1) : 0.8; const far = _sh.copy(cam.position).addScaledVector(d, k), hand = _she2.set(0.68, -0.80 - away * 0.9, 0.5).unproject(cam).sub(cam.position).normalize().multiplyScalar(0.42).add(cam.position); T.position.copy(hand).addScaledVector(far.sub(hand).normalize(), 0.36); this.aimAt.copy(hand).multiplyScalar(2).sub(T.position); this.tip.copy(T.position); this.bend = 0; }   // the hand low in the right corner, the tips reaching toward the meat
      this.jaw += ((grip && !this.x ? 1 : 0) - this.jaw) * (1 - Math.exp(-dt * 14)); const thick = clamp(c.spec.thickness * 0.42, 0.012, 0.030), near = !gripped && this.hover ? 1 : 0; this.gap.to(this.x ? 0.017 : gripped ? thick : near ? thick * 1.35 : this.down ? 0.006 : 0.017, dt); void on2; const gap = this.gap.x; // gripping: one jaw over the piece, one under
      { if (this.x) _sh.copy(this.aimAt); else _sh.set(0.28, -0.40, -0.20).applyEuler(_she.set(0, new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ').y, 0)).add(cam.position); _sh.sub(T.position).normalize(); const aimY = Math.atan2(_sh.x, _sh.z), aimP = clamp(-Math.asin(clamp(_sh.y, -1, 1)), -0.70, 0.30);   // the handle points back to a spot low and right in front of the eye: the hand stays in the corner of the view and the arm leaves by the bottom edge, never across the eye
        const tp = aimP - this.bend + clamp(this.hz.v * 0.08, -0.2, 0.2), ty = aimY; { const r = backRoll(GRIPS.pinza, ty, tp, cam, T.position); this.roll += Math.atan2(Math.sin(r - this.roll), Math.cos(r - this.roll)) * (1 - Math.exp(-dt * 10)); } T.rotation.set(tp, ty, this.roll + clamp(-this.hx.v * 0.10, -0.25, 0.25), 'YXZ'); }   /* always rolled as the hand holds them: closing them only narrows the gap, so the grip never jumps */ Y.tongArms.forEach((a, i) => { const s = i ? -1 : 1; a.position.x = s * gap; a.rotation.y = -s * gap / 0.40; }); H.hold(T, GRIPS.pinza, cam);
    }
    if (play && this.tool === 'pala') {
      const S = Y.shovel; S.visible = true; const q = p.clone(), vx = this.hx.v, vz = this.hz.v, sp = Math.hypot(vx, vz); if (sp > 0.05) { const a = Math.atan2(-vz, vx) + Math.PI, d = Math.atan2(Math.sin(a - this.shA), Math.cos(a - this.shA)), lim = Math.atan2(Math.sin(this.shA + d * (1 - Math.exp(-dt * 9))), Math.cos(this.shA + d * (1 - Math.exp(-dt * 9)))); this.shA = lim; }
      S.position.set(x, FIREBOX.floorY + (this.down ? 0.004 : 0.07), z); const yaw = clamp(Math.sin(this.shA) * 0.6 - 1.15, -1.9, -0.5); S.rotation.set(0, yaw, 0);
      const lean = -Math.sin(yaw), run = (GRILL.z1 + 0.05 - z) / lean - 0.09, room = this.gh.x - 0.06 - (S.position.y - FIREBOX.floorY + 0.012); // the rod ducks under the front channel, then rises to the hands
      Y.shovelRod.rotation.z = run > 0.02 ? clamp(Math.atan2(room, run), 0.03, 0.62) : 0.62; H.hold(Y.shovelRod, GRIPS.pala, cam);
      if (this.down) { const cur = _a.set(x, 0, z); if (this.lastRake) { const dx = cur.x - this.lastRake.x, dz = cur.z - this.lastRake.z; if (Math.hypot(dx, dz) > 0.004) { this.rakedT = this.realT; this.sim.send({ t: 'rake', x: this.lastRake.x, z: this.lastRake.z, dx, dz, width: 0.15 }); this.acts.push('rake'); this.lastAct = this.realT; this.audio?.play('pala', x, 0.82, z, clamp(Math.hypot(dx, dz) * 18, 0.2, 1)); if (this.rakeN++ % 5 === 0) this.v.vfx.spark(x, 0.84, z, 1, 0.5); this.lastRake.copy(cur); } } else this.lastRake = cur.clone(); } void q;
    }
    if (play && this.tool === 'sal') { const j = this.down ? 1 : 0; _a.set(x + Math.sin(this.time * 23) * 0.006 * j, planeFloor + 0.120 + Math.sin(this.time * 31) * 0.004 * j, z + Math.cos(this.time * 19) * 0.007 * j); H.hold(null, GRIPS.sal, cam, _a); }
    if (play && this.tool === 'mano') { const j = this.handT >= 0 ? 1 : 0, tr = Math.max(0, this.v.post.sting.value) * 0.004; const q = this.touchT >= 0 && this.touched ? this.touched : null; if (q) { this.touchT += dt; if (this.touchT > 0.7) this.touchT = -1; } const poke = q ? Math.sin(Math.PI * clamp(this.touchT / 0.7)) : 0;
      _a.set(x + Math.sin(this.time * 47) * tr, planeFloor + 0.085 + 0.05 * (1 - j) - poke * (0.115 - (q?.spec.thickness ?? 0) * 0.8), z + Math.sin(this.time * 41) * tr); H.hold(null, GRIPS.palma, cam, _a); }
    if (play && this.tool === 'sal' && this.down) {
      if (this.lidT >= 0 && this.lidT < 2) { this.lidT += dt; if (this.lidT >= 2) this.lidT = 9; }
      else this.saltAcc += dt * 26 * 3.14 * Math.max(0, Math.sin(this.time * 23)); const h = this.pick(0.03);
      // once a game, on normal and hard, the lid comes off over a piece: a lump lands on it, enough for that piece, and the shaker is out of play while it goes back on
      if (h && this.lidT < 0 && h.c.saltedG > 0.6 && this.hud.settings.dificultad !== 'facil' && (this.seed + h.c.id) % (this.hud.settings.dificultad === 'dificil' ? 1 : 2) === 0) { this.lidT = 0; const g = 1.6 * Math.max(0.4, h.c.spec.massKg) + 0.6; this.sim.send({ t: 'salt', id: h.c.id, u: h.u, v: h.v, face: h.c.pose.flipped ? 0 : 1, amount: g }); h.c.saltedG += g; this.v.vfx.salt(x, planeFloor + 0.115, z, 60, this.floorOf(h.c) + h.c.rest.x + h.c.spec.thickness * 0.8); this.audio?.play('sal', x, planeFloor, z, 1); this.rig.shake = 0.25; this.note(`¡Se salió la tapa del salero! ${cap(the(h.c.kind))} ya tiene sal de sobra: no le pongas más.`); } const n = Math.floor(this.saltAcc); if (n > 0) { this.saltAcc -= n; const fy = h ? this.floorOf(h.c) + h.c.rest.x + h.c.spec.thickness * 0.8 : planeFloor; this.v.vfx.salt(x, planeFloor + 0.115, z, n, fy); if (h) { this.sim.send({ t: 'salt', id: h.c.id, u: h.u, v: h.v, face: h.c.pose.flipped ? 0 : 1, amount: n * 0.16 }); h.c.saltedG += n * 0.16; } if (this.time - this.saltSnd > 0.14) { this.saltSnd = this.time; this.audio?.play('sal', x, planeFloor, z, 0.6); this.act('salt'); } }
    }
    if (play && this.tool === 'abanico') {
      const F = Y.fan; F.visible = true; const ph = (this.time * 2.7 + 0.02 * Math.sin(this.time * 5.3)) % 1; let w = this.down ? (ph < 0.4 ? Math.cos((ph / 0.4) * Math.PI) : -Math.cos(((ph - 0.4) / 0.6) * Math.PI)) : 0, edge = 0;
      // a tap is one stroke: a quick flick down with the face to the coals, then back up turning edge-on so it cuts the air
      if (this.fanT >= 0) { this.fanT += dt; const k = this.fanT; if (k < 0.16) w = -Math.sin((k / 0.16) * Math.PI / 2); else if (k < 0.56) { const b = (k - 0.16) / 0.40; w = -Math.cos(b * Math.PI / 2); edge = Math.sin(b * Math.PI); } else this.fanT = -1; }
      F.scale.setScalar(0.72); F.position.set(x - w * 0.03, 1.04 + w * 0.06, z + 0.30); F.rotation.set(-0.75 + w * 0.85, edge * 1.25, w * 0.12, 'XYZ');   /* a big stroke: the whole fan drops and swings, led by the wrist */ H.hold(F, GRIPS.abanico, cam);
      if (this.down) { this.blowAcc += dt; if (this.blowAcc > 0.12) { this.blowAcc = 0; this.sim.send({ t: 'blow', x, z, strength: 0.8 }); this.act('blow'); this.audio?.play('soplar', x, 0.95, z, 0.7); if (this.v.time.value * 7 % 1 < 0.6) this.v.vfx.spark(x, 0.85, z, 2, 0.7); } }
    }
    if (play && this.tool === 'cuchillo' && this.view3 === 'tabla') { const K = Y.knife; const cc = this.last; if (this.cutT >= 0 && this.cutT < 1.05 && cc.cutX !== null) { const u = clamp(this.cutT / 0.95), pull = Math.sin(u * Math.PI * 4) * 0.045, top = this.floorOf(cc) + cc.spec.thickness; K.position.set(cc.sx.x + cc.cutX * cc.shrink, top + 0.012 - (cc.spec.thickness + 0.004) * smooth(0, 1, u), cc.sz.x + 0.115 + pull); K.rotation.set(0, Math.PI / 2, -0.10 + 0.05 * Math.cos(u * Math.PI * 4), 'YXZ'); } else if (this.rig.shot !== 'corte') { K.position.set(x, BOARD.y + 0.075, z + 0.10); K.rotation.set(0, Math.PI / 2, 0.22, 'YXZ'); } if (this.rig.shot !== 'corte' || (this.cutT >= 0 && this.cutT < 1.05)) H.hold(K, GRIPS.cuchillo, cam); }
    if (this.handT >= 0) {
      const i = clamp(((x - FIREBOX.x0) / (FIREBOX.x1 - FIREBOX.x0)) * HEAT_W, 0, HEAT_W - 1) | 0, j = clamp(((z - FIREBOX.z0) / (FIREBOX.z1 - FIREBOX.z0)) * HEAT_H, 0, HEAT_H - 1) | 0, q = Math.max(0.3, s.gridFlux[i + j * HEAT_W]! / 1000), lim = 125 / Math.pow(q, 1.33); // radiant pain threshold, seconds
      this.handT += dt; sting = Math.pow(clamp(this.handT / lim), 2); if (this.handT > lim || this.handT > 15) { const h = this.handT; this.handT = -1; this.down = false; this.rig.shake = 0.8; this.hud.handTest(Math.round(h * 10) / 10); }
    }
    this.v.post.sting.value += (sting - this.v.post.sting.value) * (1 - Math.exp(-dt * 8));
  }
  private gap = new Spring(900, 0.55); private edgeT = 0; private shA = 0; private rakeN = 0; private saltSnd = 0;
}
/** Enough coarse salt for its weight. */
const salty = (c: Cut): boolean => (c.saltedG * 3) / Math.max(0.4, c.spec.massKg) > 10;
const tan = (c: Cut): number => (c.stats.brown[0] + c.stats.brown[1]) / 2;
/** Seconds from the squeeze of the tongs to the slap. */
/** Before a piece turns, the time the tongs take to reach it and close. */
const PRE = 0.20; const _she2 = new THREE.Vector3();
const flipTime = (c: Cut): number => PRE + 0.35 + 0.26 * clamp(c.spec.massKg / 1.4);
const _tip = new THREE.Vector3(); const _v2 = new THREE.Vector2(), _a = new THREE.Vector3(), _f = new THREE.Vector3(), _d = new THREE.Vector3(); void isRaw;
