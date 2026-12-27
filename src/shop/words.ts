/** What an asador says when holding a piece. Words, not numbers. */
import type { CutSpec } from '../shared/cuts';
import { canTrim, isOld } from './stock';

export const fem = (s: Pick<CutSpec, 'kind'>): boolean => s.kind === 'tira' || s.kind === 'morcilla' || s.kind === 'molleja' || s.kind === 'provoleta';
const a = (s: CutSpec, m: string, f: string): string => (fem(s) ? f : m);
export function thicknessWords(s: CutSpec): string {
  const c = s.thickness * 100;
  if (s.kind === 'chorizo' || s.kind === 'morcilla') return c > 3.85 ? 'Bien relleno, parejo' : 'Más bien finito';
  if (s.kind === 'provoleta') return c > 2.1 ? 'Rodaja gorda' : 'Rodaja justa';
  if (s.kind === 'molleja') return c > 3.4 ? 'Gordita, de corazón' : 'Mediana, se hace pareja';
  if (s.kind === 'matambre') return 'Finito, como todo matambre';
  if (s.kind === 'bife') return c < 2.8 ? 'Bife finito: vuelta y vuelta' : c < 3.9 ? 'Dos dedos, el bife de manual' : 'Tres dedos de bife: es una decisión';
  if (c < 2.5) return 'Corte banderita: vuelta y vuelta';
  if (c < 3.4) return 'Dos dedos escasos';
  if (c < 4.2) return 'Dos dedos, justo lo que va';
  if (c < 4.8) return 'Tres dedos: dale tiempo';
  return 'Una pared. Fuego lento y paciencia';
}
export function fatWords(s: CutSpec): string {
  if (s.kind === 'provoleta') return 'Puro queso, otra forma de la felicidad';
  if (s.kind === 'chorizo') return s.marbling > 0.35 ? 'Mezcla jugosa, va a llorar grasa' : 'Más carne que tocino';
  if (s.kind === 'morcilla') return 'Cremosa, sin vueltas'; if (s.kind === 'molleja') return 'Limpita, con su telita';
  if (s.kind === 'bife') { const b = s.fatCap * 1000; return `${b < 6 ? 'Borde de grasa finito' : b < 10 ? 'Buen borde de grasa' : 'Borde de grasa generoso'}, ${s.marbling < 0.42 ? 'algo de veta' : s.marbling < 0.62 ? 'buena veta' : 'veteado que da gusto'}${s.fatHue > 0.6 ? ', grasa amarilla de campo' : ''}`; }
  const cap = s.fatCap * 1000, m = s.marbling, c = cap < 1.8 ? 'Casi sin tapa' : cap < 4.2 ? 'Tapa de grasa finita' : cap < 7 ? 'Buena tapa de grasa' : 'Tapa gruesa: ojo con el fuego';
  const v = m < 0.2 ? 'magro por dentro' : m < 0.42 ? 'algo de veta' : 'veta que da gusto', h = s.fatHue > 0.6 ? ', grasa amarilla de campo' : s.fatHue < 0.12 ? ', grasa bien blanca' : '';
  return `${c}, ${s.kind === 'tira' ? v.replace('magro', 'magra') : v}${h}`;
}
export function freshWords(s: CutSpec): string {
  const f = s.freshness; if (s.kind === 'provoleta') return f > 0.8 ? 'Estacionada justo' : 'Un poquito sudada, nada grave';
  if (isOld(s)) return f < 0.48 ? 'De ayer. Y ayer ya tenía sus años' : 'De ayer. No se lo digas al suegro';
  return f > 0.92 ? 'De hoy a la mañana, brilla' : f > 0.78 ? `${a(s, 'Fresco', 'Fresca')}, buen color` : `${a(s, 'Correcto', 'Correcta')}. Mañana ya no sé`;
}
export const boneWords = (s: CutSpec): string | null => (s.bones ? `${s.bones} huesitos` : s.kind === 'bife' ? 'Con su costilla, como corresponde' : null);
/** Hint for the inspector: what the fire will do with this. */
export function fireWords(s: CutSpec): string {
  if (s.kind === 'chorizo' || s.kind === 'morcilla') return 'Fuego suave, sin pinchar.'; if (s.kind === 'provoleta') return 'Un minuto de más y es fondue.'; if (s.kind === 'molleja') return 'Dorada y crocante, con limón.'; if (s.kind === 'matambre') return 'Primero la grasa para abajo.'; if (s.kind === 'bife') return s.thickness > 0.041 ? 'Sellalo fuerte y después brasa mansa.' : 'Brasa fuerte, una vuelta, y que descanse.';
  return canTrim(s) && s.fatCap > 0.006 ? 'Ojo con las llamaradas.' : s.thickness > 0.044 ? 'Brasa mansa y reloj largo.' : 'Se hace rápido, no te vayas a charlar.';
}
