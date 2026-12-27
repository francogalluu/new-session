/**
 * The family talking without words: a small formant voice reads the Spanish line, so rhythm, vowels, hisses and the tune of a question are the line's own
 * and everybody hears who is speaking; the articulation is blurred on purpose, so nobody expects to understand it.
 */
import { clamp, lerp, Rng } from '../shared/rng';
import { biquad, buf, mul } from './dsp';

/** f0 Hz, syllables a second, vocal tract scale (1 = adult male, higher = shorter), breath 0..1, slow wobble of the pitch. */
export interface Speaker { f0: number; rate: number; tract: number; breath: number; wobble?: number; }
export const SPEAKERS: Record<string, Speaker> = {
  abuela: { f0: 198, rate: 5.2, tract: 1.12, breath: 0.45, wobble: 0.03 }, vieja: { f0: 190, rate: 6.4, tract: 1.13, breath: 0.2 }, caro: { f0: 218, rate: 7.2, tract: 1.17, breath: 0.25 },
  viejo: { f0: 100, rate: 4.9, tract: 0.96, breath: 0.25, wobble: 0.012 }, ruben: { f0: 114, rate: 6.4, tract: 0.98, breath: 0.15 }, tincho: { f0: 136, rate: 7.4, tract: 1.01, breath: 0.12 }, primo: { f0: 285, rate: 7.6, tract: 1.34, breath: 0.2 },
  cacho: { f0: 92, rate: 5.9, tract: 0.93, breath: 0.2 },
};
export const VOICE_SR = 24000;
/** First three formants of the Spanish vowels, adult male, Hz. */
const VOWEL: Record<string, readonly [number, number, number]> = { a: [730, 1280, 2500], e: [470, 1850, 2550], i: [300, 2200, 2950], o: [490, 920, 2450], u: [330, 760, 2350] };
/** [seconds, voicing, hiss level, hiss Hz, F1 pull]: what the mouth does between two vowels. */
const CONS: Record<string, readonly [number, number, number, number, number]> = {
  s: [0.085, 0, 0.50, 6200, 0], '$': [0.09, 0.15, 0.62, 3300, 0] /* the River Plate ll/y */, j: [0.07, 0, 0.26, 1700, 0], f: [0.07, 0, 0.16, 5200, 0],
  p: [0.075, 0, 0.10, 1200, 0.3], t: [0.07, 0, 0.18, 4200, 0.3], k: [0.075, 0, 0.18, 2100, 0.3], '%': [0.10, 0, 0.55, 3600, 0.2] /* ch */,
  m: [0.065, 0.42, 0, 0, 0.75], n: [0.055, 0.45, 0, 0, 0.7], l: [0.05, 0.6, 0, 0, 0.35], r: [0.03, 0.35, 0, 0, 0.3], b: [0.05, 0.4, 0, 0, 0.6], d: [0.045, 0.45, 0, 0, 0.5], g: [0.05, 0.42, 0, 0, 0.5],
};
export interface Phone { c: string; vowel: boolean; stress: boolean; }
/** Spelling to sounds, River Plate style. At most `most` vowels: a long line is a gist, not a recital. */
export function phones(text: string, most = 18): Phone[] {
  let s = text.toLowerCase().replace(/[áéíóú]/g, (c) => c.normalize('NFD')[0]! + "'").replace(/ü/g, 'w').normalize('NFC').replace(/ñ/g, 'n').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/ch/g, '%').replace(/ll/g, '$').replace(/qu(?=[ei])/g, 'k').replace(/w/g, 'u').replace(/h/g, '').replace(/c(?=[ei])|z/g, 's').replace(/g(?=[ei])/g, 'j').replace(/gu(?=[ei])/g, 'g').replace(/x/g, 'ks').replace(/[cq]/g, 'k').replace(/v/g, 'b').replace(/rr/g, 'r').replace(/y(?![aeiou])/g, 'i').replace(/y/g, '$');
  const out: Phone[] = []; let n = 0;
  for (const c of s) {
    if (c === "'") { const p = out[out.length - 1]; if (p) p.stress = true; continue; }
    if ('aeiou'.includes(c)) { if (++n > most) break; out.push({ c, vowel: true, stress: false }); }
    else if (CONS[c]) out.push({ c, vowel: false, stress: false }); else if (/[.,;:?!]/.test(c)) { if (out.length && out[out.length - 1]!.c !== ',') out.push({ c: ',', vowel: false, stress: false }); }
  }
  while (out.length && out[out.length - 1]!.c === ',') out.pop();
  return out;
}
interface Key { t: number; f0: number; av: number; ah: number; hz: number; f: readonly [number, number, number]; }

/** One line as sound: mono, VOICE_SR, active speech at 0.1 RMS. Empty when the line has nothing to pronounce. */
export function murmur(v: Speaker, text: string, r: Rng, sr = VOICE_SR): Float32Array {
  const P = phones(text), ask = /\?\s*$/.test(text), shout = /!/.test(text), N = P.filter((p) => p.vowel).length; if (!N) return new Float32Array(0);
  const K: Key[] = [], mid = [520, 1450, 2500] as const, blur = 0.22; let t = 0.03, k = 0, last = VOWEL.a!, phrase = 0;
  const push = (dt: number, f0: number, av: number, ah: number, hz: number, f: readonly [number, number, number]) => { t += dt; K.push({ t, f0, av, ah, hz, f }); };
  const tune = (x: number, up: number) => v.f0 * (shout ? 1.16 : 1) * (1 + 0.10 * (1 - x) - 0.10 * x - 0.05 * Math.min(1, phrase) + (ask && x > 0.72 ? 0.42 * ((x - 0.72) / 0.28) : 0) + up);
  K.push({ t: 0, f0: v.f0, av: 0, ah: 0, hz: 2000, f: last });
  P.forEach((p, i) => {
    const x = k / Math.max(1, N - 1), next = P.slice(i + 1).find((q) => q.vowel), near = VOWEL[next?.c ?? p.c] ?? last;
    if (p.vowel) {
      const F = VOWEL[p.c]!, f = [0, 1, 2].map((j) => lerp(F[j]!, mid[j]!, blur + (p.stress ? -0.1 : 0)) * v.tract) as unknown as [number, number, number], end = !next || P[i + 1]?.c === ',';
      const d = (0.62 / v.rate) * r.range(0.78, 1.2) * (p.stress ? 1.3 : 1) * (end ? 1.55 : 1), up = (p.stress ? 0.09 : 0) + (r.next() - 0.5) * 0.07, a = (p.stress ? 1.15 : r.range(0.72, 1)) * (end && !ask && !shout ? 0.8 : 1);
      push(0.022, tune(x, up), a, 0, 2000, f); push(d * 0.6, tune(x, up * 0.7), a * 0.92, 0, 2000, f); push(d * 0.4, tune(x, up * 0.2), a * (end ? 0.25 : 0.7), 0, 2000, f); last = f; k++;
    } else if (p.c === ',') { push(0.05, tune(x, 0), 0, 0, 2000, last); push(r.range(0.12, 0.2), tune(x, 0.06), 0, 0, 2000, last); phrase++; }
    else {
      const [d0, av, ah, hz, pull] = CONS[p.c]!, d = d0 * r.range(0.8, 1.2) * (6.2 / (v.rate + 1) * 0.3 + 0.7), F = [lerp(last[0], 260, pull), lerp(last[1], near[1] * v.tract, 0.5), lerp(last[2], near[2] * v.tract, 0.5)] as const, stop = 'ptk%'.includes(p.c);
      push(0.016, tune(x, -0.03), av, stop ? 0 : ah, hz, F); if (stop) { push(d * 0.55, tune(x, 0), 0, 0, hz, F); push(0.004, tune(x, 0), 0, ah * 1.5, hz, F); push(p.c === '%' ? 0.05 : 0.012, tune(x, 0), 0, ah * 0.6, hz, F); } else push(d - 0.016, tune(x, -0.02), av, ah, hz, F);
    }
  });
  push(0.06, v.f0 * (ask ? 1.35 : 0.82), 0, 0, 2000, last); t += 0.05;
  return render(v, K, t, r, sr);
}

/** Glottal pulses through a cascade of resonators, plus one band of noise for the consonants. Control values move every 32 samples. */
function render(v: Speaker, K: Key[], sec: number, r: Rng, sr: number): Float32Array {
  const o = buf(sr, sec), n = o.length, B = 32, form = [0, 0, 0, 3500 * v.tract, 4600 * v.tract], bw = [85, 110, 170, 260, 400], a = new Float64Array(5), b = new Float64Array(5), c = new Float64Array(5), y1 = new Float64Array(5), y2 = new Float64Array(5);
  let ph = 0, per = 1 / v.f0, shim = 1, seg = 0, av0 = 0, ah0 = 0, h1 = 0, h2 = 0, x = (r.next() * 4294967296) | 0;
  const wob = r.next() * 6;
  for (let i = 0; i < n; i += B) {
    const t = i / sr; while (seg < K.length - 2 && t >= K[seg + 1]!.t) seg++;
    const p = K[seg]!, q = K[Math.min(K.length - 1, seg + 1)]!, u = clamp((t - p.t) / Math.max(1e-4, q.t - p.t)), e = u * u * (3 - 2 * u), f0 = lerp(p.f0, q.f0, u) * (1 + (v.wobble ?? 0.004) * Math.sin(33 * t + wob));
    const av = lerp(p.av, q.av, e), ah = lerp(p.ah, q.ah, e), hz = q.ah > p.ah ? q.hz : p.hz, m = Math.min(B, n - i);
    for (let j = 0; j < 5; j++) { const F = j < 3 ? lerp(p.f[j as 0]!, q.f[j as 0]!, e) : form[j]!, R = Math.exp((-Math.PI * bw[j]! * v.tract) / sr), w = (2 * Math.PI * Math.min(F, sr * 0.45)) / sr; b[j] = 2 * R * Math.cos(w); c[j] = -R * R; a[j] = 1 - b[j]! - c[j]!; }
    const w = (2 * Math.PI * hz) / sr, R = 0.90, hb = 2 * R * Math.cos(w), hc = -R * R;
    for (let k = 0; k < m; k++) {
      const z = k / B, A = av0 + (av - av0) * z, H = ah0 + (ah - ah0) * z; x = (Math.imul(x, 1664525) + 1013904223) | 0; const noise = x * 4.656612873e-10;
      ph += 1 / (sr * per); if (ph >= 1) { ph -= 1; per = (1 / f0) * (1 + 0.012 * (r.next() * 2 - 1)); shim = 1 + 0.08 * (r.next() * 2 - 1); }
      // derivative of a Rosenberg pulse: slow opening, quick closing, then shut
      let s = ph < 0.42 ? 0.5 * Math.sin((Math.PI * ph) / 0.42) : ph < 0.60 ? -1.15 * Math.sin((Math.PI * 0.5 * (ph - 0.42)) / 0.18) : 0; s = (s * shim + noise * v.breath * (ph < 0.6 ? 0.22 : 0.06)) * A;
      for (let j = 0; j < 5; j++) { const y = a[j]! * s + b[j]! * y1[j]! + c[j]! * y2[j]!; y2[j] = y1[j]!; y1[j] = y; s = y; }
      const h = noise * (1 - R) + hb * h1 + hc * h2; h2 = h1; h1 = h; o[i + k] = s + (h - h2) * H * 0.55;
    }
    av0 = av; ah0 = ah;
  }
  biquad(o, sr, 'hp', 110, 0.7); biquad(o, sr, 'hs', 1700, 0.7, 8);
  let e = 0, m = 0; for (let i = 0; i + 240 <= n; i += 240) { let s = 0; for (let k = 0; k < 240; k++) s += o[i + k]! ** 2; if (s > 240 * 1e-7) { e += s; m += 240; } }   // level of the speech itself, not of the pauses
  const g = 0.1 / Math.sqrt(e / Math.max(1, m) + 1e-12); for (let i = 0; i < n; i++) o[i] = Math.tanh(o[i]! * g * 1.4) / 1.4;
  return mul(o, sr, (t) => Math.min(1, t / 0.01, Math.max(0, sec - 0.006 - t) / 0.03));
}
