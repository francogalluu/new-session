/** Sounds that tell the player something (fat raining on the coals, a crust letting go, a face burning, coals dying) and the small things of the yard. Same contract as banks.ts. */
import type { Rng } from '../shared/rng';
import { gota } from './banks';
import { biquad, buf, finish, heavy, logRange, mix, mul, ping, pts, snap, strike, toRms, wander, white, type Env } from './dsp';

const tick = (o: Float32Array, sr: number, r: Rng, at: number, f: number, a: number, loop = false): void => { ping(o, sr, at, f, r.range(1.2, 3) / (Math.PI * f) + 0.0002, a, loop); if (r.next() < 0.5) ping(o, sr, at, f * r.range(1.4, 1.9), 0.0004, a * 0.6, loop); };

// ---------------------------------------------------------------- loops

/** Fat raining on the embers: some fourteen drops a second. Stands in for the drops too many to fire one by one. */
export function goteoLoop(r: Rng, sr: number, sec: number): Float32Array {
  const o = buf(sr, sec), n = o.length, drops = Array.from({ length: 28 }, () => gota(r, sr));
  for (let k = 0; k < 14 * sec; k++) { const d = r.pick(drops), g = 0.3 * heavy(r, 0.7), at = Math.floor(r.next() * n); for (let i = 0; i < d.length; i++) o[(at + i) % n]! += d[i]! * g; }
  return toRms(o, 0.1);
}
/** Meat turning to coal: no juice left, so no steam; hard ticks in tight runs over a rough, dry breath that comes and goes. */
export function quemaLoop(r: Rng, sr: number, sec: number): Float32Array {
  const a = wander(r, sec, 2.2), b = wander(r, sec, 26), e: Env = (t) => Math.exp(0.7 * a(t) + 0.9 * b(t)), o = white(r, sr, sec, e);
  biquad(o, sr, 'bp', 1900, 0.9, 0, true); toRms(o, 0.035);
  for (let k = 0; k < 9 * sec; k++) { let t = r.next() * sec; const f = logRange(r, 1500, 5200), g = heavy(r, 0.6), gap = logRange(r, 0.003, 0.016); for (let j = 3 + r.int(14); j > 0; j--) { t += gap * r.range(0.4, 1.8); tick(o, sr, r, t, f * r.range(0.8, 1.3), 0.5 * g * r.range(0.3, 1), true); } }
  return toRms(o, 0.1);
}
/** Don Cacho's shop at rest: the counter fridge on 50 Hz mains, a ceiling fan turning over it. */
export function localLoop(r: Rng, sr: number, sec: number): Float32Array {
  const o = buf(sr, sec), n = o.length, per = (f: number) => Math.round(f * sec) / sec;
  for (const [f, a] of [[50, 0.5], [100, 1], [150, 0.35], [200, 0.45], [300, 0.28], [400, 0.16], [500, 0.10], [700, 0.05], [247, 0.10]] as const) { const w = (2 * Math.PI * per(f)) / sr, p = r.next() * 6, m = (2 * Math.PI * per(0.5 + 1.2 * r.next())) / sr; for (let i = 0; i < n; i++) o[i]! += a * Math.sin(w * i + p) * (1 + 0.12 * Math.sin(m * i)); }
  toRms(o, 0.075); const bl = (2 * Math.PI * per(3.4)), w = white(r, sr, sec, (t) => 0.55 + 0.45 * Math.sin(bl * t) ** 2); biquad(w, sr, 'bp', 620, 0.4, 0, true); mix(o, toRms(w, 0.05)); return toRms(o, 0.1);
}

// ---------------------------------------------------------------- the cook's tells

/** The crust lets go of the bars: a short tear and a breath of steam. The meat is ready to turn. */
export function costra(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.7); for (let k = 0, t = 0.004; k < 26; k++) { t += r.range(0.002, 0.013); tick(o, sr, r, t, logRange(r, 1300, 5200), 0.5 * heavy(r, 0.5) * (1 - k / 34)); }
  snap(o, sr, r, 0.003, 0.004, 0.6, 0.4); ping(o, sr, 0.003, 340, 0.012, 0.35); const h = white(r, sr, 0.66, (t) => Math.min(1, t / 0.05) * Math.exp(-t / 0.16)); biquad(h, sr, 'bp', 4200, 0.6); mix(o, h, 0.5, Math.floor(0.03 * sr)); return finish(o, sr);
}
/** A face going black: hard cracks and a harsh spit. */
export function quemado(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.1); for (let k = 0, t = 0.003; k < 5; k++) { const a = 1 - k * 0.13; snap(o, sr, r, t, r.range(0.0006, 0.0016), a); snap(o, sr, r, t, 0.006, a * 0.4, 0.3); ping(o, sr, t, logRange(r, 900, 2200), 0.004, a * 0.8); for (let j = 0; j < 9; j++) tick(o, sr, r, t + r.next() * 0.07, logRange(r, 1800, 6000), 0.35 * r.next()); t += r.range(0.05, 0.13); }
  const g = wander(r, 1, 32), h = white(r, sr, 1.05, (t) => Math.min(1, t / 0.03) * Math.exp(-t / 0.26) * Math.exp(0.9 * g(t))); biquad(h, sr, 'hp', 1200, 0.7); biquad(h, sr, 'lp', 5200, 0.7); mix(o, h, 0.55); return finish(o, sr);
}
/** Coals going out: a sinking breath and the tinkle of charcoal shrinking as it cools, slower and slower. */
export function apagar(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 2.6), h = white(r, sr, 1.4, pts([0, 0], [0.1, 1], [0.5, 0.45], [1.4, 0])); biquad(h, sr, 'bp', 900, 0.6); mix(o, h, 0.55);
  for (let t = 0.05, g = 0.03; t < 2.45; t += g * r.range(0.5, 1.5), g *= 1.13) { const f = logRange(r, 2300, 5200), a = 0.5 * heavy(r, 0.5); for (const [m, tau, b] of [[1, 0.010, 1], [1.53, 0.007, 0.6], [2.34, 0.004, 0.4]] as const) ping(o, sr, t, f * m, tau, a * b); }
  return finish(o, sr);
}

// ---------------------------------------------------------------- mishaps and tools

/** The shaker's tin lid on the iron, three bounces and a spin, with the whole load of salt behind it. */
export function tapa(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.25), tin = [[2380, 0.055, 0.8], [3910, 0.045, 0.7], [5740, 0.03, 0.5], [8100, 0.016, 0.3], [1210, 0.02, 0.4]] as const;
  for (const [t, a] of [[0.01, 1], [0.15, 0.6], [0.25, 0.4]] as const) { snap(o, sr, r, t, 0.0004, a * 0.6); strike(o, sr, r, t, tin, a * 0.6, 0.04); }
  for (let k = 0, t = 0.33, g = 0.036; k < 15; k++) { strike(o, sr, r, t, tin, 0.24 * (1 - k / 17), 0.03); t += g; g *= 0.93; }
  for (let k = 0; k < 900; k++) { const t = 0.03 + Math.abs(r.gauss()) * 0.17, f = logRange(r, 3000, 11000); ping(o, sr, t, f, r.range(1.5, 4) / (Math.PI * f), 0.16 * heavy(r, 0.6)); } const w = white(r, sr, 0.5, pts([0, 0], [0.05, 1], [0.5, 0])); biquad(w, sr, 'bp', 3000, 0.6); mix(o, w, 0.35); return finish(o, sr);
}
/** A match: head dragged on the box, the flare, the stick taking. */
export function fosforo(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.1), g = wander(r, 0.2, 90), s = white(r, sr, 0.2, (t) => Math.sin(Math.PI * Math.min(1, t / 0.19)) * Math.exp(0.9 * g(t))); biquad(s, sr, 'bp', 3400, 0.8); mix(o, s, 0.8);
  const f = wander(r, 1, 22), h = white(r, sr, 0.9, (t) => (Math.min(1, t / 0.02) * Math.exp(-t / 0.13) + 0.10 * Math.exp(-t / 0.5)) * Math.exp(0.5 * f(t))); biquad(h, sr, 'hp', 1100, 0.6); biquad(h, sr, 'lp', 7500, 0.5); mix(o, h, 1.3, Math.floor(0.17 * sr)); const l = white(r, sr, 0.5, (t) => Math.min(1, t / 0.03) * Math.exp(-t / 0.1)); biquad(l, sr, 'lp', 420, 0.8); mix(o, l, 1.6, Math.floor(0.18 * sr));
  for (let k = 0; k < 14; k++) tick(o, sr, r, 0.3 + r.next() * 0.7, logRange(r, 2000, 6000), 0.2 * r.next()); return finish(o, sr);
}
/** One stroke of the palm fan: a dull push of air with the weave fluttering. */
export function abanico(r: Rng, sr: number): Float32Array {
  const sec = 0.42, o = buf(sr, sec), g = wander(r, sec, 60), e = pts([0, 0], [0.14, 1], [0.24, 0.55], [0.42, 0]); const l = white(r, sr, sec, e); biquad(l, sr, 'bp', r.range(330, 440), 0.7); mix(o, l, 1.5);
  const h = white(r, sr, sec, (t) => e(t) ** 2 * Math.exp(0.8 * g(t))); biquad(h, sr, 'bp', 1500, 0.6); mix(o, h, 0.35); for (let k = 0; k < 12; k++) tick(o, sr, r, 0.06 + r.next() * 0.2, logRange(r, 900, 2600), 0.10 * r.next()); return finish(o, sr);
}
/** The wind turning: a gust through the tree and round the chimney. */
export function rafaga(r: Rng, sr: number): Float32Array {
  const sec = 2.8, o = buf(sr, sec), g = wander(r, sec, 7), e = pts([0, 0], [0.7, 0.9], [1.1, 1], [1.8, 0.5], [2.8, 0]), k = 2 * Math.PI / sr, src = white(r, sr, sec); let lo = 0, bp = 0;
  for (let i = 0; i < o.length; i++) { const t = i / sr, f = 260 + 620 * e(t) * (1 + 0.25 * g(t)), w = f * k; lo += w * bp; bp += w * (src[i]! - lo - 0.8 * bp); o[i] = bp + 0.25 * lo; } mul(o, sr, (t) => e(t) * Math.exp(0.35 * g(t)));
  for (let q = 0; q < 420; q++) { const t = 0.2 + r.next() * 2.2; tick(o, sr, r, t, logRange(r, 1800, 6500), 0.12 * heavy(r, 0.6) * e(t)); } return finish(o, sr);
}
/** A sausage rolling over the bars: a dull knock per bar, quicker and quicker. */
export function rodar(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 2.0); for (let t = 0.01, g = 0.21, k = 0; t < 1.85; t += g * r.range(0.93, 1.07), g = Math.max(0.055, g * 0.87), k++) { const a = r.range(0.7, 1) * (1 - 0.3 * (t / 2)); strike(o, sr, r, t, [[290, 0.012, 1], [560, 0.008, 0.6]], a, 0.08); strike(o, sr, r, t, [[1180, 0.035, 0.16], [2140, 0.03, 0.14], [3420, 0.018, 0.08]], a, 0.02); snap(o, sr, r, t, 0.0014, a * 0.3, 0.4); } return finish(o, sr);
}
/** A leather ball coming down on an iron grill. */
export function pelotazo(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.2); strike(o, sr, r, 0.004, [[118, 0.045, 1.1], [236, 0.03, 0.6], [410, 0.02, 0.4]], 1, 0.05); snap(o, sr, r, 0.004, 0.0035, 0.8, 0.35);
  for (const [t, a] of [[0.004, 1], [0.045, 0.6], [0.09, 0.5], [0.15, 0.36], [0.22, 0.25], [0.30, 0.16]] as const) strike(o, sr, r, t + r.range(0, 0.01), [[520, 0.09, 0.5], [870, 0.14, 0.5], [1490, 0.12, 0.45], [2260, 0.09, 0.35], [3370, 0.05, 0.2]], a * 0.62, 0.05); return finish(o, sr);
}
/** Enamel plate set down with something on it. */
export function plato(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.55); strike(o, sr, r, 0.003, [[190, 0.014, 0.6], [430, 0.010, 0.4]], 0.7); for (const [t, a] of [[0.003, 1], [r.range(0.035, 0.06), 0.45], [r.range(0.08, 0.11), 0.2]] as const) strike(o, sr, r, t, [[1760, 0.05, 0.4], [2930, 0.065, 0.5], [4480, 0.04, 0.35], [6900, 0.02, 0.2]], a * 0.6, 0.02);
  for (let k = 0; k < 14; k++) tick(o, sr, r, 0.02 + r.next() * 0.08, logRange(r, 500, 1600), 0.15 * r.next()); return finish(o, sr);
}
/** One step on the lawn. */
export function pasto(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.3); ping(o, sr, 0.012, r.range(78, 100), 0.022, 0.7); ping(o, sr, 0.012, r.range(170, 230), 0.012, 0.35); const w = white(r, sr, 0.24, pts([0, 0], [0.03, 1], [0.09, 0.4], [0.13, 0.7], [0.24, 0])); biquad(w, sr, 'bp', 2300, 0.45); mix(o, w, 0.38);
  for (let k = 0; k < 40; k++) tick(o, sr, r, 0.01 + r.next() * 0.17, logRange(r, 1500, 7000), 0.2 * r.next()); return finish(o, sr);
}
/** Somebody at the board who should not be there: two careful steps and wood nudged on tile. */
export function robo(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.35); mix(o, pasto(r, sr), 0.6); mix(o, pasto(r, sr), 0.7, Math.floor(0.36 * sr)); const T = 0.78, g = wander(r, 0.3, 70), w = white(r, sr, 0.22, (t) => Math.sin(Math.PI * Math.min(1, t / 0.22)) * Math.exp(0.9 * g(t))); biquad(w, sr, 'bp', 820, 1.1); mix(o, w, 0.9, Math.floor(T * sr));
  for (const [t, a] of [[T + 0.2, 1], [T + 0.27, 0.5]] as const) strike(o, sr, r, t, [[255, 0.018, 0.9], [560, 0.013, 0.8], [1180, 0.007, 0.5], [2100, 0.004, 0.3]], a * 0.9); return finish(o, sr);
}
/** Pancho, right there: two short barks. */
export function ladrido(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.8), f0 = r.range(330, 400); for (const t0 of [0.01, r.range(0.27, 0.34)]) { const d = 0.15, n = Math.floor(d * sr), b = buf(sr, d + 0.02); let ph = 0; for (let i = 0; i < n; i++) { const x = i / n; ph = (ph + (f0 * (0.8 + 0.75 * Math.sin(Math.PI * x ** 0.6))) / sr) % 1; b[i] = (1 - 2 * ph + (r.next() * 2 - 1) * 0.6) * Math.min(1, x / 0.07) * (1 - x) ** 1.2; }
    mix(o, biquad(b.slice(), sr, 'bp', 680, 1.4), 1, Math.floor(t0 * sr)); mix(o, biquad(b.slice(), sr, 'bp', 1350, 1.8), 0.9, Math.floor(t0 * sr)); mix(o, biquad(b, sr, 'bp', 2700, 1.5), 0.45, Math.floor(t0 * sr)); } return finish(o, sr);
}
