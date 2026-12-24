import * as THREE from 'three/webgpu';
import type { View } from '../render/view';
import type { SimClient } from '../sim/client';
import type { AudioEngine } from '../audio/engine';
import type { Fuel, Hud, StatusRow, Tool, View as ViewName } from '../ui/hud';
import { CameraRig } from './rig';
import { DialogueDirector } from './dialogue/director';
import { makeFeast } from './dialogue/verdict';
import { Cut, ON_BOARD, ON_GRILL, ON_TRAY, Spring, freeSpot, layOut, stackHeight } from './piece';
import { INFO, cap, faceWord, inner, innerWord, isRaw, isReady, lo, the } from './cuts';
import { BOARD, FIREBOX, GRILL, counterY } from '../config/layout';
import { HEAT_H, HEAT_W, type MeatPose, type Snapshot } from '../shared/protocol';
import type { Piece } from '../shared/cuts';
import { clamp } from '../shared/rng';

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
  private grab = new THREE.Vector2(); private lastRake: THREE.Vector3 | null = null; private saltAcc = 0; private blowAcc = 0; private handT = -1;
  private ray = new THREE.Raycaster(); private hit = new THREE.Vector3(); private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  time = 0; private realT = 0; private lastAct = 0; private flares = 0; private flaring = false; private acts: string[] = []; private hintKey = ''; private finalT = -1; private cutT = 0; private queueFlip: { c: Cut; t: number }[] = []; private off_ = new Map<Cut, number>(); private started = false;
  constructor(private v: View, private sim: SimClient, private hud: Hud, private seed: number, pieces: Piece[]) {
    this.cuts = pieces.map((p) => new Cut(p)); layOut(this.cuts); this.order = [...this.cuts].sort((a, b) => a.base - b.base);
    this.last = this.cuts.reduce((a, c) => (c.spec.massKg > a.spec.massKg ? c : a)); for (const c of this.cuts) { c.view = v.meats.get(c.id)!; c.view.setCut(null); c.stats = sim.latest.meats.find((m) => m.id === c.id)!.stats; }
    this.rig = new CameraRig(v.camera); this.dir = new DialogueDirector(seed); this.gh.set(this.grillH); this.hx.set(0.9); this.hy.set(1.1); this.hz.set(0.3);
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
  private off = new AbortController();
  dispose(): void { this.off.abort(); }
  bind(el: HTMLElement): void {
    const signal = this.off.signal, O = { signal };
    window.addEventListener('pointermove', (e) => this.pointer(e, el), O); // also over the HUD, or the view would freeze next to the tools
    el.addEventListener('pointermove', (e) => { this.pointer(e, el); if (e.button === 2 && e.buttons & 2) this.flip(); else if (e.button === 0 && !(e.buttons & 1)) this.release(); }, O); el.addEventListener('pointerdown', (e) => { this.pointer(e, el); el.setPointerCapture?.(e.pointerId); if (e.button === 2) this.flip(); else this.press(); }, O); const up = () => this.release(); el.addEventListener('pointerup', up, O); el.addEventListener('pointercancel', up, O); el.addEventListener('contextmenu', (e) => e.preventDefault(), O);
    el.addEventListener('wheel', (e) => { e.preventDefault(); if (!this.playing) return; if (this.held) { this.held.pose.yaw += Math.sign(e.deltaY) * 0.16; } else this.crank(-Math.sign(e.deltaY) * 0.0125); }, { passive: false, signal });
    window.addEventListener('keydown', (e) => { if (e.repeat || !this.playing || e.ctrlKey || e.metaKey) return; const k = e.key.toLowerCase(), T: Tool[] = ['pinza', 'pala', 'sal', 'abanico', 'mano', 'cuchillo']; if (k >= '1' && k <= '6') this.setTool(T[+k - 1]!); else if (k === 'f') { if (this.view3 === 'brasas') this.fuel('fosforo'); else this.flip(); } else if (this.view3 === 'brasas' && (k === 'd' || k === 'a')) this.fuel(k === 'd' ? 'diario' : 'astillas'); else if (k === 'g') this.flipAll(); else if (k === 'q' || k === 'e' || k === 'arrowleft' || k === 'arrowright') { const V: ViewName[] = ['brasas', 'parrilla', 'tabla'], i = V.indexOf(this.view3) + (k === 'q' || k === 'arrowleft' ? -1 : 1); this.setView(V[clamp(i, 0, 2)]!); } else if (k === 'l') this.fuel('lenio'); else if (k === 'enter' && this.canServe) this.serve(); this.keys.add(k); }, O);
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()), O); window.addEventListener('blur', () => { this.keys.clear(); this.release(); }, O);
  }
  private pointer(e: PointerEvent, el: HTMLElement): void { const r = el.getBoundingClientRect(); this.aim(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1); }
  aim(x: number, y: number): void { this.mx = clamp(x, -1, 1); this.my = clamp(y, -1, 1); }
  get playing(): boolean { return !this.paused && this.phase !== 'titulo' && this.phase !== 'final'; }
  /** Everything is off the fire and something was cooked. */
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
  start(): void { if (this.phase === 'titulo') { this.phase = 'previa'; this.setView(this.cold ? 'brasas' : 'tabla'); } else this.setView('parrilla'); this.setTool('pinza'); this.hud.play(); this.hud.setSpeed(this.speed); }
  setTool(t: Tool): void { if (this.held) this.drop(); this.handT = -1; this.tool = t; this.hud.setTool(t); this.audio?.play('click'); const w = TOOL_VIEW[t]; if (w && w !== this.view3) this.setView(w); else if (this.rig.shot === 'corte') this.setView(this.view3); this.lastRake = null; }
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
  private lend(): void { this.sim.send({ t: 'fuel', paper: 2, kindling: 2, logs: 3 }); this.note('No quedaba más. El vecino te pasó diario, astillas y leña por la medianera.'); }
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
    if (!this.playing) return; this.down = true;
    if (this.tool === 'pinza') {
      const h = this.pick(0.035, (c) => c.flipT < 0 && c.cutX === null); if (!h) return; const c = h.c, p = this.point(this.floorOf(c) + 0.02);
      this.from = { ...c.pose }; this.held = this.last = c; this.grab.set(c.sx.x - p.x, c.sz.x - p.z); this.audio?.play('tenazas', p.x, p.y, p.z, 0.8); this.act('lift'); this.sendPose(c, 'aire'); this.restack();
    } else if (this.tool === 'mano' && this.view3 !== 'tabla') { this.handT = 0; this.act('hand'); }
    else if (this.tool === 'cuchillo') this.cut();
  }
  release(): void { this.down = false; this.lastRake = null; if (this.held) this.drop(); if (this.handT >= 0) { const h = this.handT; this.handT = -1; if (h > 0.4) this.hud.handTest(Math.round(h * 10) / 10); } }
  private drop(): void {
    const c = this.held!; this.held = null; const x = c.sx.x, z = c.sz.x, toCounter = x > EDGE, f = this.from;
    this.order = [...this.order.filter((o) => o !== c), c];
    if (toCounter) {
      const r = x > ON_BOARD.x1 + 0.03 ? ON_TRAY : ON_BOARD, o = this.others(c, 'tabla'), s = freeSpot(c, clamp(x, r.x0, r.x1), clamp(z, r.z0, r.z1), c.pose.yaw, o, r, 0.40, c.spec.width > 0.2 ? 0.07 : 0.02) ?? { x: clamp(x, r.x0 + 0.1, r.x1 - 0.1), z: clamp(z, r.z0 + 0.1, r.z1 - 0.1), yaw: c.pose.yaw };
      Object.assign(c.pose, s, { place: 'tabla' }); const was = c.cooked; c.cooked = c.grilled > 20; if (c.cooked && f.place !== 'tabla') { c.restStart = this.sim.latest.simTime; if (!was) this.hud.clearLines(); }
      this.restack(); if (this.cuts.every((q) => q.pose.place === 'tabla')) this.setView('tabla'); this.act('board'); this.audio?.play('apoyar', x, BOARD.y, z, 0.45);
    } else {
      const s = freeSpot(c, clamp(x, ON_GRILL.x0, ON_GRILL.x1), clamp(z, ON_GRILL.z0, ON_GRILL.z1), c.pose.yaw, this.others(c, 'parrilla'), ON_GRILL);
      if (!s) { c.pose = { ...f, flipped: c.pose.flipped }; this.note('Ahí no entra. Correlo un poco o sacá algo primero.'); this.restack(); this.sendPose(c, c.pose.place); return; }
      Object.assign(c.pose, s, { place: 'parrilla' }); c.base = 0; this.started = true; this.act('place'); this.audio?.play('apoyar', x, 1.05, z, 0.9); this.rig.shake = c.spec.massKg > 0.6 ? 0.25 : 0.08;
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
  private turnOver(c: Cut): void { if (c.flipT >= 0 || c.cutX !== null) return; this.last = c; c.flipT = 0; c.flipFrom = c.pose.flipped; if (c.pose.place !== 'tabla') { c.flips++; this.act('flip'); } this.audio?.play('girar', c.sx.x, this.floorOf(c), c.sz.x, c.spec.massKg > 0.6 ? 0.9 : 0.5); this.sendPose(c, 'aire'); }
  cut(): void {
    const h = this.pick(0.02, (q) => q.pose.place === 'tabla'), c = h?.c; if (!h || !c) { if (this.cuts.every((q) => q.pose.place !== 'tabla')) this.note('Primero traé algo de la parrilla a la tabla.'); return; }
    if (!c.cooked) { this.note(`${cap(the(c.kind))} está sin cocinar: el cuchillo es para el final.`); return; } if (c.kind === 'provoleta') { this.note('La provoleta va entera a la mesa, con pan.'); return; } if (c.cutX !== null) return;
    this.hud.clearLines(); const L = c.spec.length; c.cutX = clamp((h.u - 0.5) * L, -0.27 * L, 0.29 * L); c.rested = this.sim.latest.simTime - c.restStart; this.last = c; this.act('cut'); this.audio?.play('cuchillo', c.sx.x, BOARD.y, c.sz.x, 1); c.open = 0; this.cutT = 0;
    void this.sim.vox(c.id).then((x) => { if (c.cutX === null) return; c.view.setVox(x); c.view.setCut(c.cutX); this.rig.shot = 'corte'; });
  }
  serve(): void { if (this.phase === 'final') return; const t = this.sim.latest.simTime; for (const c of this.cuts) if (c.cooked && c.cutX === null) c.rested = t - c.restStart; this.phase = 'final'; this.finalT = 0; this.rig.shot = 'veredicto'; this.hud.serve(false); this.hud.status([]); this.hud.piece(null); this.hint(null); }

  // ------------------------------------------------------------ frame
  /** A short answer to something the player just tried; the tutorial waits for it. */
  private note(t: string): void { this.hint(null); this.hint(t); this.noteT = this.realT + 3.2; }
  private hint(t: string | null): void { if (this.realT < this.noteT) return; const k = t ?? ''; if (k !== this.hintKey) { this.hintKey = k; this.hud.hint(t); } }
  /** One line: the most urgent thing first. */
  private advice(s: Snapshot): string | null {
    const on = this.cuts.filter((c) => c.pose.place === 'parrilla'), raw = this.cuts.filter((c) => c.pose.place === 'tabla' && !c.cooked && c !== this.held), dn = (c: Cut) => (c.pose.flipped ? 1 : 0), n = (c: Cut) => cap(the(c.kind)), beef = this.main, next = this.fuelNext(s), idle = !on.length && s.bed.massTotal < 2;
    if (next && (idle || !s.fire.lit) && s.bed.massTotal < 0.7) return `${on.length ? 'Se murió el fuego. ' : ''}${{ diario: 'Primero el fuego: hacé bollos de diario y ponelos en el brasero (D).', astillas: 'Encima del diario, dos puñados de astillas (A).', lenio: `Arriba, la leña: ${s.fire.logs.length === 0 ? 'cinco leños' : s.fire.logs.length === 4 ? 'un leño más' : `${['', 'cuatro', 'tres', 'dos'][s.fire.logs.length]} más`} (L).`, fosforo: 'Listo el armado. Prendé el fósforo (F).' }[next]}`;
    if (this.phase === 'previa' && s.bed.massUnderGrill < 2) {
      if (beef.saltedG < 4) return this.view3 === 'tabla' ? `Con la sal (3), mantené apretado sobre ${the(beef.kind)}.` : 'Está agarrando. Mientras, andá a la tabla (E) y salá la carne.';
      if (s.bed.massTotal < 2.2 && (s.bed.massTotal < 1.2 || s.bed.logsBurning)) return s.bed.logsBurning || s.fire.small > 0.05 ? 'Todavía es pura llama: se cocina con brasas, no con fuego. Aguantá un cachito, o poné ×2.' : 'Son pocas brasas: echale otro leño (L).';
      return 'Ya hay brasas. Con la pala (2), arrastralas desde el brasero hasta abajo de la parrilla.';
    }
    if (this.phase === 'previa') return beef.saltedG < 4 ? `Elegí la sal (3) y mantené apretado sobre ${the(beef.kind)}. O arrancá directo.` : 'Con la pinza (1), arrastrá la carne hasta la parrilla, a la izquierda.';
    if (s.flares.length && s.flares[0]!.s > 0.35) return '¡Se prendió la grasa! Subí la parrilla con la rueda o corré la carne.';
    const burnt = on.find((c) => c.stats.char[0] > 0.22 && c.stats.char[1] > 0.22); if (burnt) return `${n(burnt)} se quemó de los dos lados: saca${lo(burnt.kind)} ya.`;
    const burn = on.find((c) => c.stats.char[dn(c)]! > 0.20); if (burn) return `${n(burn)} se está quemando abajo: apuntale y da${lo(burn.kind)} vuelta con F.`;
    const done = on.find((c) => isReady(c.kind, c.stats) && (c.flips > 0 || c.kind === 'provoleta')); if (done) return `${n(done)} ya está: arrastra${lo(done.kind)} a la derecha, hasta la tabla.`;
    if (on.length && s.bed.massTotal < 0.7 && s.bed.logsBurning === 0) return 'Se está muriendo el fuego: echá un leño (L) y esperá las brasas.';
    const turn = on.find((c) => c.kind !== 'provoleta' && c.stats.brown[dn(c)]! > 0.42 && c.stats.brown[1 - dn(c)]! < 0.30); if (turn) return `${n(turn)} ya tomó color abajo: apuntale y apretá F. Con G das vuelta todo.`;
    if (on.length && s.bed.massUnderGrill < 1.5 && s.bed.massTotal - s.bed.massUnderGrill > 0.5 && beef.grilled > 40) return 'Quedan pocas brasas: con la pala (2) arrastralas desde el brasero.';
    if (raw.length && this.started) return on.length ? `Falta poner ${raw.length === 1 ? the(raw[0]!.kind) : raw.length + ' cosas'}. Lo grande va primero, lo chico tarda menos.` : null;
    if (on.length && this.cuts.every((c) => c.grilled < 14)) return 'La rueda del mouse sube y baja la parrilla. Con la mano (5) medís el calor.';
    if (this.canServe) { const r = this.cuts.filter((c) => c.cooked && INFO[c.kind].beef && c.cutX === null && s.simTime - c.restStart < 150); return r.length ? 'Dejala descansar un cachito, que se acomodan los jugos.' : this.cuts.some((c) => c.cutX !== null) ? 'Mirá ese corte. Enter para servir en la mesa.' : 'Agarrá el cuchillo (6) y cortá por donde quieras. O Enter para servir.'; }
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
    const hard = this.hud.settings.dificultad === 'dificil', kinds = [...new Set(this.cuts.map((c) => c.kind))];
    this.hud.fuel({ diario: s.fire.paperLeft > 90 ? null : s.fire.paperLeft, astillas: s.fire.kindlingLeft > 90 ? null : s.fire.kindlingLeft, lenio: s.fire.logsLeft, fosforo: s.fire.paperLeft > 90 ? null : 1 }, this.fuelNext(s));
    this.hud.status([this.fireRow(s), ...kinds.flatMap((k) => { const l = this.cuts.filter((c) => c.kind === k && c.pose.place === 'parrilla'); if (!l.length) return []; const w = l.map((c) => Math.max(...c.stats.char) > 0.2 ? faceWord(k, 1, Math.max(...c.stats.char)) : hard ? faceWord(k, Math.max(...c.stats.brown), 0) : innerWord(k, c.stats)), r = { mal: 3, ojo: 2, bien: 1, nada: 0 }; const t = w.reduce((a, b) => (r[b.tone] > r[a.tone] ? b : a)); return [{ name: l.length > 1 ? `${INFO[k].many} ×${l.length}` : cap(INFO[k].name), text: t.text, tone: t.tone, k: clamp(inner(k, l.reduce((a, c) => (inner(k, c.stats) < inner(k, a.stats) ? c : a)).stats) / INFO[k].ready) }]; })]);
    const c = this.hover; if (!c || c.cutX !== null || this.tool === 'pala' || this.tool === 'abanico') { this.hud.piece(null); } else {
      const dn = c.pose.flipped ? 1 : 0, up = 1 - dn, m = c.stats, rows: [string, string, string][] = c.grilled > 0 || c.pose.place === 'parrilla' ? [['Abajo', faceWord(c.kind, m.brown[dn]!, m.char[dn]!).text, faceWord(c.kind, m.brown[dn]!, m.char[dn]!).tone], ['Arriba', faceWord(c.kind, m.brown[up]!, m.char[up]!).text, faceWord(c.kind, m.brown[up]!, m.char[up]!).tone], ...(hard ? [] : [['Adentro', innerWord(c.kind, m).text, innerWord(c.kind, m).tone] as [string, string, string]])] : INFO[c.kind].salt ? [['Sal', c.saltedG * 3 / Math.max(0.4, c.spec.massKg) > 10 ? 'puesta' : c.saltedG > 0 ? 'poca' : 'ninguna', c.saltedG > 0 ? 'bien' : 'nada']] : [];
      _tip.set(c.sx.x, this.floorOf(c) + 0.06, c.sz.x - 0.02).project(this.v.camera); this.hud.piece({ name: cap(INFO[c.kind].name), rows, x: _tip.x * 0.5 + 0.5, y: 0.5 - _tip.y * 0.5 });
    }
    this.hud.serve(this.canServe && (this.phase === 'cortando' || this.cuts.every((q) => !q.cooked || s.simTime - q.restStart > 60)));
  }
  update(dt: number, s: Snapshot, fresh: boolean): void {
    this.time += dt; if (!this.paused) this.realT += dt; const play = this.playing, V = this.v, Y = V.yard;
    if (fresh) for (const m of s.meats) { const c = this.cuts.find((q) => q.id === m.id); if (c) { c.stats = m.stats; c.peak = Math.max(c.peak, m.stats.coreC); } }
    // crank
    if (play) { const k = (this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0) - (this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0); if (k) this.crank(k * dt * 0.07); }
    this.gh.to(this.grillH, dt); Y.setGrill(this.gh.x);
    // while the fire is being laid the basket is the subject; once there are embers to move, the whole floor is
    if (this.view3 === 'brasas' && (this.rig.shot === 'brasas' || this.rig.shot === 'brasero')) this.rig.shot = this.tool !== 'pala' && this.tool !== 'abanico' && s.bed.massTotal < 1.2 ? 'brasero' : 'brasas';
    // hand target
    const planeY = this.view3 === 'tabla' ? BOARD.y + 0.03 : this.tool === 'pala' ? FIREBOX.floorY + 0.012 : this.tool === 'abanico' ? FIREBOX.floorY + 0.10 : FIREBOX.floorY + this.gh.x + 0.03, p = this.point(planeY).clone(), tx = clamp(p.x, -1.0, 1.66), tz = clamp(p.z, -0.32, 0.5), held = this.held;
    // hx/hz follow faster than the meat, which hangs from them
    this.hx.to(tx, dt); this.hz.to(tz, dt); const raised = held ? 0.10 : this.down ? 0 : 0.05; this.hy.to(planeY + raised, dt);
    if (held) { held.sx.to(this.hx.x + this.grab.x, dt); held.sz.to(this.hz.x + this.grab.y, dt); held.pose.place = held.sx.x > EDGE ? 'tabla' : 'parrilla'; held.lift.to(0.085, dt);
      // carrying it to the edge of the screen walks you over to the board, or back to the grill
      const side = this.view3 !== 'tabla' ? (this.mx > 0.72 ? 1 : 0) : this.mx < -0.62 ? -1 : 0; this.edgeT = side ? this.edgeT + dt : 0; if (this.edgeT > 0.22) { this.edgeT = 0; this.setView(side > 0 ? 'tabla' : 'parrilla'); } }
    if (play) this.hover = held ?? this.pick(0.02)?.c ?? null; else this.hover = null;
    for (const q of this.queueFlip) { q.t -= dt; if (q.t <= 0 && q.c.pose.place === 'parrilla' && q.c !== held) this.turnOver(q.c); } this.queueFlip = this.queueFlip.filter((q) => q.t > 0);
    if (this.cutT >= 0 && this.cuts.some((c) => c.cutX !== null)) { this.cutT += dt; if (this.cutT > 6 && this.rig.shot === 'corte' && this.cuts.some((c) => c.cooked && c.cutX === null && c.kind !== 'provoleta')) { this.cutT = -1; this.rig.shot = 'tabla'; } }
    for (const c of this.cuts) this.movePiece(c, dt, s);
    this.tools(dt, s, p, play);
    // hard: gusts fan the coals where they please, so they flare hot and burn out sooner
    if (this.hud.settings.dificultad === 'dificil' && this.phase === 'cocinando') { this.gustT -= dt; if (this.gustT < 0) { const n = Math.floor(this.realT * 7) * 0.618; this.gustX = GRILL.x0 + (n % 1) * (GRILL.x1 - GRILL.x0); this.gustN = 14; this.gustT = 9 + ((n * 3.7) % 1) * 12; this.audio?.play('soplar', this.gustX, 1, 0.1, 0.8); } if (this.gustN > 0 && fresh) { this.gustN--; this.sim.send({ t: 'blow', x: this.gustX, z: 0, strength: 1 }); } }
    const fl = s.flares.some((f) => f.s > 0.3); if (fl && !this.flaring) { this.flares++; this.rig.shake = 0.5; } this.flaring = fl;
    // camera + lens
    const L = held ?? (this.hover && this.view3 === 'parrilla' ? this.hover : this.last), g = this.phase === 'final' ? this.main : L, f = this.view3 === 'brasas' ? _f.set(this.hx.x * 0.4, 0.86, 0.12) : _f.set(this.view3 === 'parrilla' ? clamp(g.sx.x, GRILL.x0, GRILL.x1) : g.sx.x, this.floorOf(g) + 0.03, g.sz.x + 0.03); this.rig.update(dt, this.time, this.mx, this.my, this.phase === 'titulo' ? _f.set(0.1, 1.06, 0) : f); V.post.focus.value = this.rig.focus; V.post.bokeh.value = this.rig.bokeh; V.post.focusRange.value = 0.55 + this.rig.focus * 0.35;
    const c = V.camera; c.getWorldDirection(_d); this.audio?.setListener(c.position.x, c.position.y, c.position.z, _d.x, _d.y, _d.z);
    if (this.phase === 'titulo' || this.paused) return;
    // talk, clock, tutorial
    if (fresh) {
      const m = this.main; this.setPhase(); this.hud.setClock(s.simTime); if (this.playing) { this.hint(this.advice(s)); this.panels(s); } this.hud.setThermometer(this.hud.settings.dificultad === 'facil' ? (this.hover ?? this.last).stats.coreC : null);
      // the family comments on the main piece only
      const line = this.dir.update({ snap: { ...s, meat: m.stats, pose: { ...m.pose, place: m === held ? 'aire' : m.pose.place } }, phase: this.phase as Exclude<Phase, 'titulo'>, sinceAction: this.realT - this.lastAct, flips: m.flips, tool: this.tool, upFace: m.pose.flipped ? 0 : 1, grillH: this.grillH, placedAt: m.grilled > 0 ? m.grilled : null, actions: this.acts }, this.dtTalk); this.dtTalk = 0; this.acts = []; if (line) this.hud.say(line);
    }
    this.dtTalk += dt;
    if (this.finalT >= 0) { this.finalT += dt; if (this.finalT > 1.4 && this.finalT - dt <= 1.4) { const v = makeFeast(this.cuts, { target: 'punto', realSeconds: this.realT, flares: this.flares, hard: this.hud.settings.dificultad === 'dificil' }); this.hud.verdict(v); if (v.applause) this.audio?.play('aplauso'); } }
  }
  private movePiece(c: Cut, dt: number, s: Snapshot): void {
    const held = c === this.held;
    if (!held) { c.sx.to(c.pose.x, dt); c.sz.to(c.pose.z, dt); c.lift.to(0, dt); if (c.lift.x < 0) { c.lift.x = 0; c.lift.v = 0; } }
    c.yaw.to(c.pose.yaw, dt); c.rest.to(held ? 0 : c.base, dt);
    // stepping from grill to counter must not make it jump
    const y0 = this.floorOf(c), was = this.floors.get(c) ?? y0, crank = c.pose.place === 'parrilla' && Math.abs(y0 - was) < 0.01; let o = (this.off_.get(c) ?? 0) + (crank ? 0 : was - y0); o *= Math.exp(-dt * 10); this.off_.set(c, o); this.floors.set(c, y0);
    // flip: 0.5 s, slaps down at the end (matches the sound)
    let roll = c.pose.flipped ? 1 : 0; if (c.flipT >= 0) { c.flipT += dt; const a = clamp((c.flipT - 0.06) / 0.48), e = a * a * (3 - 2 * a); c.turn = e; roll = c.flipFrom ? 1 + e : e; if (a >= 1) { c.flipT = -1; c.pose.flipped = !c.flipFrom; roll = c.pose.flipped ? 1 : 0; if (c.spec.massKg > 0.6) this.rig.shake = 0.3; if (!held) this.sendPose(c, c.pose.place); } }
    c.view.place(y0 + o + c.rest.x, c.lift.x, roll, c.yaw.x, c.sx.x, c.sz.x, held ? clamp(-c.sx.v * 0.10, -0.22, 0.22) : 0);
    if (c.cutX !== null) { c.open = Math.min(1, c.open + dt * 0.9); c.view.setOpen(1 - Math.pow(1 - c.open, 3)); }
    // rested meat keeps its juice; cut in a hurry, it ends up on the board
    c.view.spill(!c.cooked || c.pose.place !== 'tabla' || held || !INFO[c.kind].beef ? 0 : 0.22 * clamp((s.simTime - c.restStart) / 240) + (c.cutX !== null ? c.open * (0.25 + 0.55 * (1 - clamp(c.rested / 260))) : 0));
    if (c.pose.place === 'parrilla' && !held && this.playing) c.grilled += dt;
  }
  private floors = new Map<Cut, number>();
  private dtTalk = 0; private noteT = -1; private jaw = 0; private bend = 0; private tip = new THREE.Vector3(1, 1, 0); private from: MeatPose = { x: 0, z: 0, yaw: 0, flipped: false, place: 'tabla' }; private gustT = 12; private gustX = 0; private gustN = 0;
  reply(id: string): void { const l = this.dir.reply(id); if (l) this.hud.say(l); }

  private tools(dt: number, s: Snapshot, p: THREE.Vector3, play: boolean): void {
    const gripped = this.held ?? this.cuts.find((c) => c.flipT >= 0) ?? null, planeFloor = this.view3 === 'tabla' ? counterY(this.hx.x) : FIREBOX.floorY + this.gh.x;
    const Y = this.v.yard, x = this.hx.x, y = this.hy.x, z = this.hz.x; Y.restTools(); let sting = 0;
    if (play && this.tool === 'pinza' && (gripped || this.view3 !== 'brasas')) {
      const T = Y.tongs, grip = gripped ? 1 : this.down ? 0.8 : 0, c = gripped ?? this.last, turning = c.flipT >= 0, W = c.spec.width, r = W * 0.31;
      // while turning, the tongs hold the near edge up and over, then let it fall and pull back
      const th = turning ? Math.PI * c.turn : 0, on = th < 1.9, A = Math.min(th, 1.9), lie = Math.sin(th) * W * 0.43;
      const ex = gripped ? c.sx.x + Math.min(0.10, c.spec.length * 0.23) : x, ez = gripped ? c.sz.x + r * Math.cos(A) + (on ? 0 : (th - 1.9) * 0.10) : z + 0.02, ey = gripped ? this.floorOf(c) + c.rest.x + c.lift.x + c.spec.thickness * 0.6 + (on ? lie + r * Math.sin(A) : 0.15) : y;
      _tip.set(ex, ey, ez); if (this.held === c && !turning) T.position.copy(_tip); else T.position.copy(this.tip.lerp(_tip, 1 - Math.exp(-dt * (turning && on ? 45 : 16)))); this.tip.copy(T.position); this.bend += ((turning && on ? Math.sin(A) * 0.55 : 0) - this.bend) * Math.min(1, dt * 20);
      this.jaw += ((grip ? 1 : 0) - this.jaw) * Math.min(1, dt * 14); const gap = 0.011 + 0.005 * this.jaw; // gripping: one jaw over the piece, one under
      T.rotation.set(-0.72 - this.bend + clamp(this.hz.v * 0.08, -0.2, 0.2), 0.42 + (x - 0.1) * 0.2, 1.38 * this.jaw + clamp(-this.hx.v * 0.10, -0.25, 0.25), 'YXZ'); Y.tongArms.forEach((a, i) => { const s = i ? -1 : 1; a.position.x = s * gap; a.rotation.y = -s * gap / 0.40; });
    }
    if (play && this.tool === 'pala') {
      const S = Y.shovel; S.visible = true; const q = p.clone(), vx = this.hx.v, vz = this.hz.v, sp = Math.hypot(vx, vz); if (sp > 0.05) { const a = Math.atan2(-vz, vx) + Math.PI, d = Math.atan2(Math.sin(a - this.shA), Math.cos(a - this.shA)), lim = Math.atan2(Math.sin(this.shA + d * Math.min(1, dt * 9)), Math.cos(this.shA + d * Math.min(1, dt * 9))); this.shA = lim; }
      S.position.set(x, FIREBOX.floorY + (this.down ? 0.004 : 0.07), z); const yaw = clamp(Math.sin(this.shA) * 0.6 - 1.15, -1.9, -0.5); S.rotation.set(0, yaw, 0);
      const lean = -Math.sin(yaw), run = (GRILL.z1 + 0.05 - z) / lean - 0.09, room = this.gh.x - 0.06 - (S.position.y - FIREBOX.floorY + 0.012); // the rod ducks under the front channel, then rises to the hands
      Y.shovelRod.rotation.z = run > 0.02 ? clamp(Math.atan2(room, run), 0.03, 0.62) : 0.62;
      if (this.down) { const cur = _a.set(x, 0, z); if (this.lastRake) { const dx = cur.x - this.lastRake.x, dz = cur.z - this.lastRake.z; if (Math.hypot(dx, dz) > 0.004) { this.sim.send({ t: 'rake', x: this.lastRake.x, z: this.lastRake.z, dx, dz, width: 0.15 }); this.acts.push('rake'); this.lastAct = this.realT; this.audio?.play('pala', x, 0.82, z, clamp(Math.hypot(dx, dz) * 18, 0.2, 1)); if (this.rakeN++ % 5 === 0) this.v.vfx.spark(x, 0.84, z, 1, 0.5); this.lastRake.copy(cur); } } else this.lastRake = cur.clone(); } void q;
    }
    if (play && this.tool === 'sal' && this.down) {
      this.saltAcc += dt * 26; const h = this.pick(0.03); const n = Math.floor(this.saltAcc); if (n > 0) { this.saltAcc -= n; const fy = h ? this.floorOf(h.c) + h.c.rest.x + h.c.spec.thickness * 0.8 : planeFloor; this.v.vfx.salt(x, fy + 0.21, z, n, fy); if (h) { this.sim.send({ t: 'salt', id: h.c.id, u: h.u, v: h.v, face: h.c.pose.flipped ? 0 : 1, amount: n * 0.16 }); h.c.saltedG += n * 0.16; } if (this.time - this.saltSnd > 0.14) { this.saltSnd = this.time; this.audio?.play('sal', x, planeFloor, z, 0.6); this.act('salt'); } }
    }
    if (play && this.tool === 'abanico') {
      const F = Y.fan; F.visible = true; const w = this.down ? Math.sin(this.time * 17) : 0; F.position.set(x, 1.02, z + 0.24); F.rotation.set(-0.6 + w * 0.5, 0, w * 0.15);
      if (this.down) { this.blowAcc += dt; if (this.blowAcc > 0.12) { this.blowAcc = 0; this.sim.send({ t: 'blow', x, z, strength: 0.8 }); this.act('blow'); this.audio?.play('soplar', x, 0.95, z, 0.7); if (this.v.time.value * 7 % 1 < 0.6) this.v.vfx.spark(x, 0.85, z, 2, 0.7); } }
    }
    if (play && this.tool === 'cuchillo' && this.view3 === 'tabla') { const K = Y.knife; if (this.rig.shot !== 'corte') { K.position.set(x, BOARD.y + 0.075, z + 0.10); K.rotation.set(0, Math.PI / 2, 0.22, 'YXZ'); } }
    if (this.handT >= 0) {
      const i = clamp(((x - FIREBOX.x0) / (FIREBOX.x1 - FIREBOX.x0)) * HEAT_W, 0, HEAT_W - 1) | 0, j = clamp(((z - FIREBOX.z0) / (FIREBOX.z1 - FIREBOX.z0)) * HEAT_H, 0, HEAT_H - 1) | 0, q = Math.max(0.3, s.gridFlux[i + j * HEAT_W]! / 1000), lim = 125 / Math.pow(q, 1.33); // radiant pain threshold, seconds
      this.handT += dt; sting = Math.pow(clamp(this.handT / lim), 2); if (this.handT > lim || this.handT > 15) { const h = this.handT; this.handT = -1; this.down = false; this.rig.shake = 0.8; this.hud.handTest(Math.round(h * 10) / 10); }
    }
    this.v.post.sting.value += (sting - this.v.post.sting.value) * Math.min(1, dt * 8);
  }
  private edgeT = 0; private shA = 0; private rakeN = 0; private saltSnd = 0;
}
const _tip = new THREE.Vector3(); const _v2 = new THREE.Vector2(), _a = new THREE.Vector3(), _f = new THREE.Vector3(), _d = new THREE.Vector3(); void isRaw;
