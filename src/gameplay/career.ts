/** Five Sundays, each harder than the last, and what the neighbourhood thinks of you. Pure data and arithmetic; the browser's storage is passed in. */
import { makeSpec, type CutKind, type CutSpec, type Piece } from '../shared/cuts';
import { VACIO } from '../shared/vacio';
import { clamp, Rng } from '../shared/rng';
import { calculate, company } from '../shop/list';

export interface Level {
  id: string; name: string; brief: string;
  guests: number; budget: number;
  /** Mark that opens the next one. */
  pass: number;
  /** How the table wants its beef. */
  target: 'jugoso' | 'punto' | 'cocido';
  /** Above 1 the family gets hungry sooner. */
  hurry: number;
  /** Order cooked when the butcher is skipped. */
  order: [CutKind, number][];
}
export const LEVELS: readonly Level[] = [
  { id: 'familia', name: 'El asado en familia', brief: 'Seis en la mesa y todos te quieren. La carne, a punto. Aprovechá, que es la última vez que te perdonan algo.', guests: 6, budget: 95000, pass: 5, target: 'punto', hurry: 1, order: [['vacio', 1], ['tira', 1], ['chorizo', 4], ['morcilla', 2], ['molleja', 1], ['provoleta', 1]] },
  { id: 'pibes', name: 'Vienen los pibes', brief: 'Nueve, y la mitad pregunta cada cinco minutos si falta mucho. Choripán, rápido, y la carne bien cocida.', guests: 9, budget: 105000, pass: 5.5, target: 'cocido', hurry: 1.15, order: [['vacio', 1], ['chorizo', 6], ['morcilla', 2], ['provoleta', 2]] },
  { id: 'suegro', name: 'Conociendo al suegro', brief: 'Son cinco, pero uno mira. Le gusta jugoso, y dice que el fuego se ve en la primera brasa.', guests: 5, budget: 100000, pass: 6.3, target: 'jugoso', hurry: 1, order: [['vacio', 1], ['bife', 1], ['tira', 1], ['molleja', 2], ['chorizo', 2]] },
  { id: 'abuela', name: 'El cumple de la abuela', brief: 'Cumple ochenta y ocho, pidió mollejas y no piensa esperar. Somos diez, y la carne va a punto.', guests: 10, budget: 130000, pass: 6.5, target: 'punto', hurry: 1.2, order: [['vacio', 1], ['matambre', 1], ['molleja', 2], ['chorizo', 4], ['morcilla', 2], ['provoleta', 1]] },
  { id: 'treinta', name: 'El asado para 30', brief: 'Alguien dijo "traé a quien quieras". Una parrilla, treinta platos y vos. A punto, y en dos tandas.', guests: 30, budget: 240000, pass: 7.2, target: 'punto', hurry: 1.1, order: [['vacio', 2], ['tira', 2], ['matambre', 1], ['chorizo', 6], ['morcilla', 3]] },
];
/** Raw kilos that leave this many people happy: the same sum Don Cacho does. */
export const kilosFor = (guests: number): number => calculate(company(guests), 0).kg;
export function orderFor(level: Level, seed: number): Piece[] {
  const r = new Rng(seed * 31 + 7), s: CutSpec[] = []; for (const [k, n] of level.order) for (let i = 0; i < n; i++) s.push(k === 'vacio' && i === 0 ? { ...VACIO } : makeSpec(k, r));
  return s.map((spec, id) => ({ id, spec }));
}

const COUNTED: Record<number, string> = { 5: 'Son cinco', 6: 'Son seis', 9: 'Son nueve', 10: 'Son diez', 30: 'Son treinta' };
/** Said once as the run starts: how many are coming and how they want the meat, which is what the verdict will ask. */
export const greeting = (l: Level): string => `${l.name}. ${COUNTED[l.guests] ?? `Son ${l.guests}`}, y la carne la quieren ${l.target === 'punto' ? 'a punto' : l.target === 'jugoso' ? 'jugosa' : 'bien cocida'}.`;

/** What happened in a run beyond the mark, for the table's three requests. */
export interface RunFacts { total: number; flares: number; fell: number; choris: number; seconds: number; table: number; items: { label: string; score: number }[] }
export interface Goal { name: string; how: string; met: (f: RunFacts) => boolean }
const has = (f: RunFacts, label: RegExp, min: number): boolean => f.items.some((i) => label.test(i.label) && i.score >= min);
const G = {
  humo: { name: 'Ni una llamarada', how: 'que no se prenda la grasa ni una vez', met: (f: RunFacts) => f.flares === 0 },
  pasto: { name: 'Pancho se queda con las ganas', how: 'que no se caiga nada de la tabla', met: (f: RunFacts) => f.fell === 0 },
  ocho: { name: 'Que el viejo se calle', how: 'un 8 o más', met: (f: RunFacts) => f.total >= 8 },
  choris: { name: 'Dos choris para la tribuna', how: 'dos choripanes mientras esperan', met: (f: RunFacts) => f.choris >= 2 },
  rapido: { name: 'Antes de que pidan pizza', how: 'servir antes de los 12 minutos de juego', met: (f: RunFacts) => f.seconds < 720 },
  mesa: { name: 'Cada uno con lo suyo', how: 'la mesa con 8 o más', met: (f: RunFacts) => f.table >= 8 },
  vacio: { name: 'Vacío de manual', how: 'el vacío con 8 o más', met: (f: RunFacts) => has(f, /^Vac/, 8) },
  molle: { name: 'Mollejas como las de ella', how: 'las mollejas con 8 o más', met: (f: RunFacts) => has(f, /^Molleja/, 8) },
  nueve: { name: 'El suegro pide la receta', how: 'un 9 o más', met: (f: RunFacts) => f.total >= 9 },
} satisfies Record<string, Goal>;
/** Three requests per table, a reason to come back once it is passed. Never more than three: the bits are saved. */
export const GOALS: Record<string, readonly Goal[]> = { familia: [G.humo, G.pasto, G.ocho], pibes: [G.choris, G.rapido, G.pasto], suegro: [G.vacio, G.humo, G.nueve], abuela: [G.molle, G.rapido, G.mesa], treinta: [G.pasto, G.choris, G.mesa] };
export const goalsOf = (level: number): readonly Goal[] => GOALS[LEVELS[level]!.id] ?? [];

export interface Career { at: number; open: number; best: number[]; runs: number; fame: number; /** per table, a bit for each request ever met */ goals: number[] }
export const fresh = (): Career => ({ at: 0, open: 0, best: LEVELS.map(() => 0), runs: 0, fame: 0, goals: LEVELS.map(() => 0) });
/** Reads a save written by any version, or by hand: whatever does not make sense is dropped. */
export function parse(text: string | null): Career {
  const c = fresh(); let o: Partial<Record<keyof Career, unknown>>; try { o = JSON.parse(text ?? '{}') as typeof o; } catch { return c; } if (!o || typeof o !== 'object') return c;
  const n = (v: unknown, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : lo), last = LEVELS.length - 1;
  c.open = Math.floor(n(o.open, 0, last)); c.at = Math.min(c.open, Math.floor(n(o.at, 0, last))); c.runs = Math.floor(n(o.runs, 0, 1e6)); c.fame = n(o.fame, 0, 100); if (Array.isArray(o.best)) c.best = c.best.map((_, i) => n((o.best as unknown[])[i], 0, 10)); if (Array.isArray(o.goals)) c.goals = c.goals.map((_, i) => Math.floor(n((o.goals as unknown[])[i], 0, 7))); return c;
}
export interface Outcome { career: Career; passed: boolean; opened: Level | null; record: boolean; news: string; /** the table's requests: met ever, and met for the first time in this run */ goals: { name: string; how: string; done: boolean; fresh: boolean }[] }
/** Reputation moves a quarter of the way toward what the run deserved, and harder tables count for more. */
export function finish(c: Career, level: number, total: number, facts?: RunFacts): Outcome {
  const gl = goalsOf(level), metBits = facts ? gl.reduce((m, g, i) => (g.met(facts) ? m | (1 << i) : m), 0) : 0, had = c.goals[level] ?? 0;
  const L = LEVELS[level]!, passed = total >= L.pass, first = passed && level === c.open && level < LEVELS.length - 1, record = total > c.best[level]!, worth = clamp(total * 10 * (0.8 + 0.05 * level), 0, 100);
  const n: Career = { at: first ? level + 1 : level, open: first ? level + 1 : c.open, best: c.best.map((b, i) => (i === level ? Math.max(b, total) : b)), goals: c.goals.map((b, i) => (i === level ? b | metBits : b)), runs: c.runs + 1, fame: Math.round((c.fame + (worth - c.fame) * 0.25) * 10) / 10 }, opened = first ? LEVELS[level + 1]! : null;
  const news = opened ? `Se corrió la bola. Lo que sigue: ${opened.name}.` : passed ? (level === LEVELS.length - 1 ? 'Treinta platos vacíos. En el barrio ya no te dicen por el nombre: te dicen el asador.' : record ? 'Tu mejor marca en esta mesa.' : 'Cumpliste. La próxima, superate.') : c.best[level]! >= L.pass ? `Un mal domingo lo tiene cualquiera. Acá tu mejor marca sigue siendo ${dec(c.best[level]!)}.` : `Con ${dec(L.pass)} te llaman para otro asado. Esta vez, llaman a la pizzería.`;
  const was = title(c.fame), now = title(n.fame), up = n.fame > c.fame, word = now === was || level === LEVELS.length - 1 && passed ? '' : up ? ` En el barrio ya sos: ${now}.` : ` En el barrio bajaste a: ${now}.`;
  const goals = gl.map((g, i) => ({ name: g.name, how: g.how, done: !!((had | metBits) & (1 << i)), fresh: !!(metBits & (1 << i)) && !(had & (1 << i)) }));
  return { career: n, passed, opened, record, news: news + word, goals };
}
const dec = (x: number): string => (Math.round(x * 10) / 10).toString().replace('.', ',');
export const TITLES: readonly [number, string][] = [[75, 'Leyenda del barrio'], [60, 'Asador oficial'], [45, 'Buena mano'], [28, 'Promete'], [10, 'Prende el fuego'], [0, 'Nadie te conoce']];
export const title = (fame: number): string => TITLES.find(([f]) => fame >= f)![1];
