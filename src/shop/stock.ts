/** Prices, goods and the pieces lying in the counter. Pure and seeded. */
import { DENSITY, makeSpec, massOf, TYPICAL, type CutKind, type CutSpec, type PieceWish } from '../shared/cuts';
import { clamp, Rng } from '../shared/rng';
import type { ExtraGood, FuelGood, GoodId } from './types';

export interface CutInfo { name: string; one: string; many: string; el: 'el' | 'la'; base: number; unit: boolean; }
export const CUTS: Record<CutKind, CutInfo> = {
  tira: { name: 'Tira de asado', one: 'la tira', many: 'tiras de asado', el: 'la', base: 16200, unit: false },
  vacio: { name: 'Vacío', one: 'el vacío', many: 'vacíos', el: 'el', base: 18600, unit: false },
  matambre: { name: 'Matambre', one: 'el matambre', many: 'matambres', el: 'el', base: 15900, unit: false },
  chorizo: { name: 'Chorizo', one: 'el chorizo', many: 'chorizos', el: 'el', base: 10400, unit: true },
  morcilla: { name: 'Morcilla', one: 'la morcilla', many: 'morcillas', el: 'la', base: 8300, unit: true },
  molleja: { name: 'Molleja', one: 'la molleja', many: 'mollejas', el: 'la', base: 23800, unit: true },
  provoleta: { name: 'Provoleta', one: 'la provoleta', many: 'provoletas', el: 'la', base: 14800, unit: true },
  bife: { name: 'Bife con hueso', one: 'el bife con hueso', many: 'bifes con hueso', el: 'el', base: 21900, unit: false },   // last, so the older cuts keep their seeded prices and pieces
};

export interface Good { id: GoodId; name: string; base: number; per: string; kind: 'fuel' | 'extra'; stock: number; note: string; logs?: number; wood?: 'quebracho' | 'comun' | 'humeda'; charcoalKg?: number; }
const F = (id: FuelGood, name: string, base: number, per: string, stock: number, note: string, x: Partial<Good> = {}): Good => ({ id, name, base, per, kind: 'fuel', stock, note, ...x });
const X = (id: ExtraGood, name: string, base: number, per: string, stock: number, note: string): Good => ({ id, name, base, per, kind: 'extra', stock, note });
export const GOODS: readonly Good[] = [
  F('quebracho', 'Quebracho colorado', 9800, 'el atado', 4, 'Pesado como mudanza. Tarda, pero deja una brasa que dura.', { logs: 5, wood: 'quebracho' }),
  F('comun', 'Leña común', 5900, 'el atado', 4, 'Prende fácil y cumple. Hacé de más, que se consume rápido.', { logs: 5, wood: 'comun' }),
  F('humeda', 'Leña de oferta', 2700, 'el atado', 5, 'Barata. Está mojada: vas a cocinar con humo y con fe.', { logs: 5, wood: 'humeda' }),
  F('carbon', 'Carbón La Chispa', 5400, 'la bolsa de 3 kilos', 5, 'Para arrancar o para salvar las papas. Nadie te va a juzgar. Bueno, tu viejo sí.', { charcoalKg: 3 }),
  F('diario', 'Diario de ayer', 300, 'el diario', 6, 'Las noticias ya fueron. El papel sirve.'),
  F('astillas', 'Astillas para prender', 1300, 'el atadito', 5, 'Sequitas. Con esto y un diario prende hasta tu cuñado.'),
  X('sal', 'Sal parrillera', 1900, 'el paquete', 6, 'Gruesa. Sin esto no hay asado, hay carne caliente.'),
  X('pan', 'Pan francés', 3400, 'la bolsa', 5, 'De hoy. Crujiente. No llega entero a tu casa.'),
  X('lechuga', 'Lechuga', 1800, 'la planta', 4, 'Para la foto y para tu vieja.'),
  X('tomate', 'Tomate', 2200, 'el kilo', 6, 'Colorado y firme.'),
  X('cebolla', 'Cebolla', 900, 'el kilo', 6, 'Media es para limpiar la parrilla.'),
  X('morron', 'Morrón', 2600, 'el par', 4, 'A la parrilla con un huevo adentro. Haceme caso.'),
  X('limon', 'Limón', 1100, 'los tres', 5, 'Para las mollejas. No se discute.'),
  X('ajo', 'Ajo', 700, 'la cabeza', 6, 'Chimichurri sin ajo es ensalada.'),
  X('perejil', 'Perejil', 600, 'el atado', 5, 'Antes se regalaba. Antes.'),
  X('oregano', 'Orégano', 800, 'el frasquito', 5, 'Para la provoleta. Y para el chimi.'),
  X('aji', 'Ají molido', 850, 'el frasquito', 5, 'Pica lo justo para que alguien se queje.'),
  X('vinagre', 'Vinagre', 1500, 'la botella', 4, 'El chimi lo pide.'),
  X('chimichurri', 'Chimichurri de Cacho', 3100, 'el frasco', 4, 'La receta es secreta. Tiene ajo. Mucho.'),
  X('vino', 'Tinto Zaguán', 7200, 'la botella', 6, 'Noble, sin vueltas. Aguanta soda.'),
  X('fernet', 'Fernet Don Amargo', 15600, 'la botella', 4, 'La cola va aparte. La resaca viene incluida.'),
  X('cola', 'Cola Barrilete', 3800, 'la botella grande', 6, 'Con mucho gas y ningún orgullo.'),
  X('hielo', 'Bolsa de hielo', 2400, 'la bolsa', 5, 'Dura lo que dura. No la dejes para mañana.'),
];
export const GOOD: Readonly<Record<GoodId, Good>> = Object.fromEntries(GOODS.map((g) => [g.id, g])) as Record<GoodId, Good>;

export const round50 = (n: number): number => Math.max(50, Math.round(n / 50) * 50);
/** Meat older than this gets the "ayer" treatment: cheaper, and Cacho suddenly loves it. */
export const YESTERDAY = 0.62;

export interface Prices { cut: Record<CutKind, number>; good: Record<GoodId, number>; }
export function makePrices(seed: number): Prices {
  const r = new Rng(seed * 7 + 101), mood = r.range(0.92, 1.1);                                   // the whole board drifts, then each line on its own
  const cut = {} as Record<CutKind, number>, good = {} as Record<GoodId, number>;
  const line = (k: CutKind) => { cut[k] = Math.round((CUTS[k].base * mood * r.range(0.9, 1.12)) / 100) * 100; };
  for (const k of Object.keys(CUTS) as CutKind[]) if (k !== 'bife') line(k);
  for (const g of GOODS) good[g.id] = round50(g.base * mood * r.range(0.93, 1.08));
  line('bife');
  return { cut, good };
}
/** A piece for sale. `spec` never changes unless Cacho cuts it on request, and then it is a new object. */
export interface Offer { id: number; spec: CutSpec; origin: 'mostrador' | 'pedido'; }
export const isOld = (s: CutSpec): boolean => s.freshness < YESTERDAY && s.kind !== 'provoleta';
/** Price per kilo of this very piece: yesterday's goes cheaper, the older the better for the wallet. */
export const kiloPrice = (s: CutSpec, p: Prices): number => round50(p.cut[s.kind] * (isOld(s) ? 0.78 - 0.25 * (YESTERDAY - s.freshness) : 1));
export const piecePrice = (s: CutSpec, p: Prices): number => round50(kiloPrice(s, p) * s.massKg);

export const COUNT: Record<CutKind, number> = { tira: 4, vacio: 2, matambre: 2, chorizo: 14, morcilla: 8, molleja: 5, provoleta: 4, bife: 2 };
export function makeStock(seed: number, firstId = 1): Offer[] {
  const r = new Rng(seed * 13 + 7), out: Offer[] = []; let id = firstId;
  const add = (kind: CutKind, size: number, wish: PieceWish = {}) => { const s = makeSpec(kind, r, size, wish); if (CUTS[kind].unit) s.freshness = clamp(0.66 + 0.34 * r.next()); out.push({ id: id++, spec: s, origin: 'mostrador' }); };
  for (const k of Object.keys(COUNT) as CutKind[]) for (let i = 0; i < COUNT[k]; i++) {
    if (k === 'bife') continue;
    if (k === 'tira') add(k, r.range(0.86, 1.08), { thickness: [0.050, 0.037, 0.032, 0.020][i]! * r.range(0.95, 1.05) });
    else if (k === 'vacio') add(k, [0.62, 0.80][i]! * r.range(0.96, 1.05));
    else if (k === 'matambre') add(k, r.range(0.84, 1.02));
    else add(k, 1);
  }
  // at least one big cut is from yesterday, and one is a beauty
  const big = out.filter((o) => !CUTS[o.spec.kind].unit), old = r.pick(big); old.spec.freshness = r.range(0.40, 0.55); old.spec.fatHue = clamp(old.spec.fatHue + 0.35);
  const good = r.pick(big.filter((o) => o !== old)); good.spec.freshness = r.range(0.93, 1); good.spec.marbling = clamp(good.spec.marbling + 0.15);
  // the bifes come from their own draw, so the rest of the counter stays as it was before they arrived: one thick, one of two fingers
  const rb = new Rng(seed * 29 + 3); for (let i = 0; i < COUNT.bife; i++) { const s = makeSpec('bife', rb, rb.range(0.93, 1.05), { thickness: [0.043, 0.033][i]! * rb.range(0.96, 1.04) }); s.freshness = clamp(0.70 + 0.30 * rb.next()); out.push({ id: id++, spec: s, origin: 'mostrador' }); }
  return out;
}

export type Thick = 'fino' | 'medio' | 'grueso';
export const THICK: Record<'tira' | 'vacio' | 'bife', Record<Thick, number>> = { tira: { fino: 0.019, medio: 0.034, grueso: 0.050 }, vacio: { fino: 0.033, medio: 0.043, grueso: 0.054 }, bife: { fino: 0.025, medio: 0.035, grueso: 0.046 } };
/** Heaviest single piece that still fits the grill and the solver's grid; bigger orders come in several pieces. */
const MAXKG: Record<CutKind, number> = { tira: 1.9, vacio: 2.9, matambre: 1.35, bife: 1.25, chorizo: 0.15, morcilla: 0.16, molleja: 0.3, provoleta: 0.3 };
/**
 * Cuts an order by weight. A butcher's hand is good but not perfect, and errs upward ("me fui un cachito").
 */
export function cutOrder(kind: CutKind, kg: number, thick: Thick, rng: Rng): CutSpec[] {
  const wish: PieceWish = {}; if (kind === 'tira' || kind === 'vacio' || kind === 'bife') wish.thickness = THICK[kind][thick] * rng.range(0.97, 1.03);
  const flat = kind === 'tira' ? TYPICAL.tira.width * 0.42 * wish.thickness! * DENSITY.tira * 0.8 : MAXKG[kind];
  const max = Math.min(MAXKG[kind], flat), n = Math.max(1, Math.ceil(kg / max - 0.12)), out: CutSpec[] = [];
  for (let i = 0; i < n; i++) {
    const target = (kg / n) * rng.range(0.97, 1.09); let s = makeSpec(kind, rng, 1, wish);
    // same animal, same seed: only the size changes until the weight is right
    for (let k = 0; k < 7; k++) { const f = target / s.massKg; if (Math.abs(f - 1) < 0.004) break; s = resize(s, kind === 'tira' ? f : Math.sqrt(f), kind !== 'tira'); }
    s.freshness = clamp(0.80 + 0.2 * rng.next()); out.push(s);
  } return out;
}
function resize(s: CutSpec, f: number, both: boolean): CutSpec {
  const t = TYPICAL[s.kind], length = clamp(s.length * f, t.length * 0.34, t.length * 1.32), c: CutSpec = { ...s, length, width: both ? clamp(s.width * f, t.width * 0.4, t.width * 1.2) : s.width };
  if (t.bones) c.bones = Math.max(2, Math.round((t.bones * length) / t.length)); c.massKg = massOf(c); return c;
}
/** The knife takes most of the cover fat: a new spec, lighter and leaner. Nothing else about the animal changes. */
export function trimFat(s: CutSpec): CutSpec { const cut = s.fatCap * 0.72, c: CutSpec = { ...s, fatCap: s.fatCap - cut, thickness: s.thickness - cut * 0.55 }; c.massKg = massOf(c); return c; }
export const canTrim = (s: CutSpec): boolean => s.fatCap > 0.0022 && (s.kind === 'vacio' || s.kind === 'tira' || s.kind === 'matambre');
