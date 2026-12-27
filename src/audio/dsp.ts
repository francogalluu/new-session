/** Offline DSP toolbox used to synthesise every buffer of the game. Plain arrays in, plain arrays out; no WebAudio here. */
import type { Rng } from '../shared/rng';

export type Env = (t: number) => number;
export const db = (d: number) => Math.pow(10, d / 20);
export const buf = (sr: number, sec: number) => new Float32Array(Math.max(1, Math.round(sr * sec)));
export const logRange = (r: Rng, a: number, b: number) => a * Math.pow(b / a, r.next());
/** Log-normal amplitude: many tiny events, a few loud ones. */
export const heavy = (r: Rng, sigma: number) => Math.exp(Math.min(r.gauss(), 2.2) * sigma);

/** Damped sine starting at zero phase (no onset step). Wraps around the end when `loop`. */
export function ping(o: Float32Array, sr: number, at: number, f: number, tau: number, amp: number, loop = false): void {
  if (f > sr * 0.47) return;
  const n = o.length, w = (2 * Math.PI * f) / sr, r = Math.exp(-1 / (tau * sr));
  const c = 2 * r * Math.cos(w), r2 = r * r;
  const len = Math.ceil(tau * sr * 6);
  let i = Math.floor(at * sr);
  if (loop) i = ((i % n) + n) % n; else if (i < 0 || i >= n) return;
  const m = Math.min(len, n - i);
  S1 = 0; S2 = -amp * Math.sin(w) / r;                                // seeds the recursion so that y[k] = amp * r^(k+1) * sin((k+1)w)
  ring(o, i, m, c, r2);
  if (loop && m < len) ring(o, 0, Math.min(len - m, n), c, r2);
}
let S1 = 0, S2 = 0;                                                   // resonator state carried across the loop point
function ring(o: Float32Array, i: number, m: number, c: number, r2: number): void {
  let y1 = S1, y2 = S2;
  for (const e = i + m; i < e; i++) { const y = c * y1 - r2 * y2; y2 = y1; y1 = y; o[i]! += y; }
  S1 = y1; S2 = y2;
}
/** Bubble: a damped sine whose pitch rises as the cavity closes. */
export function bubble(o: Float32Array, sr: number, at: number, f0: number, rise: number, tau: number, amp: number, loop = false): void {
  const n = o.length, len = Math.ceil(tau * sr * 6);
  const dec = Math.exp(-1 / (tau * sr));
  let i = Math.floor(at * sr), ph = 0, e = amp;
  if (!loop && (i < 0 || i + len >= n)) return;
  i = ((i % n) + n) % n;
  for (let k = 0; k < len; k++) {
    const x = k / (tau * sr);
    ph += (2 * Math.PI * f0 * (1 + rise * x)) / sr; e *= dec;
    o[i]! += e * Math.sin(ph) * (k < 24 ? k / 24 : 1);
    if (++i === n) i = 0;
  }
}
/** Struck object: inharmonic modes sharing one excitation. */
export function strike(o: Float32Array, sr: number, r: Rng, at: number, modes: readonly (readonly [number, number, number])[], amp: number, detune = 0.03, loop = false): void {
  const d = 1 + (r.next() * 2 - 1) * detune;
  for (const [f, tau, a] of modes) ping(o, sr, at, f * d * (1 + (r.next() - 0.5) * 0.012), tau * r.range(0.8, 1.2), a * amp * r.range(0.6, 1.2), loop);
}
/** Short noise burst: sharp attack, exponential decay, optional one-pole tilt (lp 0..1, 1 = white). */
export function snap(o: Float32Array, sr: number, r: Rng, at: number, tau: number, amp: number, lp = 1): void {
  const i0 = Math.floor(at * sr), len = Math.min(o.length - i0, Math.ceil(tau * sr * 7)), att = Math.max(3, sr * 0.00012);
  const dec = Math.exp(-1 / (tau * sr));
  let z = 0, e = amp;
  if (i0 < 0) return;
  for (let k = 0; k < len; k++) {
    z += lp * (r.next() * 2 - 1 - z);
    o[i0 + k]! += k < att ? (z * e * k) / att : z * e; e *= dec;
  }
}

export type FilterType = 'lp' | 'hp' | 'bp' | 'peak' | 'hs';
/** RBJ biquad in place. `loop` runs a warm-up pass so the filtered loop is seamless. */
export function biquad(o: Float32Array, sr: number, type: FilterType, f: number, q = 0.707, gainDb = 0, loop = false): Float32Array {
  const w = (2 * Math.PI * Math.min(f, sr * 0.48)) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0 = 1, b1 = 0, b2 = 0, a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  if (type === 'lp') { b0 = b2 = (1 - c) / 2; b1 = 1 - c; }
  else if (type === 'hp') { b0 = b2 = (1 + c) / 2; b1 = -(1 + c); }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; }
  else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
  else {
    const s = 2 * Math.sqrt(A) * al;
    b0 = A * (A + 1 + (A - 1) * c + s); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - s);
    a0 = A + 1 - (A - 1) * c + s; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - s;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  const n = o.length;
  if (loop) for (let i = Math.max(0, n - Math.floor(sr * 0.25)); i < n; i++) {
    const x = o[i]!, y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y;
  }
  for (let i = 0; i < n; i++) {
    const x = o[i]!, y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; o[i] = y;
  }
  return o;
}
/** White noise. The stream is a cheap LCG keyed by the seeded Rng: millions of samples are needed and spectral flatness is enough. */
export function white(r: Rng, sr: number, sec: number, env?: Env): Float32Array {
  const o = buf(sr, sec), n = o.length;
  let x = (r.next() * 4294967296) | 0;
  if (!env) { for (let i = 0; i < n; i++) { x = (Math.imul(x, 1664525) + 1013904223) | 0; o[i] = x * 4.656612873e-10; } return o; }
  let a = env(0);                                                     // envelopes are slow: evaluated every 48 samples, interpolated between
  for (let i = 0; i < n; i += 48) {
    const b = env((i + 48) / sr), m = Math.min(48, n - i), d = (b - a) / 48;
    for (let k = 0; k < m; k++) { x = (Math.imul(x, 1664525) + 1013904223) | 0; o[i + k] = x * 4.656612873e-10 * (a + d * k); }
    a = b;
  }
  return o;
}
export function mul(o: Float32Array, sr: number, env: Env): Float32Array {
  let a = env(0);
  for (let i = 0; i < o.length; i += 32) {
    const b = env((i + 32) / sr), m = Math.min(32, o.length - i);
    for (let k = 0; k < m; k++) o[i + k]! *= a + ((b - a) * k) / 32;
    a = b;
  }
  return o;
}
export function mix(o: Float32Array, src: Float32Array, g = 1, at = 0): Float32Array {
  const n = Math.min(src.length, o.length - at);
  for (let i = 0; i < n; i++) o[at + i]! += src[i]! * g;
  return o;
}
/** Smooth periodic random curve, about -1..1, `rate` knots per second, period `sec`. */
export function wander(r: Rng, sec: number, rate: number): Env {
  const n = Math.max(3, Math.round(sec * rate)), k = Array.from({ length: n }, () => r.next() * 2 - 1);
  return (t) => {
    const x = (((t / sec) % 1) + 1) % 1 * n, i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
    return k[i % n]! * (1 - u) + k[(i + 1) % n]! * u;
  };
}
/** Attack/decay envelope from breakpoints [time, value], smoothstepped. */
export function pts(...p: [number, number][]): Env {
  return (t) => {
    if (t <= p[0]![0]) return p[0]![1];
    for (let i = 1; i < p.length; i++) if (t < p[i]![0]) {
      const [a, va] = p[i - 1]!, [b, vb] = p[i]!, x = (t - a) / (b - a);
      return va + (vb - va) * x * x * (3 - 2 * x);
    }
    return p[p.length - 1]![1];
  };
}
export function scale(o: Float32Array, g: number): Float32Array { for (let i = 0; i < o.length; i++) o[i]! *= g; return o; }
/** Remove DC and set the RMS level. */
export function toRms(o: Float32Array, v: number): Float32Array {
  const n = o.length; let s = 0, q = 0;
  for (let i = 0; i < n; i++) { const x = o[i]!; s += x; q += x * x; }
  s /= n; const g = v / (Math.sqrt(Math.max(0, q / n - s * s)) + 1e-9);
  for (let i = 0; i < n; i++) o[i] = (o[i]! - s) * g;
  return o;
}
/** Soft saturation. */
export function drive(o: Float32Array, g: number): void { for (let i = 0; i < o.length; i++) { const x = o[i]! * g; o[i] = x / Math.sqrt(1 + x * x); } }
/** One feed-forward reflection, in place. */
export function echo(o: Float32Array, k: number, g: number): void { for (let i = o.length - 1; i >= k; i--) o[i]! += o[i - k]! * g; }
/** Peak-normalise a one-shot, take out what is below 20 Hz (it moves no air and eats headroom) and guarantee silent ends. */
export function finish(o: Float32Array, sr: number, peak = 0.9): Float32Array {
  const a = 1 - 125.7 / sr; for (let i = 0, x = 0, y = 0; i < o.length; i++) { const v = o[i]!; y = a * (y + v - x); x = v; o[i] = y; }
  const fo = Math.min(o.length >> 2, Math.floor(sr * 0.012)), n = o.length;
  for (let i = 0; i < fo; i++) o[n - 1 - i]! *= i / fo;
  for (let i = 0; i < 12; i++) o[i]! *= i / 12;
  let m = 1e-9; for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(o[i]!));
  return scale(o, peak / m);
}
