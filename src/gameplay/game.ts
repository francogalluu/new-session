import * as THREE from 'three/webgpu';
import type { View } from '../render/view';
import type { SimClient } from '../sim/client';
import type { AudioEngine } from '../audio/engine';
import type { Hud, Tool, View as ViewName } from '../ui/hud';
import { CameraRig } from './rig';
import { DialogueDirector } from './dialogue/director';
import { makeVerdict } from './dialogue/verdict';
import { BOARD, BRASERO, FIREBOX, GRILL } from '../config/layout';
import { VACIO, fatAt, outline } from '../shared/vacio';
import { HEAT_H, HEAT_W, VOX_X, VOX_Y, VOX_Z, type MeatPose, type Snapshot, type VoxAnswer } from '../shared/protocol';
import { clamp } from '../shared/rng';

export type Phase = 'titulo' | 'previa' | 'cocinando' | 'reposo' | 'cortando' | 'final';
/** Critically damped spring: the hand and the tool have weight. */
class Spring { x = 0; v = 0; constructor(public k = 90, public z = 1) {} to(g: number, dt: number): number { const c = 2 * Math.sqrt(this.k) * this.z; const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let i = 0; i < n; i++) { this.v += (this.k * (g - this.x) - c * this.v) * h; this.x += this.v * h; } return this.x; } set(x: number): void { this.x = x; this.v = 0; } }

const TOOL_VIEW: Partial<Record<Tool, ViewName>> = { pala: 'brasas', abanico: 'brasas', cuchillo: 'tabla' };

/** Player verbs and the run's state machine. Talks to the sim only through messages, to the picture only through View. */
export class Game {
  phase: Phase = 'titulo'; tool: Tool = 'pinza'; view3: ViewName = 'parrilla'; grillH: number = GRILL.startH; paused = false; speed: 1 | 2 = 1;
  readonly rig: CameraRig; private dir: DialogueDirector; audio: AudioEngine | null = null;
  pose: MeatPose = { x: BOARD.x, z: BOARD.z, yaw: 0.05, flipped: false, place: 'tabla' };
  private mx = 0; private my = 0; private down = false; private keys = new Set<string>();
  private hx = new Spring(120); private hy = new Spring(140); private hz = new Spring(120); private sx = new Spring(70, 0.8); private sz = new Spring(70, 0.8); private lift = new Spring(95, 0.85); private yaw = new Spring(60, 0.8); private gh = new Spring(60);
  private held = false; private flipT = -1; private flipFrom = false; private grab = new THREE.Vector2(); private lastRake: THREE.Vector3 | null = null; private saltAcc = 0; private blowAcc = 0; private handT = -1; private cutX: number | null = null; private open = 0;
  private ray = new THREE.Raycaster(); private hit = new THREE.Vector3(); private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  time = 0; private realT = 0; private lastAct = 0; private flips = 0; private placedReal = 0; private flares = 0; private flaring = false; private acts: string[] = []; private restStart = 0; private wasCooked = false; private hintKey = ''; private finalT = -1; private rested = 0; private salted = false; private seenBrown = false;
  constructor(private v: View, private sim: SimClient, private hud: Hud, private seed: number) {
    this.rig = new CameraRig(v.camera); this.dir = new DialogueDirector(seed); this.gh.set(this.grillH); this.sx.set(this.pose.x); this.sz.set(this.pose.z); this.yaw.set(this.pose.yaw); this.hx.set(0.9); this.hy.set(1.1); this.hz.set(0.3);
  }

  /** Takes over a sim that is already mid-run (debug presets). */
  adopt(s: Snapshot, preset: string): void {
    // a fresh run starts from the game's own pose: the raw piece waits on the board
    if (preset === 'inicio') { this.pose = { x: BOARD.x, z: BOARD.z, yaw: 0.05, flipped: false, place: 'tabla' }; this.sendPose('tabla'); } else this.pose = { ...s.pose };
    this.grillH = s.grillH; this.gh.set(s.grillH); this.sx.set(this.pose.x); this.sz.set(this.pose.z); this.yaw.set(this.pose.yaw);
    if (preset !== 'inicio') { this.phase = 'cocinando'; this.placedReal = preset === 'crudo' ? 1 : 150; this.view3 = 'parrilla'; this.salted = true; this.flips = preset === 'crudo' ? 0 : 1; }
    if (this.phase === 'titulo') this.v.meat.group.visible = true;
  }
  // ------------------------------------------------------------ input
  private off = new AbortController();
  dispose(): void { this.off.abort(); }
  bind(el: HTMLElement): void {
    const signal = this.off.signal, O = { signal };
    el.addEventListener('pointermove', (e) => { this.pointer(e, el); if (e.button === 2 && e.buttons & 2) this.flip(); else if (e.button === 0 && !(e.buttons & 1)) this.release(); }, O); el.addEventListener('pointerdown', (e) => { this.pointer(e, el); el.setPointerCapture?.(e.pointerId); if (e.button === 2) this.flip(); else this.press(); }, O); const up = () => this.release(); el.addEventListener('pointerup', up, O); el.addEventListener('pointercancel', up, O); el.addEventListener('contextmenu', (e) => e.preventDefault(), O);
    el.addEventListener('wheel', (e) => { e.preventDefault(); if (!this.playing) return; if (this.held) { this.pose.yaw += Math.sign(e.deltaY) * 0.16; } else this.crank(-Math.sign(e.deltaY) * 0.0125); }, { passive: false, signal });
    window.addEventListener('keydown', (e) => { if (e.repeat || !this.playing || e.ctrlKey || e.metaKey) return; const k = e.key.toLowerCase(), T: Tool[] = ['pinza', 'pala', 'sal', 'abanico', 'mano', 'cuchillo']; if (k >= '1' && k <= '6') this.setTool(T[+k - 1]!); else if (k === 'f') this.flip(); else if (k === 'q' || k === 'e' || k === 'arrowleft' || k === 'arrowright') { const V: ViewName[] = ['brasas', 'parrilla', 'tabla'], i = V.indexOf(this.view3) + (k === 'q' || k === 'arrowleft' ? -1 : 1); this.setView(V[clamp(i, 0, 2)]!); } else if (k === 'l') this.log(); else if (k === 'enter' && this.phase === 'cortando' && this.cutX !== null) this.serve(); this.keys.add(k); }, O);
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()), O); window.addEventListener('blur', () => { this.keys.clear(); this.release(); }, O);
  }
  private pointer(e: PointerEvent, el: HTMLElement): void { const r = el.getBoundingClientRect(); this.aim(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1); }
  aim(x: number, y: number): void { this.mx = clamp(x, -1, 1); this.my = clamp(y, -1, 1); }
  get playing(): boolean { return !this.paused && this.phase !== 'titulo' && this.phase !== 'final'; }
  private point(y: number): THREE.Vector3 { this.ray.setFromCamera(_v2.set(this.mx, -this.my), this.v.camera); this.plane.constant = -y; this.ray.ray.intersectPlane(this.plane, this.hit); this.hit.y = y; return this.hit; } // looking above the horizon keeps the last point
  private act(a: string): void { this.acts.push(a); this.lastAct = this.realT; }

  // ------------------------------------------------------------ verbs
  start(): void { if (this.phase === 'titulo') { this.phase = 'previa'; this.setView('tabla'); } else this.setView('parrilla'); this.setTool('pinza'); this.hud.play(); this.hud.setSpeed(this.speed); }
  setTool(t: Tool): void { if (this.held) this.drop(); this.handT = -1; this.tool = t; this.hud.setTool(t); this.audio?.play('click'); const w = TOOL_VIEW[t]; if (w && w !== this.view3 && !(t === 'cuchillo' && this.pose.place !== 'tabla')) this.setView(w); this.lastRake = null; }
  setView(w: ViewName): void { this.view3 = w; this.rig.shot = w; this.hud.setView(w); }
  crank(dh: number): void { const h = clamp(this.grillH + dh, GRILL.minH, GRILL.maxH); if (h === this.grillH) return; this.acts.push(h > this.grillH ? 'crank_up' : 'crank_down'); this.lastAct = this.realT; this.grillH = h; this.sim.send({ t: 'grill', h }); this.audio?.play('manivela', 0.69, 1.4, 0.3, 0.7); }
  log(): void { if (this.sim.latest.bed.logsBurning >= 8) { this.note('No entra más leña en el brasero. Esperá que baje.'); return; } this.sim.send({ t: 'log' }); this.act('log'); this.audio?.play('leno', -0.78, 1.0, 0); this.v.vfx.spark(-0.78, 1.02, 0, 14, 1.1); }
  setSpeed(x: 1 | 2): void { this.speed = x; this.sim.send({ t: 'speed', scale: x }); this.hud.setSpeed(x); }
  private onMeat(p: THREE.Vector3, pad = 0): { u: number; v: number } | null { const [u, v] = this.toUV(p.x, p.z); return outline(VACIO, u, v) > -0.06 - pad ? { u, v } : null; }
  private toUV(x: number, z: number): [number, number] { const s = this.sim.latest.meat.shrink, dx = x - this.sx.x, dz = z - this.sz.x, c = Math.cos(this.yaw.x), n = Math.sin(this.yaw.x), lx = dx * c - dz * n, lz = (dx * n + dz * c) * (this.pose.flipped ? -1 : 1); return [lx / (VACIO.length * s) + 0.5, lz / (VACIO.width * s) + 0.5]; }
  private get meatY(): number { return this.pose.place === 'tabla' ? BOARD.y : FIREBOX.floorY + this.gh.x; }

  press(): void {
    if (!this.playing) return; this.down = true; const p = this.point(this.meatY + 0.02);
    if (this.tool === 'pinza' && this.flipT < 0 && this.cutX === null && this.onMeat(p, 0.1)) { this.held = true; this.from = this.pose.place; this.grab.set(this.sx.x - p.x, this.sz.x - p.z); this.audio?.play('tenazas', p.x, p.y, p.z, 0.8); this.act('lift'); this.sendPose('aire'); }
    else if (this.tool === 'mano' && this.view3 !== 'tabla') { this.handT = 0; this.act('hand'); }
    else if (this.tool === 'cuchillo') this.cut(p);
  }
  release(): void { this.down = false; this.lastRake = null; if (this.held) this.drop(); if (this.handT >= 0) { const h = this.handT; this.handT = -1; if (h > 0.4) this.hud.handTest(Math.round(h * 10) / 10); } }
  private sendPose(place: MeatPose['place']): void { this.sim.send({ t: 'pose', pose: { ...this.pose, place } }); }
  private drop(): void {
    this.held = false; const x = this.sx.x, z = this.sz.x, onBoard = x > 0.66, hl = VACIO.length / 2 - 0.05, hw = VACIO.width / 2 - 0.04;
    if (onBoard) { this.pose.place = 'tabla'; this.pose.x = clamp(x, BOARD.x - 0.05, BOARD.x + 0.05); this.pose.z = clamp(z, BOARD.z - 0.03, BOARD.z + 0.05); if (this.placedReal > 20) { if (this.phase !== 'reposo' || this.from !== 'tabla') this.restStart = this.sim.latest.simTime; if (this.phase !== 'reposo') this.hud.clearLines(); this.phase = 'reposo'; this.wasCooked = true; } else this.phase = 'previa'; this.setView('tabla'); this.act('board'); this.audio?.play('apoyar', x, BOARD.y, z, 0.45); }
    else { this.pose.place = 'parrilla'; this.pose.x = clamp(x, GRILL.x0 + hl, GRILL.x1 - hl); this.pose.z = clamp(z, GRILL.z0 + hw, GRILL.z1 - hw); if (this.phase !== 'cocinando') { this.phase = 'cocinando'; } if (this.view3 === 'tabla') this.setView('parrilla'); this.act('place'); this.audio?.play('apoyar', x, 1.05, z, 0.9); this.rig.shake = 0.25; }
    this.sendPose(this.pose.place);
  }
  flip(): void { if (!this.playing || this.flipT >= 0 || this.cutX !== null) return; if (this.tool !== 'pinza') this.setTool('pinza'); this.flipT = 0; this.flipFrom = this.pose.flipped; if (this.pose.place !== 'tabla') { this.flips++; this.act('flip'); } this.audio?.play('girar', this.sx.x, this.meatY, this.sz.x, 0.9); this.sendPose('aire'); }
  cut(p: THREE.Vector3): void {
    if (this.pose.place !== 'tabla' || !this.wasCooked) { this.note(this.pose.place === 'tabla' ? 'Primero cocinala: el cuchillo es para el final.' : 'Llevala a la tabla y ahí la cortás.'); return; } if (this.cutX !== null) return; const h = this.onMeat(p, 0.05); if (!h) return;
    this.hud.clearLines();
    this.cutX = clamp((h.u - 0.5) * VACIO.length, -0.12, 0.13); this.phase = 'cortando'; this.rested = this.sim.latest.simTime - this.restStart; this.act('cut'); this.audio?.play('cuchillo', p.x, p.y, p.z, 1); this.open = 0;
    void this.sim.vox().then((x: VoxAnswer) => { this.v.meat.setVox(x, (i) => fatAt(VACIO, ((i % VOX_X) + 0.5) / VOX_X, ((((i / VOX_X) | 0) % VOX_Y) + 0.5) / VOX_Y, (((i / (VOX_X * VOX_Y)) | 0) + 0.5) / VOX_Z)); this.v.meat.setCut(this.cutX); this.rig.shot = 'corte'; });
  }
  serve(): void { if (this.phase === 'final') return; this.phase = 'final'; this.finalT = 0; this.rig.shot = 'veredicto'; this.hint(null); }

  // ------------------------------------------------------------ frame
  /** A short answer to something the player just tried; the tutorial waits for it. */
  private note(t: string): void { this.hint(null); this.hint(t); this.noteT = this.realT + 3.2; }
  private hint(t: string | null): void { if (this.realT < this.noteT) return; const k = t ?? ''; if (k !== this.hintKey) { this.hintKey = k; this.hud.hint(t); } }
  private tutorial(s: Snapshot): void {
    const m = s.meat, up = this.pose.flipped ? 0 : 1, dn = 1 - up; let t: string | null = null;
    if (this.phase === 'previa') t = m.saltG < 4 && !this.salted ? 'Elegí la sal (3) y mantené apretado sobre el vacío para salarlo. O llevalo directo al fuego.' : 'Con la pinza (1), arrastrá el vacío desde la tabla hasta la parrilla.';
    else if (this.phase === 'cocinando') { if (this.pose.place === 'parrilla') { if (s.flares.length && s.flares[0]!.s > 0.35) t = '¡Se prendió la grasa! Subí la parrilla con la rueda o corré la carne.'; else if (m.char[dn] > 0.22 && m.char[up] > 0.22) t = 'Se quemó de los dos lados: sacala ya, hacia la derecha, a la tabla.'; else if (m.char[dn] > 0.22) t = 'Se está quemando abajo: dala vuelta (F) o subí la parrilla.'; else if (m.coreC > 56 && this.flips > 0) t = 'Está para sacarla: arrastrala hacia la derecha, hasta la tabla, y dejala descansar.'; else if (s.bed.massTotal < 0.7 && s.bed.logsBurning === 0) t = 'Se murió el fuego: tirá un leño al brasero con la L y esperá las brasas.'; else if (s.bed.massUnderGrill < 1.0 && this.placedReal > 40) t = 'Quedan pocas brasas: con la pala (2) arrastralas desde el brasero.'; else if (this.placedReal < 14) t = 'La rueda del mouse sube y baja la parrilla. Con la mano (5) medís el calor.'; else if (this.flips === 0 && m.brown[dn] > 0.42) t = 'Ya huele a asado: dala vuelta con F o clic derecho.'; else if (m.coreC > 60) t = 'Está para sacarla: arrastrala hacia la derecha, hasta la tabla, y dejala descansar.'; } }
    else if (this.phase === 'reposo') t = s.simTime - this.restStart < 150 ? 'Dejala descansar un cachito, que se acomodan los jugos.' : 'Agarrá el cuchillo (6) y cortá el vacío por donde quieras.';
    else if (this.phase === 'cortando' && this.cutX !== null && this.open > 0.9) t = 'Mirá ese corte. Enter para servir en la mesa.';
    this.hint(t);
  }
  update(dt: number, s: Snapshot, fresh: boolean): void {
    this.time += dt; if (!this.paused) this.realT += dt; const play = this.playing, V = this.v, Y = V.yard;
    // crank
    if (play) { const k = (this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0) - (this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0); if (k) this.crank(k * dt * 0.07); }
    this.gh.to(this.grillH, dt); Y.setGrill(this.gh.x);
    // hand target
    const planeY = this.view3 === 'tabla' ? BOARD.y + 0.03 : this.tool === 'pala' ? FIREBOX.floorY + 0.012 : this.tool === 'abanico' ? FIREBOX.floorY + 0.10 : FIREBOX.floorY + this.gh.x + 0.03, p = this.point(planeY), tx = clamp(p.x, -1.0, 1.4), tz = clamp(p.z, -0.32, 0.5);
    // hx/hz follow faster than the meat, which hangs from them
    this.hx.to(tx, dt); this.hz.to(tz, dt); const raised = this.held ? 0.10 : this.down ? 0 : 0.05; this.hy.to(planeY + raised, dt);
    if (this.held) { this.sx.to(this.hx.x + this.grab.x, dt); this.sz.to(this.hz.x + this.grab.y, dt); const over = this.sx.x > 0.66 ? BOARD.y : FIREBOX.floorY + this.gh.x; this.pose.place = this.sx.x > 0.66 ? 'tabla' : 'parrilla'; this.lift.to(0.085, dt); void over;
      // carrying it to the edge of the screen walks you over to the board, or back to the grill
      const side = this.view3 !== 'tabla' ? (this.mx > 0.72 ? 1 : 0) : this.mx < -0.72 ? -1 : 0; this.edgeT = side ? this.edgeT + dt : 0; if (this.edgeT > 0.22) { this.edgeT = 0; this.setView(side > 0 ? 'tabla' : 'parrilla'); } }
    else { this.sx.to(this.pose.x, dt); this.sz.to(this.pose.z, dt); this.lift.to(0, dt); if (this.lift.x < 0) { this.lift.x = 0; this.lift.v = 0; } }
    this.yaw.to(this.pose.yaw, dt);
    // flip: 0.7 s, slaps down at half way (matches the sound)
    let roll = this.pose.flipped ? 1 : 0; if (this.flipT >= 0) { this.flipT += dt; const a = clamp((this.flipT - 0.06) / 0.48), e = a * a * (3 - 2 * a); this.turn = e; roll = this.flipFrom ? 1 + e : e; if (a >= 1) { this.flipT = -1; this.pose.flipped = !this.flipFrom; roll = this.pose.flipped ? 1 : 0; this.rig.shake = 0.3; if (!this.held) this.sendPose(this.pose.place); } }
    V.meat.place(this.pose, this.meatY, this.lift.x, roll, this.yaw.x, this.sx.x, this.sz.x, this.held ? clamp(-this.sx.v * 0.10, -0.22, 0.22) : 0);
    this.tools(dt, s, p, play);
    // cut opening
    if (this.cutX !== null) { this.open = Math.min(1, this.open + dt * 0.9); const e = 1 - Math.pow(1 - this.open, 3); V.meat.setOpen(e); }
    // rested meat keeps its juice; cut in a hurry, it ends up on the board
    V.meat.spill(!this.wasCooked || this.pose.place !== 'tabla' || this.held ? 0 : 0.22 * clamp((s.simTime - this.restStart) / 240) + (this.cutX !== null ? this.open * (0.25 + 0.55 * (1 - clamp(this.rested / 260))) : 0));
    if (this.pose.place === 'parrilla' && !this.held && this.phase === 'cocinando') this.placedReal += dt;
    this.coreMax = Math.max(this.coreMax, s.meat.coreC);
    // hard: gusts fan the coals where they please, so they flare hot and burn out sooner
    if (this.hud.settings.dificultad === 'dificil' && this.phase === 'cocinando') { this.gustT -= dt; if (this.gustT < 0) { const n = Math.floor(this.realT * 7) * 0.618; this.gustX = GRILL.x0 + (n % 1) * (GRILL.x1 - GRILL.x0); this.gustN = 14; this.gustT = 9 + ((n * 3.7) % 1) * 12; this.audio?.play('soplar', this.gustX, 1, 0.1, 0.8); } if (this.gustN > 0 && fresh) { this.gustN--; this.sim.send({ t: 'blow', x: this.gustX, z: 0, strength: 1 }); } }
    const fl = s.flares.some((f) => f.s > 0.3); if (fl && !this.flaring) { this.flares++; this.rig.shake = 0.5; } this.flaring = fl;
    // camera + lens
    const f = this.view3 === 'brasas' ? _f.set(this.hx.x * 0.4, 0.86, 0.12) : _f.set(this.sx.x, this.meatY + 0.03, this.sz.x + 0.03); this.rig.update(dt, this.time, this.mx, this.my, this.phase === 'titulo' ? _f.set(0.1, 1.06, 0) : f); V.post.focus.value = this.rig.focus; V.post.bokeh.value = this.rig.bokeh; V.post.focusRange.value = 0.55 + this.rig.focus * 0.35;
    const c = V.camera; c.getWorldDirection(_d); this.audio?.setListener(c.position.x, c.position.y, c.position.z, _d.x, _d.y, _d.z);
    if (this.phase === 'titulo' || this.paused) return;
    // talk, clock, tutorial
    if (fresh) {
      this.hud.setClock(s.simTime); this.tutorial(s); this.hud.setThermometer(this.hud.settings.dificultad === 'facil' ? s.meat.coreC : null);
      const line = this.dir.update({ snap: s, phase: this.phase as Exclude<Phase, 'titulo'>, sinceAction: this.realT - this.lastAct, flips: this.flips, tool: this.tool, upFace: this.pose.flipped ? 0 : 1, grillH: this.grillH, placedAt: this.placedReal > 0 ? this.placedReal : null, actions: this.acts }, this.dtTalk); this.dtTalk = 0; this.acts = []; if (line) this.hud.say(line);
    }
    this.dtTalk += dt;
    if (this.finalT >= 0) { this.finalT += dt; if (this.finalT > 1.4 && this.finalT - dt <= 1.4) { const v = makeVerdict(s.meat, { target: 'punto', realSeconds: this.realT, flips: this.flips, flares: this.flares, rested: this.rested, coreMax: this.coreMax, hard: this.hud.settings.dificultad === 'dificil', evenness: 1 - clamp(Math.abs(s.meat.brown[0] - s.meat.brown[1]) * 1.3 + Math.abs(s.meat.char[0] - s.meat.char[1])) }); this.hud.verdict(v); if (v.applause) this.audio?.play('aplauso'); } }
  }
  private dtTalk = 0; private noteT = -1; private jaw = 0; private turn = 0; private bend = 0; private tip = new THREE.Vector3(1, 1, 0); private from: MeatPose['place'] = 'tabla'; private coreMax = 0; private gustT = 12; private gustX = 0; private gustN = 0;
  reply(id: string): void { const l = this.dir.reply(id); if (l) this.hud.say(l); }

  private tools(dt: number, s: Snapshot, p: THREE.Vector3, play: boolean): void {
    const Y = this.v.yard, x = this.hx.x, y = this.hy.x, z = this.hz.x; Y.restTools(); let sting = 0;
    if (play && this.tool === 'pinza' && (this.held || this.flipT >= 0 || this.view3 !== 'brasas')) {
      const T = Y.tongs, grip = this.held || this.flipT >= 0 ? 1 : this.down ? 0.8 : 0, turning = this.flipT >= 0, r = VACIO.width * 0.31;
      // while turning, the tongs hold the near edge up and over, then let it fall and pull back
      const th = turning ? Math.PI * this.turn : 0, on = th < 1.9, A = Math.min(th, 1.9), lie = Math.sin(th) * VACIO.width * 0.43;
      const ex = grip ? this.sx.x + 0.10 : x, ez = grip ? this.sz.x + r * Math.cos(A) + (on ? 0 : (th - 1.9) * 0.10) : z + 0.02, ey = grip ? this.meatY + this.lift.x + 0.026 + (on ? lie + r * Math.sin(A) : 0.15) : y;
      _tip.set(ex, ey, ez); if (this.held && !turning) T.position.copy(_tip); else T.position.copy(this.tip.lerp(_tip, 1 - Math.exp(-dt * (turning && on ? 45 : 16)))); this.tip.copy(T.position); this.bend += ((turning && on ? Math.sin(A) * 0.55 : 0) - this.bend) * Math.min(1, dt * 20);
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
      this.saltAcc += dt * 26; const h = this.onMeat(p); const n = Math.floor(this.saltAcc); if (n > 0) { this.saltAcc -= n; this.v.vfx.salt(x, this.meatY + 0.24, z, n, this.meatY + 0.035); if (h) { this.sim.send({ t: 'salt', u: h.u, v: h.v, face: this.pose.flipped ? 0 : 1, amount: n * 0.16 }); this.salted = true; } if (this.time - this.saltSnd > 0.14) { this.saltSnd = this.time; this.audio?.play('sal', x, this.meatY, z, 0.6); this.act('salt'); } }
    }
    if (play && this.tool === 'abanico') {
      const F = Y.fan; F.visible = true; const w = this.down ? Math.sin(this.time * 17) : 0; F.position.set(x, 1.02, z + 0.24); F.rotation.set(-0.6 + w * 0.5, 0, w * 0.15);
      if (this.down) { this.blowAcc += dt; if (this.blowAcc > 0.12) { this.blowAcc = 0; this.sim.send({ t: 'blow', x, z, strength: 0.8 }); this.act('blow'); this.audio?.play('soplar', x, 0.95, z, 0.7); if (this.v.time.value * 7 % 1 < 0.6) this.v.vfx.spark(x, 0.85, z, 2, 0.7); } }
    }
    if (play && this.tool === 'cuchillo' && this.view3 === 'tabla') { const K = Y.knife, c = this.cutX === null; if (c) { K.position.set(x, BOARD.y + (this.pose.place === 'tabla' ? 0.075 : 0.05), z + 0.10); K.rotation.set(0, Math.PI / 2, 0.22, 'YXZ'); } }
    if (this.handT >= 0) {
      const i = clamp(((x - FIREBOX.x0) / (FIREBOX.x1 - FIREBOX.x0)) * HEAT_W, 0, HEAT_W - 1) | 0, j = clamp(((z - FIREBOX.z0) / (FIREBOX.z1 - FIREBOX.z0)) * HEAT_H, 0, HEAT_H - 1) | 0, q = Math.max(0.3, s.gridFlux[i + j * HEAT_W]! / 1000), lim = 125 / Math.pow(q, 1.33); // radiant pain threshold, seconds
      this.handT += dt; sting = Math.pow(clamp(this.handT / lim), 2); if (this.handT > lim || this.handT > 15) { const h = this.handT; this.handT = -1; this.down = false; this.rig.shake = 0.8; this.hud.handTest(Math.round(h * 10) / 10); }
    }
    this.v.post.sting.value += (sting - this.v.post.sting.value) * Math.min(1, dt * 8);
  }
  private edgeT = 0; private shA = 0; private rakeN = 0; private saltSnd = 0;
}
const _tip = new THREE.Vector3(); const _v2 = new THREE.Vector2(), _a = new THREE.Vector3(), _f = new THREE.Vector3(), _d = new THREE.Vector3(); void BRASERO;
