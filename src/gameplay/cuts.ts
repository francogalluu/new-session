/** What the cook (and the family) thinks of each cut: names, when it is done, words for how it looks, and its mark. */
import type { MeatStats } from '../shared/protocol';
import type { CutKind, CutSpec, Piece } from '../shared/cuts';
import { makeSpec, TYPICAL } from '../shared/cuts';
import { VACIO } from '../shared/vacio';
import { clamp, Rng, smooth } from '../shared/rng';

interface Info { name: string; art: 'el' | 'la'; many: string; beef: boolean; salt: boolean; low: number; ready: number; over: number; }
/** low = still raw below it, ready = take it off, over = dry above it. Core °C; for the provoleta, 100 × melting. */
export const INFO: Record<CutKind, Info> = {
  vacio: { name: 'vacío', art: 'el', many: 'Vacío', beef: true, salt: true, low: 46, ready: 56, over: 67 },
  tira: { name: 'tira de asado', art: 'la', many: 'Tira de asado', beef: true, salt: true, low: 48, ready: 60, over: 75 },
  matambre: { name: 'matambre', art: 'el', many: 'Matambre', beef: true, salt: true, low: 52, ready: 64, over: 80 },
  bife: { name: 'bife con hueso', art: 'el', many: 'Bifes con hueso', beef: true, salt: true, low: 46, ready: 55, over: 66 },
  chorizo: { name: 'chorizo', art: 'el', many: 'Chorizos', beef: false, salt: false, low: 62, ready: 72, over: 91 },
  morcilla: { name: 'morcilla', art: 'la', many: 'Morcillas', beef: false, salt: false, low: 42, ready: 58, over: 88 },
  molleja: { name: 'molleja', art: 'la', many: 'Mollejas', beef: false, salt: true, low: 60, ready: 72, over: 90 },
  provoleta: { name: 'provoleta', art: 'la', many: 'Provoleta', beef: false, salt: false, low: 25, ready: 55, over: 97 },
};
export const the = (k: CutKind): string => `${INFO[k].art} ${INFO[k].name}`;
export const cap = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
/** "dalo" / "dala" */
export const lo = (k: CutKind): string => (INFO[k].art === 'el' ? 'lo' : 'la');
export const g = (k: CutKind, m: string, f: string): string => (INFO[k].art === 'el' ? m : f);

export const inner = (k: CutKind, m: MeatStats): number => (k === 'provoleta' ? m.melt * 100 : m.coreC);
export type Target = 'jugoso' | 'punto' | 'cocido';
/** Core °C at which to take beef off for a table that wants it this way; it climbs a few more while it rests. Set where the verdict's own mark for "punto" peaks. */
const FOR: Record<Target, Partial<Record<CutKind, number>>> = { jugoso: { vacio: 48, tira: 49 }, punto: { vacio: 55, tira: 57 }, cocido: { vacio: 61, tira: 62 } };
export function limits(k: CutKind, t: Target = 'punto'): { low: number; ready: number; over: number } { const i = INFO[k], ready = FOR[t][k] ?? i.ready; return { ready, low: Math.min(i.low, ready - 5), over: i.over + (ready - (FOR.punto[k] ?? i.ready)) }; }
export const isReady = (k: CutKind, m: MeatStats, t?: Target): boolean => inner(k, m) >= limits(k, t).ready;
export const isRaw = (k: CutKind, m: MeatStats, peak = 0): boolean => Math.max(peak, inner(k, m)) < INFO[k].low;

/** Words for a row that speaks of several pieces: crudo -> crudos. */
export const plural = (t: string): string => t.replace(/^(crud|pálid|dorad|quemad|list|pasad)([oa])$/, '$1$2s').replace('se está ', 'se están ').replace('le falta', 'les falta');
export type Tone = 'nada' | 'bien' | 'ojo' | 'mal';
export interface Word { text: string; tone: Tone; }
export function faceWord(k: CutKind, brown: number, char: number): Word {
  if (char > 0.45) return { text: g(k, 'quemado', 'quemada'), tone: 'mal' };
  if (char > 0.16) return { text: 'se está quemando', tone: 'ojo' };
  if (brown > 0.40) return { text: g(k, 'dorado', 'dorada'), tone: 'bien' };
  if (brown > 0.16) return { text: 'tomando color', tone: 'nada' };
  return { text: g(k, 'pálido', 'pálida'), tone: 'nada' };
}
export function innerWord(k: CutKind, m: MeatStats, t?: Target): Word {
  const i = limits(k, t), v = inner(k, m);
  if (k === 'provoleta') return v < i.low ? { text: 'firme todavía', tone: 'nada' } : v < i.ready ? { text: 'se está ablandando', tone: 'nada' } : v < i.over ? { text: 'derretida, sacala', tone: 'bien' } : { text: 'se desarma', tone: 'ojo' };
  if (v < i.low - 12) return { text: g(k, 'crudo', 'cruda'), tone: 'nada' };
  if (v < i.low) return { text: 'le falta', tone: 'nada' };
  if (v < i.ready) return { text: 'le falta poco', tone: 'nada' };
  return v < i.over ? { text: g(k, 'listo', 'lista'), tone: 'bien' } : { text: g(k, 'pasado', 'pasada'), tone: 'ojo' };
}

const NOTES: Record<'cruda' | 'reventada' | 'quemada' | 'palida' | 'seca' | 'bien', Partial<Record<CutKind, string>> & { any: string }> = {
  cruda: { any: 'Por dentro, sin novedades del fuego.', chorizo: 'Rosado adentro. A la parrilla de nuevo, por las dudas.', provoleta: 'Queso tibio en una sartén.' },
  reventada: { any: 'Reventó. El jugo se lo tomó la brasa.', morcilla: 'Reventó y se fue a pasear por la parrilla.' },
  quemada: { any: 'Negra por fuera. Se raspa y se perdona.', chorizo: 'Chorizo negro. La morcilla está ofendida.', provoleta: 'La costra pasó de dorada a histórica.' },
  palida: { any: 'Le faltó color.', chorizo: 'Hervido, más que asado.', provoleta: 'Derretida, pero sin costrita.', molleja: 'Blanda, pero sin el crocante.' },
  seca: { any: 'Se pasó de tiempo. Bajó con vino.', provoleta: 'Se desarmó toda. Se comió con cuchara.' },
  bien: { any: 'Para repetir.', chorizo: 'Jugoso y con la piel dorada. Fue directo al pan.', morcilla: 'Cremosa y entera. Nadie preguntó qué tenía.', molleja: 'Crocante afuera, manteca adentro. Hubo pelea.', provoleta: 'Dorada abajo, estirada en el medio. Volaron los panes.' },
};
const MANY: Record<keyof typeof NOTES, Partial<Record<CutKind, string>>> = {
  cruda: { chorizo: 'Rosados adentro. A la parrilla de nuevo, por las dudas.', morcilla: 'Tibias. Se untan, pero no se festejan.' }, reventada: { morcilla: 'Reventaron y se fueron a pasear por la parrilla.', chorizo: 'Reventaron. El jugo se lo tomó la brasa.' },
  quemada: { chorizo: 'Chorizos negros. Las morcillas están ofendidas.', morcilla: 'Más negras que de costumbre. Se notó igual.' }, palida: { chorizo: 'Hervidos, más que asados.', morcilla: 'Calientes, pero con la piel de goma.' }, seca: {},
  bien: { chorizo: 'Jugosos y con la piel dorada. Fueron directo al pan.', morcilla: 'Cremosas y enteras. Nadie preguntó qué tenían.' },
};
/** Mark 0..10 and a line for everything that is not judged like a steak. */
export function judge(k: CutKind, m: MeatStats, peak: number, many = false): { score: number; note: string } {
  const i = INFO[k], v = k === 'provoleta' ? inner(k, m) : Math.max(peak, m.coreC), worst = Math.max(...m.char), br = 0.4 * (m.brown[0] + m.brown[1]) / 2 + 0.6 * Math.min(...m.brown);
  const done = smooth(i.low - 6, i.ready, v) * (1 - 0.7 * smooth(i.over, i.over + 10, v)), colour = smooth(0.06, 0.40, k === 'provoleta' ? Math.max(...m.brown) : br) * (1 - smooth(0.12, 0.6, worst));
  let s = 10 * (0.52 * done + 0.34 * colour + 0.14 * smooth(0.45, 0.8, m.moisture)); s -= 2.8 * m.burst;
  let w: keyof typeof NOTES = 'bien';
  if (v < i.low) { w = 'cruda'; s = Math.min(s, 3.2); } else if (worst > 0.35) { w = 'quemada'; s = Math.min(s, 4.4); } else if (m.burst > 0.35) w = 'reventada'; else if (v > i.over + 5) w = 'seca'; else if (colour < 0.4) { w = 'palida'; s = Math.min(s, 6.4); }
  return { score: Math.round(clamp(s, 0, 10) * 10) / 10, note: (many ? MANY[w][k] : undefined) ?? NOTES[w][k] ?? NOTES[w].any };
}

/** "Lo de siempre": a sensible Sunday for six. */
export function usualOrder(seed: number): Piece[] {
  const r = new Rng(seed * 31 + 7), s: CutSpec[] = [{ ...VACIO }, makeSpec('tira', r)]; for (let i = 0; i < 4; i++) s.push(makeSpec('chorizo', r)); for (let i = 0; i < 2; i++) s.push(makeSpec('morcilla', r)); s.push(makeSpec('molleja', r), makeSpec('provoleta', r));
  return s.map((spec, id) => ({ id, spec }));
}
export const onlyOne = (k: CutKind, seed: number): Piece[] => [{ id: 0, spec: k === 'vacio' ? VACIO : makeSpec(k, new Rng(seed * 31 + 7)) }]; void TYPICAL;
