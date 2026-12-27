/** Every written thing in the shop, painted into one atlas: chalk board, price cards, packaging, dial, newspaper. Invented names only. */
import * as THREE from 'three/webgpu';
import { paint } from '../ui/brush';
import { Rng } from '../shared/rng';

import { CUTS, GOODS, type Prices } from './stock';
import { TRAYS } from './plan';
import type { GoodId } from './types';

export type Rect = [number, number, number, number];           // u0 v0 u1 v1, v up
type C2 = CanvasRenderingContext2D;
const SIZE = 2048;
const num = (n: number): string => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** One line in the shop's own handwriting; `h` = cap height in px. Returns the width. */
export function hand(c: C2, text: string, x: number, y: number, h: number, color: string, o: { w?: number; seed?: number; align?: 'l' | 'c' | 'r'; max?: number } = {}): number {
  const parts = text.split('$'), P = parts.map((s, i) => paint(s.trim(), o.w ?? 13, (o.seed ?? 3) + i)), money = paint('S', o.w ?? 13, o.seed ?? 3); let W = P.reduce((a, p) => a + p.w, 0) + (parts.length - 1) * (money.w + 14), k = h / 100; if (o.max && W * k > o.max) k = o.max / W;
  W *= k; let px = x - (o.align === 'c' ? W / 2 : o.align === 'r' ? W : 0); c.fillStyle = color;
  const put = (d: string, dx: number): void => { c.save(); c.translate(dx, y - 100 * k); c.scale(k, k); c.fill(new Path2D(d)); c.restore(); };
  parts.forEach((_, i) => { if (i) { put(money.d, px); c.fillRect(px + 27 * k, y - 112 * k, 7 * k, 124 * k); px += (money.w + 14) * k; } put(P[i]!.d, px); px += P[i]!.w * k; }); return W;
}
const type = (c: C2, s: string, x: number, y: number, px: number, color: string, o: { font?: string; align?: CanvasTextAlign; max?: number } = {}): void => { c.fillStyle = color; c.textAlign = o.align ?? 'center'; c.textBaseline = 'alphabetic'; c.font = `${o.font ?? '700'} ${px}px Georgia, "Times New Roman", serif`; c.fillText(s, x, y, o.max); };
/** Speckle, rubs and fingerprints so nothing looks fresh out of a printer. */
function wear(c: C2, x: number, y: number, w: number, h: number, r: Rng, k = 1): void {
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  for (let i = 0; i < (w * h * k) / 700; i++) { c.fillStyle = r.next() < 0.6 ? `rgba(70,50,30,${0.03 + 0.10 * r.next()})` : `rgba(255,255,255,${0.04 + 0.10 * r.next()})`; const s = 0.5 + r.next() ** 3 * 4; c.fillRect(x + r.next() * w, y + r.next() * h, s, s * r.range(0.4, 1.8)); }
  for (let i = 0; i < 3 * k; i++) { const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(95,60,30,${0.10 * r.next()})`); g.addColorStop(1, 'rgba(95,60,30,0)'); c.save(); c.translate(x + r.next() * w, y + r.next() * h); c.scale(w * r.range(0.1, 0.35), h * r.range(0.1, 0.3)); c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore(); } c.restore();
}

export interface Atlas { tex: THREE.CanvasTexture; at(name: string): Rect; }
export function makeAtlas(prices: Prices, seed: number): Atlas {
  const cv = document.createElement('canvas'); cv.width = cv.height = SIZE; const c = cv.getContext('2d')!, R = new Map<string, Rect>(), r = new Rng(seed + 77); c.fillStyle = '#888'; c.fillRect(0, 0, SIZE, SIZE);
  let sx = 0, sy = 0, sh = 0;
  const cell = (name: string, w: number, h: number, draw: (x: number, y: number) => void, worn = 1): void => {
    if (sx + w > SIZE) { sx = 0; sy += sh; sh = 0; } const x = sx, y = sy; sx += w; sh = Math.max(sh, h); c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); draw(x, y); c.restore(); if (worn) wear(c, x, y, w, h, r, worn);
    const i = 2; R.set(name, [(x + i) / SIZE, 1 - (y + h - i) / SIZE, (x + w - i) / SIZE, 1 - (y + i) / SIZE]);
  };
  const fill = (x: number, y: number, w: number, h: number, col: string): void => { c.fillStyle = col; c.fillRect(x, y, w, h); };
  /* the board */
  cell('pizarra', 1000, 1000, (x, y) => {
    fill(x, y, 1000, 1000, '#1b211d'); for (let i = 0; i < 90; i++) { c.save(); c.translate(x + r.next() * 1000, y + r.next() * 1000); c.rotate(r.range(-0.5, 0.2)); const g = c.createLinearGradient(-200, 0, 200, 0); g.addColorStop(0, 'rgba(220,225,215,0)'); g.addColorStop(0.5, `rgba(220,225,215,${0.012 + 0.03 * r.next()})`); g.addColorStop(1, 'rgba(220,225,215,0)'); c.fillStyle = g; c.fillRect(-200, -r.range(6, 40), 400, r.range(12, 80)); c.restore(); }
    hand(c, 'HOY TENEMOS', x + 500, y + 125, 74, 'rgba(238,214,120,.93)', { align: 'c', w: 15, seed: 4 }); c.strokeStyle = 'rgba(238,214,120,.7)'; c.lineWidth = 5; c.beginPath(); c.moveTo(x + 170, y + 152); c.quadraticCurveTo(x + 480, y + 164, x + 830, y + 149); c.stroke();
    TRAYS.forEach((t, i) => { const yy = y + 245 + i * (TRAYS.length > 7 ? 82 : 94); hand(c, CUTS[t.kind].name, x + 60, yy, 47, 'rgba(236,238,230,.93)', { seed: 9 + i, w: 12, max: 500 }); hand(c, '$ ' + num(prices.cut[t.kind]), x + 945, yy, 50, i % 3 === 1 ? 'rgba(238,170,150,.94)' : 'rgba(236,238,230,.95)', { align: 'r', seed: 31 + i, w: 13 }); });
    hand(c, 'EL KILO. NO SE FÍA.', x + 500, y + 905, 38, 'rgba(238,170,150,.9)', { align: 'c', seed: 8, w: 11 }); hand(c, '(HOY. MAÑANA TAMPOCO.)', x + 500, y + 962, 27, 'rgba(236,238,230,.75)', { align: 'c', seed: 12, w: 11 });
    // chalk is grain, not paint
    c.globalCompositeOperation = 'source-over'; for (let i = 0; i < 52000; i++) { c.fillStyle = `rgba(27,33,29,${0.25 + 0.5 * r.next()})`; const s = 0.8 + r.next() * 1.3; c.fillRect(x + r.next() * 1000, y + 60 + r.next() * 920, s, s); }
  }, 0);
  /* counter tags */
  for (const t of TRAYS) cell('t:' + t.kind, 260, 170, (x, y) => { fill(x, y, 260, 170, '#f1eee4'); c.strokeStyle = '#b32018'; c.lineWidth = 7; c.strokeRect(x + 9, y + 9, 242, 152); hand(c, CUTS[t.kind].name, x + 130, y + 62, 33, '#20201f', { align: 'c', max: 220, w: 15, seed: t.kind.length }); hand(c, '$ ' + num(prices.cut[t.kind]), x + 130, y + 137, 50, '#b32018', { align: 'c', max: 226, w: 16, seed: 5 }); }, 0.7);
  /* shelf cards */
  const short: Partial<Record<GoodId, string>> = { quebracho: 'QUEBRACHO', comun: 'LEÑA COMÚN', humeda: '¡OFERTA! LEÑA', carbon: 'CARBÓN 3 KILOS', astillas: 'ASTILLAS', chimichurri: 'CHIMI DE CACHO', vino: 'TINTO', fernet: 'FERNET', cola: 'COLA', hielo: 'HIELO', sal: 'SAL GRUESA', pan: 'PAN DE HOY', diario: 'DIARIO DE AYER' };
  for (const g of GOODS) cell('p:' + g.id, 200, 120, (x, y) => { const y2 = g.id === 'humeda' || g.id === 'comun'; fill(x, y, 200, 120, y2 ? '#ecd65c' : '#ece4cf'); hand(c, short[g.id] ?? g.name, x + 100, y + 48, 24, '#23201d', { align: 'c', max: 180, w: 15, seed: g.name.length }); hand(c, '$ ' + num(prices.good[g.id]), x + 100, y + 103, 38, '#a81d16', { align: 'c', max: 170, w: 16, seed: 3 }); }, 0.8);
  /* packaging */
  const pack = (name: string, w: number, h: number, bg: string, ink: string, l1: string, l2: string, l3: string, art?: (x: number, y: number) => void): void => cell(name, w, h, (x, y) => { fill(x, y, w, h, bg); art?.(x, y); type(c, l1, x + w / 2, y + h * 0.26, h * 0.10, ink, { max: w * 0.86, font: '600' }); type(c, l2, x + w / 2, y + h * 0.52, h * 0.20, ink, { max: w * 0.88, font: '900' }); type(c, l3, x + w / 2, y + h * 0.80, h * 0.075, ink, { max: w * 0.84, font: 'italic 500' }); c.strokeStyle = ink; c.lineWidth = 3; c.strokeRect(x + 8, y + 8, w - 16, h - 16); });
  pack('l:carbon', 330, 400, '#cdb58c', '#1d1713', 'CARBÓN VEGETAL', 'La Chispa', 'Quebracho blanco · 3 kilos', (x, y) => { c.fillStyle = '#b3271a'; c.beginPath(); c.moveTo(x + 165, y + 300); c.quadraticCurveTo(x + 110, y + 280, x + 135, y + 235); c.quadraticCurveTo(x + 150, y + 255, x + 160, y + 222); c.quadraticCurveTo(x + 215, y + 260, x + 165, y + 300); c.fill(); });
  pack('l:sal', 220, 260, '#e9e7e0', '#1d3f7a', 'SAL PARRILLERA', 'Marejada', 'gruesa, 1 kilo', (x, y) => fill(x, y + 196, 220, 64, '#c9402c'));
  pack('l:vino', 230, 220, '#ece3cb', '#431018', 'VINO TINTO', 'Zaguán', 'cosecha de casa'); pack('l:fernet', 230, 260, '#e4d3a0', '#20301e', 'FERNET', 'Don Amargo', 'hierbas y paciencia', (x, y) => fill(x, y + 212, 230, 48, '#8c2a1b')); pack('l:cola', 230, 170, '#b01c18', '#f6ecd8', 'GASEOSA', 'Barrilete', 'sabor cola');
  pack('l:vinagre', 180, 160, '#e7dfc8', '#5b2313', 'VINAGRE', 'La Mueca', 'de vino'); pack('l:chimichurri', 180, 130, '#efe6cd', '#22381c', 'CHIMICHURRI', 'de Cacho', 'receta secreta'); pack('l:oregano', 130, 100, '#efe9d8', '#33421f', '', 'Orégano', ''); pack('l:aji', 130, 100, '#efe9d8', '#9c2a13', '', 'Ají molido', ''); pack('l:hielo', 220, 180, '#dfeaf1', '#1f4f86', 'HIELO', 'El Escalofrío', 'cubitos, 3 kilos');
  cell('l:diario', 420, 300, (x, y) => { fill(x, y, 420, 300, '#d5cdb9'); type(c, 'El Eco del Barrio', x + 210, y + 48, 40, '#1f1c18', { max: 390, font: '900' }); fill(x + 14, y + 58, 392, 2, '#1f1c18'); type(c, 'SE LARGÓ EL ASADO Y NO ALCANZÓ EL PAN', x + 210, y + 88, 20, '#1f1c18', { max: 390 }); for (let k = 0; k < 4; k++) for (let i = 0; i < 22; i++) if (!(k === 1 && i < 12)) fill(x + 16 + k * 99, y + 102 + i * 8.6, 86 * (i % 7 === 6 ? 0.6 : 1), 3, 'rgba(40,36,30,.55)'); fill(x + 115, y + 102, 86, 98, '#8a8375'); }, 1.4);
  cell('l:almanaque', 300, 430, (x, y) => { fill(x, y, 300, 430, '#ece7da'); const g = c.createLinearGradient(0, y + 12, 0, y + 190); g.addColorStop(0, '#7fa6c4'); g.addColorStop(0.55, '#e9c79a'); g.addColorStop(0.56, '#8a8a45'); g.addColorStop(1, '#5d6a2c'); c.fillStyle = g; c.fillRect(x + 12, y + 12, 276, 180); c.fillStyle = '#3a2a1c'; for (const [a, b] of [[80, 130], [120, 138], [205, 128]] as const) { c.beginPath(); c.ellipse(x + a, y + b, 17, 9, 0, 0, 7); c.fill(); c.fillRect(x + a - 12, y + b + 4, 3, 14); c.fillRect(x + a + 9, y + b + 4, 3, 14); c.beginPath(); c.ellipse(x + a + 18, y + b - 3, 6, 5, 0, 0, 7); c.fill(); } type(c, 'Carnicería Don Cacho', x + 150, y + 220, 22, '#8c1f16', { max: 270 }); type(c, 'NOVIEMBRE', x + 150, y + 246, 19, '#222', {}); for (let d = 0; d < 30; d++) { const q = (d + 5) % 7, w = Math.floor((d + 5) / 7); type(c, String(d + 1), x + 38 + q * 38, y + 278 + w * 29, 18, q === 0 ? '#b3271a' : '#333', { font: '600' }); } c.strokeStyle = '#1d3f9a'; c.lineWidth = 3; c.beginPath(); c.ellipse(x + 38, y + 330, 16, 13, 0.2, 0, 6.6); c.stroke(); });
  cell('l:dial', 420, 420, (x, y) => { fill(x, y, 420, 420, '#efeadb'); c.save(); c.translate(x + 210, y + 210); for (let i = 0; i <= 100; i++) { const a = (i / 100) * Math.PI * 2 * 0.92 - Math.PI * 0.92 - Math.PI / 2 + Math.PI * 0.0; const A = a + 0, L = i % 10 === 0 ? 30 : i % 5 === 0 ? 20 : 11; c.strokeStyle = '#1c1a17'; c.lineWidth = i % 10 === 0 ? 5 : 2; c.beginPath(); c.moveTo(Math.cos(A) * 186, Math.sin(A) * 186); c.lineTo(Math.cos(A) * (186 - L), Math.sin(A) * (186 - L)); c.stroke(); if (i % 10 === 0 && i < 100) type(c, String(i / 20 === Math.floor(i / 20) ? i / 20 : (i / 20).toFixed(1).replace('.', ',')), Math.cos(A) * 132, Math.sin(A) * 132 + 11, i % 20 === 0 ? 36 : 24, '#1c1a17'); } type(c, 'KILOS', 0, 72, 24, '#8c1f16'); type(c, 'La Justa · Avellaneda', 0, 98, 15, '#1c1a17', { font: '500' }); c.restore(); }, 1);
  cell('l:cartel', 420, 130, (x, y) => { fill(x, y, 420, 130, '#e8e0cc'); hand(c, 'EL GATO NO SE VENDE', x + 210, y + 62, 32, '#1e1c1a', { align: 'c', max: 390, w: 14 }); hand(c, 'TRABAJA ACÁ', x + 210, y + 112, 28, '#a81d16', { align: 'c', w: 14 }); });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 8; tex.needsUpdate = true;
  return { tex, at: (n) => { const q = R.get(n); if (!q) throw new Error('no label ' + n); return q; } };
}
/** Angle of the needle (radians, clockwise from the zero mark) for a weight; the dial covers 5 kg. */
export const dialAngle = (kg: number): number => (Math.min(5, Math.max(0, kg)) / 5) * Math.PI * 2 * 0.92;
