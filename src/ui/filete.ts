/** Fileteado porteño, restrained: the EL ASADOR sign and the painted ornaments. Everything is brush strokes. */
import { hash3 } from '../shared/rng';
import { paint, stroke, svgEl, P, type Pt } from './brush';

interface S { p: string; w: number; k: 'stem' | 'leg' | 'thin' | 'round' | 'spur' }
interface Gl { w: number; s: S[] }
const stem = (x: number, y0 = 0, y1 = 200, w = 46): S => ({ p: `${x},${y0} ${x},${(y0 + y1) / 2} ${x},${y1}`, w, k: 'stem' });
/* cap height 200 */
const SIGN: Record<string, Gl> = {
  A: { w: 172, s: [{ p: '88,2 56,100 20,199', w: 25, k: 'stem' }, { p: '84,2 116,100 150,199', w: 52, k: 'stem' }, { p: '40,136 72,150 116,130', w: 17, k: 'thin' }] },
  S: { w: 158, s: [{ p: '136,62 124,24 90,5 48,18 34,58 64,92 110,116 134,150 114,188 70,196 38,176 28,136', w: 44, k: 'round' }] },
  D: { w: 178, s: [stem(34), { p: '10,8 60,8 112,24 142,68 142,132 112,176 60,192 10,192', w: 50, k: 'round' }] },
  O: { w: 182, s: [{ p: '92,5 44,32 28,100 44,168 92,195 140,168 156,100 140,32 92,5', w: 50, k: 'round' }] },
  R: { w: 168, s: [stem(34), { p: '10,8 62,8 108,20 126,54 108,90 66,104 30,104', w: 45, k: 'round' }, { p: '58,100 96,120 118,166 160,197', w: 42, k: 'leg' }] },
  E: { w: 132, s: [stem(34), { p: '10,8 70,9 116,8', w: 19, k: 'thin' }, { p: '10,192 70,191 122,192', w: 19, k: 'thin' }, { p: '30,100 62,100 92,100', w: 17, k: 'thin' }, { p: '116,2 113,26 108,48', w: 19, k: 'spur' }, { p: '112,152 118,176 124,198', w: 19, k: 'spur' }, { p: '92,74 90,100 92,126', w: 17, k: 'spur' }] },
  L: { w: 128, s: [stem(34), { p: '10,192 70,191 118,192', w: 19, k: 'thin' }, { p: '104,142 114,170 122,198', w: 22, k: 'spur' }] },
};
const shape = (s: S, warp: (p: Pt) => Pt): string => stroke(P(s.p), {
  width: s.w, warp,
  angle: s.k === 'round' ? (s.p.startsWith('136') ? -0.75 : 0) : 0,
  contrast: s.k === 'round' ? 0.6 : 0,
  taperIn: s.k === 'spur' ? 0.5 : 0, taperOut: s.k === 'spur' ? 0.5 : 0,
  profile: s.k === 'leg' ? (t) => 0.8 + 0.2 * t + 0.35 * Math.pow(t, 9) : s.k === 'stem' ? (t) => 0.9 + 0.62 * Math.pow(Math.abs(2 * t - 1), 6) : s.p.startsWith('136') ? (t) => 1 + 0.55 * Math.pow(Math.abs(2 * t - 1), 14) : undefined,
});
/** The painter's "brillo": a pale stroke riding the upper-left edge plus a dot. */
function shine(s: S, warp: (p: Pt) => Pt): string {
  if (s.k === 'spur' || s.k === 'thin' || s.w < 30) return '';
  const pts = P(s.p), off = s.w * 0.24;
  const at = (t: number): Pt => {
    const f = t * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), u = f - i, a = pts[i]!, b = pts[i + 1]!;
    return [a[0] + (b[0] - a[0]) * u - off, a[1] + (b[1] - a[1]) * u - (s.k === 'round' ? off * 0.35 : 0)];
  };
  const run = (a: number, b: number, w: number) => stroke([0, 0.25, 0.5, 0.75, 1].map((q) => at(a + (b - a) * q)), { width: w, contrast: 0, taperIn: 0.4, taperOut: 0.5, warp });
  return s.k === 'round' ? run(0.2, 0.42, 7) + run(0.46, 0.5, 6) : run(0.1, 0.5, 7) + run(0.56, 0.62, 6);
}
function word(text: string, warpOf: (total: number) => (p: Pt) => Pt, gap = 7) {
  const total = [...text].reduce((a, c) => a + SIGN[c]!.w + gap, -gap);
  const W = warpOf(total); let x = 0, body = '', hi = '';
  for (const c of text) {
    const g = SIGN[c]!, x0 = x, warp = (p: Pt): Pt => W([p[0] + x0, p[1]]);
    for (const s of g.s) { body += shape(s, warp); hi += shine(s, warp); }
    x += g.w + gap;
  }
  return { body, hi, total };
}

const INK = '#1a0d08', CREAM = '#f7e6bf', OX = '#64170f', GREEN = '#3f6b4a', LEAF = '#8fb07a', SKY = '#7fb0c4', GOLD = '#e3a63d';
let uid = 0;

/** Volute: a spiral that opens into a tail. */
function volute(cx: number, cy: number, r: number, a0: number, turns: number, tail: Pt[], w: number): string {
  const pts: Pt[] = [];
  const n = Math.round(turns * 9);
  for (let i = 0; i <= n; i++) { const t = i / n, a = a0 + t * turns * 2 * Math.PI, q = r * (0.3 + 0.7 * t); pts.push([cx + Math.cos(a) * q, cy + Math.sin(a) * q]); }
  return stroke([...pts, ...tail], { width: w, contrast: 0.25, taperIn: 0.05, taperOut: 0.55 });
}
const leaf = (p: string, w: number) => stroke(P(p), { width: w, contrast: 0, taperIn: 0.55, taperOut: 0.6 });

/** Right half of the scrollwork, origin at the centre, growing to +x. */
function scroll(): { c: string; d: string }[] {
  return [
    { c: GREEN, d: leaf('70,2 104,-22 150,-20 176,-2', 19) + leaf('98,8 130,26 168,24 190,10', 17) + leaf('196,-6 226,-26 262,-20 280,-4', 15) + leaf('216,8 246,22 276,16 290,6', 12) },
    { c: LEAF, d: leaf('82,-3 108,-20 144,-20', 5) + leaf('110,10 134,22 160,22', 5) + leaf('206,-9 230,-23 256,-20', 4) },
    { c: GOLD, d: volute(62, -8, 24, 2.4, 1.3, [[88, 20], [128, 15], [190, 0], [270, 4], [352, -2]], 7.5) + volute(200, -24, 15, 0.6, -1.15, [[180, -4], [150, 5], [118, 10]], 5) + volute(306, 18, 13, -0.6, 1.1, [[298, 1], [270, -2], [240, 2]], 5) },
    { c: CREAM, d: leaf('72,8 116,9 170,0', 3) + leaf('362,-2 372,-3 384,-2', 6) + leaf('394,-2 399,-2 405,-2', 5) },
    { c: OX, d: '' },
  ];
}
function flower(g: SVGGElement, k = 1): void {
  let pet = '', hi = '';
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5, c = Math.cos(a), s = Math.sin(a), q: Pt[] = [[c * 5 * k, s * 5 * k], [c * 15 * k, s * 15 * k], [c * 25 * k, s * 25 * k]];
    pet += stroke(q, { width: 19 * k, contrast: 0, profile: (t) => 0.55 + 0.6 * Math.sin(t * 2.7) });
    const b = a - 0.22; hi += stroke([[Math.cos(b) * 13 * k, Math.sin(b) * 13 * k], [Math.cos(b) * 23 * k, Math.sin(b) * 23 * k]], { width: 3.4 * k, contrast: 0, taperIn: 0.4, taperOut: 0.4 });
  }
  g.append(svgEl('path', { d: pet, fill: INK, stroke: INK, 'stroke-width': 5 * k, 'stroke-linejoin': 'round' }), svgEl('path', { d: pet, fill: SKY }), svgEl('path', { d: hi, fill: '#fff8e6' }),
    svgEl('circle', { r: 6.4 * k, fill: INK }), svgEl('circle', { r: 5 * k, fill: GOLD }));
}
function scrollwork(): SVGGElement {
  const g = svgEl('g');
  for (const sx of [1, -1]) {
    const h = svgEl('g', { transform: `scale(${sx} 1)` }), parts = scroll();
    h.append(svgEl('path', { d: parts.map((p) => p.d).join(''), fill: INK, stroke: INK, 'stroke-width': 5, 'stroke-linejoin': 'round', opacity: 0.85 }));
    for (const p of parts) h.append(svgEl('path', { d: p.d, fill: p.c }));
    g.append(h);
  }
  flower(g);
  return g;
}

/** The sign. */
export function sign(): SVGSVGElement {
  const id = 'eh-s' + uid++;
  const svg = svgEl('svg', { viewBox: '-40 -34 1080 640', role: 'img', 'aria-label': 'El Asador', class: 'eh-sign' });
  const top = word('EL', () => (p) => [500 - 138 + p[0] * 1.06, 2 + p[1] * 0.6], 10);
  const big = word('ASADOR', (tot) => (p) => {
    const n = (p[0] / tot - 0.5) * 2, s = 1.02 + 0.3 * (1 - n * n);          // bulges in the middle, like the side of a bus
    return [p[0] * (1000 / tot), 314 + (p[1] - 100) * s * 1.12 - 14 * (1 - n * n)];
  });
  const defs = svgEl('defs');
  defs.innerHTML = `<linearGradient id="${id}f" x1="0" y1="150" x2="0" y2="455" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fbf0cf"/><stop offset=".48" stop-color="#ecc673"/><stop offset=".56" stop-color="#dfa548"/><stop offset="1" stop-color="#b9682a"/></linearGradient>
<linearGradient id="${id}t" x1="0" y1="2" x2="0" y2="124" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff6dc"/><stop offset="1" stop-color="#ecc983"/></linearGradient>
<filter id="${id}b" x="-10%" y="-10%" width="120%" height="130%"><feGaussianBlur stdDeviation="13"/></filter>`;
  svg.append(defs);
  const shadow = svgEl('g', { filter: `url(#${id}b)`, opacity: 0.6 });
  shadow.append(svgEl('path', { d: big.body + top.body, fill: '#120704', stroke: '#120704', 'stroke-width': 30, transform: 'translate(8 18)' }));
  svg.append(shadow);
  const layer = (d: string, hi: string, depth: number, fill: string, k: number) => {
    const g = svgEl('g', { 'stroke-linejoin': 'round' });
    for (let i = depth; i >= 0; i -= 2) g.append(svgEl('path', { d, fill: INK, stroke: INK, 'stroke-width': 13 * k, transform: `translate(${i * 0.72} ${i})` }));
    for (let i = depth - 1; i >= 1; i -= 1.5) g.append(svgEl('path', { d, fill: OX, stroke: i > depth - 3 ? '#8e2a1b' : OX, 'stroke-width': 7 * k, transform: `translate(${i * 0.72} ${i})` }));
    g.append(svgEl('path', { d, fill: INK, stroke: INK, 'stroke-width': 9 * k }), svgEl('path', { d, fill: CREAM, stroke: CREAM, 'stroke-width': 4.5 * k }), svgEl('path', { d, fill: INK, stroke: INK, 'stroke-width': 0.6 }),
      svgEl('path', { d, fill }), svgEl('path', { d: hi, fill: '#fffaf0', opacity: 0.92 }));
    return g;
  };
  svg.append(layer(big.body, big.hi, 19, `url(#${id}f)`, 1), layer(top.body, top.hi, 9, `url(#${id}t)`, 0.62));
  // small scrolls flanking EL
  for (const sx of [1, -1]) {
    const h = svgEl('g', { transform: `translate(${sx > 0 ? 672 : 328} 84) scale(${sx} 1)` });
    const a = volute(24, -6, 23, 2.4, 1.3, [[52, 20], [100, 18], [160, 32], [212, 62]], 7.5), b = leaf('48,8 86,-12 128,-2 152,20', 16) + leaf('66,26 100,46 140,48 166,40', 13), c = leaf('60,4 88,-8 118,-2', 4);
    h.append(svgEl('path', { d: a + b, fill: INK, stroke: INK, 'stroke-width': 5.5, 'stroke-linejoin': 'round', opacity: 0.85 }), svgEl('path', { d: b, fill: GREEN }), svgEl('path', { d: c, fill: LEAF }), svgEl('path', { d: a, fill: GOLD }));
    svg.append(h);
  }
  const orn = scrollwork(); orn.setAttribute('transform', 'translate(500 540) scale(1.12)');
  svg.append(orn);
  return svg;
}

/** Slim divider / progress ornament. */
export function filete(cls = ''): SVGSVGElement {
  const s = svgEl('svg', { viewBox: '-420 -46 840 92', class: 'eh-filete ' + cls, 'aria-hidden': 'true' });
  s.append(scrollwork());
  return s;
}
/** One horizontal painted stroke, used as underline and as filete line. */
export function line(w = 300, h = 10, seed = 3): SVGSVGElement {
  const s = svgEl('svg', { viewBox: `0 0 ${w} ${h * 2}`, class: 'eh-line', 'aria-hidden': 'true', preserveAspectRatio: 'none' });
  s.append(svgEl('path', { d: stroke([[2, h * 1.15], [w * 0.3, h * 0.85], [w * 0.7, h * 1.05], [w - 2, h * 0.8]], { width: h, contrast: 0, wobble: h * 0.3, taperIn: 0.08, taperOut: 0.35, seed }) }));
  return s;
}

/** A loaded flat brush dragged once from left to right: solid body, dry bristles at the end. */
export function swoosh(seed = 3): SVGSVGElement {
  const s = svgEl('svg', { viewBox: '0 0 300 40', class: 'eh-line', 'aria-hidden': 'true', preserveAspectRatio: 'none' });
  let d = '';
  const n = 9;
  for (let i = 0; i < n; i++) {
    const r = (k: number) => hash3(i, k, 8, seed), y = 4.5 + (i / (n - 1)) * 31, edge = Math.abs(i / (n - 1) - 0.5) * 2;
    const x0 = 3 + r(1) * 5 + edge * edge * 5, x1 = 296 - r(2) * 24 - edge * edge * 8;
    d += stroke([[x0, y + 1.6], [x0 + 60, y + 0.4], [200, y - 0.6], [x1, y - 1.4 + (r(3) - 0.5) * 2]], { width: 5.6, contrast: 0, taperIn: 0.02, taperOut: 0.1 + r(4) * 0.12, wobble: 0.5, seed: seed + i });
  }
  s.append(svgEl('path', { d }));
  return s;
}

/** Truco scoring: four sides of a square and a diagonal = five. */
export function truco(n: number, max = 10, seed = 1): SVGSVGElement {
  const boxes = Math.ceil(max / 5), s = svgEl('svg', { viewBox: `-8 -8 ${boxes * 62 + 4} 62`, class: 'eh-truco', 'aria-hidden': 'true' });
  const seg = ['3,44 1,2', '0,2 44,0', '44,0 45,44', '45,45 1,45', '3,43 43,3'];
  let on = '', off = '';
  for (let i = 0; i < max; i++) {
    const ox = Math.floor(i / 5) * 62, pts = P(seg[i % 5]!).map(([x, y], k): Pt => [x + ox + (((seed * 7 + i * 13 + k * 5) % 5) - 2) * 0.8, y + (((seed * 3 + i * 11 + k * 7) % 5) - 2) * 0.8]);
    const d = stroke(pts, { width: i < n ? 5.6 : 2, contrast: 0.25, wobble: i < n ? 1.2 : 0, taperOut: 0.2, seed: seed + i });
    if (i < n) on += d; else if (i % 5 !== 4) off += d;
  }
  s.append(svgEl('path', { d: off, class: 'off' }), svgEl('path', { d: on, class: 'on' }));
  return s;
}
/** Loose ring drawn around a number with a red pencil. */
export function ring(): SVGSVGElement {
  const s = svgEl('svg', { viewBox: '0 0 200 160', class: 'eh-ring', 'aria-hidden': 'true' });
  s.append(svgEl('path', { d: stroke(P('150,22 96,8 36,26 10,78 34,130 98,150 164,132 190,82 168,34 110,12 62,16'), { width: 6, contrast: 0.45, wobble: 1.4, taperIn: 0.05, taperOut: 0.3 }) }));
  return s;
}
export { paint };
