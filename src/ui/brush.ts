/**
 * Sign-painter brush: every hand-lettered word in the UI is painted by this file, so it looks the same on every OS.
 * Glyphs are single strokes (centre lines); a flat brush model gives them thickness, taper and a little human wobble.
 */
import { hash3 } from '../shared/rng';

export type Pt = [number, number];
export interface BrushOpts {
  width: number;              // full brush width in local units
  angle?: number;             // flat-brush angle (rad)
  contrast?: number;          // 0 = round pen, 1 = flat brush
  taperIn?: number;           // 0..1 fraction of the stroke that swells in
  taperOut?: number;          // 0..1 fraction of the stroke that thins out
  wobble?: number;            // edge irregularity in units
  seed?: number;
  warp?: (p: Pt) => Pt;
  profile?: (t: number) => number; // extra width multiplier along the stroke
}

const f1 = (n: number) => (Math.round(n * 10) / 10).toString();

/** Centripetal-ish Catmull-Rom through the points. */
export function spline(pts: readonly Pt[], step = 4): Pt[] {
  if (pts.length === 2) {
    const [a, b] = pts as [Pt, Pt];
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (step * 2)));
    return Array.from({ length: n + 1 }, (_, i): Pt => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
  }
  const first = pts[0]!, last = pts[pts.length - 1]!;
  const closed = first[0] === last[0] && first[1] === last[1];
  const at = (i: number): Pt => {
    if (i < 0) return closed ? pts[pts.length - 2]! : [2 * first[0] - pts[1]![0], 2 * first[1] - pts[1]![1]];
    if (i >= pts.length) return closed ? pts[1]! : [2 * last[0] - pts[pts.length - 2]![0], 2 * last[1] - pts[pts.length - 2]![1]];
    return pts[i]!;
  };
  const out: Pt[] = [first];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const n = Math.max(3, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const q = (j: 0 | 1) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3);
      out.push([q(0), q(1)]);
    }
  }
  return out;
}

/** Outline of one brush stroke as an SVG path. All strokes wind the same way, so they can share one nonzero path. */
export function stroke(pts: readonly Pt[], o: BrushOpts): string {
  const c = spline(pts), n = c.length;
  const ang = o.angle ?? -0.6, con = o.contrast ?? 0.4, tin = o.taperIn ?? 0, tout = o.taperOut ?? 0, wob = o.wobble ?? 0, seed = o.seed ?? 1;
  const L: Pt[] = [], R: Pt[] = [];
  const loop = n > 8 && c[0]![0] === c[n - 1]![0] && c[0]![1] === c[n - 1]![1];
  for (let i = 0; i < n; i++) {
    const a = c[i > 0 ? i - 1 : loop ? n - 2 : 0]!, b = c[i < n - 1 ? i + 1 : loop ? 1 : n - 1]!, p = c[i]!;
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const t = i / (n - 1);
    const flat = Math.abs(dx * Math.sin(ang) - dy * Math.cos(ang));
    let w = o.width * (1 - con + con * flat);
    if (tin > 0 && t < tin) w *= Math.sqrt(Math.max(0.03, t / tin));
    if (tout > 0 && t > 1 - tout) w *= Math.max(0.05, Math.pow((1 - t) / tout, 0.75));
    if (o.profile) w *= o.profile(t);
    const j1 = wob * (hash3(i >> 1, 1, 0, seed) - 0.5), j2 = wob * (hash3(i >> 1, 2, 0, seed) - 0.5);
    let l1: Pt = [p[0] - dy * (w / 2 + j1), p[1] + dx * (w / 2 + j1)], r1: Pt = [p[0] + dy * (w / 2 + j2), p[1] - dx * (w / 2 + j2)];
    if (o.warp) { l1 = o.warp(l1); r1 = o.warp(r1); }
    L.push(l1); R.push(r1);
  }
  let d = '';
  for (let i = 0; i < n; i++) d += (i ? 'L' : 'M') + f1(L[i]![0]) + ' ' + f1(L[i]![1]);
  for (let i = n - 1; i >= 0; i--) d += 'L' + f1(R[i]![0]) + ' ' + f1(R[i]![1]);
  return d + 'Z';
}

export const P = (s: string): Pt[] => s.trim().split(/\s+/).map((q) => q.split(',').map(Number) as Pt);

/* Cap height 100, y down, baseline at 100. "width|stroke;stroke". */
const O = '32,5 12,18 5,50 12,83 32,96 52,83 59,50 52,18 32,5';
const G: Record<string, string> = {
  A: '64|30,3 3,97;30,3 61,97;13,66 52,63', B: '54|9,3 9,97;5,6 32,6 45,17 42,35 28,46 9,48;26,47 47,56 51,74 41,91 5,95',
  C: '56|54,22 43,6 25,5 9,25 5,54 14,85 33,96 55,82', D: '62|9,3 9,97;4,6 30,7 51,23 58,50 49,79 29,93 4,95',
  E: '48|9,3 9,97;7,6 46,4;9,48 40,46;7,95 48,93', F: '46|9,3 9,98;7,6 47,4;9,50 40,48',
  G: '62|55,20 42,5 23,6 8,28 5,57 17,88 38,96 54,85;55,96 55,57;36,57 61,55', H: '60|9,3 9,97;52,3 52,97;9,51 52,48',
  I: '18|9,3 9,97', J: '44|37,3 37,68 29,91 15,95 2,80', K: '56|9,3 9,97;51,3 11,55;24,42 56,97',
  L: '46|9,3 9,96;7,95 47,92', M: '78|5,97 14,3;14,3 38,72;38,72 62,3;62,3 72,97', N: '62|9,97 9,3;9,3 53,97;53,97 53,3',
  O: '64|' + O, P: '52|9,3 9,97;5,6 32,6 47,18 45,39 30,53 9,55', Q: '64|' + O + ';36,72 62,104',
  R: '56|9,3 9,97;5,6 32,6 46,17 44,37 30,50 9,53;25,52 55,97', S: '52|48,18 35,5 17,7 8,23 16,41 36,54 47,72 39,91 20,96 2,82',
  T: '54|1,7 54,4;28,6 28,97', U: '60|9,3 9,64 17,89 31,96 45,88 52,64 52,3', V: '58|3,3 29,97;29,97 56,3',
  W: '84|3,3 22,97;22,97 42,26;42,26 62,97;62,97 81,3', X: '56|4,3 53,97;51,3 3,97', Y: '54|3,3 28,52;53,3 28,52 23,97',
  Z: '54|5,7 50,5;50,5 4,95;4,95 53,93',
  '0': '56|28,5 11,18 5,50 11,83 28,96 45,83 51,50 45,18 28,5', '1': '34|4,24 23,4;23,4 23,97', '2': '52|5,25 17,7 34,6 45,22 39,45 6,93;5,94 51,92',
  '3': '50|6,12 24,4 42,14 40,33 20,46;20,46 43,53 47,75 34,94 14,95 2,82', '4': '56|36,3 4,68;4,68 55,66;41,38 41,98',
  '5': '50|45,5 12,6;12,6 9,46;9,46 28,39 45,52 45,77 30,95 4,87', '6': '52|42,6 21,23 7,53 8,79 24,96 42,87 47,69 36,53 19,55 8,71',
  '7': '50|3,6 48,5;48,5 19,97', '8': '52|26,48 9,34 11,13 26,4 42,13 41,34 26,48 7,63 6,84 25,96 45,84 44,63 26,48', '9': '52|45,31 33,48 15,46 7,28 16,8 34,5 45,20 44,50 33,83 17,96',
  '.': '18|7,92 10,95', ',': '18|10,90 5,110', ':': '18|8,34 10,38;8,86 10,90', '…': '58|7,92 10,95;27,92 30,95;47,92 50,95',
  '!': '20|10,3 9,68;8,92 10,95', '¡': '20|10,8 11,11;10,34 11,102', '?': '46|4,22 16,6 34,7 42,24 34,42 21,53 20,70;18,92 21,95',
  '¿': '46|27,6 30,9;27,32 26,50 12,62 4,78 12,96 30,99 42,84', '-': '36|5,54 32,52', '+': '46|5,54 42,52;24,34 23,74', '×': '46|6,40 41,88;40,38 6,90',
  '/': '44|40,0 4,100', '"': '30|8,3 7,24;22,3 21,24', "'": '16|9,3 7,24', '(': '28|24,-2 9,22 6,52 11,84 25,106', ')': '28|5,-2 19,22 22,52 17,84 4,106', '°': '30|15,3 5,13 14,24 25,14 15,3',
};
const ACUTE: Record<string, [string, string]> = {
  'Á': ['A', '28,-10 42,-27'], 'É': ['E', '22,-10 36,-27'], 'Í': ['I', '6,-10 20,-27'], 'Ó': ['O', '28,-10 42,-27'], 'Ú': ['U', '26,-10 40,-27'],
  'Ü': ['U', '18,-14 20,-11;40,-14 42,-11'], 'Ñ': ['N', '14,-10 24,-19 37,-12 48,-21'],
};
const KERN: Record<string, number> = { LA: 4, LT: -14, LY: -12, AT: -9, TA: -11, AV: -10, VA: -10, AY: -9, YA: -11, PA: -9, FA: -9, RT: -4, TO: -5, LO: -4, AC: -3, 'A ': -6, ' A': -6, OA: -4, DA: -5, TI: 1 };

export interface Painted { d: string; w: number }
/** Paint a string in caps. Returns a path in units where the cap height is 100. */
export function paint(text: string, weight = 15, seed = 7): Painted {
  const T = text.toUpperCase();
  let x = 4, d = '';
  for (let i = 0; i < T.length; i++) {
    let ch = T[i]!;
    if (ch === ' ') { x += 34; continue; }
    if (ch === '“' || ch === '”') ch = '"';
    let extra = '';
    const a = ACUTE[ch]; if (a) { ch = a[0]; extra = a[1]; }
    const g = G[ch] ?? G['?']!;
    const [ws, ss] = g.split('|') as [string, string];
    const s0 = seed + i * 31 + ch.charCodeAt(0);
    const r = (k: number) => hash3(i, k, ch.charCodeAt(0), seed) - 0.5;
    const rot = r(1) * 0.045, by = r(2) * 4.5, sc = 1 + r(3) * 0.05, ox = x;
    const warp = (p: Pt): Pt => {
      const px = (p[0] - 25) * sc, py = (p[1] - 100) * sc;
      return [ox + 25 + px * Math.cos(rot) - py * Math.sin(rot) - (p[1] - 100) * 0.075, 100 + by + px * Math.sin(rot) + py * Math.cos(rot)];
    };
    const all = (ss + (extra ? ';' + extra : '')).split(';');
    all.forEach((st, k) => {
      const pts = P(st).map((p, m): Pt => [p[0] + (hash3(i, k * 9 + m, 5, seed) - 0.5) * 2.4, p[1] + (hash3(i, k * 9 + m, 6, seed) - 0.5) * 2.4]);
      if (st.startsWith(O.slice(0, 6)) && pts.length > 7) pts[pts.length - 1] = [pts[0]![0] + 2, pts[0]![1] - 1.5]; // brush overlap where the loop closes
      const dot = pts.length === 2 && Math.hypot(pts[1]![0] - pts[0]![0], pts[1]![1] - pts[0]![1]) < 9;
      if (dot) { const [m] = pts as [Pt, Pt], h = weight * 0.55; pts[0] = [m[0] - 1, m[1] + 3 - h]; pts[1] = [m[0] + 2, m[1] + 3 + h]; }
      d += stroke(pts, { width: dot ? weight * 1.25 : weight, contrast: dot ? 0 : 0.42, angle: -0.5, wobble: 1.3, seed: s0 + k, warp, profile: dot ? undefined : (t) => 1.06 - 0.16 * Math.sin(t * Math.PI) - 0.1 * t });
    });
    x += Number(ws) * sc + 13 + (weight - 13) * 0.6 + (KERN[ch + (T[i + 1] ?? '')] ?? 0);
  }
  return { d, w: x };
}

const NS = 'http://www.w3.org/2000/svg';
export function svgEl<K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const k in at) e.setAttribute(k, String(at[k]));
  return e;
}
/** Hand-painted text as wrapping inline SVG words plus the real text for screen readers. */
export function lettering(text: string, weight = 15, seed = 7): HTMLSpanElement {
  const wrap = document.createElement('span');
  wrap.className = 'eh-b';
  const sr = document.createElement('span'); sr.className = 'eh-sr'; sr.textContent = text; wrap.append(sr);
  const words = text.split(' ').filter(Boolean);
  words.forEach((word, i) => {
    const p = paint(word, weight, seed + i * 13);
    const s = svgEl('svg', { viewBox: `-6 -30 ${f1(p.w + 6)} 150`, 'aria-hidden': 'true', focusable: 'false' });
    s.style.width = ((p.w + 6) / 100).toFixed(3) + 'em';
    s.append(svgEl('path', { d: p.d }));
    wrap.append(s);
    if (i < words.length - 1) wrap.append(document.createTextNode(' '));
  });
  return wrap;
}
