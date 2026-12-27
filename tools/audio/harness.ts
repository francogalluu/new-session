/** Renders fixed scenarios through AudioEngine in an OfflineAudioContext. Driven by render.mjs. */
import { AudioEngine, type OneShot } from '../../src/audio/engine';
import { Library } from '../../src/audio/library';
import type { SimEvent, Snapshot } from '../../src/shared/protocol';
import { Rng } from '../../src/shared/rng';
import type { Frame } from './trace';

const SR = 48000, FPS = 60;
/** Recordings of the real solver (trace.ts), put here by render.mjs. */
let TRACES: Record<string, Frame[]> = {};
interface State { sizzle: number; evap: number; drip: number; flame: number; flares: Snapshot['flares']; events: SimEvent[]; place: Snapshot['pose']['place']; }
const EMPTY = { embers: new Float32Array(0), emberCount: 0, heat: new Float32Array(0), skinA: new Uint8Array(0), skinB: new Uint8Array(0), gridFlux: new Float32Array(0), meat: {} as Snapshot['meat'], fire: {} as Snapshot['fire'] };
const snap = (i: number, o: Partial<State>): Snapshot => ({
  t: 'snap', tick: i, simTime: i / 10, ...EMPTY, flares: o.flares ?? [], events: o.events ?? [], meats: [], pose: { x: 0.05, z: 0, yaw: 0, flipped: false, place: o.place ?? 'parrilla' }, grillH: 0.24,
  bed: { massUnderGrill: o.place === 'tabla' ? 0 : 2, massTotal: 4, meanTempC: 620, logsBurning: 2, flame: o.flame ?? 0 },
  rates: { evap: o.evap ?? 0, drip: o.drip ?? 0, smoke: 0, sizzle: o.sizzle ?? 0 },
});
/** A recorded frame, its events spread over the six ticks it stands for. */
const replay = (l: Frame[], from: number) => (i: number): Snapshot => {
  const f = l[Math.min(l.length - 1, from + Math.floor(i / 6))]!, k = i % 6, ev = f.events.filter((_, j) => j % 6 === k);
  return { t: 'snap', tick: i, simTime: i / 10, ...EMPTY, flares: f.flares, events: ev, rates: f.rates, bed: f.bed, grillH: f.grillH, pose: f.meats[0]!.pose, meats: f.meats.map((m) => ({ id: m.id, pose: m.pose, rates: m.rates, skinA: null, skinB: null, stats: { brown: m.brown, char: m.char, melt: 0 } as unknown as Snapshot['meat'] })) };
};
interface Scene { sec: number; solo?: boolean; trace?: [string, number]; calls?: [number, (e: AudioEngine, t: number) => void][]; at?: (t: number, i: number, r: Rng) => Partial<State>; shots?: [OneShot, number, number?][]; }
const ev = (type: SimEvent['type'], s: number, r: Rng): SimEvent => type === 'pop' || type === 'spark' ? { type, x: -0.78 + r.range(-0.1, 0.1), y: 1, z: 0, s } : { type, x: r.range(-0.1, 0.2), y: 0.82, z: r.range(-0.1, 0.1), s };
const cook = (z: number, evap: number, drip: number) => (_t: number, _i: number, r: Rng): Partial<State> => ({ sizzle: z, evap, drip, flame: 0.4, events: [...(r.next() < drip * 4 / FPS ? [ev('drip', r.range(0.2, 0.9), r)] : []), ...(r.next() < 1.2 / FPS ? [ev('pop', r.range(0.1, 0.9), r)] : [])] });
const SHOT_NAMES: OneShot[] = ['manivela', 'pala', 'tenazas', 'apoyar', 'girar', 'sal', 'cuchillo', 'soplar', 'crujido', 'llamarada', 'gota', 'aplauso', 'click', 'leno', 'fosforo', 'abanico', 'rafaga', 'tapa', 'rodar', 'pelotazo', 'plato', 'pasto', 'robo', 'ladrido', 'papel', 'bolsa'];
const CUES = ['llamarada', 'costra', 'quemado', 'apagar', 'tapa', 'rodar', 'pelotazo', 'robo', 'rafaga', 'ladrido', 'pala', 'girar', 'apoyar', 'aplauso'] as const, WHO = ['abuela', 'viejo', 'ruben', 'tincho', 'caro', 'vieja', 'primo'] as const;
export const SCENES: Record<string, Scene> = {
  ambiente: { sec: 40, at: () => ({ place: 'tabla' }) },
  chirrido_bajo: { sec: 8, solo: true, at: () => ({ sizzle: 0.12, evap: 0.15, drip: 0.05 }) },
  chirrido_medio: { sec: 8, solo: true, at: () => ({ sizzle: 0.5, evap: 0.5, drip: 0.3 }) },
  asado_lleno: { sec: 40, trace: ['asado', 0] }, asado_llamas: { sec: 30, trace: ['asado', 1700] }, asado_tranquilo: { sec: 30, trace: ['asado', 2700] }, encendido: { sec: 60, trace: ['encendido', 0] }, una_pieza: { sec: 20, trace: ['mitad', 0] }, quemando: { sec: 20, trace: ['quemado', 0] },
  tienda: { sec: 20, calls: [[0, (e, t) => { e.setRoom('tienda', t); e.setListener(40, 1.62, 1.6, 0, -0.15, -1, t); }], [0.3, (e, t) => e.play('timbre', 37.3, 2.2, 0, 0.5, t)], [1.5, (e, t) => e.mumble('cacho', '¡Pasá, pasá! ¿Qué andás buscando para el domingo?', t, [40, 1.6, -1.4])], [6, (e, t) => e.play('balanza', 41.3, 1.4, -0.7, 0.8, t)], [8, (e, t) => e.play('papel', 41.6, 1.1, -0.6, 0.7, t)], [10, (e, t) => e.play('sierra', 42.1, 1, -2.2, 0.9, t)], [13, (e, t) => e.play('bolsa', 41.7, 1.1, -0.5, 0.6, t)], [15, (e, t) => e.play('gato', 38, 0.6, 0, 0.6, t)], [17.5, (e, t) => e.play('plata', 41.4, 1.1, -0.7, 0.8, t)]] },
  charla: { sec: 30, trace: ['asado', 600], calls: WHO.map((w, i) => [1 + i * 4, (e: AudioEngine, t: number) => e.mumble(w, i % 2 ? '¿Y eso cuándo sale, che?' : 'Mirá qué lindo está quedando eso.', t)] as [number, (e: AudioEngine, t: number) => void]) },
  sizzle_largo: { sec: 40, solo: true, at: () => ({ sizzle: 1, evap: 0.9, drip: 0.5 }) },
  chirrido_pleno: { sec: 12, solo: true, at: () => ({ sizzle: 1, evap: 0.9, drip: 0.5 }) },
  chirrido_graso: { sec: 8, solo: true, at: () => ({ sizzle: 0.7, evap: 0.1, drip: 1 }) },
  apoyar_cruda: { sec: 9, shots: [['apoyar', 1.0, 1]], at: (t, i, r) => t < 1 ? { place: 'aire', flame: 0.4 } : { events: i === 60 ? [ev('sear', 1, r)] : [], sizzle: 0.75 - 0.25 * Math.min(1, (t - 1) / 5), evap: 0.9, drip: 0.1, flame: 0.4 } },
  fuego: { sec: 12, solo: true, at: (_t, _i, r) => ({ place: 'tabla', flame: 0.8, events: [...(r.next() < 3 / FPS ? [ev('pop', r.next(), r)] : []), ...(r.next() < 4 / FPS ? [ev('spark', r.next(), r)] : [])] }) },
  llamas: { sec: 9, solo: true, at: (t, i, r) => ({ ...cook(0.8, 0.6, 0.8)(t, i, r), flares: t > 2 && t < 6 ? [{ x: 0.1, z: 0, s: 0.9 }] : [], ...(i === 120 ? { events: [ev('flare', 0.9, r)] } : {}) }) },
  mezcla: { sec: 20, at: (t, i, r) => ({ ...cook(0.8, 0.7, 0.6)(t, i, r), flares: t > 10 && t < 13 ? [{ x: 0.1, z: 0, s: 0.6 }] : [] }), shots: [['pala', 3], ['pala', 4], ['tenazas', 6], ['girar', 7, 1], ['manivela', 15], ['manivela', 15.45], ['manivela', 15.9]] },
  peor_caso: { sec: 6, at: (_t, _i, r) => ({ sizzle: 1, evap: 1, drip: 1, flame: 1, flares: Array.from({ length: 6 }, () => ({ x: 0, z: 0, s: 1 })), events: (['drip', 'pop', 'spark', 'collapse', 'flare'] as const).map((e) => ev(e, 1, r)) }), shots: SHOT_NAMES.map((n, i) => [n, 1 + i * 0.05, 1]) },
  voces: { sec: 28, solo: true, at: () => ({ place: 'tabla' }), calls: WHO.map((w, i) => [0.3 + i * 4, (e: AudioEngine, t: number) => e.mumble(w, i % 2 ? '¿Y eso cuándo sale, che?' : 'Mirá qué lindo está quedando eso.', t)] as [number, (e: AudioEngine, t: number) => void]) },
  llovizna: { sec: 10, at: () => ({ place: 'tabla', flame: 0.4 }), calls: [[0.1, (e, t) => e.setRain(1, t)]] },
  ...Object.fromEntries(SHOT_NAMES.map((n) => [`tiro_${n}`, { sec: n === 'aplauso' ? 5.5 : 4.4, solo: true, at: () => ({ place: 'tabla' }), shots: n === 'aplauso' ? [[n, 0.2, 1]] : [[n, 0.2, 1], [n, 1.6, 0.6], [n, 2.8, 0.3]] } satisfies Scene])),
};
const DEMAND = new Library();
/** pista_x: the sound x by itself, as loud as the game plays it, to hold against the bed it has to cut through. */
for (const n of CUES) SCENES[`pista_${n}`] = { sec: 4, solo: true, at: () => ({ place: 'tabla' }), shots: [[n as OneShot, 0.3, n === 'pala' ? 0.6 : 0.9]] };
SCENES.pista_voz = { sec: 5, solo: true, at: () => ({ place: 'tabla' }), calls: [[0.3, (e, t) => e.mumble('caro', 'Mirá qué lindo está quedando eso.', t)]] };
async function render(name: string): Promise<{ data: Float32Array[]; buildMs: number; renderMs: number; voices: number }> {
  const sc = SCENES[name]!, ctx = new OfflineAudioContext(2, Math.floor(sc.sec * SR), SR), c0 = performance.now(), e = new AudioEngine(ctx, DEMAND), buildMs = performance.now() - c0, r = new Rng(4242), tr = sc.trace && TRACES[sc.trace[0]] ? replay(TRACES[sc.trace[0]]!, sc.trace[1]) : null;
  if (sc.solo) e.setAmbience(0, 0);
  const shots = [...(sc.shots ?? [])];
  for (let i = 0; i < sc.sec * FPS; i++) {
    const t = i / FPS;
    if (name !== 'tienda') e.update(tr ? tr(i) : snap(i, sc.at?.(t, i, r) ?? {}), t); else (e as unknown as { pump(t: number): void }).pump(t);
    for (const c of sc.calls ?? []) if (c[0] <= t && c[0] > t - 1 / FPS) c[1](e, t);
    while (shots.length && shots[0]![1] <= t) { const [n, , s] = shots.shift()!, at = CUES.includes(n as 'robo') && !(['aplauso', 'robo', 'pala'].includes(n)) ? [0.05, 1.04, 0] as const : []; e.play(n, at[0], at[1], at[2], s, t); }
  }
  const t0 = performance.now(), b = await ctx.startRendering();
  return { data: [b.getChannelData(0), b.getChannelData(1)], buildMs, renderMs: performance.now() - t0, voices: e.voiceCount };
}
/** base64 of interleaved float32 */
async function run(name: string) {
  const { data: [l, r], ...rest } = await render(name), o = new Float32Array(l!.length * 2);
  for (let i = 0; i < l!.length; i++) { o[2 * i] = l![i]!; o[2 * i + 1] = r![i]!; }
  const u = new Uint8Array(o.buffer); let s = '';
  for (let i = 0; i < u.length; i += 32766) s += btoa(String.fromCharCode(...u.subarray(i, i + 32766)));
  return { b64: s, ...rest };
}
/** Live context: nodes must be released as voices end; pausing must stop the clock. */
async function live(sec: number) {
  const m0 = performance.now(), e = AudioEngine.live()!, ctorMs = performance.now() - m0; await e.resume(); const r = new Rng(9); let i = 0, max = 0; const t0 = performance.now(); let cpu = 0;
  while (performance.now() - t0 < sec * 1000) { await new Promise((q) => setTimeout(q, 16)); const a = performance.now(); if (i % 240 === 100) e.mumble('ruben', 'En mi época esto se devolvía.'); e.update(snap(i++, { sizzle: 1, evap: 0.8, drip: 0.6, flame: 0.7, events: [ev('drip', r.next(), r), ev('pop', r.next(), r), ev('spark', r.next(), r)] }), e.ctx.currentTime); cpu += performance.now() - a; max = Math.max(max, e.voiceCount); }
  await new Promise((q) => setTimeout(q, 2500)); const after = e.voiceCount; e.setMuted(true); await new Promise((q) => setTimeout(q, 500)); const paused = e.ctx.state; e.play('leno'); e.mumble('ruben', 'Hola.'); e.setMuted(false); await new Promise((q) => setTimeout(q, 300)); const back = e.ctx.state;
  const out = { mode: e.lib.mode, ctorMs, updates: i, usPerUpdate: (cpu / i) * 1000, maxVoices: max, after, paused, back }; e.dispose(); return out;
}
/** Steady cooking for the leak test; render.mjs reads the browser's own node counter meanwhile. */
let soak: AudioEngine | null = null, soakN = 0;
function soakStart() { soak = AudioEngine.live()!; const r = new Rng(5); setInterval(() => { soak!.update(snap(soakN++, { sizzle: 0.8, evap: 0.5, drip: 0.6, flame: 0.7, events: [...(r.next() < 0.5 ? [ev('drip', r.next(), r)] : []), ...(r.next() < 0.03 ? [ev('pop', r.next(), r)] : []), ...(r.next() < 0.05 ? [ev('spark', r.next(), r)] : [])] }), soak!.ctx.currentTime); if (soakN % 300 === 0) soak!.mumble('tincho', 'Bien ahí. Pasame el pan.'); }, 16); }
const soakRead = () => ({ t: soak!.ctx.currentTime, voices: soak!.voiceCount, mb: soak!.lib.mb, mode: soak!.lib.mode, ready: soak!.lib.ready });
Object.assign(window, { SCENES: Object.keys(SCENES), run, render, live, soakStart, soakRead, traces: (t: Record<string, Frame[]>) => { TRACES = t; } });
