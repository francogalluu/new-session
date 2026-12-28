/** The family's list (they do not agree with each other) and the asador's calculator (which you may ignore). */
import { Rng } from '../shared/rng';
import type { CutKind, CutSpec } from '../shared/cuts';
import type { Basket } from './basket';
import { isOld, type Offer } from './stock';
import type { GoodId } from './types';

export interface Wish { id: string; who: string; text: string; ok: (b: Basket) => boolean; good: string; bad: string; }
const kind = (b: Basket, k: CutKind, f: (s: CutSpec) => boolean = () => true): number => b.pieces.filter((o) => o.spec.kind === k && f(o.spec)).length;
const has = (b: Basket, ...g: GoodId[]): boolean => g.every((x) => b.count(x) > 0);
const W = (id: string, who: string, text: string, ok: Wish['ok'], good: string, bad: string): Wish => ({ id, who, text, ok, good, bad });
/** Pairs that pull in opposite directions. One pair always makes it to the list. */
const CLASH: readonly [Wish, Wish][] = [
  [W('ancha', 'El viejo', 'Tira ancha. Lo finito es para los apurados.', (b) => kind(b, 'tira', (s) => s.thickness > 0.040) > 0, 'Ancha, como se debe.', 'Ni una tira ancha. Se ve que hay apuro.'),
    W('fina', 'El tío Rubén', 'La tira, finita. Lo ancho queda crudo, preguntale a cualquiera.', (b) => kind(b, 'tira', (s) => s.thickness < 0.027) > 0, '¿Viste? Banderita. Aprendan.', 'No hay finita. Después no digan que no avisé.')],
  [W('sin_grasa', 'La Caro', 'Algo sin grasa. Pero con gusto. Pero sin grasa.', (b) => b.pieces.some((o) => ['vacio', 'tira', 'matambre'].includes(o.spec.kind) && o.spec.fatCap < 0.0026), 'Magro y con gusto. Existe el amor.', 'Esto tiene más grasa que mi primer auto.'),
    W('con_grasa', 'El Tincho', 'Que tenga grasa, eh. Sin grasa es una suela con autoestima.', (b) => b.pieces.some((o) => ['vacio', 'tira'].includes(o.spec.kind) && o.spec.fatCap > 0.0050), 'Mirá esa grasa. Me emociono.', 'Muy magro. Me siento en un sanatorio.')],
  [W('poca', 'La vieja', 'No compres de más, que comemos vacío hasta el jueves.', (b) => b.meatKg > 0 && b.meatKg <= 3.9, 'Justito. Así me gusta.', 'Con esto comemos hasta el jueves, nene.'),
    W('mucha', 'El primo chico', 'Yo quiero tres choris. Para empezar.', (b) => kind(b, 'chorizo') >= 7, '¡Tres para mí!', '¿Uno solo? ¿Uno?')],
];
const REST: readonly Wish[] = [
  W('mollejas', 'La abuela', 'Mollejitas, si hay. Y si no hay, también.', (b) => kind(b, 'molleja') >= 2, 'Ay, mi amor. Te acordaste.', 'No importa, corazón. Yo como pan.'),
  W('ensalada', 'La vieja', 'Lechuga, tomate y cebolla. Alguien la va a comer.', (b) => has(b, 'lechuga', 'tomate', 'cebolla'), 'Nadie la va a tocar, pero gracias.', 'Sin nada verde. Los médicos, felices.'),
  W('fernet', 'El Tincho', 'Fernet, cola y hielo. Yo llevo las ganas.', (b) => has(b, 'fernet', 'cola', 'hielo'), 'Sos el mejor. Yo puse las ganas.', 'Falta algo para el fernet. O el fernet.'),
  W('morcilla', 'El viejo', 'Dos morcillas. No le digas al cardiólogo.', (b) => kind(b, 'morcilla') >= 2, 'Bien. De esto no se habla.', 'Ni una morcilla. Me estás cuidando, qué feo.'),
  W('provoleta', 'La Caro', 'Una provoleta con orégano. Es para compartir, dicen.', (b) => kind(b, 'provoleta') >= 1 && has(b, 'oregano'), 'Con orégano y todo. Te quiero.', 'Me faltó mi provoleta con orégano, pero yo no digo nada.'),
  W('chimi', 'El tío Rubén', 'Para el chimi: ajo, perejil, orégano, ají y vinagre.', (b) => has(b, 'ajo', 'perejil', 'oregano', 'aji', 'vinagre'), 'Dejame a mí el chimi. No, dejame.', 'Chimi de frasco... o de memoria.'),
  W('vino', 'El viejo', 'Un tinto. Uno honesto.', (b) => has(b, 'vino'), 'Honesto. Como el que lo compró.', 'Agua, entonces. Está bien. Agua.'),
  W('matambre', 'La abuela', 'Un matambrito, que los dientes ya son prestados.', (b) => kind(b, 'matambre') >= 1, 'Blandito. Qué ricura.', 'Sin matambre. Bueno, mojo el pan.'),
  W('tinto', 'Don Héctor', 'Un tinto que se pueda nombrar. Con el vino se conoce a la gente.', (b) => has(b, 'vino'), 'Buen vino. Mm. Vamos bien.', 'Sin vino. Bueno. Agua. Está bien, agua.'),
  W('chimi_hector', 'Don Héctor', 'Chimichurri no. El asado bueno no necesita disfraz.', (b) => !has(b, 'chimichurri') && !has(b, 'ajo'), 'Sin chimi. Así se ve la carne.', 'Chimichurri. Bueno, cada casa es un mundo.'),
  W('bife', 'El tío Rubén', 'Un bife con hueso, de dos dedos. El hueso me lo guardan a mí.', (b) => kind(b, 'bife') >= 1, 'Ese bife lo elegiste con mi ojo. Se nota.', 'Sin bife. Me voy a tener que conformar con opinar.'),
];
/** What nobody writes down because it is obvious, and everybody forgets. */
export type Basic = 'carne' | 'fuego' | 'sal' | 'pan';
export const BASICS: readonly Basic[] = ['carne', 'fuego', 'sal', 'pan'];
export const BASIC: Record<Basic, string> = { carne: 'Carne', fuego: 'Leña o carbón', sal: 'Sal', pan: 'Pan' };
export const hasBasic = (b: Basket, k: Basic): boolean => (k === 'carne' ? b.meatKg > 0 : k === 'fuego' ? b.hasFire : b.count(k) > 0);
export const missing = (b: Basket): Basic[] => BASICS.filter((k) => !hasBasic(b, k));

/** `here`: the names of who comes this Sunday; only they ask for things. Don Héctor only writes when he is coming. */
export function makeList(seed: number, n = 3, here?: readonly string[]): Wish[] {
  const ok = (w: Wish) => (here ? here.includes(w.who) : w.who !== 'Don Héctor'), pairs = CLASH.filter(([a, b]) => ok(a) && ok(b));
  const r = new Rng(seed * 31 + 5), pair = pairs.length ? r.pick(pairs) : null, pool = REST.filter(ok), out: Wish[] = pair ? [pair[0]] : [];
  for (let i = 0; i < n && pool.length; i++) out.push(pool.splice(r.int(pool.length), 1)[0]!);
  if (pair) out.push(pair[1]); return out;
}

export interface CalcIn { grandes: number; chicos: number; hambre: 'poca' | 'normal' | 'mucha'; }
export interface CalcOut { kg: number; verdict: string; ratio: number; perHead: number; logs: number; }
/** One in four is a child. */
export const company = (guests: number): CalcIn => { const chicos = Math.max(0, Math.round(guests * 0.25)); return { grandes: guests - chicos, chicos, hambre: 'normal' }; };
const HAMBRE = { poca: 0.8, normal: 1, mucha: 1.25 };
/** Raw kilos to buy: 450 g a grown-up with bone and fat, 220 g a child. */
export function calculate(c: CalcIn, meatKg: number): CalcOut {
  const g = Math.max(0, Math.round(c.grandes)), k = Math.max(0, Math.round(c.chicos)), kg = Math.round((g * 0.45 + k * 0.22) * HAMBRE[c.hambre] * 10) / 10, ratio = kg > 0 ? meatKg / kg : 0, heads = g + k;
  const verdict = heads === 0 ? 'Asado para nadie. Triste, pero económico.' : meatKg <= 0 ? 'Todavía no llevás carne. Con eso no come nadie.' : ratio < 0.6 ? 'Vas corto. Te lo van a recordar todo el almuerzo.' : ratio < 0.88 ? 'Un poco justo. Rezá para que alguien haga dieta.'
    : ratio <= 1.15 ? 'Clavado. Desconfiá: nunca sale tan bien.' : ratio <= 1.5 ? 'Va a sobrar. Mañana hay sánguches.' : 'Con eso comen los de enfrente también.';
  return { kg, verdict, ratio, perHead: heads ? Math.round((meatKg / heads) * 1000) : 0, logs: Math.max(5, Math.ceil(kg * 2.4)) };
}

export interface Usual { offers: Offer[]; goods: GoodId[]; }
/**
 * "Dame lo de siempre": a sensible asado in one sentence. Meat for about the calculated kilos, then fire, salt and bread,
 * then the drink if there is change. Never more than the money in the pocket: essentials are reserved before the meat.
 */
export function usualOrder(b: Basket, stock: readonly Offer[], kg: number): Usual {
  const need: GoodId[] = [], fill = (g: GoodId, n: number) => { for (let i = b.count(g); i < n; i++) need.push(g); }; if (!b.hasFire) fill('quebracho', kg > 7 ? 3 : kg > 3 ? 2 : 1); fill('diario', 2); fill('astillas', 2); if (!b.count('sal')) need.push('sal'); if (!b.count('pan')) need.push('pan');
  const price = (g: GoodId) => b.prices.good[g]; let cash = b.budget - b.spent, reserve = need.reduce((t, g) => t + price(g), 0), got = b.meatKg;
  if (reserve > cash * 0.3 && need.includes('quebracho')) { for (let i = 0; i < need.length; i++) if (need[i] === 'quebracho') need[i] = 'comun'; if (need.filter((g) => g === 'comun').length > 1 && kg < 7) need.splice(need.indexOf('comun'), 1); reserve = need.reduce((t, g) => t + price(g), 0); }
  const free = stock.filter((o) => !b.pieces.includes(o) && !isOld(o.spec)), offers: Offer[] = [], take = (o: Offer | undefined, room = 0.97): void => { if (!o || got >= kg * room) return; const p = b.priceOf(o.spec); if (p > cash - reserve) return; offers.push(o); cash -= p; got += o.spec.massKg; };
  const of = (k: CutKind) => free.filter((o) => o.spec.kind === k), mid = (k: CutKind, th: number) => of(k).sort((a, z) => Math.abs(a.spec.thickness - th) - Math.abs(z.spec.thickness - th));
  if (!b.pieces.some((o) => o.spec.kind === 'tira')) take(mid('tira', 0.036)[0]);
  /* an asado without a chorizo is not one, even when the kilos already add up */ const ch = of('chorizo'); for (let i = b.pieces.filter((o) => o.spec.kind === 'chorizo').length; i < 4; i++) take(ch[i], 1.35);
  if (!b.pieces.some((o) => o.spec.kind === 'vacio')) take(of('vacio').sort((a, z) => a.spec.massKg - z.spec.massKg)[0]);
  const mo = of('morcilla'); take(mo[0], 1.35); take(mo[1], 1.35);
  for (const o of [...of('vacio').sort((a, z) => a.spec.massKg - z.spec.massKg).slice(1), ...of('matambre'), ...mid('tira', 0.036).slice(1), ...ch.slice(4), ...mo.slice(2)]) if (got < kg * 0.9) take(o);
  const goods: GoodId[] = []; for (const g of need) if (price(g) <= cash) { goods.push(g); cash -= price(g); }
  for (const g of ['tomate', 'lechuga', 'vino'] as GoodId[]) if (!b.count(g) && price(g) <= cash * 0.6) { goods.push(g); cash -= price(g); }
  return { offers, goods };
}
