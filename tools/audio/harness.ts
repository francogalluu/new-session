/** Renders fixed scenarios through AudioEngine in an OfflineAudioContext. Driven by render.mjs. */
import { AudioEngine, type OneShot } from '../../src/audio/engine';
import type { SimEvent, Snapshot } from '../../src/shared/protocol';
import { Rng } from '../../src/shared/rng';

const SR = 48000, FPS = 60;
interface State { sizzle: number; evap: number; drip: number; flame: number; flares: Snapshot['flares']; events: SimEvent[]; place: Snapshot['pose']['place']; }
const snap = (i: number, o: Partial<State>): Snapshot => ({
  t: 'snap', tick: i, simTime: i / 6, embers: new Float32Array(0), emberCount: 0, heat: new Float32Array(0), skinA: new Uint8Array(0), skinB: new Uint8Array(0),
  flares: o.flares ?? [], events: o.events ?? [], meats: [], meat: {} as Snapshot['meat'], pose: { x: 0.05, z: 0, yaw: 0, flipped: false, place: o.place ?? 'parrilla' }, grillH: 0.24,
  bed: { massUnderGrill: o.place === 'tabla' ? 0 : 2, massTotal: 4, meanTempC: 620, logsBurning: 2, flame: o.flame ?? 0 },
  rates: { evap: o.evap ?? 0, drip: o.drip ?? 0, smoke: 0, sizzle: o.sizzle ?? 0 }, gridFlux: new Float32Array(32 * 14).fill(9000),
});
interface Scene { sec: number; solo?: boolean; calls?: [number, (e: AudioEngine, t: number) => void][]; at?: (t: number, i: number, r: Rng) => Partial<State>; shots?: [OneShot, number, number?][]; }
const ev = (type: SimEvent['type'], s: number, r: Rng): SimEvent => type === 'pop' || type === 'spark' ? { type, x: -0.78 + r.range(-0.1, 0.1), y: 1, z: 0, s } : { type, x: r.range(-0.1, 0.2), y: 0.82, z: r.range(-0.1, 0.1), s };
const cook = (z: number, evap: number, drip: number) => (_t: number, _i: number, r: Rng): Partial<State> => ({ sizzle: z, evap, drip, flame: 0.4, events: [...(r.next() < drip * 4 / FPS ? [ev('drip', r.range(0.2, 0.9), r)] : []), ...(r.next() < 1.2 / FPS ? [ev('pop', r.range(0.1, 0.9), r)] : [])] });
const SHOT_NAMES: OneShot[] = ['manivela', 'pala', 'tenazas', 'apoyar', 'girar', 'sal', 'cuchillo', 'soplar', 'crujido', 'llamarada', 'gota', 'aplauso', 'click', 'leno'];
export const SCENES: Record<string, Scene> = {
  ambiente: { sec: 40, at: () => ({ place: 'tabla' }) },
  chirrido_bajo: { sec: 8, solo: true, at: () => ({ sizzle: 0.12, evap: 0.15, drip: 0.05 }) },
  chirrido_medio: { sec: 8, solo: true, at: () => ({ sizzle: 0.5, evap: 0.5, drip: 0.3 }) },
  chirrido_pleno: { sec: 12, solo: true, at: () => ({ sizzle: 1, evap: 0.9, drip: 0.5 }) },
  chirrido_graso: { sec: 8, solo: true, at: () => ({ sizzle: 0.7, evap: 0.1, drip: 1 }) },
  apoyar_cruda: { sec: 9, shots: [['apoyar', 1.0, 1]], at: (t, i, r) => t < 1 ? { place: 'aire', flame: 0.4 } : { events: i === 60 ? [ev('sear', 1, r)] : [], sizzle: 0.75 - 0.25 * Math.min(1, (t - 1) / 5), evap: 0.9, drip: 0.1, flame: 0.4 } },
  fuego: { sec: 12, solo: true, at: (_t, _i, r) => ({ place: 'tabla', flame: 0.8, events: [...(r.next() < 3 / FPS ? [ev('pop', r.next(), r)] : []), ...(r.next() < 4 / FPS ? [ev('spark', r.next(), r)] : [])] }) },
  llamas: { sec: 9, solo: true, at: (t, i, r) => ({ ...cook(0.8, 0.6, 0.8)(t, i, r), flares: t > 2 && t < 6 ? [{ x: 0.1, z: 0, s: 0.9 }] : [], ...(i === 120 ? { events: [ev('flare', 0.9, r)] } : {}) }) },
  mezcla: { sec: 20, at: (t, i, r) => ({ ...cook(0.8, 0.7, 0.6)(t, i, r), flares: t > 10 && t < 13 ? [{ x: 0.1, z: 0, s: 0.6 }] : [] }), shots: [['pala', 3], ['pala', 4], ['tenazas', 6], ['girar', 7, 1], ['manivela', 15], ['manivela', 15.45], ['manivela', 15.9]] },
  peor_caso: { sec: 6, at: (_t, _i, r) => ({ sizzle: 1, evap: 1, drip: 1, flame: 1, flares: Array.from({ length: 6 }, () => ({ x: 0, z: 0, s: 1 })), events: (['drip', 'pop', 'spark', 'collapse', 'flare'] as const).map((e) => ev(e, 1, r)) }), shots: SHOT_NAMES.map((n, i) => [n, 1 + i * 0.05, 1]) },
  voces: { sec: 16, solo: true, at: () => ({ place: 'tabla' }), calls: (['abuela', 'viejo', 'ruben', 'tincho', 'caro', 'vieja', 'primo'] as const).map((w, i) => [0.3 + i * 2.2, (e: AudioEngine, t: number) => e.mumble(w, i % 2 ? '¿Y eso cuándo sale, che?' : 'Mirá qué lindo está quedando eso.', t)] as [number, (e: AudioEngine, t: number) => void]) },
  llovizna: { sec: 10, at: () => ({ place: 'tabla', flame: 0.4 }), calls: [[0.1, (e, t) => e.setRain(1, t)]] },
  ...Object.fromEntries(SHOT_NAMES.map((n) => [`tiro_${n}`, { sec: n === 'aplauso' ? 5.5 : 4, solo: true, at: () => ({ place: 'tabla' }), shots: n === 'aplauso' ? [[n, 0.2, 1]] : [[n, 0.2, 1], [n, 1.6, 0.6], [n, 2.8, 0.3]] } satisfies Scene])),
};
async function render(name: string): Promise<{ data: Float32Array[]; buildMs: number; renderMs: number; voices: number }> {
  const sc = SCENES[name]!, ctx = new OfflineAudioContext(2, Math.floor(sc.sec * SR), SR), e = new AudioEngine(ctx), r = new Rng(4242);
  if (sc.solo) e.setAmbience(0, 0);
  const shots = [...(sc.shots ?? [])];
  for (let i = 0; i < sc.sec * FPS; i++) {
    const t = i / FPS;
    e.update(snap(i, sc.at?.(t, i, r) ?? {}), t);
    for (const c of sc.calls ?? []) if (c[0] <= t && c[0] > t - 1 / FPS) c[1](e, t);
    while (shots.length && shots[0]![1] <= t) { const [n, , s] = shots.shift()!; e.play(n, undefined, undefined, undefined, s, t); }
  }
  const t0 = performance.now(), b = await ctx.startRendering();
  return { data: [b.getChannelData(0), b.getChannelData(1)], buildMs: e.buildMs, renderMs: performance.now() - t0, voices: e.voiceCount };
}
/** base64 of interleaved float32 */
async function run(name: string) {
  const { data: [l, r], ...rest } = await render(name), o = new Float32Array(l!.length * 2);
  for (let i = 0; i < l!.length; i++) { o[2 * i] = l![i]!; o[2 * i + 1] = r![i]!; }
  const u = new Uint8Array(o.buffer); let s = '';
  for (let i = 0; i < u.length; i += 32766) s += btoa(String.fromCharCode(...u.subarray(i, i + 32766)));
  return { b64: s, ...rest };
}
/** Loop seams: step across the loop point against the largest step inside the loop, and DC, for every looping buffer. */
async function seams() {
  const B = await import('../../src/audio/banks'), A = await import('../../src/audio/ambience'), r = new Rng(3), sr = SR;
  const L: Record<string, Float32Array> = {
    sizzle: B.sizzleLoop(r, sr, 4.3, { perSec: 3200, sites: 20, fLo: 3400, fHi: 14000, sigma: 1.3, cluster: 0.8 }), hiss: B.hissLoop(r, 16000, 5.9), burble: B.burbleLoop(r, 16000, 5.3), fire: B.fireLoop(r, 24000, 7.9),
    flare: B.flareLoop(r, 24000, 5.3), ember: B.emberLoop(r, 24000, 8.7), hojas: A.hojas(r, 9.7), chicharras: A.chicharras(r, 7.7), transito: A.transito(r, 11.3),
  };
  return Object.entries(L).map(([k, o]) => {
    // second difference exposes both steps and slope breaks
    const n = o.length, d2 = (i: number) => Math.abs(o[(i + 1) % n]! - 2 * o[i % n]! + o[(i + n - 1) % n]!); const v = Array.from({ length: n - 4 }, (_, i) => d2(i + 2)).sort((a, b) => a - b);
    const seam = Math.max(d2(n - 1), d2(0)); let lo = 0; while (lo < v.length && v[lo]! < seam) lo++;
    return `${k}: seam at percentile ${((100 * lo) / v.length).toFixed(1)}, dc ${(o.reduce((a, b) => a + b, 0) / n).toExponential(1)}`;
  });
}
/** Live context: nodes must be released as voices end. */
async function live(sec: number) {
  const e = AudioEngine.live(); await e.resume(); const r = new Rng(9); let i = 0, max = 0; const t0 = performance.now(); let cpu = 0;
  while (performance.now() - t0 < sec * 1000) { await new Promise((q) => setTimeout(q, 16)); const a = performance.now(); e.update(snap(i++, { sizzle: 1, evap: 0.8, drip: 0.6, flame: 0.7, events: [ev('drip', r.next(), r), ev('pop', r.next(), r), ev('spark', r.next(), r)] }), e.ctx.currentTime); cpu += performance.now() - a; max = Math.max(max, e.voiceCount); }
  await new Promise((q) => setTimeout(q, 2500));
  const out = { state: e.ctx.state, updates: i, usPerUpdate: (cpu / i) * 1000, maxVoices: max, after: e.voiceCount, buildMs: e.buildMs }; e.dispose(); return out;
}
Object.assign(window, { SCENES: Object.keys(SCENES), run, seams, live, cold: () => { const e = AudioEngine.live(), ms = Math.round(e.buildMs); e.dispose(); return ms; } });
