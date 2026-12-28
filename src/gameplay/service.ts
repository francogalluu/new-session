import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { View } from '../render/view';
import type { Hud } from '../ui/hud';
import type { AudioEngine } from '../audio/engine';
import { rbox } from '../render/geo';
import { BOARD, SEATS, TABLE } from '../config/layout';
import { INFO, cap, g, judge, the } from './cuts';
import type { CutKind } from '../shared/cuts';
import type { CameraRig } from './rig';
import { Spring, type Cut } from './piece';
import { NAMES, type CharacterId } from './dialogue/types';
import { clamp, fbm3, Rng } from '../shared/rng';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const { attribute, vec3, float, mix, smoothstep, positionGeometry, texture, normalGeometry } = TSL as N;

/** The part of the run after the knife: carry the board to the table without losing anything, then decide who eats what. */
export type Point = 'crudo' | 'jugoso' | 'punto' | 'cocido' | 'seco';
interface Guest { id: CharacterId; likes: CutKind[]; point: Point | null; asks: string[]; any: string; bife?: string }
const GUESTS: Guest[] = [
  { id: 'suegro', likes: ['vacio', 'bife', 'tira'], bife: 'El bife, jugoso. Y no me lo cortes finito, que no somos ingleses.', point: 'jugoso', asks: ['Jugoso, por favor. A ver qué sabés hacer.', 'Una tira jugosa. Del medio, que es donde se ve el asador.'], any: 'Lo que te parezca mejor. Quiero ver qué elegís.' },
  { id: 'tincho', likes: ['chorizo', 'morcilla'], bife: '¿Eso es un bife con hueso? Cortame una tira y no le digas a nadie.', point: null, asks: ['A mí arrancame con un chori. Y andá pensando en el segundo.', 'Un chori, que vengo sin desayunar desde ayer.'], any: 'Poneme lo que haya. Mucho de lo que haya.' },
  { id: 'primo', likes: ['chorizo', 'provoleta'], point: null, asks: ['¡Yo quiero chorizo! Sin nada verde.', 'Quiero el chorizo más grande. Lo vi primero.'], any: '¿Eso qué es? Bueno, dame.' },
  { id: 'abuela', likes: ['molleja', 'morcilla', 'provoleta'], point: null, asks: ['Algo blandito, mi amor. Que no haya que pelearlo.', 'Una cosita suave para mí. Los dientes no son los de antes, ni los míos.'], any: 'Cualquier cosita, mi amor. Pero blandita.' },
  { id: 'ruben', likes: ['molleja', 'tira'], point: 'punto', asks: ['Si quedó alguna achura, para mí. Yo las hacía mejor, pero las como igual.', 'Dame algo a punto. A punto de verdad, no a punto de vos.'], any: 'Dame lo que te salió menos peor.' },
  { id: 'viejo', likes: ['tira', 'vacio', 'bife'], bife: 'El bife, el pedazo del hueso. Eso es mío desde el setenta y ocho.', point: 'punto', asks: ['Una costilla a punto. Con el hueso, que es la mejor parte.', 'A punto, como tu abuelo. Ni un minuto más, ni un minuto menos.'], any: 'A punto, si se puede. Si no, igual.' },
  { id: 'caro', likes: ['vacio', 'bife', 'tira'], bife: 'Del bife, jugoso. Y pegadito al hueso, que ahí está lo mejor.', point: 'jugoso', asks: ['Jugoso, pero no crudo. Pero tampoco a punto.', 'El mío jugoso, eh. Jugoso, no vivo.'], any: 'Lo más jugoso que tengas.' },
  { id: 'vieja', likes: ['vacio', 'matambre'], point: 'cocido', asks: ['Bien cocido para mí, sin nada rojo.', 'A mí de la punta, bien cocidito. Lo del medio dáselo a tu padre.'], any: 'Bien cocido, lo que sea. Y sentate vos también.' },
];
const SAY: Record<CharacterId, [bad: string[], fine: string[], great: string[]]> = {
  tincho: [['Lo como igual, eh. Que quede claro que protesto.', 'Esto pide pan. Mucho pan.'], ['Va queriendo.', 'Bien ahí. Pasame el pan.'], ['Papá. Esto es otra cosa.', 'No me hablen por cinco minutos.']],
  primo: [['¿Se lo puedo dar a Pancho?', 'Esto no es lo que pedí.'], ['Está bueno. ¿Hay más?', 'Mmm. Bueno.'], ['¡Es el mejor chorizo de mi vida!', '¡Quiero otro! ¡Otro!']],
  abuela: [['Está rico, mi amor. Después lo termino.', 'Lo voy a ir chupando de a poquito.'], ['Muy rico, mi vida.', 'Está bien, está bien. Comé vos también.'], ['Igualito al que hacía tu abuelo.', 'Blandito, blandito. Dios te bendiga las manos.']],
  ruben: [['En mi época esto se devolvía.', 'Yo no digo nada. Pero lo digo.'], ['Está bien. No me hagas repetirlo.', 'Se deja comer.'], ['Bueno... yo te enseñé.', 'Está para sacarle una foto y decir que la hice yo.']],
  viejo: [['La costilla no tiene la culpa.', 'Se come. Con vino, se come.'], ['Bien. Bien, che.', 'Eso está. Eso está bien.'], ['Mirá vos. Mirá vos, che.', 'Esto es un asado.']],
  caro: [['Pedí jugoso, me trajiste un misterio.', 'Bueno. Hay ensalada, ¿no?'], ['Bastante bien, che. Bastante.', 'Le erraste por un cachito, pero safa.'], ['Es exactamente lo que pedí. No sabía que se podía.', 'Jugoso, pero no crudo. ¡Lo entendiste!']],
  vieja: [['¿Esto lo viste antes de servirlo?', 'Lo pongo un ratito en el microondas y listo.'], ['Está bien, hijo. Te salió bien.', 'Rico. ¿Vos comiste algo?'], ['Mirá qué lindo te quedó. Estoy orgullosa.', 'Como me gusta a mí. Vení, dame un beso.']],
  pancho: [['...'], ['...'], ['...']],
  suegro: [['Mm. Interesante.', 'Se come. No pregunto más.'], ['Correcto. Muy correcto.', 'Está bien. Para ser la primera vez, está bien.'], ['Esto, en mi casa, no sale así. Te lo reconozco.', 'Bueno. Bueno, bueno. Vas a tener que venir a casa.']],
};
const WORD: Record<Point, [string, string]> = { crudo: ['crudo', 'cruda'], jugoso: ['jugoso', 'jugosa'], punto: ['a punto', 'a punto'], cocido: ['cocido', 'cocida'], seco: ['seco', 'seca'] };
const SCALE: Point[] = ['crudo', 'jugoso', 'punto', 'cocido', 'seco'];
export const pointOf = (peak: number): Point => (peak < 47 ? 'crudo' : peak < 57 ? 'jugoso' : peak < 63.5 ? 'punto' : peak < 72 ? 'cocido' : 'seco');

export interface Portion { key: string; kind: CutKind; zone: string; point: Point | null; score: number; left: number; from: Cut[] }
/** What there is to hand out. The ends of a big cut always come out more done than its middle, which is how one vacío pleases two people. */
export function portionsOf(cuts: Cut[]): Portion[] {
  const out: Portion[] = [];
  for (const c of cuts) {
    if (!c.cooked) continue; const k = c.kind, q = INFO[k].beef ? 10 * clamp(0.35 + 0.65 * Math.min(1, (c.stats.brown[0] + c.stats.brown[1]) / 0.8)) * (1 - 0.8 * Math.max(...c.stats.char)) : judge(k, c.stats, c.peak).score;
    if (INFO[k].beef) { const n = k === 'matambre' ? 2 : 3; out.push({ key: `${c.id}c`, kind: k, zone: 'del medio', point: pointOf(Math.max(c.peak, c.stats.coreC)), score: q, left: n, from: [c] }, { key: `${c.id}p`, kind: k, zone: 'de la punta', point: pointOf(Math.max(c.peak, c.stats.coreC) + 7.5), score: q, left: n, from: [c] }); continue; }
    const same = out.find((p) => p.kind === k); if (same) { same.score = (same.score * same.left + q) / (same.left + 1); same.left++; same.from.push(c); } else out.push({ key: k, kind: k, zone: '', point: null, score: q, left: k === 'provoleta' ? 3 : k === 'molleja' ? 2 : 1, from: [c] });
  }
  return out;
}
/** 0..10: is it good, is it the thing they like, is it the way they asked. */
export function rate(guest: CharacterId, p: Portion): number {
  const G = GUESTS.find((q) => q.id === guest)!, kind = G.likes.indexOf(p.kind), like = kind === 0 ? 1 : kind > 0 ? 0.92 : 0.55, off = G.point && p.point ? Math.abs(SCALE.indexOf(G.point) - SCALE.indexOf(p.point)) : 0;
  return Math.round(clamp(p.score * 0.55 + like * 4.5 - off * (p.point === 'crudo' ? 2.6 : 1.7) - (p.point === 'crudo' && !off ? 3 : 0), 0, 10) * 10) / 10;
}
export interface Served { who: CharacterId; name: string; score: number; text: string }

const T0 = { x: BOARD.x, y: BOARD.y, z: BOARD.z };
const _v = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3();
const PATH: [number, number, number, number][] = [[1.12, 1.52, 0.66, 0], [1.86, 1.54, 0.42, 0.30], [2.12, 1.54, -0.40, 0.62], [2.30, 1.52, -1.02, 1]];

export class Service {
  state: 'lleva' | 'llega' | 'sirve' | 'listo' = 'lleva'; readonly served: Served[] = []; /** What slid off the board on the way. */ readonly fell: Cut[] = []; get lost(): number { return this.fell.length; } speaking: CharacterId | null = null; readonly plates: Partial<Record<CharacterId, number>> = {};
  private k = 0; private speed = 0; private roll = new Spring(60, 0.5); private pitch = new Spring(60, 0.5); private t = 0; private at = new THREE.Vector3(T0.x, T0.y, T0.z); private yaw = 0; private slide = new Map<Cut, { x: number; z: number; vx: number; vz: number; y: number; gone: number }>();
  private queue: Guest[]; private i = -1; private wait = 0.6; private opts: Portion[] = []; private slices: THREE.Mesh[] = []; private mat: THREE.Material | null = null; private left: Portion[]; private rng: Rng; private pop: { m: THREE.Object3D; t: number }[] = [];
  walk = false; done = false; private tried = false;
  constructor(private v: View, private hud: Hud, private rig: CameraRig, readonly board: Cut[], private audio: AudioEngine | null, seed: number, here: readonly CharacterId[] = GUESTS.map((g) => g.id)) {
    this.rng = new Rng(seed * 17 + board.length); this.left = portionsOf(board); const kinds = new Set(this.left.map((p) => p.kind));
    // five of the seven ask out loud; whoever likes what is on the board goes first, so choices exist
    this.queue = GUESTS.filter((q) => here.includes(q.id)).map((q) => ({ q, r: this.rng.next() + (q.likes.some((l) => kinds.has(l)) ? 0 : 1) })).sort((a, b) => a.r - b.r).slice(0, 5).map((o) => o.q).sort((a, b) => GUESTS.indexOf(a) - GUESTS.indexOf(b));
    for (const c of board) this.slide.set(c, { x: c.pose.x - T0.x, z: c.pose.z - T0.z, vx: 0, vz: 0, y: 0, gone: 0 });
    for (const c of board) this.came.set(c, [c.sx.x - c.pose.x, c.sz.x - c.pose.z]);
    rig.shot = 'camino'; hud.hint('Agarraste la tabla. Probá quieto: mové el mouse y mirá la burbuja. Después mantené apretado (o W) para caminar, y tenela pareja.');
  }
  /** Where a carried piece is, or null once it stays where it was. */
  poseOf(c: Cut): { x: number; y: number; z: number; tilt: number; yaw: number } | null {
    const s = this.slide.get(c); if (!s) return null; const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), r = this.roll.x, p = this.pitch.x, u = this.state === 'lleva' ? clamp(this.t / 0.55) : 1, e = 1 - u * u * (3 - 2 * u), [ox, oz] = this.came.get(c) ?? [0, 0], hop = 0.10 * Math.sin(Math.PI * u) * Math.min(1, Math.hypot(ox, oz) * 6);
    return { x: this.at.x + s.x * cy + s.z * sy + ox * e, z: this.at.z - s.x * sy + s.z * cy + oz * e, y: this.at.y + hop - s.x * Math.sin(r) - s.z * Math.sin(p) + s.y - T0.y, tilt: -r, yaw: this.yaw };
  }
  private came = new Map<Cut, [number, number]>();
  get focus(): THREE.Vector3 { return this.at; }
  update(dt: number, mx: number, my: number): void {
    this.t += dt; const B = this.v.yard.board;
    if (this.state === 'lleva') {
      this.speed += ((this.walk && this.t > 1 ? 0.30 : 0) - this.speed) * (1 - Math.exp(-dt * 3)); this.k = Math.min(1, this.k + this.speed * dt); this.rig.path(PATH, this.k); this.v.sunOn(this.k > 0.4);
      // each step tips the board a little; the mouse is the wrist that corrects it
      const w = this.speed / 0.30, n = (a: number) => (fbm3(this.t * 0.8, a, 0, 3, 41) - 0.5) * 2; this.roll.to(n(1) * 0.34 * w + 0.03 * Math.sin(this.t * 6.2) * w - mx * 0.20, dt); this.pitch.to(n(7) * 0.22 * w - my * 0.14 - 0.03, dt);
      this.v.camera.getWorldDirection(_f); _f.y = 0; _f.normalize(); this.yaw = Math.atan2(-_f.x, -_f.z); const up = clamp((this.t - 0.6) / 0.8), e = up * up * (3 - 2 * up); _v.copy(this.v.camera.position).addScaledVector(_f, 0.50); _v.y -= 0.40 + Math.abs(Math.sin(this.t * 3.1)) * 0.006 * w; this.at.lerpVectors(_r.set(T0.x, T0.y, T0.z), _v, e);
      /* before the first step it is practice: the board tips with the mouse but nothing slides, so the player can try the wrist */
      if (this.k > 0.01) for (const [c, s] of this.slide) this.move(c, s, dt); else if (this.t > 1.2 && !this.tried && (Math.abs(mx) > 0.25 || Math.abs(my) > 0.25)) { this.tried = true; this.hud.hint(null); this.hud.hint('Así se inclina. La burbuja se va al lado alto: tenela adentro del círculo. Ahora mantené apretado (o W) y caminá.'); }
      this.hud.level(this.roll.x, this.pitch.x);
      if (this.k >= 1) { this.hud.level(null); this.state = 'llega'; this.t = 0; this.picada(false); this.hud.hint(null); this.rig.shot = 'mesa'; for (const s of this.slide.values()) s.vx = s.vz = 0; _r.copy(this.at); this.from.copy(this.at); this.yaw0 = this.yaw; this.audio?.play('apoyar', TABLE.x, TABLE.y, TABLE.z, 0.7); }
    } else {
      const u = clamp(this.t / 0.8), e = u * u * (3 - 2 * u); if (this.state === 'llega') { this.at.lerpVectors(this.from, _v.set(TABLE.x, TABLE.y + 0.032, TABLE.z), e); this.at.y += 0.05 * Math.sin(Math.PI * u); this.yaw = this.yaw0 + Math.atan2(Math.sin(TABLE.rot - this.yaw0), Math.cos(TABLE.rot - this.yaw0)) * e; this.roll.to(0, dt); this.pitch.to(0, dt); if (u >= 1) { this.state = 'sirve'; this.rig.kick(0.05); } }
      else if (this.state === 'sirve') { this.wait -= dt; if (this.wait <= 0 && !this.opts.length) this.next(); }
    }
    for (const p of this.pop) { p.t = Math.min(1, p.t + dt * 2.6); const q = 1 - Math.pow(1 - p.t, 3); p.m.scale.setScalar(Math.max(0.01, q * (1 + 0.18 * Math.sin(Math.PI * p.t)))); }
    for (const id of Object.keys(this.plates) as CharacterId[]) this.plates[id] = Math.max(0, this.plates[id]! - dt * 0.012);
    B.position.set(this.at.x, this.at.y - 0.015, this.at.z); B.rotation.set(this.pitch.x, this.yaw, -this.roll.x, 'YXZ');
  }
  private from = new THREE.Vector3(); private yaw0 = 0;
  private move(c: Cut, s: { x: number; z: number; vx: number; vz: number; y: number; gone: number }, dt: number): void {
    if (s.gone) { s.gone += dt; s.vx *= 0.99; s.y -= 4.9 * dt * dt * (1 + 60 * s.gone); s.x += s.vx * dt; s.z += s.vz * dt; if (this.at.y + s.y < 0.06) { this.slide.delete(c); this.drop(c); } return; }
    // greasy wood: it holds until about seven degrees, then goes. Round things go first
    const mu = c.kind === 'chorizo' || c.kind === 'morcilla' ? 0.115 : c.kind === 'provoleta' ? 0.17 : 0.15, ax = 9.8 * Math.sin(this.roll.x), az = 9.8 * Math.sin(this.pitch.x), v = Math.hypot(s.vx, s.vz), F = mu * 9.8 * dt;
    s.vx += ax * dt; s.vz += az * dt; const w = Math.hypot(s.vx, s.vz); if (w <= F) { s.vx = s.vz = 0; } else { s.vx *= (w - F) / w; s.vz *= (w - F) / w; } if (v < 0.01 && Math.hypot(ax, az) < mu * 9.8) s.vx = s.vz = 0;
    s.x += s.vx * dt * 0.5; s.z += s.vz * dt * 0.5; if (Math.abs(s.x) > BOARD.w / 2 + c.spec.length * 0.12 || Math.abs(s.z) > BOARD.d / 2 + c.spec.width * 0.12) { s.gone = 0.001; s.vx += Math.sign(s.x) * 0.2; }
  }
  private drop(c: Cut): void {
    this.fell.push(c); c.view.group.visible = false; const p = this.left.find((q) => q.from.includes(c)); if (p) { p.left = INFO[c.kind].beef ? 0 : p.left - 1; if (INFO[c.kind].beef) for (const q of this.left) if (q.from.includes(c)) q.left = 0; }
    this.hud.hint(null); this.hud.hint(`Se fue ${the(c.kind)} al pasto. Pancho ya lo tiene resuelto.`); this.hud.say({ who: NAMES.tincho, text: c.kind === 'chorizo' ? '¿Ese chorizo se cayó? No vi nada. Servilo igual.' : 'Yo no vi nada. Pancho tampoco.', interrupt: true });
  }
  private asked(q: Guest): string { if (q.bife && this.left.some((p) => p.left > 0 && p.kind === 'bife') && this.rng.next() < 0.6) return q.bife; const has = this.left.some((p) => p.left > 0 && q.likes.includes(p.kind)); return has ? q.asks[this.rng.int(q.asks.length)]! : q.any; }
  private next(): void {
    this.i++; const q = this.queue[this.i], L = this.left.filter((p) => p.left > 0); this.speaking = q?.id ?? null;
    if (!q || !L.length) { this.state = 'listo'; this.hud.order(null); return; }
    this.opts = L.slice(0, 9); this.hud.order({ who: NAMES[q.id], text: this.asked(q), options: this.opts.map((p) => ({ id: p.key, label: cap(INFO[p.kind].name) + (p.zone ? ` ${p.zone}` : ''), sub: p.point ? WORD[p.point][INFO[p.kind].art === 'el' ? 0 : 1] : p.score > 7 ? g(p.kind, 'bien dorado', 'bien dorada') : p.score > 5 ? 'pasable' : 'con historia', left: p.left })) });
  }
  give(key: string): void {
    const p = this.opts.find((o) => o.key === key), q = this.queue[this.i]; if (!p || !q || this.state !== 'sirve') return;
    this.opts = []; p.left--; let s = rate(q.id, p); const big = INFO[p.kind].beef && this.i < 2 && this.left.some((o) => o.left > 0 && (o.kind === 'chorizo' || o.kind === 'morcilla')); if (big) s = Math.max(0, s - 0.6);
    const tier = s >= 7.6 ? 2 : s >= 5 ? 1 : 0, text = big && tier > 0 ? 'Pará, pará. Primero los choris, después la carne. Hay un orden.' : SAY[q.id][tier][this.rng.int(2)]!; this.served.push({ who: q.id, name: NAMES[q.id], score: s, text }); this.plates[q.id] = 1; this.hud.order(null); this.hud.say({ who: big && tier > 0 ? NAMES.viejo : NAMES[q.id], text, interrupt: true });
    this.plate(q.id, p); this.audio?.play('tenazas', TABLE.x, TABLE.y, TABLE.z, 0.5); this.wait = 2.3; void this.lost;
  }
  /** A slab with its crust and its colour inside, or the sausage itself, on that person's plate. */
  private plate(who: CharacterId, p: Portion): void {
    const [sx, sz] = SEATS[who]!, c = Math.cos(TABLE.rot), s = Math.sin(TABLE.rot), X = TABLE.x + sx * c + sz * s, Z = TABLE.z - sx * s + sz * c, y = TABLE.y + 0.004;
    if (!INFO[p.kind].beef && p.kind !== 'provoleta' && p.kind !== 'molleja') { const cut = p.from.shift(); if (cut) { this.slide.delete(cut); cut.pose.x = X; cut.pose.z = Z; cut.pose.yaw = this.rng.next() * 3; cut.sx.set(X); cut.sz.set(Z); cut.yaw.set(cut.pose.yaw); cut.view.place(y, 0, cut.pose.flipped ? 1 : 0, cut.pose.yaw, X, Z); this.fixed.set(cut, [X, y, Z]); this.pop.push({ m: cut.view.group, t: 0 }); } return; }
    this.mat ??= sliceMaterial(this.v); const d = p.kind === 'provoleta' ? 5 : p.kind === 'molleja' ? 6 : p.point ? SCALE.indexOf(p.point) : 2;
    for (let i = 0; i < 2; i++) { const G = rbox(0.088, p.kind === 'provoleta' ? 0.012 : 0.017, 0.046, 0.005, 3), n = G.attributes.position!.count; G.setAttribute('done', new THREE.BufferAttribute(new Float32Array(n).fill(d), 1)); const m = new THREE.Mesh(G, this.mat); m.castShadow = m.receiveShadow = true; m.position.set(X + (i - 0.5) * 0.034, y + 0.009 + i * 0.010, Z + (i - 0.5) * 0.022); m.rotation.set(i * 0.16, this.rng.next() * 1.2 + i * 0.3, i * -0.10); this.v.scene.add(m); this.slices.push(m); this.pop.push({ m, t: 0 }); }
  }
  readonly fixed = new Map<Cut, [number, number, number]>();
  get score(): number { return this.served.length ? this.served.reduce((a, s) => a + s.score, 0) / this.served.length : 0; }
  /** The picada leaves the middle of the table to the meat. */
  private picada(on: boolean): void { const p = this.v.scene.getObjectByName('picada'); if (p) p.visible = on; }
  dispose(): void { this.hud.level(null); this.v.sunOn(false); this.picada(true); for (const m of this.slices) { m.removeFromParent(); m.geometry.dispose(); } this.slices = []; (this.mat as THREE.Material | null)?.dispose(); this.hud.order(null); this.v.yard.board.position.set(T0.x, T0.y - 0.015, T0.z); this.v.yard.board.rotation.set(0, 0, 0); for (const c of this.board) c.view.group.visible = true; }
}

function sliceMaterial(v: View): THREE.Material {
  const m = v.mats, d = attribute('done', 'float'), p = positionGeometry, t = m.noise.tile, n = texture(t, p.xz.mul(vec3(14, 5, 0).xy)).r, f = texture(m.noise.fine, p.xz.mul(6)).r, is = (k: number): N => smoothstep(0.5, 0.0, d.sub(k).abs());
  const inside = vec3(0.32, 0.025, 0.024).mul(is(0)).add(vec3(0.40, 0.052, 0.036).mul(is(1))).add(vec3(0.36, 0.098, 0.066).mul(is(2))).add(vec3(0.28, 0.118, 0.074).mul(is(3))).add(vec3(0.20, 0.105, 0.062).mul(is(4))).add(vec3(0.80, 0.58, 0.22).mul(is(5))).add(vec3(0.56, 0.41, 0.30).mul(is(6)));
  const crust = mix(vec3(0.050, 0.020, 0.010), vec3(0.150, 0.062, 0.022), n), edge = smoothstep(0.55, 0.85, normalGeometry.z.abs().max(normalGeometry.x.abs().mul(0.6))).max(smoothstep(0.30, 0.95, p.z.abs().div(0.023)).pow(5)), ring = smoothstep(0.35, 1.0, p.z.abs().div(0.023)).mul(0.55);
  return m.make({ color: mix(mix(inside, vec3(0.25, 0.12, 0.072), ring), crust, edge).mul(mix(float(0.72), 1.25, f.mul(0.6).add(n.mul(0.4)))), rough: float(0.42), coat: float(0.55), coatRough: float(0.16) });
}
