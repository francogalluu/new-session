/**
 * El Asador: sound. Everything is synthesised at start-up into a few seconds of buffers (see banks.ts, ambience.ts);
 * at run time this class only crossfades loops from Snapshot.rates and fires short buffers for events and tools.
 * Works the same on a live AudioContext and on an OfflineAudioContext (call update() with increasing t, then render).
 */
import { BOARD, BRASERO, FIREBOX, GRILL } from '../config/layout';
import type { SimEvent, Snapshot } from '../shared/protocol';
import { clamp, lerp, Rng, smooth, vnoise3 } from '../shared/rng';
import * as A from './ambience';
import * as B from './banks';
import * as C from './shop';
import { db } from './dsp';

/** 'girar' lasts 0.7 s and the meat lands 0.36 s in. 'manivela' covers 0.5 s of cranking and 'pala' one push: calling them every frame while the tool moves is fine. */
export type OneShot = 'manivela' | 'pala' | 'tenazas' | 'apoyar' | 'girar' | 'sal' | 'cuchillo' | 'soplar' | 'crujido' | 'llamarada' | 'gota' | 'aplauso' | 'click' | 'leno'
  | 'timbre' | 'cortina' | 'papel' | 'bolsa' | 'sierra' | 'balanza' | 'plata' | 'gato' | 'paso';
type Bank = OneShot | 'chispa' | 'chirrido' | 'derrumbe';

interface ShotSpec { gain: number; prio: number; gap: number; send: number; jitter: number; n: number; half?: true; make: (r: Rng, sr: number) => Float32Array; }
/** gain dB at 1 m and full strength; gap = minimum seconds between two of the same (safe to call every frame); n = variants. */
const SHOTS: Record<Bank, ShotSpec> = {
  manivela: { gain: -5, prio: 3, gap: 0.42, send: 0.3, jitter: 0.04, n: 3, make: B.manivela },
  pala: { gain: -1, prio: 3, gap: 0.3, send: 0.3, jitter: 0.06, n: 3, make: B.pala },
  tenazas: { gain: -4, prio: 3, gap: 0.12, send: 0.35, jitter: 0.05, n: 3, make: B.tenazas },
  apoyar: { gain: 0, prio: 4, gap: 0.2, send: 0.25, jitter: 0.05, n: 3, half: true, make: B.apoyar },
  girar: { gain: 1, prio: 4, gap: 0.4, send: 0.25, jitter: 0.05, n: 2, half: true, make: B.girar },
  sal: { gain: -9, prio: 3, gap: 0.3, send: 0.12, jitter: 0.08, n: 3, make: B.sal },
  cuchillo: { gain: -3, prio: 4, gap: 0.5, send: 0.2, jitter: 0.04, n: 2, make: B.cuchillo },
  soplar: { gain: -7, prio: 3, gap: 0.7, send: 0.1, jitter: 0.05, n: 2, half: true, make: B.soplar },
  crujido: { gain: -2, prio: 2, gap: 0.03, send: 0.4, jitter: 0.12, n: 12, make: B.crujido },
  llamarada: { gain: -3, prio: 3, gap: 0.25, send: 0.25, jitter: 0.08, n: 2, half: true, make: B.llamarada },
  gota: { gain: -7, prio: 1, gap: 0.035, send: 0.15, jitter: 0.12, n: 8, make: B.gota },
  aplauso: { gain: -3, prio: 4, gap: 2, send: 0.4, jitter: 0.02, n: 2, make: B.aplauso },
  click: { gain: -17, prio: 5, gap: 0.03, send: 0, jitter: 0.02, n: 1, make: B.click },
  leno: { gain: -1, prio: 4, gap: 0.3, send: 0.35, jitter: 0.06, n: 2, make: B.leno },
  chispa: { gain: -15, prio: 0, gap: 0.02, send: 0.25, jitter: 0.15, n: 6, make: B.chispa },
  chirrido: { gain: -7, prio: 4, gap: 0.3, send: 0.12, jitter: 0.05, n: 2, make: B.chirrido },
  derrumbe: { gain: -7, prio: 2, gap: 0.2, send: 0.35, jitter: 0.1, n: 2, make: B.derrumbe },
  timbre: { gain: -9, prio: 3, gap: 1, send: 0.5, jitter: 0.01, n: 1, make: C.timbre },
  cortina: { gain: -7, prio: 3, gap: 0.8, send: 0.3, jitter: 0.05, n: 1, half: true, make: C.cortina },
  papel: { gain: -9, prio: 3, gap: 0.4, send: 0.2, jitter: 0.06, n: 3, make: C.papel },
  bolsa: { gain: -7, prio: 3, gap: 0.15, send: 0.2, jitter: 0.08, n: 3, half: true, make: C.bolsa },
  sierra: { gain: -6, prio: 4, gap: 0.8, send: 0.35, jitter: 0.03, n: 1, make: C.sierra },
  balanza: { gain: -7, prio: 3, gap: 0.3, send: 0.35, jitter: 0.03, n: 2, make: C.balanza },
  plata: { gain: -7, prio: 4, gap: 0.8, send: 0.35, jitter: 0.02, n: 1, make: C.plata },
  gato: { gain: -10, prio: 3, gap: 1.2, send: 0.1, jitter: 0.05, n: 2, half: true, make: C.gato },
  paso: { gain: -9, prio: 2, gap: 0.5, send: 0.3, jitter: 0.06, n: 2, half: true, make: C.paso },
};
const MAX_VOICES = 26;
/** Backyard level over the kitchen. */
const YARD = 1.4;
/** Rate for sounds with nothing important above 10 kHz; halves their cost and memory. */
const HALF = 24000;

/** Backyard singers: gap in seconds between calls, places as [x, y, z], level in dB, lp = air absorption in Hz. */
interface Singer { make: (r: Rng) => Float32Array; n: number; first: [number, number]; gap: [number, number]; at: [number, number, number][]; gain: [number, number]; lp: number; send: number; }
const SINGERS: Singer[] = [
  { make: A.zorzal, n: 3, first: [1.2, 2.5], gap: [9, 21], at: [[-7, 5, -9], [6, 6, -12]], gain: [-29, -24], lp: 7000, send: 0.5 },
  { make: A.benteveo, n: 2, first: [6, 10], gap: [11, 30], at: [[9, 7, -10], [-12, 8, -4], [3, 9, 14]], gain: [-32, -26], lp: 6000, send: 0.6 },
  { make: A.gorrion, n: 6, first: [0.5, 1.5], gap: [1.6, 6.5], at: [[4, 2.5, -5], [5, 2.2, -4], [-5, 3, -6]], gain: [-38, -31], lp: 9000, send: 0.35 },
  { make: A.hornero, n: 2, first: [12, 17], gap: [26, 55], at: [[2, 6, -16], [-14, 5, 6]], gain: [-31, -26], lp: 6000, send: 0.6 },
  { make: A.torcaza, n: 2, first: [4, 9], gap: [12, 30], at: [[-10, 7, -14], [13, 7, 3]], gain: [-36, -32], lp: 3000, send: 0.5 },
  { make: A.perro, n: 2, first: [15, 24], gap: [28, 75], at: [[-30, 1, -25], [28, 1, 18]], gain: [-38, -33], lp: 1500, send: 0.9 },
];
const RADIO_FORM = [0, 1, 0, 2, 1, 0, 1, 2] as const;

/** The family's voices: pitch, syllables a second, vocal tract scale (formants), level in dB, vibrato. */
const VOICES: Record<string, { f0: number; rate: number; tract: number; gain: number; wobble?: number }> = {
  abuela: { f0: 205, rate: 5.8, tract: 1.08, gain: -19, wobble: 0.035 }, vieja: { f0: 192, rate: 7.2, tract: 1.06, gain: -19 }, caro: { f0: 222, rate: 8.2, tract: 1.12, gain: -19 },
  viejo: { f0: 104, rate: 5.4, tract: 0.90, gain: -17, wobble: 0.015 }, ruben: { f0: 116, rate: 7.4, tract: 0.94, gain: -16 }, tincho: { f0: 134, rate: 8.8, tract: 0.97, gain: -18 }, primo: { f0: 292, rate: 9.2, tract: 1.28, gain: -19 },
};
/** First two formants of the five Spanish vowels, adult male, Hz. */
const FORMANT = { a: [750, 1300], e: [480, 1850], i: [300, 2250], o: [500, 950], u: [330, 800] } as const;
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

export class AudioEngine {
  /** Milliseconds spent synthesising, for the debug overlay. */
  readonly buildMs: number;
  private readonly rng = new Rng(0xa5ad0);
  private readonly dry: GainNode; private readonly wet: GainNode; private readonly out: GainNode;
  private readonly yard: GainNode; private readonly yardWet: GainNode;
  private readonly shots: Partial<Record<Bank, AudioBuffer[]>> = {};
  private readonly lastShot: Partial<Record<Bank, number>> = {};
  private readonly lastPick: Partial<Record<Bank, number>> = {};
  private voices: Voice[] = [];
  private readonly singers: { s: Singer; bufs: AudioBuffer[]; next: number; last: number }[] = [];
  private readonly radio: AudioBuffer[] = []; private readonly radioIn: GainNode; private radioNext = 0.4; private radioIdx = 0;
  private readonly k: Record<'sparse' | 'mid' | 'dense' | 'hiss' | 'burble' | 'shelf' | 'rate' | 'body' | 'fire' | 'flare' | 'ember', Knob>;
  private readonly rateKnobs: Knob[] = [];
  private readonly meatPan: PannerNode[] = []; private readonly flarePan: PannerNode;
  private meatAt: [number, number, number] = [BOARD.x, BOARD.y, BOARD.z]; private meatYaw = 0;
  private flareAt: [number, number] = [0, 0];
  private vol = 1; private muted = false; private timer: ReturnType<typeof setInterval> | undefined; private slice: ReturnType<typeof setTimeout> | undefined;

  /** progressive: build the backyard in small slices after returning, so a click does not freeze the page (used by live()). */
  constructor(readonly ctx: BaseAudioContext, progressive = false) {
    const t0 = performance.now(), sr = ctx.sampleRate, seed = (n: number) => new Rng(7919 * n + 17);

    // Master: rumble filter -> compressor -> soft clip that cannot exceed 0.88 (-1.1 dBFS) -> volume.
    const sum = ctx.createGain(), hp = ctx.createBiquadFilter(), comp = ctx.createDynamicsCompressor(), trim = ctx.createGain(), clip = ctx.createWaveShaper();
    hp.type = 'highpass'; hp.frequency.value = 32; hp.Q.value = 0.7;
    comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.16;
    trim.gain.value = 0.25 * db(-5.3);                                 // undoes the node's built-in make-up gain; /4 because the shaper spans ±4
    clip.curve = softClip();
    this.out = ctx.createGain();
    sum.connect(hp).connect(comp).connect(trim).connect(clip).connect(this.out).connect(ctx.destination);

    this.dry = ctx.createGain(); this.dry.connect(sum);
    this.wet = ctx.createGain();
    const [l, r] = B.patioIR(seed(1), sr), ir = ctx.createBuffer(2, l.length, sr), conv = ctx.createConvolver();
    ir.copyToChannel(l as Float32Array<ArrayBuffer>, 0); ir.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
    conv.normalize = true; conv.buffer = ir;
    const ret = ctx.createGain(); ret.gain.value = 1.6; this.wet.connect(conv).connect(ret).connect(sum);

    this.yard = ctx.createGain(); this.yard.gain.value = YARD; this.yard.connect(this.dry); this.yardWet = ctx.createGain(); this.yardWet.gain.value = YARD; this.yardWet.connect(this.wet);

    // --- meat: two emitters at both ends of the cut, fed by the same loops read at different offsets.
    const cloud = [
      this.buffer(B.sizzleLoop(seed(2), sr, 6.7, { perSec: 120, sites: 3, fLo: 2800, fHi: 11000, sigma: 0.75, cluster: 0.9 })),
      this.buffer(B.sizzleLoop(seed(3), sr, 5.3, { perSec: 900, sites: 9, fLo: 3200, fHi: 12500, sigma: 1.1, cluster: 0.7 })),
      this.buffer(B.sizzleLoop(seed(4), sr, 4.3, { perSec: 3200, sites: 20, fLo: 3400, fHi: 14000, sigma: 1.3, cluster: 0.8 })),
    ];
    const g = () => ctx.createGain(), meat = g(), shelf = ctx.createBiquadFilter(), low = ctx.createBiquadFilter();
    shelf.type = 'highshelf'; shelf.frequency.value = 5200; low.type = 'peaking'; low.frequency.value = 2300; low.Q.value = 0.7;
    const mix = [g(), g(), g()], hiss = g(), burble = g();
    // Travels as one stereo stream (left end / right end of the cut) through shared filters, split again at the panners.
    const split = ctx.createChannelSplitter(2);
    cloud.forEach((b, i) => {
      const m = ctx.createChannelMerger(2);
      for (const side of [0, 1]) { const s = this.loop(b, b.duration * (0.13 + 0.47 * side) + i, side ? 0.97 : 1.0); s.connect(m, 0, side); this.rateKnobs.push(new Knob(s.playbackRate, side ? 0.97 : 1)); }
      m.connect(mix[i]!).connect(shelf);
    });
    this.loop(this.buffer(B.hissLoop(seed(5), 16000, 5.9), 16000), 0).connect(hiss).connect(shelf);
    this.loop(this.buffer(B.burbleLoop(seed(6), 16000, 5.3), 16000), 0).connect(burble).connect(meat);
    shelf.connect(low).connect(meat); meat.connect(split);
    for (const side of [0, 1]) {
      const p = this.panner(0.8); split.connect(p, side); p.connect(this.dry); this.meatPan.push(p);
    }
    const mw = g(); mw.gain.value = 0.1; meat.connect(mw).connect(this.wet);
    this.placeMeat(0);

    // --- fire, flares, embers
    const fire = g(), flare = g(), ember = g();
    const fp = this.panner(1); fp.positionX.value = (BRASERO.x0 + BRASERO.x1) / 2; fp.positionY.value = BRASERO.barsY + 0.12; fp.positionZ.value = (BRASERO.z0 + BRASERO.z1) / 2;
    this.loop(this.buffer(B.fireLoop(seed(7), HALF, 7.9), HALF), 0).connect(fire).connect(fp).connect(this.dry);
    this.flarePan = this.panner(1); this.flarePan.positionY.value = FIREBOX.floorY + 0.15;
    this.loop(this.buffer(B.flareLoop(seed(8), HALF, 5.3), HALF), 0).connect(flare).connect(this.flarePan).connect(this.dry);
    const ep = this.panner(1); ep.positionY.value = FIREBOX.floorY; ep.positionX.value = (GRILL.x0 + GRILL.x1) / 2;
    this.loop(this.buffer(B.emberLoop(seed(9), HALF, 8.7), HALF), 0).connect(ember).connect(ep).connect(this.dry);
    const fw = g(); fw.gain.value = 0.14; fire.connect(fw); flare.connect(fw); fw.connect(this.wet);

    this.k = {
      sparse: new Knob(mix[0]!.gain, 0), mid: new Knob(mix[1]!.gain, 0), dense: new Knob(mix[2]!.gain, 0), hiss: new Knob(hiss.gain, 0), burble: new Knob(burble.gain, 0),
      shelf: new Knob(shelf.gain, 0), body: new Knob(low.gain, 0), rate: this.rateKnobs[0]!, fire: new Knob(fire.gain, 0), flare: new Knob(flare.gain, 0), ember: new Knob(ember.gain, 0),
    };

    // --- backyard
    const bed = (o: Float32Array, rate: number, gain: number, x: number, y: number, z: number) => {
      const a = ctx.createBiquadFilter(), v = g(), p = this.panner(1, 0); a.frequency.value = rate * 0.42; v.gain.value = db(gain);   // the filter hides resampling images p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;
      this.loop(this.buffer(o, rate), 0).connect(a).connect(v).connect(p).connect(this.yard);
    };
    // Whatever is not needed at the first instant. One-shot banks are also built on demand if somebody plays them earlier.
    const jobs: (() => void)[] = [
      () => { const o = A.hojas(seed(20), 9.7); bed(o, A.LEAF_SR, -27, -5, 6, -6); bed(rotate(o, 0.43), A.LEAF_SR, -28.5, 7, 5, -3); },
      () => { const o = A.chicharras(seed(21), 7.7); bed(o, A.LEAF_SR, -42, 8, 6, -9); bed(rotate(o, 0.37), A.LEAF_SR, -45, -9, 7, 2); },
      () => bed(A.transito(seed(22), 11.3), 8000, -29, 0, 1, 20),
      ...SINGERS.map((s, i) => () => {
        const rr = seed(30 + i), wait = new Rng(60 + i).range(s.first[0], s.first[1]);
        this.singers.push({ s, bufs: Array.from({ length: s.n }, () => this.buffer(s.make(rr), A.AMB_SR)), next: ctx.currentTime + wait, last: -1 });
      }),
      ...([0, 1, 2] as const).map((f) => () => { this.radio.push(this.buffer(A.radio(seed(40 + f), f), A.RADIO_SR)); }),
    ];
    this.radioIn = g(); this.radioIn.gain.value = db(-26);
    const rp = this.panner(1, 0); rp.positionX.value = 7; rp.positionY.value = 1.2; rp.positionZ.value = -7;
    const rs = g(), rl = ctx.createBiquadFilter(); rs.gain.value = 0.7; rl.frequency.value = 3600; rl.Q.value = 0;   // removes images of the 12 kHz buffer
    this.radioIn.connect(rl); rl.connect(rp).connect(this.yard); rl.connect(rs).connect(this.yardWet);

    this.setListener(-0.1, 1.62, 1.15, 0, -0.42, -0.9);
    if (progressive) {
      jobs.unshift(...(Object.keys(SHOTS) as Bank[]).map((n) => () => { this.bank(n); }));
      const step = () => { jobs.shift()?.(); if (jobs.length) this.slice = setTimeout(step, 25); }; this.slice = setTimeout(step, 60);
    }
    else { for (const j of jobs) j(); this.pump(ctx.currentTime); }
    this.buildMs = performance.now() - t0;
  }

  /** Call from a user gesture (browsers refuse to start audio otherwise). */
  static live(): AudioEngine {
    const e = new AudioEngine(new AudioContext({ latencyHint: 'interactive' }), true);
    e.timer = setInterval(() => e.pump(e.ctx.currentTime), 700);       // the backyard goes on while the simulation is paused
    void e.resume();
    return e;
  }
  async resume(): Promise<void> { if (this.ctx instanceof AudioContext && this.ctx.state !== 'running') await this.ctx.resume(); }
  dispose(): void { clearInterval(this.timer); clearTimeout(this.slice); if (this.ctx instanceof AudioContext) void this.ctx.close(); }
  setVolume(v: number): void { this.vol = clamp(v) ** 2; this.applyVolume(); }
  setMuted(b: boolean): void { this.muted = b; this.applyVolume(); }
  private applyVolume(): void { this.out.gain.setTargetAtTime(this.muted ? 0 : this.vol, this.ctx.currentTime, 0.03); }

  /** Camera position and forward vector. Pass t only when scheduling an offline render ahead of time. */
  setListener(x: number, y: number, z: number, fx: number, fy: number, fz: number, t?: number): void {
    const l = this.ctx.listener, s = Math.hypot(fx, fy, fz) || 1, h = Math.hypot(fx, fz);
    fx /= s; fy /= s; fz /= s;
    // Up must stay perpendicular-ish to forward or panning degenerates when looking straight down.
    const hx = h > 1e-4 ? fx / (h / s) : 0, hz = h > 1e-4 ? fz / (h / s) : -1, c = Math.sqrt(Math.max(0, 1 - fy * fy));
    const ux = -hx * fy, uy = c, uz = -hz * fy;
    if (l.positionX) {
      const set = (p: AudioParam, v: number) => { if (t === undefined) p.value = v; else p.setValueAtTime(v, t); };
      set(l.positionX, x); set(l.positionY, y); set(l.positionZ, z); set(l.forwardX, fx); set(l.forwardY, fy); set(l.forwardZ, fz); set(l.upX, ux); set(l.upY, uy); set(l.upZ, uz);
    } else { l.setPosition(x, y, z); l.setOrientation(fx, fy, fz, ux, uy, uz); }   // Firefox
  }

  /** Follow the simulation. t = context time at which this snapshot becomes audible. */
  update(s: Snapshot, t: number): void {
    t = Math.max(t, this.ctx.currentTime);
    const grill = s.meats.filter((m) => m.pose.place === 'parrilla'), p = grill.length ? grill.reduce((a, m) => (m.rates.sizzle > a.rates.sizzle ? m : a)).pose : s.pose, y = p.place === 'tabla' ? BOARD.y + 0.02 : FIREBOX.floorY + s.grillH + (p.place === 'aire' ? 0.16 : 0.01);
    if (Math.abs(p.x - this.meatAt[0]) + Math.abs(y - this.meatAt[1]) + Math.abs(p.z - this.meatAt[2]) + Math.abs(p.yaw - this.meatYaw) > 0.008) { this.meatAt = [p.x, y, p.z]; this.meatYaw = p.yaw; this.placeMeat(t); }

    // Sizzle. Low: separate spits. Middle: a patter. High: a dense cloud with the spits still poking through.
    const { sizzle, evap, drip } = s.rates, z = clamp(sizzle), k = this.k;
    const live = 1 + 0.16 * (vnoise3(t * 1.7, 0, 0, 5) * 2 - 1) + 0.12 * (vnoise3(t * 6.1, 3, 0, 9) * 2 - 1);
    const L = db(lerp(-22, 0, Math.pow(z, 0.55))) * smooth(0, 0.03, z) * live;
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
    k.ember.to(db(-27) * smooth(250, 650, s.bed.meanTempC) * clamp(0.3 + s.bed.massUnderGrill), t, 0.3);
    let sum = 0, fx = 0, fz = 0;
    for (const q of s.flares) { sum += q.s; fx += q.x * q.s; fz += q.z * q.s; }
    if (sum > 0.01) { fx /= sum; fz /= sum; if (Math.hypot(fx - this.flareAt[0], fz - this.flareAt[1]) > 0.03) { this.flareAt = [fx, fz]; this.flarePan.positionX.setTargetAtTime(fx, t, 0.08); this.flarePan.positionZ.setTargetAtTime(fz, t, 0.08); } }
    k.flare.to(db(-3) * (1 - Math.exp(-1.3 * sum)), t, sum > 0.01 ? 0.09 : 0.2);

    for (const e of s.events) this.event(e, t);
    this.pump(t);
  }

  private event(e: SimEvent, t: number): void {
    t += this.rng.next() * 0.014;                                      // events of one tick should not land on one sample
    switch (e.type) {
      case 'drip': this.fire('gota', e.x, e.y, e.z, e.s, t); break;
      case 'pop': this.fire('crujido', e.x, e.y, e.z, e.s, t); break;
      case 'spark': this.fire('chispa', e.x, e.y, e.z, e.s, t); break;
      case 'flare': this.fire('llamarada', e.x, e.y, e.z, e.s, t); break;
      case 'collapse': this.fire('derrumbe', e.x, e.y, e.z, e.s, t); break;
      case 'sear': /* landed on hot bars; the slap itself is play('apoyar' | 'girar') */ this.fire('chirrido', e.x, e.y, e.z, e.s, t); break;
      case 'flareOut': break;                                          // the roar simply dies with flares[]
    }
  }

  /** Fire a sound. Without coordinates it plays where that action happens. Repeated calls closer than the sound's own pace are ignored. */
  play(name: OneShot, x?: number, y?: number, z?: number, strength = 0.8, t = this.ctx.currentTime): void {
    const brasero = name === 'leno' || name === 'crujido';
    const d: [number, number, number] = name === 'aplauso' ? [0.8, 1.2, 3.2] : name === 'cuchillo' ? [BOARD.x, BOARD.y, BOARD.z]
      : name === 'manivela' ? [GRILL.x1 + 0.08, FIREBOX.floorY + 0.65, 0.2] : brasero ? [(BRASERO.x0 + BRASERO.x1) / 2, BRASERO.barsY, 0] : name === 'pala' || name === 'soplar' ? [0, FIREBOX.floorY, 0.1] : this.meatAt;
    const X = x ?? d[0], Y = y ?? d[1], Z = z ?? d[2];
    if (!this.fire(name, X, Y, Z, strength, t)) return;
    if (name === 'aplauso') { this.lastShot.aplauso = -9; this.fire('aplauso', X - 1.7, Y, Z + 0.4, strength * 0.8, t + 0.12); }
  }

  /**
   * A line of dialogue as a murmur: one voiced syllable per vowel of the text, through that vowel's two formants, in the speaker's own voice.
   * Nobody hears words, everybody hears who is talking and whether it is a question.
   */
  mumble(who: string, text: string, t = this.ctx.currentTime + 0.02): void {
    const v = VOICES[who]; if (!v) return; const ctx = this.ctx, r = new Rng(text.length * 131 + text.charCodeAt(0));
    const vow = (text.toLowerCase().normalize('NFD').replace(/[^aeiou?!.,]/g, '').match(/[aeiou][?!.,]?/g) ?? []).slice(0, 16), ask = /\?\s*$/.test(text), shout = /!/.test(text);
    if (this.lastMumble) { this.lastMumble.gain.cancelScheduledValues(t); this.lastMumble.gain.setTargetAtTime(0, t, 0.04); } const out = ctx.createGain(); out.gain.value = db(v.gain + (shout ? 3 : 0)); this.lastMumble = out; const lp = ctx.createBiquadFilter(); lp.frequency.value = 4200; lp.Q.value = 0.5; out.connect(lp).connect(this.dry); const w = ctx.createGain(); w.gain.value = 0.12; lp.connect(w).connect(this.wet);
    let at = t; vow.forEach((x, i) => {
      const k = i / Math.max(1, vow.length - 1), d = (0.75 + 0.5 * r.next()) / v.rate, f = v.f0 * (1 + 0.10 * (r.next() - 0.5)) * (ask && k > 0.75 ? 1 + 0.35 * (k - 0.75) * 4 : 1 - 0.12 * k) * (shout ? 1.12 : 1), [f1, f2] = FORMANT[x[0] as keyof typeof FORMANT];
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, at); o.frequency.linearRampToValueAtTime(f * (0.97 + 0.06 * r.next()), at + d); if (v.wobble) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 5.5; lg.gain.value = f * v.wobble; l.connect(lg).connect(o.frequency); l.start(at); l.stop(at + d + 0.05); }
      const e = ctx.createGain(); e.gain.setValueAtTime(0, at); e.gain.linearRampToValueAtTime(1, at + 0.025); e.gain.setTargetAtTime(0, at + d * 0.6, d * 0.18); o.connect(e);
      for (const [fr, q, g] of [[f1 * v.tract, 6, 1], [f2 * v.tract, 9, 0.55]] as const) { const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = fr; b.Q.value = q; const bg = ctx.createGain(); bg.gain.value = g; e.connect(b).connect(bg).connect(out); }
      o.start(at); o.stop(at + d + 0.2); at += d + (/[.,]/.test(x) ? 0.16 : /[?!]/.test(x) ? 0.1 : 0.012);
    });
  }
  private rainG: GainNode | null = null; private lastMumble: GainNode | null = null;
  /** Drizzle level 0..1; the sound is made the first time it is asked for. */
  setRain(k: number, t = this.ctx.currentTime): void {
    if (!this.rainG) { if (k <= 0) return; const ctx = this.ctx, g = ctx.createGain(); g.gain.value = 0; const lp = ctx.createBiquadFilter(); lp.frequency.value = A.LEAF_SR * 0.42; this.loop(this.buffer(A.llovizna(new Rng(31), 8.3), A.LEAF_SR), 0).connect(lp).connect(g).connect(this.yard); this.rainG = g; }
    this.rainG.gain.setTargetAtTime(clamp(k) * 0.35, t, 1.5);
  }
  /** Backyard ambience level, 0..1 (the harness solos the food with 0). */
  setAmbience(v: number, t = this.ctx.currentTime): void { for (const g of [this.yard, this.yardWet]) g.gain.setTargetAtTime(YARD * clamp(v) ** 2, t, 0.05); }

  /** Voices alive now; for the debug overlay and the leak test. */
  get voiceCount(): number { const n = this.ctx.currentTime; return this.voices.filter((v) => v.end > n).length; }

  private bank(name: Bank): AudioBuffer[] {
    const s = SHOTS[name], r = new Rng(9001 + 131 * Object.keys(SHOTS).indexOf(name)), sr = s.half ? HALF : this.ctx.sampleRate;
    return (this.shots[name] ??= Array.from({ length: s.n }, () => this.buffer(s.make(r, sr), sr)));
  }
  private fire(name: Bank, x: number, y: number, z: number, strength: number, t: number): boolean {
    const s = SHOTS[name], ctx = this.ctx;
    t = Math.max(t, ctx.currentTime); strength = clamp(strength);
    const last = this.lastShot[name];
    if (strength <= 0.01 || (last !== undefined && Math.abs(t - last) < s.gap)) return false;
    this.voices = this.voices.filter((v) => v.end > t);
    if (this.voices.length >= MAX_VOICES) {
      const low = this.voices.reduce((a, b) => (b.prio < a.prio || (b.prio === a.prio && b.end < a.end) ? b : a));
      if (low.prio > s.prio) return false;
      low.gain.gain.setTargetAtTime(0, t, 0.006); low.src.stop(t + 0.04); this.voices = this.voices.filter((v) => v !== low);
    }
    this.lastShot[name] = t;
    const bank = this.bank(name);
    let i = this.rng.int(bank.length); if (bank.length > 1 && i === this.lastPick[name]) i = (i + 1) % bank.length;   // never the same take twice in a row
    this.lastPick[name] = i;
    // Weak events are quieter and also smaller, so slightly higher.
    const rate = (1 + (this.rng.next() * 2 - 1) * s.jitter) * lerp(1.12, 0.96, strength), level = db(s.gain) * lerp(0.12, 1, strength ** 1.3);
    this.voice(bank[i]!, rate, level, s.send, s.prio, t, name === 'click' ? undefined : [x, y, z], 1, s.half ? 9000 : 0);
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
      const at = Math.max(q.next, t), s = q.s; let i = r.int(q.bufs.length); if (i === q.last) i = (i + 1) % q.bufs.length;
      const b = q.bufs[i]!; q.last = i;
      this.voice(b, r.range(0.95, 1.06), db(r.range(s.gain[0], s.gain[1])), s.send, -1, at, r.pick(s.at), 0, s.lp);
      q.next = at + b.duration + r.range(s.gap[0], s.gap[1]);
    }
    while (this.radio.length === 3 && this.radioNext < to) {
      if (this.radioNext < t) this.radioNext = t + 0.02;
      const src = this.ctx.createBufferSource(); const b = this.radio[RADIO_FORM[this.radioIdx++ % RADIO_FORM.length]!]!; src.buffer = b;
      src.connect(this.radioIn); src.onended = () => src.disconnect(); src.start(this.radioNext);
      this.radioIn.gain.setTargetAtTime(db(r.range(-29.5, -23.5)), this.radioNext + 2, 3);                              // the wind brings it and takes it away
      this.radioNext += A.radioLength(b);
    }
  }

  private placeMeat(t: number): void {
    const [x, y, z] = this.meatAt, dx = Math.cos(this.meatYaw) * 0.11, dz = -Math.sin(this.meatYaw) * 0.11;
    this.meatPan.forEach((p, i) => { const s = i ? 1 : -1; p.positionX.setTargetAtTime(x + s * dx, t, 0.03); p.positionY.setTargetAtTime(y, t, 0.03); p.positionZ.setTargetAtTime(z + s * dz, t, 0.03); });
  }
  /** Equal-power on purpose: the browsers' HRTF set cuts a 20 dB step at 6 kHz and a notch at 10 kHz into the sizzle. */
  private panner(ref: number, rolloff = 1): PannerNode {
    const p = this.ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = rolloff; return p;
  }
  private buffer(d: Float32Array, rate = this.ctx.sampleRate): AudioBuffer { const b = this.ctx.createBuffer(1, d.length, rate); b.copyToChannel(d as Float32Array<ArrayBuffer>, 0); return b; }
  private loop(b: AudioBuffer, offset: number, rate = 1): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; s.start(0, offset % b.duration); return s;
  }
}

function rotate(o: Float32Array, f: number): Float32Array { const k = Math.floor(o.length * f), r = new Float32Array(o.length); r.set(o.subarray(k)); r.set(o.subarray(0, k), o.length - k); return r; }
/** Transparent up to 0.5, then bends smoothly toward 0.88. Input is pre-scaled by 1/4, so it stays monotonic up to +12 dBFS. */
function softClip(): Float32Array<ArrayBuffer> {
  const n = 8193, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 8 - 4, a = Math.abs(x); c[i] = Math.sign(x) * (a < 0.5 ? a : 0.5 + 0.38 * Math.tanh((a - 0.5) / 0.38)); }
  return c;
}
