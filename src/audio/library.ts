/**
 * Every sound of the game by name, and who synthesises it. The recipes are pure and seeded, so a worker does the work while the title is up and the click on "Jugar"
 * finds the buffers ready; where workers cannot start, the page builds them itself in small slices.
 */
import { Rng } from '../shared/rng';
import * as A from './ambience';
import * as B from './banks';
import * as Q from './cues';
import * as C from './shop';

/** Rate the recipes are written for. Contexts at another rate resample. */
export const BASE_SR = 48000;
/** Rate for sounds with nothing important above 10 kHz; halves their cost and memory. */
const HALF = 24000;
interface Recipe { sr: number; n: number; seed: number; make: (r: Rng, sr: number) => Float32Array | Float32Array[]; }
const loop = (sr: number, seed: number, make: Recipe['make']): Recipe => ({ sr, n: 1, seed: 7919 * seed + 17, make });
const shot = (n: number, seed: number, make: Recipe['make'], sr = BASE_SR): Recipe => ({ sr, n, seed: 9001 + 131 * seed, make });
const bird = (n: number, seed: number, make: (r: Rng) => Float32Array): Recipe => ({ sr: A.AMB_SR, n, seed: 7919 * seed + 17, make });

/** In the order they are needed: what plays on its own first, then hands and tools, then the shop and the yard. */
const LIST = {
  patio: loop(BASE_SR, 1, B.patioIR),
  sparse: loop(BASE_SR, 2, (r, sr) => B.sizzleLoop(r, sr, 6.7, { perSec: 120, sites: 3, fLo: 2800, fHi: 11000, sigma: 0.75, cluster: 0.9 })),
  mid: loop(BASE_SR, 3, (r, sr) => B.sizzleLoop(r, sr, 5.3, { perSec: 900, sites: 9, fLo: 3200, fHi: 12500, sigma: 1.1, cluster: 0.7 })),
  dense: loop(BASE_SR, 4, (r, sr) => B.sizzleLoop(r, sr, 4.3, { perSec: 3200, sites: 20, fLo: 3400, fHi: 14000, sigma: 1.3, cluster: 0.8 })),
  hiss: loop(16000, 5, (r, sr) => B.hissLoop(r, sr, 5.9)), burble: loop(16000, 6, (r, sr) => B.burbleLoop(r, sr, 5.3)),
  fuego: loop(HALF, 7, (r, sr) => B.fireLoop(r, sr, 7.9)), llama: loop(HALF, 8, (r, sr) => B.flareLoop(r, sr, 5.3)), brasa: loop(HALF, 9, (r, sr) => B.emberLoop(r, sr, 8.7)),
  goteo: loop(BASE_SR, 10, (r, sr) => Q.goteoLoop(r, sr, 6.1)), quema: loop(HALF, 11, (r, sr) => Q.quemaLoop(r, sr, 5.9)),
  click: shot(1, 12, B.click), crujido: shot(12, 8, B.crujido), chispa: shot(6, 14, B.chispa), gota: shot(10, 10, B.gota),
  tenazas: shot(3, 2, B.tenazas), apoyar: shot(3, 3, B.apoyar, HALF), girar: shot(2, 4, B.girar, HALF), sal: shot(3, 5, B.sal), leno: shot(2, 13, B.leno), papel: shot(3, 19, C.papel), fosforo: shot(1, 40, Q.fosforo), abanico: shot(4, 41, Q.abanico, HALF),
  pala: shot(3, 1, B.pala), manivela: shot(3, 0, B.manivela), chirrido: shot(2, 15, B.chirrido), llamarada: shot(2, 9, B.llamarada, HALF), derrumbe: shot(2, 16, B.derrumbe), costra: shot(2, 42, Q.costra), quemado: shot(2, 43, Q.quemado), apagar: shot(1, 44, Q.apagar),
  timbre: shot(1, 17, C.timbre), cortina: shot(1, 18, C.cortina, HALF), local: loop(16000, 12, (r, sr) => Q.localLoop(r, sr, 6)),
  bolsa: shot(3, 20, C.bolsa, HALF), sierra: shot(1, 21, C.sierra), balanza: shot(2, 22, C.balanza), plata: shot(1, 23, C.plata), gato: shot(2, 24, C.gato, HALF), paso: shot(3, 25, C.paso, HALF),
  cuchillo: shot(2, 6, B.cuchillo), soplar: shot(2, 7, B.soplar, HALF), rafaga: shot(1, 45, Q.rafaga, HALF), tapa: shot(1, 46, Q.tapa), rodar: shot(1, 47, Q.rodar, HALF), pelotazo: shot(2, 48, Q.pelotazo, HALF), plato: shot(3, 49, Q.plato), pasto: shot(4, 50, Q.pasto, HALF), robo: shot(1, 51, Q.robo, HALF), ladrido: shot(2, 52, Q.ladrido, HALF), aplauso: shot(2, 11, B.aplauso),
  hojas: loop(A.LEAF_SR, 20, (r) => A.hojas(r, 9.7)), chicharras: loop(A.LEAF_SR, 21, (r) => A.chicharras(r, 7.7)), transito: loop(8000, 22, (r) => A.transito(r, 11.3)), llovizna: loop(A.LEAF_SR, 31, (r) => A.llovizna(r, 8.3)),
  zorzal: bird(3, 30, A.zorzal), benteveo: bird(2, 31, A.benteveo), gorrion: bird(6, 32, A.gorrion), hornero: bird(2, 33, A.hornero), torcaza: bird(2, 34, A.torcaza), perro: bird(2, 35, A.perro),
  radio0: loop(A.RADIO_SR, 40, (r) => A.radio(r, 0)), radio1: loop(A.RADIO_SR, 41, (r) => A.radio(r, 1)), radio2: loop(A.RADIO_SR, 42, (r) => A.radio(r, 2)),
};
export type Key = keyof typeof LIST;
export const KEYS = Object.keys(LIST) as Key[];
export interface Raw { key: Key; sr: number; takes: Float32Array[]; ms: number; }
/** Runs a recipe. Same name, same samples, on any thread. */
export function build(key: Key, sr?: number): Raw {
  const t0 = performance.now(), q: Recipe = LIST[key], r = new Rng(q.seed), rate = sr ?? q.sr, takes: Float32Array[] = [];
  for (let i = 0; i < q.n; i++) { const o = q.make(r, rate); if (Array.isArray(o)) takes.push(...o); else takes.push(o); }
  return { key, sr: rate, takes, ms: performance.now() - t0 };
}

type Wait = (b: AudioBuffer[]) => void;
export class Library {
  private readonly got = new Map<Key, AudioBuffer[]>(); private readonly wait = new Map<Key, Wait[]>(); private todo: Key[] = [...KEYS]; private worker: Worker | null = null; private slice: ReturnType<typeof setTimeout> | undefined;
  /** Milliseconds of synthesis, and how many of them were spent on the page's own thread. */
  ms = 0; pageMs = 0; mode: 'worker' | 'page' | 'demand' = 'demand';
  private static one: Library | null = null;
  /** The page's own library; the first call starts the work. */
  static shared(): Library { if (!this.one) { this.one = new Library(); this.one.start(); } return this.one; }

  /** Builds everything in the background. Without this call each sound is made, on this thread, the first time it is asked for. */
  start(): void {
    this.mode = 'worker'; let w: Worker; const back = () => { if (this.mode !== 'worker' || !this.todo.length) return; this.worker?.terminate(); this.worker = null; this.mode = 'page'; this.step(); };
    try { w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); } catch { back(); return; }
    this.worker = w; let heard = false; const boot = setTimeout(() => setTimeout(() => { if (!heard) back(); }, 1000), 8000);   // a blocked worker says nothing at all; the second wait is for a page that was itself too busy to listen
    w.onmessage = (e: MessageEvent<Raw>) => { heard = true; clearTimeout(boot); this.take(e.data); if (!this.todo.length) { w.terminate(); this.worker = null; } }; w.onerror = (e) => { e.preventDefault?.(); clearTimeout(boot); back(); }; w.onmessageerror = back;
  }
  private step(): void { const k = this.todo[0]; if (!k) return; this.get(k); this.slice = setTimeout(() => this.step(), 25); }
  private take(r: Raw): AudioBuffer[] {
    const had = this.got.get(r.key); if (had) return had; this.todo = this.todo.filter((k) => k !== r.key); this.ms += r.ms;
    const b = r.key === 'patio' ? [toBuffer(r.takes, r.sr)] : r.takes.map((t) => toBuffer([t], r.sr)); this.got.set(r.key, b); for (const f of this.wait.get(r.key) ?? []) f(b); this.wait.delete(r.key); return b;
  }
  has(k: Key): boolean { return this.got.has(k); }
  /** Now, building it here if need be. */
  get(k: Key): AudioBuffer[] { const b = this.got.get(k); if (b) return b; const r = build(k); this.pageMs += r.ms; return this.take(r); }
  /** Now if it is ready or nobody is building it, null while the worker is still at it. */
  peek(k: Key): AudioBuffer[] | null { return this.got.get(k) ?? (this.mode === 'demand' ? this.get(k) : null); }
  /** As soon as it exists. */
  when(k: Key, f: Wait): void { const b = this.peek(k); if (b) f(b); else this.wait.set(k, [...(this.wait.get(k) ?? []), f]); }
  get ready(): boolean { return !this.todo.length; }
  /** Megabytes of samples held. */
  get mb(): number { let n = 0; for (const l of this.got.values()) for (const b of l) n += b.length * b.numberOfChannels * 4; return n / 1048576; }
  stop(): void { clearTimeout(this.slice); this.worker?.terminate(); this.worker = null; }
}
/** Buffers belong to no context, so a second one (or an offline render) shares them. */
export function toBuffer(ch: Float32Array[], sr: number): AudioBuffer { const b = new AudioBuffer({ length: ch[0]!.length, numberOfChannels: ch.length, sampleRate: sr }); ch.forEach((d, i) => b.copyToChannel(d as Float32Array<ArrayBuffer>, i)); return b; }
