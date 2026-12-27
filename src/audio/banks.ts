/** Fire, meat and tool sounds. Every function returns one mono buffer; variants come from calling it again with the same Rng. */
import { clamp, type Rng } from '../shared/rng';
import { biquad, bubble, buf, drive, finish, heavy, logRange, mix, mul, ping, pts, scale, snap, strike, toRms, wander, white, type Env } from './dsp';

type Mode = readonly [f: number, tau: number, amp: number];

// ---------------------------------------------------------------- continuous loops (RMS-normalised to 0.1, seamless)

/** One vaporising micro-bubble: a click ringing through whatever cavity it burst in. */
function burst(o: Float32Array, sr: number, r: Rng, at: number, f: number, a: number, loop: boolean): void {
  const tau = r.range(2.2, 9) / (Math.PI * f);
  ping(o, sr, at, f, tau, a, loop);
  if (r.next() < 0.45) ping(o, sr, at, f * r.range(1.35, 2.1), tau * 0.6, a * 0.55, loop);
}
export interface Sizzle { perSec: number; sites: number; fLo: number; fHi: number; sigma: number; cluster: number; }
/**
 * Sizzle grain cloud. Two populations: free bubbles (Poisson, intensity modulated so they come in gusts) and nucleation
 * sites, i.e. spots that spit a quasi-regular train for a fraction of a second with their own drifting pitch.
 */
export function sizzleLoop(r: Rng, sr: number, sec: number, p: Sizzle): Float32Array {
  const o = buf(sr, sec), slow = wander(r, sec, 2.3), fast = wander(r, sec, 17), hue = wander(r, sec, 5);
  const max = Math.exp(p.cluster * 1.5), total = Math.round(p.perSec * sec);
  for (let k = 0, guard = 0; k < total && guard < total * 12; guard++) {
    const t = r.next() * sec;
    if (r.next() * max > Math.exp(p.cluster * (slow(t) + 0.5 * fast(t)))) continue;
    k++;
    const f = p.fLo * Math.pow(p.fHi / p.fLo, clamp(0.5 + r.gauss() * 0.27 + hue(t) * 0.16));
    burst(o, sr, r, t, f, heavy(r, p.sigma) * Math.pow(f / 5000, -0.1), true);
  }
  for (let k = 0; k < p.sites * sec; k++) {
    const t0 = r.next() * sec, dur = logRange(r, 0.03, 0.4), rate = logRange(r, 50, 420), f0 = logRange(r, p.fLo, p.fHi), bend = r.range(-0.25, 0.35);
    const a = heavy(r, p.sigma * 0.6) * 0.9;
    for (let t = 0; t < dur; t += r.range(0.55, 1.45) / rate) {
      const x = t / dur;
      burst(o, sr, r, t0 + t, f0 * (1 + bend * x), a * Math.sin(Math.PI * Math.sqrt(x)) * r.range(0.4, 1.2), true);
    }
  }
  biquad(o, sr, 'hp', 1400, 0.6, 0, true);
  return toRms(o, 0.1);
}
/** Soft steam under the grains, 1-4 kHz, breathing unevenly. */
export function hissLoop(r: Rng, sr: number, sec: number): Float32Array {
  const a = wander(r, sec, 3), b = wander(r, sec, 21);
  const o = white(r, sr, sec, (t) => Math.exp(0.55 * a(t) + 0.5 * b(t)));
  biquad(o, sr, 'hp', 1000, 0.7, 0, true); biquad(o, sr, 'lp', 3800, 0.6, 0, true);
  return toRms(o, 0.1);
}
/** Liquid fat simmering: small rising bubbles, 180-900 Hz. */
export function burbleLoop(r: Rng, sr: number, sec: number): Float32Array {
  const o = buf(sr, sec), g = wander(r, sec, 2);
  for (let k = 0; k < 60 * sec; k++) {
    const t = r.next() * sec, f = logRange(r, 260, 1100);
    bubble(o, sr, t, f, r.range(0.05, 0.35), r.range(2, 6) / f, heavy(r, 0.7) * Math.exp(g(t) * 0.8) * Math.sqrt(300 / f), true);
  }
  return toRms(o, 0.1);
}
/** Wood fire body: low rumble fluttering with the flame tongues, a breath of air, a dust of tiny crackles. */
export function fireLoop(r: Rng, sr: number, sec: number): Float32Array {
  const slow = wander(r, sec, 1.3), fl = wander(r, sec, 9), fl2 = wander(r, sec, 15);
  const tongue: Env = (t) => Math.exp(0.6 * slow(t) + 0.8 * fl(t));
  const o = white(r, sr, sec, tongue);
  biquad(o, sr, 'lp', 130, 0.7, 0, true); biquad(o, sr, 'lp', 260, 0.7, 0, true); biquad(o, sr, 'hp', 38, 0.7, 0, true); toRms(o, 0.085);
  const m = white(r, sr, sec, (t) => tongue(t) * Math.exp(0.7 * fl2(t)));
  biquad(m, sr, 'bp', 480, 0.7, 0, true); mix(o, toRms(m, 0.05));
  const h = white(r, sr, sec, (t) => tongue(t) ** 1.5);
  biquad(h, sr, 'hp', 1300, 0.6, 0, true); biquad(h, sr, 'lp', 4200, 0.6, 0, true); mix(o, toRms(h, 0.009));
  for (let k = 0; k < 16 * sec; k++) { const f = logRange(r, 900, 5200); burst(o, sr, r, r.next() * sec, f, 0.035 * heavy(r, 0.8), true); }
  return toRms(o, 0.1);
}
/** Burning fat: rougher and brighter than wood, with spitting droplets. */
export function flareLoop(r: Rng, sr: number, sec: number): Float32Array {
  const a = wander(r, sec, 12), b = wander(r, sec, 3), c = wander(r, sec, 27);
  const e: Env = (t) => Math.exp(0.85 * a(t) + 0.4 * b(t));
  const o = white(r, sr, sec, e);
  biquad(o, sr, 'lp', 420, 0.8, 0, true); biquad(o, sr, 'hp', 70, 0.7, 0, true); toRms(o, 0.08);
  const m = white(r, sr, sec, (t) => e(t) * Math.exp(0.6 * c(t)));
  biquad(m, sr, 'bp', 950, 0.55, 0, true); mix(o, toRms(m, 0.04));
  const h = white(r, sr, sec, (t) => e(t) ** 1.6);
  biquad(h, sr, 'hp', 2500, 0.6, 0, true); biquad(h, sr, 'lp', 7500, 0.6, 0, true); mix(o, toRms(h, 0.014));
  for (let k = 0; k < 55 * sec; k++) burst(o, sr, r, r.next() * sec, logRange(r, 1800, 9000), 0.05 * heavy(r, 0.9), true);
  return toRms(o, 0.1);
}
/** Glowing charcoal: isolated glassy ticks and a hint of moving air. */
export function emberLoop(r: Rng, sr: number, sec: number): Float32Array {
  const o = buf(sr, sec);
  for (let k = 0; k < 7 * sec; k++) {
    const t = r.next() * sec, a = heavy(r, 0.8), f = logRange(r, 1900, 6500);
    for (const m of CHAR) ping(o, sr, t, f * m[0], m[1] * 0.35, a * m[2], true);
    if (r.next() < 0.3) for (let j = 0, u = t; j < 5; j++) { u += r.range(0.006, 0.05); ping(o, sr, u, f * r.range(0.8, 1.6), 0.0012, a * 0.5, true); }
  }
  const w = white(r, sr, sec); biquad(w, sr, 'bp', 350, 0.5, 0, true); mix(o, toRms(w, 0.012));
  return toRms(o, 0.1);
}

// ---------------------------------------------------------------- one-shots (peak-normalised)

/** Charcoal is nearly ceramic: short, high, inharmonic. Ratios relative to the base pitch. */
const CHAR: readonly Mode[] = [[1, 0.0055, 1], [1.53, 0.004, 0.7], [2.34, 0.003, 0.45], [3.2, 0.002, 0.25]];
function clink(o: Float32Array, sr: number, r: Rng, at: number, f: number, a: number, len = 1): void {
  snap(o, sr, r, at, 0.00025, a * 0.5);
  for (const m of CHAR) ping(o, sr, at, f * m[0] * r.range(0.96, 1.04), m[1] * len * r.range(0.7, 1.4), a * m[2] * r.range(0.4, 1));
}
const WOOD: readonly Mode[] = [[1, 1, 1], [1.72, 0.7, 0.8], [2.63, 0.5, 0.6], [4.1, 0.35, 0.4], [6.2, 0.22, 0.25]];

/** Wood crackle: a fibre snapping (broadband) inside a resonant splinter, sometimes tearing twice. */
export function crujido(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.32), f = logRange(r, 380, 1500), tau = r.range(2.2, 6) / f;
  const hit = (t: number, a: number, p: number) => {
    snap(o, sr, r, t, r.range(0.0003, 0.0011), a * 1.3);
    snap(o, sr, r, t, r.range(0.002, 0.006), a * 0.45, 0.25);
    for (const m of WOOD) ping(o, sr, t, f * p * m[0] * r.range(0.94, 1.06), tau * m[1], a * m[2] * r.range(0.3, 0.9));
  };
  hit(0.002, 1, 1);
  if (r.next() < 0.45) hit(0.002 + r.range(0.012, 0.075), r.range(0.4, 0.95), r.range(0.85, 1.35));
  if (r.next() < 0.25) hit(0.002 + r.range(0.08, 0.15), r.range(0.25, 0.5), r.range(1.1, 1.6));
  for (let k = r.int(9), t = 0.01; k > 0; k--) { t += r.range(0.004, 0.035); burst(o, sr, r, t, logRange(r, 2200, 9000), r.range(0.04, 0.22), false); }
  return finish(o, sr);
}
/** Flying spark: a dry tick and, now and then, its fizz. */
export function chispa(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.1), f = logRange(r, 2200, 6000);
  snap(o, sr, r, 0.001, 0.0002, 1); ping(o, sr, 0.001, f, 0.001, 0.8); ping(o, sr, 0.001, f * 1.7, 0.0007, 0.5);
  for (let k = r.int(14), t = 0.004; k > 0; k--) { t += r.range(0.001, 0.007); burst(o, sr, r, t, logRange(r, 5000, 12000), 0.14 * r.next(), false); }
  return finish(o, sr);
}
/** Fat drop on embers: instant "tss", grains thinning out as the drop boils away. */
export function gota(r: Rng, sr: number): Float32Array {
  const d = r.range(0.045, 0.13), o = buf(sr, d * 5 + 0.06), n = Math.round(d * 11000), f0 = r.range(5200, 7800);
  for (let k = 0; k < n; k++) {
    const t = 0.0015 - Math.log(1 - r.next() * 0.995) * d;
    burst(o, sr, r, t, clamp(f0 * Math.exp(r.gauss() * 0.36 - t * 1.6), 2500, 14000), heavy(r, 0.6) * Math.exp(-t / (d * 2)) * 0.1, false);
  }
  const h = white(r, sr, d * 4, (t) => Math.min(1, t / 0.0015) * Math.exp(-t / (d * 0.7)));
  biquad(h, sr, 'hp', 3200, 0.7); mix(o, h, 0.16);
  snap(o, sr, r, 0.001, 0.0005, 0.6); bubble(o, sr, 0.001, r.range(320, 560), 0.4, 0.005, 0.16);
  return finish(biquad(o, sr, 'hp', 260, 0.7), sr);
}
/** Cold wet meat meeting hot iron: grain burst over steam, 3 s, density and brightness falling. */
export function chirrido(r: Rng, sr: number): Float32Array {
  const sec = 3.2, o = buf(sr, sec), g = wander(r, sec, 13);
  const e: Env = (t) => Math.min(1, t / 0.018) * (0.7 * Math.exp(-t / 0.28) + 0.42 * Math.exp(-t / 1.0)) * Math.exp(0.45 * g(t));
  for (let k = 0; k < 11000; k++) {
    const t = r.next() ** 1.7 * sec;
    burst(o, sr, r, t, clamp(6800 * Math.exp(r.gauss() * 0.42 - t * 0.16), 2200, 15000), heavy(r, 0.75) * e(t) * 0.2, false);
  }
  const h = white(r, sr, sec, (t) => e(t) * Math.exp(-t / 0.7)); biquad(h, sr, 'hp', 1500, 0.6); biquad(h, sr, 'lp', 7000, 0.6); mix(o, h, 0.3);
  drive(finish(o, sr), 5);                                            // tame the loudest pops: it is the density that must hit, not the peaks
  return finish(mul(o, sr, pts([0, 1], [sec - 0.6, 1], [sec, 0])), sr);
}
function slapInto(o: Float32Array, sr: number, r: Rng, at: number, a: number): void {
  const b = buf(sr, 0.3);
  ping(b, sr, 0.002, r.range(82, 105), 0.034, 1.1); ping(b, sr, 0.002, r.range(165, 210), 0.02, 0.6); ping(b, sr, 0.003, r.range(310, 420), 0.011, 0.35);
  const w = white(r, sr, 0.16, (t) => Math.min(1, t / 0.0012) * Math.exp(-t / 0.016)); biquad(w, sr, 'bp', 850, 0.5); mix(b, w, 1.5, 60);
  for (let k = 0; k < 26; k++) bubble(b, sr, 0.006 + r.next() ** 2 * 0.09, logRange(r, 500, 2400), 0.5, 0.0022, 0.13 * r.next());
  mix(o, b, a, Math.floor(at * sr));
}
export function apoyar(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.36); slapInto(o, sr, r, 0, 1); slapInto(o, sr, r, r.range(0.028, 0.05), 0.4);   // one end lands first
  return finish(o, sr);
}
/** Flip: crust peeling off the bars, air, the other side landing. */
export function girar(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.72), peel = 0.17;
  for (let k = 0; k < 130; k++) { const x = Math.sqrt(r.next()); burst(o, sr, r, 0.004 + x * peel, logRange(r, 900, 5500), 0.13 * heavy(r, 0.6) * x, false); }
  const w = white(r, sr, 0.4, pts([0, 0], [0.16, 0.3], [0.26, 1], [0.38, 0])); biquad(w, sr, 'bp', 420, 0.6); mix(o, w, 0.16);
  slapInto(o, sr, r, 0.36, 1); slapInto(o, sr, r, 0.395, 0.35);
  return finish(o, sr);
}
/** Coarse salt from the fingers: dry crystals pattering in two or three shakes. */
export function sal(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.85), shakes = 2 + r.int(2);
  for (let s = 0; s < shakes; s++) {
    const t0 = 0.02 + s * r.range(0.2, 0.26), n = 90 + r.int(70);
    for (let k = 0; k < n; k++) {
      const t = t0 + Math.abs(r.gauss()) * 0.055 + r.next() * 0.05, f = logRange(r, 3800, 13000);
      ping(o, sr, t, f, r.range(1.5, 4) / (Math.PI * f), heavy(r, 0.7) * 0.3); if (r.next() < 0.3) ping(o, sr, t, r.range(500, 1100), 0.0009, 0.2 * r.next());
    }
    const rub = white(r, sr, 0.11, pts([0, 0], [0.03, 1], [0.1, 0])); biquad(rub, sr, 'bp', 2600, 0.8); mix(o, rub, 0.1, Math.floor(Math.max(0, t0 - 0.015) * sr));
  }
  return finish(o, sr);
}
/** Carving: serrated crust, quiet meat, board. */
export function cuchillo(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.25);
  for (let s = 0; s < 3; s++) {                                        // sawing strokes through the crust
    const t0 = 0.01 + s * 0.135, n = 130 - s * 30;
    for (let k = 0; k < n; k++) {
      const x = r.next(), f = logRange(r, 1100, 6500);
      burst(o, sr, r, t0 + x * 0.105, f, 0.22 * heavy(r, 0.8) * Math.sin(Math.PI * x) * (1 - s * 0.2), false);
    }
  }
  const crust = white(r, sr, 0.45, (t) => Math.abs(Math.sin((Math.PI * t) / 0.135)) * Math.exp(-t / 0.3)); biquad(crust, sr, 'bp', 2700, 0.6); mix(o, crust, 0.13);
  const soft = white(r, sr, 0.5, pts([0, 0], [0.1, 1], [0.32, 0.7], [0.48, 0])); biquad(soft, sr, 'lp', 700, 0.8); biquad(soft, sr, 'hp', 160, 0.7); mix(o, soft, 0.4, Math.floor(0.4 * sr));
  for (let k = 0; k < 22; k++) bubble(o, sr, 0.42 + r.next() * 0.4, logRange(r, 350, 1300), 0.4, 0.004, 0.09 * r.next());
  const T = 0.88;                                                     // blade meets the board
  strike(o, sr, r, T, [[255, 0.018, 0.9], [560, 0.013, 0.8], [1180, 0.007, 0.5], [2100, 0.004, 0.3]], 0.9);
  strike(o, sr, r, T, [[3350, 0.05, 0.05], [5480, 0.035, 0.035], [8200, 0.02, 0.02]], 1); snap(o, sr, r, T, 0.0012, 0.4, 0.5);
  return finish(o, sr);
}
/** Shovel: steel edge dragging on brick, grit under it, charcoal knocking about. */
export function pala(r: Rng, sr: number): Float32Array {
  const sec = 0.95, len = r.range(0.55, 0.72), o = buf(sr, sec), rough = wander(r, sec, 38);
  const v: Env = (t) => { const x = clamp(t / len); return Math.sin(Math.PI * Math.pow(x, 0.75)) ** 0.8 * Math.exp(0.6 * rough(t)); };
  const grit = white(r, sr, sec, v); biquad(grit, sr, 'hp', 900, 0.7); biquad(grit, sr, 'lp', 4800, 0.6); mix(o, grit, 0.14);
  const steel: Mode[] = [[1130, 0.02, 0.25], [2380, 0.016, 0.3], [3910, 0.012, 0.25], [5630, 0.008, 0.2]];
  for (let k = 0; k < 640; k++) {                                      // each grain of grit kicks the blade
    const t = r.next() * len, a = heavy(r, 0.8) * v(t) * 0.09;
    if (k % 6 === 0) strike(o, sr, r, t, steel, a, 0.01); else burst(o, sr, r, t, logRange(r, 1300, 7500), a, false);
  }
  const body = white(r, sr, sec, v); biquad(body, sr, 'bp', 240, 0.8); mix(o, body, 0.3);
  for (let k = 0; k < 34; k++) clink(o, sr, r, 0.03 + Math.pow(r.next(), 0.7) * (len + 0.12), logRange(r, 1700, 5200), 0.42 * heavy(r, 0.6), r.range(0.8, 2));
  return finish(o, sr);
}
/** Crank: pawl over the ratchet teeth, slack chain, dry iron bearing. About half a second of turning. */
export function manivela(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.72), step = r.range(0.092, 0.106);
  const pawl: Mode[] = [[1240, 0.012, 0.6], [2270, 0.016, 0.8], [3480, 0.012, 0.6], [5150, 0.009, 0.45], [7600, 0.005, 0.25]];
  for (let k = 0; k < 5; k++) {
    const t = 0.012 + k * step + r.range(-0.006, 0.006), a = r.range(0.75, 1);
    snap(o, sr, r, t, 0.0004, a * 0.7); strike(o, sr, r, t, pawl, a * 0.6); ping(o, sr, t, 310, 0.013, a * 0.55); ping(o, sr, t, 172, 0.02, a * 0.4);
    strike(o, sr, r, t + r.range(0.009, 0.016), pawl, a * 0.22, 0.06);
    for (let j = 0; j < 7; j++) { const f = logRange(r, 2600, 7800); ping(o, sr, t + r.next() * step, f, r.range(0.004, 0.013), 0.07 * r.next()); }
  }
  const cr = buf(sr, 0.6), f0 = r.range(150, 210), g = wander(r, 0.6, 14);     // stick-slip creak: a pulse train through iron resonances
  for (let t = 0.03; t < 0.5;) { const a = Math.sin((Math.PI * (t - 0.03)) / 0.47) * r.range(0.6, 1.1); ping(cr, sr, t, 870, 0.004, a); ping(cr, sr, t, 1610, 0.003, a * 0.8); ping(cr, sr, t, 2750, 0.002, a * 0.4); t += 1 / (f0 * (1 + 0.35 * g(t) + 0.5 * t)); }
  mix(o, cr, 0.13);
  return finish(o, sr);
}
export function tenazas(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.42), m: Mode[] = [[1870, 0.03, 0.7], [2930, 0.036, 0.9], [4720, 0.026, 0.6], [7150, 0.016, 0.4], [640, 0.008, 0.5]];
  const gap = r.range(0.085, 0.13);
  for (const [t, a] of [[0.002, 1], [0.002 + gap, 0.7], [0.009 + gap, 0.25]] as const) { snap(o, sr, r, t, 0.0003, a * 0.6); strike(o, sr, r, t, m, a * 0.6); }
  return finish(o, sr);
}
/** Breath over the embers, with the coals answering by the end. */
export function soplar(r: Rng, sr: number): Float32Array {
  const sec = 1.5, o = buf(sr, sec), g = wander(r, sec, 24), e = pts([0, 0], [0.16, 0.8], [0.45, 1], [0.85, 0.7], [1.2, 0]);
  const m = white(r, sr, sec, (t) => e(t) * Math.exp(0.4 * g(t))); biquad(m, sr, 'bp', 720, 0.7); mix(o, m, 1.3);
  const h = white(r, sr, sec, (t) => e(t) ** 1.7 * Math.exp(0.3 * g(t))); biquad(h, sr, 'bp', 2900, 0.6); mix(o, h, 0.38);
  const l = white(r, sr, sec, (t) => e(t) * Math.exp(g(t))); biquad(l, sr, 'lp', 190, 0.7); mix(o, l, 1.1);
  for (let k = 0; k < 30; k++) clink(o, sr, r, 0.3 + r.next() * 1.0, logRange(r, 2600, 7500), 0.11 * heavy(r, 0.5), 0.5);
  return finish(o, sr);
}
/** Fat catching fire: soft low "whoomp", roar opening up and settling. The sustained part is flareLoop. */
export function llamarada(r: Rng, sr: number): Float32Array {
  const sec = 1.5, o = buf(sr, sec), g = wander(r, sec, 14), src = white(r, sr, sec);
  const e = pts([0, 0], [0.09, 1], [0.3, 0.75], [0.8, 0.3], [1.45, 0]);
  let lo = 0, bp = 0;                                                 // state-variable filter swept by the flame front
  for (let i = 0; i < o.length; i++) {
    const t = i / sr, f = 130 + 900 * Math.exp(-(((t - 0.17) / 0.16) ** 2)) + 160 * Math.exp(-t), k = 2 * Math.sin((Math.PI * f) / sr);
    lo += k * bp; const hp = src[i]! - lo - 1.1 * bp; bp += k * hp; o[i] = (lo * 0.9 + bp * 0.5);
  }
  mul(o, sr, (t) => e(t) * Math.exp(0.45 * g(t)));
  ping(o, sr, 0.03, 62, 0.075, 0.22);
  const h = white(r, sr, sec, (t) => e(t) ** 2); biquad(h, sr, 'bp', 3600, 0.5); mix(o, h, 0.05);
  for (let k = 0; k < 60; k++) burst(o, sr, r, 0.05 + r.next() ** 1.6 * 1.2, logRange(r, 1900, 9000), 0.035 * heavy(r, 0.7), false);
  biquad(o, sr, 'hp', 40, 0.7);
  return finish(o, sr);
}
/** A log thrown in the basket: knock, second bounce against the iron, embers disturbed, sparks. */
export function leno(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.3), f = r.range(150, 190), log: Mode[] = [[f, 0.035, 1], [f * 2.4, 0.022, 0.8], [f * 4.3, 0.013, 0.5], [f * 7.1, 0.007, 0.3]];
  const iron: Mode[] = [[690, 0.06, 0.12], [1490, 0.05, 0.12], [2610, 0.035, 0.08]];
  for (const [t, a] of [[0.004, 1], [r.range(0.11, 0.16), 0.55], [r.range(0.24, 0.31), 0.22]] as const) { strike(o, sr, r, t, log, a, 0.12); strike(o, sr, r, t, iron, a); snap(o, sr, r, t, 0.003, a * 0.5, 0.3); }
  for (let k = 0; k < 26; k++) clink(o, sr, r, 0.03 + r.next() ** 1.5 * 0.7, logRange(r, 1600, 4800), 0.13 * heavy(r, 0.5));
  for (let k = 0; k < 70; k++) burst(o, sr, r, 0.05 + r.next() ** 1.4 * 1.1, logRange(r, 2400, 9500), 0.05 * heavy(r, 0.8), false);
  return finish(o, sr);
}
/** Burnt log giving way: a crunch and a trickle of charcoal. */
export function derrumbe(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 1.1);
  mix(o, scale(crujido(r, sr), 0.6)); ping(o, sr, 0.03, 120, 0.03, 0.5);
  for (let k = 0; k < 48; k++) clink(o, sr, r, 0.02 + r.next() ** 1.6 * 0.95, logRange(r, 1500, 5600), 0.3 * heavy(r, 0.7), r.range(0.6, 1.6));
  return finish(o, sr);
}
/** A handful of people clapping politely, each with their own hands and tempo. */
export function aplauso(r: Rng, sr: number): Float32Array {
  const sec = 4.2, o = buf(sr, sec);
  for (let p = 0; p < 4; p++) {
    const f = r.range(780, 1700), per = r.range(0.225, 0.31), a = r.range(0.45, 1), end = r.range(2.3, 3.6);
    for (let t = r.range(0.02, 0.45); t < end; t += per * (1 + r.gauss() * 0.035)) {
      const g = a * r.range(0.65, 1) * Math.min(1, (end - t) / 0.9);
      snap(o, sr, r, t, 0.0035, g * 0.5, 0.35); snap(o, sr, r, t, 0.0008, g * 0.35);
      ping(o, sr, t, f * r.range(0.93, 1.07), 0.0028, g * 0.7); ping(o, sr, t, f * 0.52, 0.004, g * 0.35); ping(o, sr, t, f * 1.9, 0.0015, g * 0.3);
    }
  }
  return finish(o, sr);
}
export function click(r: Rng, sr: number): Float32Array {
  const o = buf(sr, 0.09);
  strike(o, sr, r, 0.001, [[620, 0.008, 0.8], [1420, 0.005, 0.5], [2600, 0.0025, 0.25]], 1, 0.01); snap(o, sr, r, 0.001, 0.0003, 0.15, 0.5);
  return finish(o, sr);
}

/** Impulse response of a 9 x 7 m brick patio, open above: image-source early reflections plus a short diffuse tail. */
export function patioIR(r: Rng, sr: number): [Float32Array, Float32Array] {
  const sec = 0.85, L = 9, W = 7, src = [4.2, 1.0, 1.4], ear = [4.4, 1.6, 2.6];
  return [-0.09, 0.09].map((side) => {
    const o = buf(sr, sec);
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) for (let g = 0; g < 2; g++) {
      const order = Math.abs(i) + Math.abs(j) + g; if (!order || order > 5) continue;
      const x = (i & 1 ? (i + 1) * L - src[0]! : i * L + src[0]!) - ear[0]! - side, z = (j & 1 ? (j + 1) * W - src[2]! : j * W + src[2]!) - ear[2]!;
      const d = Math.hypot(x, z, (g ? -1 : 1) * src[1]! - ear[1]!), a = (0.74 ** order * (order % 2 ? 1 : -1)) / d, at = Math.floor((d / 343) * sr), sm = 0.75 ** order;
      let y = 0; for (let k = 0, v = 1; k < 60 && at + k < o.length; k++, v = 0) { y += sm * (v - y); o[at + k]! += a * y; }   // each bounce dulls the reflection
    }
    let z1 = 0;
    for (let i = Math.floor(sr * 0.012); i < o.length; i++) {
      const t = i / sr, lp = 0.12 + 0.5 * Math.exp(-t * 7);
      z1 += lp * (r.next() * 2 - 1 - z1); o[i]! += z1 * 0.05 * Math.min(1, (t - 0.012) / 0.03) * Math.exp(-t / 0.095);
    }
    for (let i = 0; i < 480; i++) o[o.length - 1 - i]! *= i / 480;
    return biquad(o, sr, 'hp', 120, 0.7);
  }) as [Float32Array, Float32Array];
}
