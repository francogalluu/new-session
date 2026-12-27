/**
 * El Asador: sound. Everything is synthesised (library.ts: in a worker while the title is up); at run time this class only crossfades loops
 * from Snapshot.rates and fires short buffers for events, tools and tells.
 * Works the same on a live AudioContext and on an OfflineAudioContext (call update() with increasing t, then render).
 */
import { BOARD, BRASERO, FIREBOX, GRILL, SEATS, TABLE } from '../config/layout';
import type { SimEvent, Snapshot } from '../shared/protocol';
import { clamp, lerp, Rng, smooth, vnoise3 } from '../shared/rng';
import { AT } from '../shop/plan';
import { LEAF_SR, radioLength } from './ambience';
import { db } from './dsp';
import { BASE_SR, build, Library, toBuffer, type Key } from './library';
import { murmur, SPEAKERS, VOICE_SR } from './voice';

/** 'girar' lasts 0.7 s and the meat lands 0.36 s in. 'manivela' covers 0.5 s of cranking and 'pala' one push: calling them every frame while the tool moves is fine. */
export type OneShot = 'manivela' | 'pala' | 'tenazas' | 'apoyar' | 'girar' | 'sal' | 'cuchillo' | 'soplar' | 'crujido' | 'llamarada' | 'gota' | 'aplauso' | 'click' | 'leno'
  | 'timbre' | 'cortina' | 'papel' | 'bolsa' | 'sierra' | 'balanza' | 'plata' | 'gato' | 'paso'
  | 'fosforo' | 'abanico' | 'rafaga' | 'tapa' | 'rodar' | 'pelotazo' | 'plato' | 'pasto' | 'robo' | 'ladrido';
type Bank = OneShot | 'chispa' | 'chirrido' | 'derrumbe' | 'costra' | 'quemado' | 'apagar';

/** gain dB at 1 m and full strength; prio 5 is never taken by another sound; gap = least seconds between two of the same (safe to call every frame); send = patio echo; jitter = pitch spread. */
interface ShotSpec { gain: number; prio: number; gap: number; send: number; jitter: number; }
const spec = (gain: number, prio: number, gap: number, send: number, jitter: number): ShotSpec => ({ gain, prio, gap, send, jitter });
export const SHOTS: Record<Bank, ShotSpec> = {
  manivela: spec(-5, 3, 0.42, 0.3, 0.04), pala: spec(-2, 3, 0.42, 0.3, 0.06), tenazas: spec(-5, 3, 0.12, 0.35, 0.05), apoyar: spec(0, 4, 0.2, 0.25, 0.05), girar: spec(1, 4, 0.4, 0.25, 0.05), sal: spec(-6, 3, 0.3, 0.12, 0.08),
  cuchillo: spec(-3, 4, 0.5, 0.2, 0.04), soplar: spec(-7, 3, 0.7, 0.1, 0.05), abanico: spec(-6, 3, 0.3, 0.1, 0.1), crujido: spec(-2, 2, 0.03, 0.4, 0.12), chispa: spec(-13, 0, 0.02, 0.25, 0.15), gota: spec(-7, 1, 0.035, 0.15, 0.12),
  leno: spec(-1, 4, 0.3, 0.35, 0.06), fosforo: spec(-5, 4, 0.5, 0.2, 0.03), derrumbe: spec(-7, 2, 0.2, 0.35, 0.1), chirrido: spec(-6, 4, 0.3, 0.12, 0.05), aplauso: spec(4, 4, 2, 0.4, 0.02), click: spec(-15, 5, 0.03, 0, 0.02),
  llamarada: spec(1, 5, 0.25, 0.25, 0.08), costra: spec(1, 5, 0.9, 0.2, 0.05), quemado: spec(3, 5, 0.9, 0.3, 0.05), apagar: spec(0, 5, 6, 0.3, 0.03),
  rafaga: spec(-8, 4, 3, 0.2, 0.05), tapa: spec(-2, 5, 1, 0.35, 0.02), rodar: spec(-1, 5, 1.5, 0.3, 0.02), pelotazo: spec(4, 5, 0.15, 0.4, 0.05), robo: spec(3, 5, 2, 0.3, 0.02), ladrido: spec(-1, 5, 1, 0.5, 0.04), plato: spec(-2, 3, 0.2, 0.3, 0.05), pasto: spec(-12, 2, 0.25, 0.1, 0.1),
  timbre: spec(-9, 3, 1, 0.5, 0.01), cortina: spec(-7, 3, 0.8, 0.3, 0.05), papel: spec(-7, 3, 0.4, 0.2, 0.06), bolsa: spec(-6, 3, 0.15, 0.2, 0.08), sierra: spec(-6, 4, 0.8, 0.35, 0.03), balanza: spec(-7, 3, 0.3, 0.35, 0.03), plata: spec(-7, 4, 0.8, 0.35, 0.02), gato: spec(-6, 3, 1.2, 0.1, 0.05), paso: spec(-7, 2, 0.5, 0.3, 0.06),
};
/** Half-rate banks: the filter behind them hides their resampling images. */
const SOFT = new Set<Bank>(['apoyar', 'girar', 'soplar', 'abanico', 'llamarada', 'cortina', 'bolsa', 'gato', 'paso', 'rafaga', 'rodar', 'pelotazo', 'pasto', 'robo', 'ladrido']);
export const MAX_VOICES = 24;
/** Level of the whole game into the compressor. Measured with tools/audio/render.mjs, never by ear. */
const MASTER = 9;
/** Backyard level over the kitchen. */
const YARD = 1.4;
/** Level of the spoken lines, and how far the fire and the sizzle step back under them. */
const TALK = -3, DUCK = -5;

/** Backyard singers: gap in seconds between calls, places as [x, y, z], level in dB, lp = air absorption in Hz. */
interface Singer { key: Key; first: [number, number]; gap: [number, number]; at: [number, number, number][]; gain: [number, number]; lp: number; send: number; }
const SINGERS: Singer[] = [
  { key: 'zorzal', first: [1.2, 2.5], gap: [9, 21], at: [[-7, 5, -9], [6, 6, -12]], gain: [-29, -24], lp: 7000, send: 0.5 },
  { key: 'benteveo', first: [6, 10], gap: [11, 30], at: [[9, 7, -10], [-12, 8, -4], [3, 9, 14]], gain: [-32, -26], lp: 6000, send: 0.6 },
  { key: 'gorrion', first: [0.5, 1.5], gap: [1.6, 6.5], at: [[4, 2.5, -5], [5, 2.2, -4], [-5, 3, -6]], gain: [-38, -31], lp: 9000, send: 0.35 },
  { key: 'hornero', first: [12, 17], gap: [26, 55], at: [[2, 6, -16], [-14, 5, 6]], gain: [-31, -26], lp: 6000, send: 0.6 },
  { key: 'torcaza', first: [4, 9], gap: [12, 30], at: [[-10, 7, -14], [13, 7, 3]], gain: [-36, -32], lp: 3000, send: 0.5 },
  { key: 'perro', first: [15, 24], gap: [28, 75], at: [[-30, 1, -25], [28, 1, 18]], gain: [-38, -33], lp: 1500, send: 0.9 },
];
const RADIO = ['radio0', 'radio1', 'radio2'] as const, RADIO_FORM = [0, 1, 0, 2, 1, 0, 1, 2] as const;

interface Voice { end: number; prio: number; src: AudioBufferSourceNode; gain: GainNode; }
/** AudioParam follower: ignores changes too small to hear, so 60 updates a second do not flood the automation queue. */
class Knob {
  private v: number; private t = -1;
  constructor(readonly p: AudioParam, v: number) { this.v = v; p.value = v; }
  to(v: number, t: number, tau = 0.06): void {
    const d = Math.abs(v - this.v);
    if (d < 1e-5 || (d < 0.015 * Math.abs(this.v) && t - this.t < 0.5) || (t - this.t < 0.03 && d < 0.3 * Math.abs(this.v))) return;
    this.v = v; this.t = t; this.p.setTargetAtTime(v, t, tau);
  }
}

export type Room = 'patio' | 'tienda';
/** What one piece has already told the player, by face. */
interface Told { char: number; dn: number; turn: [boolean, boolean]; burn: [boolean, boolean]; }
/** Fader position 0..1 to gain. Squared: half way down sounds a little under half as loud. */
export const fader = (v: number): number => clamp(v) ** 2;

export class AudioEngine {
  readonly lib: Library;
  private readonly rng = new Rng(0xa5ad0);
  private readonly dry: GainNode; private readonly wet: GainNode; private readonly out: GainNode; private readonly food: GainNode; private readonly foodWet: GainNode; private readonly speech: GainNode;
  private readonly yard: GainNode; private readonly yardWet: GainNode; private readonly street: BiquadFilterNode; private readonly near: GainNode;
  private readonly lastShot: Partial<Record<Bank, number>> = {};
  private readonly lastPick: Partial<Record<Bank, number>> = {};
  private voices: Voice[] = [];
  private readonly singers: { s: Singer; next: number; last: number }[] = [];
  private readonly radioIn: GainNode; private readonly radioPan: PannerNode; private radioNext = 0.4; private radioIdx = 0;
  private readonly k: Record<'sparse' | 'mid' | 'dense' | 'hiss' | 'burble' | 'shelf' | 'body' | 'fire' | 'flare' | 'ember' | 'rain' | 'burn', Knob>;
  private readonly rateKnobs: Knob[] = [];
  private readonly meatPan: PannerNode[] = []; private readonly flarePan: PannerNode; private readonly burnPan: PannerNode;
  private meatAt: [number, number, number] = [BOARD.x, BOARD.y, BOARD.z]; private span = 0.18; private midX: number = BOARD.x;
  private flareAt: [number, number] = [0, 0]; private lis = new Float64Array(6).fill(NaN);
  private vol = 1; private muted = false; private hidden = false; private room: Room = 'patio'; private timer: ReturnType<typeof setInterval> | undefined; private sleep: ReturnType<typeof setTimeout> | undefined; private readonly off = new AbortController();
  private told = new Map<number, Told>(); private tick = -1; private simT = 0; private charring = 0; private dripRate = 0; private nextDrop = 0; private coals = false; private nextOut = 0; private lastT = 0; private wetness = 0; private nextHiss = 0;

  /** lib without start(): every sound is made on demand on this thread (the offline harness). */
  constructor(readonly ctx: BaseAudioContext, lib = new Library()) {
    this.lib = lib; const g = (v = 1) => { const n = ctx.createGain(); n.gain.value = v; return n; };

    // Master: level -> rumble filter -> compressor -> soft clip that cannot exceed 0.78 (-2.2 dBFS, room for the peaks between samples) -> volume.
    const sum = g(db(MASTER)), hp = ctx.createBiquadFilter(), comp = ctx.createDynamicsCompressor(), trim = g(0.25 * db(-5.3)), clip = ctx.createWaveShaper();   // trim undoes the node's built-in make-up gain; /4 because the shaper spans ±4
    hp.type = 'highpass'; hp.frequency.value = 32; hp.Q.value = 0.7;
    comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.16;
    clip.curve = softClip(); this.out = g();
    sum.connect(hp).connect(comp).connect(trim).connect(clip).connect(this.out).connect(ctx.destination);

    this.dry = g(); this.dry.connect(sum); this.wet = g(); this.speech = g(); this.speech.connect(sum);
    const conv = ctx.createConvolver(), ret = g(1.6); conv.normalize = true; this.wet.connect(conv).connect(ret).connect(sum);
    if (ctx.sampleRate === BASE_SR) lib.when('patio', (b) => { conv.buffer = b[0]!; }); else conv.buffer = toBuffer(build('patio', ctx.sampleRate).takes, ctx.sampleRate);   // a convolver takes nothing but its context's own rate
    this.food = g(); this.food.connect(this.dry); this.foodWet = g(); this.foodWet.connect(this.wet);
    this.yard = g(YARD); this.yardWet = g(YARD); this.street = ctx.createBiquadFilter(); this.street.frequency.value = 20000; this.street.Q.value = 0; this.yard.connect(this.street).connect(this.dry); this.yardWet.connect(this.wet);

    // --- meat: two emitters at both ends of the cut, fed by the same loops read at different offsets.
    const meat = g(), shelf = ctx.createBiquadFilter(), low = ctx.createBiquadFilter();
    shelf.type = 'highshelf'; shelf.frequency.value = 5200; low.type = 'peaking'; low.frequency.value = 2300; low.Q.value = 0.7;
    const mix = [g(), g(), g()], hiss = g(), burble = g();
    // Travels as one stereo stream (left end / right end of the cut) through shared filters, split again at the panners.
    const split = ctx.createChannelSplitter(2);
    (['sparse', 'mid', 'dense'] as const).forEach((key, i) => {
      const m = ctx.createChannelMerger(2);
      for (const side of [0, 1]) { const s = this.loop(key, 0.13 + 0.47 * side + 0.21 * i, side ? 0.97 : 1); s.connect(m, 0, side); this.rateKnobs.push(new Knob(s.playbackRate, side ? 0.97 : 1)); }
      m.connect(mix[i]!).connect(shelf);
    });
    this.loop('hiss').connect(hiss).connect(shelf); this.loop('burble').connect(burble).connect(meat);
    shelf.connect(low).connect(meat); meat.connect(split);
    for (const side of [0, 1]) { const p = this.panner(0.8); split.connect(p, side); p.connect(this.food); this.meatPan.push(p); }
    meat.connect(g(0.1)).connect(this.foodWet); 
    this.placeMeat(0);

    // --- fire, flares, embers, dripping fat, meat turning to coal
    const at = (x: number, y: number, z: number) => { const p = this.panner(1); p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; p.connect(this.food); return p; }, gx = (GRILL.x0 + GRILL.x1) / 2;
    const fire = g(), flare = g(), ember = g(), rain = g(), burn = g(), fw = g(0.14); fw.connect(this.foodWet);
    const twice = (key: Key, to: GainNode) => { for (const [o, r] of [[0, 1], [0.55, 0.89]] as const) this.loop(key, o, r).connect(to); return to; };   /* the same loop twice, at two speeds: together they do not come round for a minute */
    twice('fuego', fire).connect(at((BRASERO.x0 + BRASERO.x1) / 2, BRASERO.barsY + 0.12, (BRASERO.z0 + BRASERO.z1) / 2)); twice('llama', flare).connect(this.flarePan = at(gx, FIREBOX.floorY + 0.15, 0));
    this.loop('brasa').connect(ember).connect(at(gx, FIREBOX.floorY, 0)); this.loop('goteo').connect(rain).connect(at(gx, FIREBOX.floorY, 0)); this.loop('quema').connect(burn).connect(this.burnPan = at(gx, FIREBOX.floorY + 0.25, 0));
    for (const n of [fire, flare, burn]) n.connect(fw);

    const K = (n: AudioNode & { gain: AudioParam }) => new Knob(n.gain, 0);
    this.k = { sparse: K(mix[0]!), mid: K(mix[1]!), dense: K(mix[2]!), hiss: K(hiss), burble: K(burble), shelf: K(shelf), body: K(low), fire: K(fire), flare: K(flare), ember: K(ember), rain: K(rain), burn: K(burn) };

    // --- backyard
    const bed = (key: Key, gain: number, x: number, y: number, z: number, offset = 0) => {
      const a = ctx.createBiquadFilter(), p = this.panner(1, 0); a.frequency.value = (key === 'transito' ? 8000 : LEAF_SR) * 0.42; p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;   /* the filter hides resampling images */
      this.loop(key, offset).connect(a).connect(g(db(gain))).connect(p).connect(this.yard);
    };
    bed('hojas', -27, -5, 6, -6); bed('hojas', -28.5, 7, 5, -3, 0.43); bed('chicharras', -42, 8, 6, -9); bed('chicharras', -45, -9, 7, 2, 0.37); bed('transito', -29, 0, 1, 20);
    SINGERS.forEach((s, i) => this.singers.push({ s, next: ctx.currentTime + new Rng(60 + i).range(s.first[0], s.first[1]), last: -1 }));
    this.radioIn = g(db(-26)); const rp = this.radioPan = this.panner(1, 0); rp.positionX.value = 7; rp.positionY.value = 1.2; rp.positionZ.value = -7;
    const rs = g(0.7), rl = ctx.createBiquadFilter(); rl.frequency.value = 3600; rl.Q.value = 0;   /* removes images of the 12 kHz buffer */ const rg = g(YARD); this.radioIn.connect(rl); rl.connect(rp).connect(rg).connect(this.dry); rl.connect(rs).connect(this.yardWet); this.radioDry = rg;

    // --- Don Cacho's
    this.near = g(0); const np = this.panner(1, 0); np.positionX.value = AT; np.positionY.value = 0.8; np.positionZ.value = -0.7; this.loop('local').connect(this.near).connect(np).connect(this.dry);

    this.setListener(-0.1, 1.62, 1.15, 0, -0.42, -0.9); this.pump(ctx.currentTime);
  }
  private readonly radioDry: GainNode;

  /** Starts making the sounds in the background; call it as soon as the page is up. */
  static prepare(): void { Library.shared(); }
  /** From a user gesture (browsers refuse to start audio otherwise). Null when the machine has no sound to offer: the game goes on without it. */
  static live(): AudioEngine | null {
    const lib = Library.shared(); let ctx: AudioContext; try { try { ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: BASE_SR }); } catch { ctx = new AudioContext(); } } catch { return null; }
    const e = new AudioEngine(ctx, lib); e.timer = setInterval(() => { if (e.awake) e.pump(ctx.currentTime); }, 700);   // the backyard goes on between snapshots
    const o = { signal: e.off.signal, capture: true, passive: true }, wake = () => { if (e.awake && ctx.state !== 'running') void e.resume(); };
    document.addEventListener('visibilitychange', () => { e.hidden = document.hidden; e.settle(); }, o); for (const n of ['pointerdown', 'keydown', 'touchend']) document.addEventListener(n, wake, o);   // a call or another app can take the sound away: the next touch brings it back
    void e.resume(); return e;
  }
  private get awake(): boolean { return !this.muted && !this.hidden; }
  async resume(): Promise<void> { if ('close' in this.ctx && this.ctx.state !== 'running') await (this.ctx as AudioContext).resume().catch(() => undefined); }
  dispose(): void { clearInterval(this.timer); clearTimeout(this.sleep); this.off.abort(); if ('close' in this.ctx) void (this.ctx as AudioContext).close(); }
  setVolume(v: number): void { this.vol = fader(v); this.settle(); }
  setMuted(b: boolean): void { this.muted = b; this.settle(); }
  /** Fades, then stops the audio clock while nothing should sound (pause, hidden tab): no work, and everything goes on from where it was. */
  private settle(): void {
    this.out.gain.setTargetAtTime(this.awake ? this.vol : 0, this.ctx.currentTime, 0.03); clearTimeout(this.sleep); if (!('close' in this.ctx)) return; const c = this.ctx as AudioContext;
    if (this.awake) void this.resume(); else this.sleep = setTimeout(() => { if (!this.awake && c.state === 'running') void c.suspend().catch(() => undefined); }, 220);
  }
  /** The butcher's is another place: the fire and the meat stay at home, the street comes in through the door, the radio is on the shelf. */
  setRoom(room: Room, t = this.ctx.currentTime): void {
    if (room === this.room) return; this.room = room; const shop = room === 'tienda', to = (p: AudioParam, v: number, tau = 0.15) => p.setTargetAtTime(v, t, tau);
    for (const n of [this.food, this.foodWet]) to(n.gain, shop ? 0 : 1); to(this.yard.gain, shop ? db(-7) : YARD); to(this.yardWet.gain, shop ? 0.2 : YARD); to(this.street.frequency, shop ? 700 : 20000); to(this.near.gain, shop ? db(-23) : 0); to(this.radioDry.gain, shop ? db(3) : YARD);
    const [x, y, z] = shop ? [AT + 2.1, 2.1, -2.6] : [7, 1.2, -7], p = this.radioPan; to(p.positionX, x, 0.01); to(p.positionY, y, 0.01); to(p.positionZ, z, 0.01);
    if (shop) { const k = this.k; for (const n of [k.sparse, k.mid, k.dense, k.hiss, k.burble, k.fire, k.flare, k.ember, k.rain, k.burn]) n.to(0, t); this.told.clear(); this.tick = -1; this.charring = this.dripRate = 0; this.coals = false; }
  }

  /** Camera position and forward vector. Pass t only when scheduling an offline render ahead of time. */
  setListener(x: number, y: number, z: number, fx: number, fy: number, fz: number, t?: number): void {
    const q = this.lis; if (t === undefined && Math.abs(x - q[0]!) + Math.abs(y - q[1]!) + Math.abs(z - q[2]!) + Math.abs(fx - q[3]!) + Math.abs(fy - q[4]!) + Math.abs(fz - q[5]!) < 1e-3) return; q[0] = x; q[1] = y; q[2] = z; q[3] = fx; q[4] = fy; q[5] = fz;
    const l = this.ctx.listener, s = Math.hypot(fx, fy, fz) || 1, h = Math.hypot(fx, fz);
    fx /= s; fy /= s; fz /= s;
    // Up must stay perpendicular-ish to forward or panning degenerates when looking straight down.
    const hx = h > 1e-4 ? fx / (h / s) : 0, hz = h > 1e-4 ? fz / (h / s) : -1, c = Math.sqrt(Math.max(0, 1 - fy * fy));
    const ux = -hx * fy, uy = c, uz = -hz * fy;
    if (l.positionX) {
      const set = (p: AudioParam, v: number) => { if (t === undefined) p.value = v; else p.setValueAtTime(v, t); };
      set(l.positionX, x); set(l.positionY, y); set(l.positionZ, z); set(l.forwardX, fx); set(l.forwardY, fy); set(l.forwardZ, fz); set(l.upX, ux); set(l.upY, uy); set(l.upZ, uz);
    } else { l.setPosition(x, y, z); l.setOrientation(fx, fy, fz, ux, uy, uz); }   // Firefox, older Safari
  }

  /** Follow the simulation. t = context time at which this snapshot becomes audible. */
  update(s: Snapshot, t: number): void {
    if (!this.awake) return; if (this.room !== 'patio') this.setRoom('patio', t);
    t = Math.max(t, this.ctx.currentTime); if (s.tick < this.tick) { this.told.clear(); this.coals = false; } const dt = clamp(t - this.lastT, 0, 0.5); this.tick = s.tick; this.lastT = t;
    const grill = s.meats.filter((m) => m.pose.place === 'parrilla'), p = grill.length ? grill.reduce((a, m) => (m.rates.sizzle > a.rates.sizzle ? m : a)).pose : s.pose, y = p.place === 'tabla' ? BOARD.y + 0.02 : FIREBOX.floorY + s.grillH + (p.place === 'aire' ? 0.16 : 0.01);
    if (Math.abs(p.x - this.meatAt[0]) + Math.abs(y - this.meatAt[1]) + Math.abs(p.z - this.meatAt[2]) > 0.008) { this.meatAt = [p.x, y, p.z]; this.placeMeat(t); }
    // the two ends of the sizzle: of one piece its ends, of a full grill the pieces at the sides
    let a = Infinity, b = -Infinity; for (const m of grill) { a = Math.min(a, m.pose.x); b = Math.max(b, m.pose.x); } const w = grill.length > 1 ? clamp((b - a) / 2 + 0.11, 0.18, 0.6) : 0.18, mid = grill.length > 1 ? (a + b) / 2 : p.x; if (Math.abs(w - this.span) + Math.abs(mid - this.midX) > 0.02) { this.span = w; this.midX = mid; this.placeMeat(t); }

    // Sizzle. Low: separate spits. Middle: a patter. High: a dense cloud with the spits still poking through.
    const { sizzle, evap, drip } = s.rates, z = clamp(sizzle), k = this.k;
    const live = 1 + 0.16 * (vnoise3(t * 1.7, 0, 0, 5) * 2 - 1) + 0.12 * (vnoise3(t * 6.1, 3, 0, 9) * 2 - 1);
    const L = db(lerp(-27, -8, Math.pow(z, 0.55))) * smooth(0, 0.03, z) * live * (1 - 0.45 * this.charring);   // what burns has no juice left to fry in
    k.sparse.to(L * lerp(0.9, 0.3, smooth(0.05, 0.7, z)), t);
    k.mid.to(L * 0.85 * smooth(0.06, 0.45, z) * lerp(1, 0.6, smooth(0.5, 1, z)), t);
    k.dense.to(L * 0.95 * smooth(0.25, 0.95, z), t);
    k.hiss.to(L * 0.2 * smooth(0.12, 0.9, z) * lerp(0.55, 1.15, clamp(evap)), t);
    k.burble.to(L * 0.3 * smooth(0.02, 0.7, drip) * lerp(1, 0.75, z), t, 0.15);
    // Water boiling off is bright and thin; rendered fat is darker, rounder and lower.
    const wet = clamp(evap) / (clamp(evap) + clamp(drip) + 0.08);
    k.shelf.to(lerp(-6.5, 2.5, wet), t, 0.25); k.body.to(lerp(4.5, -2, wet), t, 0.25);
    this.rateKnobs.forEach((r, i) => r.to(lerp(0.84, 1.07, wet) * (i & 1 ? 0.97 : 1), t, 0.4));

    // Fire
    const f = clamp(s.bed.flame);
    k.fire.to(db(-7) * Math.pow(f, 0.8), t, 0.12);
    k.ember.to(db(-21) * smooth(250, 650, s.bed.meanTempC) * clamp(0.3 + s.bed.massUnderGrill), t, 0.3);
    let sum = 0, fx = 0, fz = 0;
    for (const q of s.flares) { sum += q.s; fx += q.x * q.s; fz += q.z * q.s; }
    if (sum > 0.01) { fx /= sum; fz /= sum; if (Math.hypot(fx - this.flareAt[0], fz - this.flareAt[1]) > 0.03) { this.flareAt = [fx, fz]; this.flarePan.positionX.setTargetAtTime(fx, t, 0.08); this.flarePan.positionZ.setTargetAtTime(fz, t, 0.08); } }
    k.flare.to(db(-2) * (1 - Math.exp(-1.6 * sum)), t, sum > 0.01 ? 0.09 : 0.2);

    // Fat: the solver runs six times real time and lets fall up to eighty drops a second. A few are fired one by one; the rest is the loop's patter.
    let n = 0; for (const e of s.events) if (e.type === 'drip') n++; if (dt > 0) this.dripRate += (n / dt - this.dripRate) * (1 - Math.exp(-dt / 0.8));
    k.rain.to(db(-18) * Math.sqrt(clamp((this.dripRate - 3) / 40, 0, 1.6)), t, 0.2);
    // Drizzle on hot coals: a spit here and there.
    if (this.wetness > 0.05 && s.bed.massTotal > 0.5 && t > this.nextHiss) { this.nextHiss = t - Math.log(1 - 0.98 * this.rng.next()) / (3.5 * this.wetness); this.fire('gota', this.rng.range(FIREBOX.x0, FIREBOX.x1), FIREBOX.floorY, this.rng.range(-0.25, 0.25), this.rng.range(0.15, 0.6), t); }

    this.tells(s, t, dt); for (const e of s.events) this.event(e, t);
    this.pump(t);
  }

  /** The three things a cook hears before seeing: the crust letting go, a face burning, the coals going out. */
  private tells(s: Snapshot, t: number, dt: number): void {
    let hot = 0, bx = 0, bz = 0; const sim = Math.max(1e-3, s.simTime - this.simT); this.simT = s.simTime;
    for (const m of s.meats) {
      const dn = m.pose.flipped ? 1 : 0, c = m.stats.char[dn]!, b = m.stats.brown[dn]!, y = FIREBOX.floorY + s.grillH; let o = this.told.get(m.id);
      const crust = b > 0.42 && m.stats.brown[1 - dn]! < 0.30 && !(m.stats.melt > 0);
      if (!o) { o = { char: c, dn, turn: [false, false], burn: [m.stats.char[0] > 0.2, m.stats.char[1] > 0.2] }; if (crust) o.turn[dn] = true; this.told.set(m.id, o); }
      const rise = o.dn === dn && dt > 0 ? (c - o.char) / sim : 0; o.char = c; o.dn = dn; if (m.pose.place !== 'parrilla') continue;
      const q = clamp(smooth(0.04, 0.2, c) * smooth(0.0002, 0.004, rise) + 0.18 * smooth(0.25, 0.7, c)); if (q > hot) { hot = q; bx = m.pose.x; bz = m.pose.z; }
      if (crust && !o.turn[dn] && c < 0.2 && this.fire('costra', m.pose.x, y, m.pose.z, 0.9, t)) o.turn[dn] = true;
      if (c > 0.2 && !o.burn[dn] && this.fire('quemado', m.pose.x, y, m.pose.z, 1, t)) o.burn[dn] = true;
    }
    this.charring += (hot - this.charring) * (1 - Math.exp(-dt / (hot > this.charring ? 0.5 : 1.5))); if (hot > 0.02) { this.burnPan.positionX.setTargetAtTime(bx, t, 0.1); this.burnPan.positionZ.setTargetAtTime(bz, t, 0.1); }
    this.k.burn.to(db(-3) * this.charring, t, 0.25);
    if (s.bed.massTotal > 1) this.coals = true; const out = this.coals && s.bed.massTotal < 0.7 && s.bed.logsBurning === 0 && s.meats.some((m) => m.pose.place === 'parrilla');
    if (out && t > this.nextOut && this.fire('apagar', 0, FIREBOX.floorY, 0.1, 0.9, t)) this.nextOut = t + this.rng.range(13, 19);
  }

  private event(e: SimEvent, t: number): void {
    t += this.rng.next() * 0.014;                                      // events of one tick should not land on one sample
    switch (e.type) {
      case 'drip': if (t >= this.nextDrop && this.fire('gota', e.x, e.y, e.z, e.s, t)) this.nextDrop = t + 0.05 - Math.log(1 - 0.99 * this.rng.next()) * 0.14; break;
      case 'pop': this.fire('crujido', e.x, e.y, e.z, e.s, t); break;
      case 'spark': this.fire('chispa', e.x, e.y, e.z, e.s, t); break;
      case 'flare': this.fire('llamarada', e.x, e.y, e.z, lerp(0.6, 1, e.s), t); break;
      case 'collapse': this.fire('derrumbe', e.x, e.y, e.z, e.s, t); break;
      case 'sear': /* landed on hot bars; the slap itself is play('apoyar' | 'girar') */ this.fire('chirrido', e.x, e.y, e.z, e.s, t); break;
      case 'flareOut': break;                                          // the roar simply dies with flares[]
    }
  }

  /** Fire a sound. Without coordinates it plays where that action happens. Repeated calls closer than the sound's own pace are ignored. */
  play(name: OneShot, x?: number, y?: number, z?: number, strength = 0.8, t = this.ctx.currentTime): void {
    const d: [number, number, number] = name === 'aplauso' ? [0.8, 1.2, 3.2] : name === 'cuchillo' || name === 'robo' ? [BOARD.x, BOARD.y, BOARD.z]
      : name === 'manivela' ? [GRILL.x1 + 0.08, FIREBOX.floorY + 0.65, 0.2] : name === 'leno' || name === 'crujido' || name === 'fosforo' ? [(BRASERO.x0 + BRASERO.x1) / 2, BRASERO.barsY, 0] : name === 'pala' || name === 'soplar' || name === 'abanico' ? [0, FIREBOX.floorY, 0.1] : this.meatAt;
    const X = x ?? d[0], Y = y ?? d[1], Z = z ?? d[2];
    if (!this.fire(name, X, Y, Z, strength, t)) return;
    if (name === 'aplauso') { this.lastShot.aplauso = -9; this.fire('aplauso', X - 1.7, Y, Z + 0.4, strength * 0.8, t + 0.12); }
  }

  /**
   * A line of dialogue as a murmur in the speaker's own voice (voice.ts), from their place at the table. Nobody hears words, everybody hears who is talking and whether it is a question.
   * A new line cuts the one before; the fire and the sizzle step back while it lasts.
   */
  mumble(who: string, text: string, t = this.ctx.currentTime + 0.02, at?: readonly [number, number, number]): void {
    const v = SPEAKERS[who]; if (!v || !this.awake || text.startsWith('(')) return; const d = murmur(v, text, new Rng(text.length * 131 + text.charCodeAt(0) + who.charCodeAt(0))); if (!d.length) return;
    this.hush(t); const ctx = this.ctx, src = ctx.createBufferSource(), out = ctx.createGain(), p = this.panner(1, 0), w = ctx.createGain(), lp = ctx.createBiquadFilter(), [x, y, z] = at ?? seatOf(who), sec = d.length / VOICE_SR; src.buffer = toBuffer([d], VOICE_SR); out.gain.value = db(TALK); w.gain.value = 0.16; p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;
    lp.frequency.value = 8500; lp.Q.value = 0; src.connect(lp).connect(out).connect(p).connect(this.speech); out.connect(w).connect(this.wet); src.onended = () => { for (const n of [src, lp, out, p, w]) n.disconnect(); src.onended = null; }; src.start(t);
    this.talking = { src, out, end: t + sec }; for (const n of [this.food, this.foodWet]) { n.gain.cancelScheduledValues(t); n.gain.setTargetAtTime(db(DUCK), t, 0.07); n.gain.setTargetAtTime(this.room === 'patio' ? 1 : 0, t + sec, 0.35); }
  }
  /** Whoever is talking stops. */
  hush(t = this.ctx.currentTime): void { const q = this.talking; this.talking = null; if (!q || q.end <= t) return; q.out.gain.setTargetAtTime(0, t, 0.03); q.src.stop(t + 0.18); for (const n of [this.food, this.foodWet]) { n.gain.cancelScheduledValues(t); n.gain.setTargetAtTime(this.room === 'patio' ? 1 : 0, t, 0.3); } }
  private talking: { src: AudioBufferSourceNode; out: GainNode; end: number } | null = null;
  private rainG: GainNode | null = null;
  /** Drizzle level 0..1; the loop starts the first time it is asked for. */
  setRain(k: number, t = this.ctx.currentTime): void {
    this.wetness = clamp(k); if (!this.rainG) { if (k <= 0) return; const ctx = this.ctx, g = ctx.createGain(); g.gain.value = 0; const lp = ctx.createBiquadFilter(); lp.frequency.value = LEAF_SR * 0.42; this.loop('llovizna').connect(lp).connect(g).connect(this.yard); this.rainG = g; }
    this.rainG.gain.setTargetAtTime(clamp(k) * 0.13, t, 1.5);
  }
  /** Backyard ambience level, 0..1 (the harness solos the food with 0). */
  setAmbience(v: number, t = this.ctx.currentTime): void { for (const g of [this.yard, this.yardWet, this.radioDry]) g.gain.setTargetAtTime(YARD * clamp(v) ** 2, t, 0.05); }

  /** Voices alive now; for the debug overlay and the leak test. */
  get voiceCount(): number { const n = this.ctx.currentTime; return this.voices.filter((v) => v.end > n).length; }

  private fire(name: Bank, x: number, y: number, z: number, strength: number, t: number): boolean {
    const s = SHOTS[name], ctx = this.ctx; if (!this.awake) return false;
    t = Math.max(t, ctx.currentTime); strength = clamp(strength);
    const last = this.lastShot[name];
    if (strength <= 0.01 || (last !== undefined && Math.abs(t - last) < s.gap)) return false;
    const bank = this.lib.peek(name); if (!bank) return false;
    this.voices = this.voices.filter((v) => v.end > t);
    if (this.voices.length >= MAX_VOICES) {
      const low = this.voices.reduce((a, b) => (b.prio < a.prio || (b.prio === a.prio && b.end < a.end) ? b : a));
      if (low.prio > s.prio) return false;
      low.gain.gain.setTargetAtTime(0, t, 0.006); low.src.stop(t + 0.04); this.voices = this.voices.filter((v) => v !== low);
    }
    this.lastShot[name] = t;
    let i = this.rng.int(bank.length); if (bank.length > 1 && i === this.lastPick[name]) i = (i + 1) % bank.length;   // never the same take twice in a row
    this.lastPick[name] = i;
    // Weak events are quieter and also smaller, so slightly higher.
    const rate = (1 + (this.rng.next() * 2 - 1) * s.jitter) * lerp(1.12, 0.96, strength), level = db(s.gain) * lerp(0.12, 1, strength ** 1.3);
    this.voice(bank[i]!, rate, level, s.send, s.prio, t, name === 'click' ? undefined : [x, y, z], 1, SOFT.has(name) ? 9000 : 0);
    return true;
  }
  private voice(b: AudioBuffer, rate: number, level: number, send: number, prio: number /* -1 = backyard, not counted */, t: number, at: [number, number, number] | undefined, rolloff: number, lp = 0): void {
    const src = this.ctx.createBufferSource(), gain = this.ctx.createGain(), nodes: AudioNode[] = [src, gain];
    src.buffer = b; src.playbackRate.value = rate; gain.gain.value = level; src.connect(gain);
    let tail: AudioNode = gain; const dry = prio < 0 ? this.yard : this.dry, wet = prio < 0 ? this.yardWet : this.wet;
    if (lp) { const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 0.4; tail.connect(f); tail = f; nodes.push(f); }
    if (send) { const w = this.ctx.createGain(); w.gain.value = send; tail.connect(w).connect(wet); nodes.push(w); }
    if (at) { const p = this.panner(1, rolloff); p.positionX.value = at[0]; p.positionY.value = at[1]; p.positionZ.value = at[2]; tail.connect(p).connect(dry); nodes.push(p); }
    else tail.connect(dry);
    src.onended = () => { for (const n of nodes) n.disconnect(); src.onended = null; };
    src.start(t);
    if (prio >= 0) this.voices.push({ end: t + b.duration / rate, prio, src, gain });
  }

  /** Schedule the backyard a little ahead of t. */
  private pump(t: number): void {
    const to = t + 2.5, r = this.rng;
    for (const q of this.singers) while (q.next < to) {
      const s = q.s, bufs = this.lib.peek(s.key); if (!bufs) { q.next = t + 1; continue; } const at = Math.max(q.next, t); let i = r.int(bufs.length); if (i === q.last) i = (i + 1) % bufs.length;
      const b = bufs[i]!; q.last = i;
      this.voice(b, r.range(0.95, 1.06), db(r.range(s.gain[0], s.gain[1])), s.send, -1, at, r.pick(s.at), 0, s.lp);
      q.next = at + b.duration + r.range(s.gap[0], s.gap[1]);
    }
    while (this.radioNext < to && RADIO.every((k) => this.lib.peek(k))) {
      if (this.radioNext < t) this.radioNext = t + 0.02;
      const src = this.ctx.createBufferSource(), b = this.lib.peek(RADIO[RADIO_FORM[this.radioIdx++ % RADIO_FORM.length]!]!)![0]!; src.buffer = b;
      src.connect(this.radioIn); src.onended = () => src.disconnect(); src.start(this.radioNext);
      this.radioIn.gain.setTargetAtTime(db(r.range(-29.5, -23.5)), this.radioNext + 2, 3);                              // the wind brings it and takes it away
      this.radioNext += radioLength(b);
    }
  }

  private placeMeat(t: number): void {
    const [, y, z] = this.meatAt, x = this.midX, dx = this.span;
    this.meatPan.forEach((p, i) => { const s = i ? 1 : -1; p.positionX.setTargetAtTime(x + s * dx, t, 0.03); p.positionY.setTargetAtTime(y, t, 0.03); p.positionZ.setTargetAtTime(z, t, 0.03); });
  }
  /** Equal-power on purpose: the browsers' HRTF set cuts a 20 dB step at 6 kHz and a notch at 10 kHz into the sizzle. */
  private panner(ref: number, rolloff = 1): PannerNode {
    const p = this.ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = rolloff; return p;
  }
  /** A loop joins as soon as its samples exist; offset 0..1 is where in the loop it starts. */
  private loop(key: Key, offset = 0, rate = 1): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource(); s.loop = true; s.playbackRate.value = rate; this.lib.when(key, ([b]) => { s.buffer = b!; s.start(0, (offset % 1) * b!.duration); }); return s;
  }
}
/** Head height over that person's plate. */
function seatOf(who: string): [number, number, number] { const [sx, sz] = SEATS[who] ?? [0, 0], c = Math.cos(TABLE.rot), s = Math.sin(TABLE.rot); return [TABLE.x + sx * c + sz * s, TABLE.y + 0.45, TABLE.z - sx * s + sz * c]; }

/** Transparent up to 0.5, then bends smoothly toward 0.78. Input is pre-scaled by 1/4, so it stays monotonic up to +12 dBFS. */
function softClip(): Float32Array<ArrayBuffer> {
  const n = 8193, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 8 - 4, a = Math.abs(x); c[i] = Math.sign(x) * (a < 0.5 ? a : 0.5 + 0.28 * Math.tanh((a - 0.5) / 0.28)); }
  return c;
}
