/** The backyard: birds, dog, cicadas, wind, traffic and the neighbour's radio. */
import type { Rng } from '../shared/rng';
import { biquad, buf, drive, echo, finish, heavy, logRange, mix, ping, scale, toRms, wander, white, type Env } from './dsp';

export const AMB_SR = 24000, LEAF_SR = 16000, RADIO_SR = 12000;
const SIN = Float32Array.from({ length: 4097 }, (_, i) => Math.sin((6.283185307 * i) / 4096));   // phases below are in table steps

/** Whistle following pitch breakpoints [t, Hz, amp]; smooth in log-frequency so glides curve the way a syrinx does. */
type P = [t: number, f: number, a: number];
// Hot inner blocks are tiny functions on purpose: the JIT warms them up long before it would replace a big loop.
function partials8(o: Float32Array, at: number, ph: number, inc: number, e: number, de: number, h2: number, h3: number): void {
  for (let k = 0; k < 8; k++) { ph += inc; e += de; o[at + k]! += e * (SIN[ph & 4095]! + h2 * SIN[(2 * ph) & 4095]! + h3 * SIN[(3 * ph) & 4095]!); }
}
function whistle(o: Float32Array, sr: number, at: number, p: P[], h2 = 0.06, h3 = 0.02, vib = 0, vibHz = 28): void {
  let ph = 0, s = 0, e0 = p[0]![2];
  const n = Math.floor(p[p.length - 1]![0] * sr), i0 = Math.floor(at * sr);
  for (let i = 0; i < n && i0 + i + 8 < o.length; i += 8) {           // pitch and level move every 8 samples, level interpolated
    const t = (i + 8) / sr;
    while (s < p.length - 2 && t >= p[s + 1]![0]) s++;
    const a = p[s]!, b = p[s + 1]!, x = Math.min(1, (t - a[0]) / (b[0] - a[0])), u = x * x * (3 - 2 * x);
    const f = a[1] * Math.pow(b[1] / a[1], u) * (vib ? 1 + vib * Math.sin(6.2832 * vibHz * t) : 1);
    const inc = (f * 4096) / sr, e1 = a[2] + (b[2] - a[2]) * u, de = (e1 - e0) / 8;
    partials8(o, i0 + i, ph, inc, e0, de, h2, h3); e0 = e1; ph = (ph + 8 * inc) % 4096;
  }
}

/** Zorzal colorado: an unhurried run of round two- and three-note whistles, some with a warble. */
export function zorzal(r: Rng): Float32Array {
  const sr = AMB_SR, o = buf(sr, 5.2), scaleHz = [1580, 1780, 2000, 2250, 2520, 2830];
  let t = 0.03;
  while (t < 4.4) {
    const a = r.pick(scaleHz) * r.range(0.98, 1.02), b = a * r.pick([0.74, 0.82, 1.2, 1.33, 1.48]), d = r.range(0.17, 0.32), g = r.range(0.55, 1), kind = r.next();
    if (kind < 0.42) whistle(o, sr, t, [[0, a * 0.93, 0], [d * 0.2, a, g], [d * 0.48, a * 1.02, g * 0.85], [d * 0.72, b, g * 0.9], [d, b * 0.95, 0]]);
    else if (kind < 0.72) whistle(o, sr, t, [[0, b, 0], [d * 0.25, b * 1.05, g * 0.8], [d * 0.5, a * 0.9, g], [d * 0.8, b * 1.1, g * 0.8], [d * 1.1, a, 0]]);
    else whistle(o, sr, t, [[0, a * 1.2, 0], [d * 0.2, a * 1.25, g * 0.7], [d * 0.9, a * 1.05, g * 0.6], [d * 1.1, a, 0]], 0.08, 0.02, 0.055, r.range(20, 32));
    t += d + (r.next() < 0.3 ? r.range(0.22, 0.42) : r.range(0.05, 0.13));
  }
  return finish(o, sr, 0.8);
}
/** Hornero: hard "krip" notes speeding up and then relaxing; the mate joins off the beat, a bit lower. */
export function hornero(r: Rng): Float32Array {
  const sr = AMB_SR, o = buf(sr, 4.6), sing = (t0: number, f0: number, g0: number, end: number, fast: number) => {
    for (let t = t0; t < end;) {
      const x = (t - t0) / (end - t0), rate = 5.5 + (fast - 5.5) * Math.sin(Math.PI * Math.min(1, x * 0.95 + 0.04)) ** 1.3, d = Math.min(0.075, 0.62 / rate);
      const f = f0 * (1 + 0.14 * Math.sin(Math.PI * x)) * r.range(0.985, 1.015), g = g0 * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, x + 0.12))) * r.range(0.85, 1);
      whistle(o, sr, t, [[0, f * 0.72, 0], [d * 0.28, f * 1.12, g], [d * 0.55, f, g * 0.8], [d, f * 0.66, 0]], 0.3, 0.1);
      t += 1 / rate;
    }
  };
  sing(0.02, r.range(2900, 3200), 1, 4.1, r.range(16, 20)); sing(0.75, r.range(2350, 2600), 0.55, 4.4, r.range(10, 13));
  return finish(o, sr, 0.8);
}
/** House sparrows bickering in the ligustro hedge. */
export function gorrion(r: Rng): Float32Array {
  const sr = AMB_SR, o = buf(sr, 1.5), n = 1 + r.int(4), f = r.range(3300, 4100);
  for (let k = 0, t = 0.02; k < n; k++) {
    const d = r.range(0.07, 0.13), g = r.range(0.6, 1), q = f * r.range(0.94, 1.06);
    whistle(o, sr, t, [[0, q * 0.8, 0], [d * 0.18, q * 1.38, g], [d * 0.45, q * 0.95, g * 0.7], [d * 0.7, q * 1.12, g * 0.8], [d, q * 0.7, 0]], 0.35, 0.1, r.range(0.02, 0.05), r.range(90, 150));
    t += d + r.range(0.12, 0.3);
  }
  return finish(o, sr, 0.8);
}
/** Benteveo: the three-syllable call everyone in the province knows. */
export function benteveo(r: Rng): Float32Array {
  const sr = AMB_SR, o = buf(sr, 1.15), f = r.range(2250, 2450), h: [number, number] = [0.45, 0.22];
  whistle(o, sr, 0.02, [[0, f * 0.8, 0], [0.04, f * 1.02, 0.8], [0.15, f * 0.98, 0.7], [0.2, f * 0.8, 0]], ...h, 0.02, 70);
  whistle(o, sr, 0.3, [[0, f * 0.85, 0], [0.03, f * 0.95, 0.5], [0.09, f * 0.85, 0]], ...h);
  whistle(o, sr, 0.45, [[0, f * 0.86, 0], [0.09, f * 1.32, 1], [0.2, f * 1.22, 0.95], [0.42, f * 0.72, 0]], ...h, 0.015, 60);
  return finish(o, sr, 0.8);
}
/** Torcaza: low, sleepy coo. */
export function torcaza(r: Rng): Float32Array {
  const sr = AMB_SR, o = buf(sr, 2.7), f = r.range(430, 480);
  for (const [t, d, g, k] of [[0.02, 0.3, 0.5, 0.94], [0.42, 0.55, 1, 1.05], [1.2, 0.38, 0.7, 0.96], [1.75, 0.42, 0.6, 0.93]] as const)
    whistle(o, sr, t, [[0, f * k * 0.93, 0], [d * 0.3, f * k * 1.03, g], [d * 0.6, f * k, g * 0.85], [d, f * k * 0.92, 0]], 0.1, 0.03, 0.012, 24);
  return finish(o, sr, 0.8);
}
/** A dog three blocks away; most of the top end is lost on the way. */
export function perro(r: Rng): Float32Array {
  const sr = AMB_SR, o = buf(sr, 2.6), n = 2 + r.int(3), f0 = r.range(290, 380);
  for (let k = 0, t = 0.02; k < n && t < 2.1; k++) {
    const d = r.range(0.13, 0.19), g = r.range(0.7, 1), b = buf(sr, d);
    let ph = 0, f = f0, e = 0;
    for (let i = 0; i < b.length; i++) {
      const x = i / b.length;
      if (!(i & 15)) { f = f0 * (0.8 + 0.75 * Math.sin(Math.PI * Math.pow(x, 0.6))) * (1 + 0.03 * (r.next() - 0.5)); e = Math.min(1, x / 0.08) * (1 - x) ** 1.2 * g; }
      ph += f / sr; if (ph > 1) ph -= 1;
      b[i] = (1 - 2 * ph + (r.next() * 2 - 1) * 0.55) * e;
    }
    const lo = scale(biquad(b.slice(), sr, 'bp', 620, 1.6), 1), hi = biquad(b, sr, 'bp', 1250, 2.2);
    mix(o, lo, 1, Math.floor(t * sr)); mix(o, hi, 0.7, Math.floor(t * sr));
    t += d + (r.next() < 0.7 ? r.range(0.1, 0.2) : r.range(0.4, 0.6));
  }
  return finish(biquad(o, sr, 'lp', 1500, 0.6), sr, 0.8);
}

/** Cicadas: amplitude-modulated narrow bands, several insects with slightly different rates. */
export function chicharras(r: Rng, sec: number): Float32Array {
  const sr = LEAF_SR, o = buf(sr, sec);
  for (let k = 0; k < 2; k++) {
    const swell = wander(r, sec, 0.5), cyc = Math.round(r.range(85, 125) * sec), n = white(r, sr, sec);
    biquad(n, sr, 'bp', r.range(4300, 6200), 7, 0, true); biquad(n, sr, 'peak', r.range(5000, 6500), 6, 6, true);
    for (let i = 0, g = 0; i < n.length; i++) { if (!(i & 63)) g = 0.6 + 0.4 * swell(i / sr); const m = 0.5 + 0.5 * SIN[((4096 * cyc * i) / n.length) & 4095]!; n[i]! *= m * m * g; }
    mix(o, toRms(n, 0.1));
  }
  return toRms(o, 0.1);
}
/** Light wind in a paraíso tree: airy noise in gusts plus individual leaves ticking on each other. */
export function hojas(r: Rng, sec: number): Float32Array {
  const sr = LEAF_SR, gust = wander(r, sec, 0.45), rip = wander(r, sec, 4), e: Env = (t) => Math.exp(1.0 * gust(t) + 0.35 * rip(t));
  const o = white(r, sr, sec, e); biquad(o, sr, 'bp', 1500, 0.4, 0, true); biquad(o, sr, 'lp', 4500, 0.6, 0, true); toRms(o, 0.09);
  const lo = white(r, sr, sec, (t) => Math.exp(1.2 * gust(t))); biquad(lo, sr, 'lp', 240, 0.6, 0, true); biquad(lo, sr, 'hp', 50, 0.7, 0, true); mix(o, toRms(lo, 0.045));
  for (let k = 0; k < 130 * sec; k++) { const t = r.next() * sec, f = logRange(r, 1800, 7500); ping(o, sr, t, f, 0.0011, 0.028 * heavy(r, 0.8) * e(t), true); }
  return toRms(o, 0.1);
}
/** Drizzle: a soft wash with fine taps on leaves, the tin roof next door and the paving. */
export function llovizna(r: Rng, sec: number): Float32Array {
  const sr = LEAF_SR, sway = wander(r, sec, 0.3), e: Env = (t) => Math.exp(0.5 * sway(t));
  const o = white(r, sr, sec, e); biquad(o, sr, 'hp', 900, 0.6, 0, true); biquad(o, sr, 'lp', 6500, 0.6, 0, true); toRms(o, 0.06);
  for (let k = 0; k < 900 * sec; k++) { const t = r.next() * sec, f = logRange(r, 2500, 9000); ping(o, sr, t, f, 0.0007, 0.020 * heavy(r, 0.9) * e(t), true); }
  for (let k = 0; k < 14 * sec; k++) { const t = r.next() * sec; ping(o, sr, t, logRange(r, 900, 1600), 0.006, 0.05 * heavy(r, 0.6), true); }   // fat drops off the roof edge
  return toRms(o, 0.1);
}
/** The route, far away. */
export function transito(r: Rng, sec: number): Float32Array {
  const sr = 8000, a = wander(r, sec, 0.4), o = white(r, sr, sec, (t) => Math.exp(0.8 * a(t)));
  biquad(o, sr, 'lp', 170, 0.6, 0, true); biquad(o, sr, 'lp', 420, 0.6, 0, true); biquad(o, sr, 'hp', 45, 0.7, 0, true);
  return toRms(o, 0.1);
}

// ---------------------------------------------------------------- the neighbour's radio: an original cumbia, A minor

export const RADIO_BPM = 94;
const STEP = 60 / RADIO_BPM / 4;                                       // sixteenth
const RADIO_TAIL = 0.4;
/** Seconds from the start of a section to the start of the next one. */
export const radioLength = (b: { duration: number }) => b.duration - RADIO_TAIL;
type Note = [step: number, len: number, midi: number];
/** Melody per bar, sixteenth grid. Written for this game. */
const MEL_A: Note[][] = [
  [[2, 2, 64], [4, 2, 69], [6, 3, 72], [9, 1, 71], [10, 2, 69], [12, 4, 72]],
  [[0, 3, 76], [3, 1, 74], [4, 2, 72], [6, 4, 69], [12, 2, 69], [14, 2, 71]],
  [[0, 3, 74], [3, 1, 71], [4, 2, 68], [6, 4, 71], [12, 2, 68], [14, 2, 71]],
  [[0, 2, 74], [2, 2, 72], [4, 2, 71], [6, 2, 68], [8, 5, 64]],
  [[2, 2, 64], [4, 2, 68], [6, 3, 71], [9, 1, 72], [10, 2, 74], [12, 4, 77]],
  [[0, 3, 76], [3, 1, 74], [4, 2, 71], [6, 4, 74], [12, 2, 72], [14, 2, 71]],
  [[0, 3, 72], [3, 1, 71], [4, 2, 69], [6, 4, 64], [12, 2, 69], [14, 2, 72]],
  [[0, 6, 69], [8, 1, 76], [9, 1, 76], [10, 2, 74], [12, 2, 72], [14, 2, 71]],
];
const MEL_B: Note[][] = [
  [[0, 4, 77], [4, 2, 76], [6, 4, 74], [12, 1, 74], [13, 1, 76], [14, 2, 77]],
  [[0, 4, 76], [4, 2, 74], [6, 4, 72], [12, 1, 72], [13, 1, 74], [14, 2, 76]],
  [[0, 2, 74], [2, 2, 74], [4, 2, 72], [6, 2, 71], [8, 2, 68], [10, 2, 71], [12, 4, 74]],
  [[0, 3, 72], [3, 3, 76], [6, 4, 81], [12, 2, 79], [14, 2, 77]],
  [[0, 4, 77], [4, 2, 74], [6, 4, 69], [12, 2, 74], [14, 2, 77]],
  [[0, 4, 76], [4, 2, 72], [6, 4, 69], [12, 2, 72], [14, 2, 76]],
  [[0, 2, 74], [2, 2, 72], [4, 2, 71], [6, 2, 74], [8, 2, 72], [10, 2, 71], [12, 2, 69], [14, 2, 68]],
  [[0, 8, 69], [10, 1, 64], [11, 1, 64], [12, 2, 68], [14, 2, 71]],
];
const CH: Record<string, [bass: number, notes: number[]]> = { Am: [45, [57, 60, 64]], E7: [40, [56, 62, 64]], Dm: [38, [57, 62, 65]] };
const PROG_A = ['Am', 'Am', 'E7', 'E7', 'E7', 'E7', 'Am', 'Am'], PROG_B = ['Dm', 'Am', 'E7', 'Am', 'Dm', 'Am', 'E7', 'Am'];
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const table = (part: number[]) => { const t = new Float32Array(2049); part.forEach((a, k) => { for (let i = 0; i < 2049; i++) t[i]! += a * Math.sin((6.283185307 * (k + 1) * i) / 2048 + k * 1.3); }); return t; };

/** Eight wavetable samples; a tiny separate function because it is what the JIT needs to warm up fast. */
function wave8(o: Float32Array, at: number, wt: Float32Array, p: number, inc: number, e: number, de: number): number {
  for (let j = 0; j < 8; j++) { const k = p | 0, a = wt[k]!; e += de; o[at + j]! += (a + (wt[k + 1]! - a) * (p - k)) * e; p += inc; if (p >= 2048) p -= 2048; }
  return p;
}
function tone(o: Float32Array, wt: Float32Array, at: number, dur: number, f: number, g: number, att: number, dec: number, rel: number, cents = 0): void {
  const sr = RADIO_SR, n = Math.floor((dur + rel) * sr), i0 = Math.floor(at * sr);
  for (const c of cents ? [-cents, cents] : [0]) {
    const inc = (f * Math.pow(2, c / 1200) * 2048) / sr;
    let p = c < 0 ? 700 : 0;
    let e = 0;
    for (let i = 0; i < n && i0 + i + 8 < o.length; i += 8) {
      const t = (i + 8) / sr, e1 = g * Math.min(1, t / att) * (dec ? Math.exp(-t / dec) : 1) * (t > dur ? Math.max(0, 1 - (t - dur) / rel) : 1), de = (e1 - e) / 8;
      p = wave8(o, i0 + i, wt, p, inc, e, de); e = e1;
    }
  }
}
/** One section with its tail; sections are chained back to back at run time. form: 0 = A, 1 = B, 2 = four bars of rhythm only. */
export function radio(r: Rng, form: 0 | 1 | 2): Float32Array {
  const sr = RADIO_SR, bars = form === 2 ? 4 : 8, o = buf(sr, STEP * 16 * bars + RADIO_TAIL), prog = form === 1 ? PROG_B : PROG_A;
  const reed = table([1, 0.75, 0.6, 0.35, 0.22]), low = table([1, 0.8, 0.55, 0.4, 0.3, 0.2, 0.12]);
  for (let b = 0; b < bars; b++) {
    const t0 = b * 16 * STEP, [root, tri] = CH[prog[b]!]!;
    tone(o, low, t0, STEP * 5, hz(root), 0.34, 0.006, 0.5, 0.04);
    tone(o, low, t0 + 8 * STEP, STEP * 3, hz(root + 7), 0.3, 0.006, 0.4, 0.04); tone(o, low, t0 + 12 * STEP, STEP * 3, hz(root + 12), 0.28, 0.006, 0.4, 0.04);
    for (const s of [2, 6, 10, 14]) for (const m of tri) tone(o, reed, t0 + s * STEP, STEP * 0.9, hz(m), 0.05, 0.008, 0, 0.03, 7);
    if (form !== 2) for (const [s, l, m] of (form ? MEL_B : MEL_A)[b]!) {
      const at = Math.max(0, t0 + s * STEP + r.range(-0.008, 0.012)), g = r.range(0.17, 0.21);
      tone(o, reed, at, l * STEP * 0.9, hz(m), g, 0.014, 0, 0.05, 8);
      if (form === 1) tone(o, reed, at, l * STEP * 0.9, hz(m - (m % 12 === 9 || m % 12 === 4 ? 4 : 3)), g * 0.45, 0.014, 0, 0.05, 8);
    }
    for (let q = 0; q < 4; q++) {                                       // güira "chhh-chi-chi", bell on the beat, conga tumbao
      const t = t0 + q * 4 * STEP;
      for (const [s, d, g] of [[0, 0.075, 0.2], [2, 0.022, 0.13], [3, 0.022, 0.1]] as const) {
        const w = white(r, sr, d * 3, (x) => Math.min(1, x / 0.006) * Math.exp(-x / d)); biquad(w, sr, 'hp', 2300, 0.7); mix(o, w, g * r.range(0.8, 1.1), Math.floor((t + s * STEP) * sr));
      }
      ping(o, sr, t, 845, 0.045, 0.045); ping(o, sr, t, 1270, 0.035, 0.035);
    }
    for (const [s, f, tau, g] of [[4, 330, 0.02, 0.12], [6, 215, 0.06, 0.16], [12, 330, 0.02, 0.12], [14, 215, 0.07, 0.2], [15, 215, 0.07, 0.16]] as const) ping(o, sr, t0 + s * STEP, f * r.range(0.99, 1.01), tau, g);
  }
  // Small speaker, then the way over the wall: band limits, a boxy bump and three slaps off the neighbour's own patio.
  biquad(o, sr, 'hp', 300, 0.8); biquad(o, sr, 'hp', 260, 0.7); biquad(o, sr, 'peak', 1050, 1.1, 5); biquad(o, sr, 'lp', 3100, 0.8);
  drive(o, 2.2);
  biquad(o, sr, 'lp', 3300, 0.7); biquad(o, sr, 'hp', 300, 0.7);
  for (const [d, g] of [[0.023, 0.5], [0.041, 0.42], [0.067, 0.35]] as const) echo(o, Math.floor(d * sr), g);
  return toRms(finish(o, sr), 0.1);
}
