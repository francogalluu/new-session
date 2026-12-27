/** Don Cacho's shop. Same contract as banks.ts: one mono buffer per call, variants from the same Rng. */
import type { Rng } from '../shared/rng';
import { biquad, buf, echo, finish, heavy, logRange, mix, ping, pts, snap, strike, wander, white } from './dsp';

/** Little brass bell on a spring over the door: struck a few times, each softer, beating partials. */
export function timbre(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.6); let t = 0.004;
  for (let k = 0; k < 5; k++) { const a = 0.8 * 0.62 ** k; strike(o, sr, r, t, [[2093, 0.42, 0.6], [2101, 0.38, 0.35], [4830, 0.20, 0.45], [5010, 0.16, 0.2], [8620, 0.07, 0.25]], a, 0.004); snap(o, sr, r, t, 0.0003, a * 0.3); t += r.range(0.085, 0.13) * (1 + k * 0.12); }
  return finish(o, sr);
}
/** Heavy PVC strips brushed aside, slapping one another on the way back. */
export function cortina(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.3), w = white(r, sr, 0.6, pts([0, 0], [0.12, 1], [0.35, 0.5], [0.6, 0])); biquad(w, sr, 'bp', 900, 0.5); mix(o, w, 0.22);
  for (let k = 0; k < 15; k++) { const t = 0.1 + r.next() ** 0.8 * 0.95, a = heavy(r, 0.5) * (1.1 - t) * 0.6; strike(o, sr, r, t, [[r.range(210, 330), 0.012, 0.9], [r.range(520, 800), 0.008, 0.7], [1700, 0.004, 0.4]], a, 0.1); snap(o, sr, r, t, 0.0016, a * 0.5, 0.35); }
  return finish(o, sr);
}
/** Butcher's paper folded round a parcel: stiff crackle in two gestures. */
export function papel(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.0); for (const [t0, d, n] of [[0.01, 0.34, 150], [0.46, 0.42, 190]] as const) {
    for (let k = 0; k < n; k++) { const x = r.next(), t = t0 + x * d, a = heavy(r, 0.9) * Math.sin(Math.PI * x) * 0.35; ping(o, sr, t, logRange(r, 1300, 8500), r.range(0.0004, 0.0016), a); if (r.next() < 0.12) snap(o, sr, r, t, 0.0012, a * 0.8, 0.6); }
    const h = white(r, sr, d, (t) => Math.sin(Math.PI * Math.min(1, t / d))); biquad(h, sr, 'bp', 3300, 0.5); mix(o, h, 0.07, Math.floor(t0 * sr)); }
  return finish(o, sr);
}
/** A parcel dropped in a paper bag. */
export function bolsa(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.6); strike(o, sr, r, 0.05, [[95, 0.035, 1], [180, 0.02, 0.7], [340, 0.01, 0.4]], 0.8, 0.08);
  for (let k = 0; k < 90; k++) { const t = 0.01 + r.next() ** 1.7 * 0.45; ping(o, sr, t, logRange(r, 900, 6000), r.range(0.0005, 0.002), heavy(r, 0.8) * 0.2 * (1 - t)); }
  return finish(o, sr);
}
/** Hand saw through a rib: long forward strokes, short dull returns. */
export function sierra(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.85); for (let s = 0; s < 4; s++) { const t0 = 0.02 + s * 0.4, d = 0.24, n = 58;
    for (let k = 0; k < n; k++) { const x = k / n, t = t0 + x * d, a = Math.sin(Math.PI * x) * heavy(r, 0.4) * 0.4; strike(o, sr, r, t, [[640, 0.005, 0.5], [1450, 0.004, 0.8], [2900, 0.003, 0.6]], a, 0.06); snap(o, sr, r, t, 0.0010, a * 0.5, 0.6); }
    const b = white(r, sr, 0.13, pts([0, 0], [0.05, 1], [0.13, 0])); biquad(b, sr, 'bp', 1100, 0.7); mix(o, b, 0.12, Math.floor((t0 + 0.25) * sr)); }
  strike(o, sr, r, 1.62, [[230, 0.02, 0.8], [510, 0.012, 0.5]], 0.6); return finish(o, sr);
}
/** Pan and chains of the hanging scale taking the weight, and the spring settling. */
export function balanza(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.2); strike(o, sr, r, 0.004, [[410, 0.10, 0.6], [930, 0.13, 0.6], [1720, 0.09, 0.4], [3130, 0.05, 0.25]], 0.8, 0.02); strike(o, sr, r, 0.004, [[120, 0.03, 1]], 0.7);
  for (let k = 0; k < 26; k++) { const t = 0.03 + r.next() ** 1.4 * 0.7; strike(o, sr, r, t, [[r.range(2600, 4300), 0.012, 0.5], [r.range(5200, 7600), 0.007, 0.4]], heavy(r, 0.6) * 0.16 * (1 - t), 0.05); }
  return finish(o, sr);
}
/** Old till: key, bell, drawer. */
export function plata(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.5); strike(o, sr, r, 0.004, [[380, 0.012, 0.9], [1150, 0.008, 0.6]], 0.8); strike(o, sr, r, 0.12, [[1568, 0.5, 0.8], [3140, 0.30, 0.35], [4710, 0.16, 0.25]], 0.55, 0.003);
  const d = white(r, sr, 0.26, pts([0, 0], [0.03, 0.6], [0.24, 1], [0.26, 0])); biquad(d, sr, 'bp', 520, 0.6); mix(o, d, 0.4, Math.floor(0.16 * sr)); strike(o, sr, r, 0.42, [[150, 0.03, 1], [320, 0.02, 0.6]], 0.9);
  for (let k = 0; k < 22; k++) strike(o, sr, r, 0.42 + r.next() ** 1.6 * 0.5, [[r.range(3500, 5200), 0.02, 0.5], [r.range(7000, 9800), 0.012, 0.4]], heavy(r, 0.5) * 0.13, 0.04);
  return finish(o, sr);
}
/** Bofe, the manager: a purr. Pulses at 25 Hz through chest and nose, breathing in and out. */
export function gato(r: Rng, sr: number): Float32Array {
  const sec = 1.8, o = buf(sr, sec), j = wander(r, sec, 9); let t = 0.02;
  while (t < sec - 0.08) { const br = 0.55 + 0.45 * Math.sin((t / 0.9) * Math.PI * 2 - 0.6), a = 0.5 * br * Math.min(1, t * 6, (sec - t) * 5); strike(o, sr, r, t, [[82, 0.012, 0.6], [165, 0.010, 0.8], [310, 0.006, 0.9], [690, 0.003, 0.8], [1350, 0.002, 0.4]], a, 0.05); snap(o, sr, r, t, 0.0022, a * 0.45, 0.35); t += 1 / (25.5 + 1.6 * j(t)); }
  echo(o, Math.floor(0.0031 * sr), 0.3); return finish(o, sr);
}
/** A couple of steps on granite tile with sawdust. */
export function paso(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.85); for (const t of [0.01, 0.43]) { strike(o, sr, r, t, [[115, 0.018, 1], [240, 0.010, 0.6], [900, 0.004, 0.25]], 0.7, 0.08); const w = white(r, sr, 0.14, pts([0, 0], [0.03, 1], [0.14, 0])); biquad(w, sr, 'bp', 2100, 0.5); mix(o, w, 0.13, Math.floor((t + 0.02) * sr)); }
  return finish(o, sr);
}
