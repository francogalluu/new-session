/**
 * Sundays of the express asado: the record, the Sunday you are on, and what each new Sunday brings.
 * Two stars or more move you to the next Sunday (six in all); each one is a little quicker and busier, and some bring a new cut or a new guest.
 * Kept in the browser (localStorage 'asador.express'); captures and tests read the Sunday from ?domingo= and never save.
 */
import type { CharacterId } from './dialogue/types';

export interface Progress { runs: number; best: number; bestStars: number; level: number }
export const LAST = 6;
const KEY = 'asador.express';
const fresh = (): Progress => ({ runs: 0, best: 0, bestStars: 0, level: 1 });

export function readProgress(store: Pick<Storage, 'getItem'> | null): Progress {
  try { const p = JSON.parse(store?.getItem(KEY) ?? 'null') as Partial<Progress> | null; if (!p) return fresh(); const n = (x: unknown, d: number) => (typeof x === 'number' && isFinite(x) ? x : d);
    return { runs: Math.max(0, n(p.runs, 0)), best: Math.max(0, n(p.best, 0)), bestStars: Math.max(0, Math.min(3, n(p.bestStars, 0))), level: Math.max(1, Math.min(LAST, Math.round(n(p.level, 1)))) }; } catch { return fresh(); }
}
export function saveProgress(store: Pick<Storage, 'setItem'> | null, p: Progress): void { try { store?.setItem(KEY, JSON.stringify(p)); } catch { /* private mode: nothing kept */ } }

/** What a Sunday asks: how many troubles, how fast the gauges run and how narrow their green, how close to the moment a turn must be for «¡Justo!». */
export interface Sunday { level: number; troubles: [number, number]; gap: number; gauge: number; narrow: number; turn: [number, number]; bife: boolean; mollejas: boolean; guests: CharacterId[] }
const ALL: CharacterId[] = ['viejo', 'vieja', 'ruben', 'abuela', 'tincho', 'caro', 'primo'];
/** Who is not at the table yet, and the Sunday each one first comes. */
const LATE: Partial<Record<CharacterId, number>> = { abuela: 3, ruben: 5 };
export function sunday(level: number): Sunday {
  const L = Math.max(1, Math.min(LAST, level)), k = L - 1;
  return {
    level: L, troubles: L === 1 ? [3, 4] : L <= 3 ? [4, 5] : L <= 5 ? [5, 6] : [6, 7], gap: Math.max(16, 23 - k * 1.4),
    gauge: 1 + 0.1 * k, narrow: 0.012 * k, turn: [0.75 + 0.02 * k, 1.3 - 0.03 * k], bife: L >= 2, mollejas: L >= 4,
    guests: ALL.filter((g) => (LATE[g] ?? 1) <= L),
  };
}
/** What a Sunday brings that the one before did not, in words for the end screen. */
export const NEWS: Record<number, string> = {
  2: 'Próximo domingo: un bife que pide su sal.',
  3: 'Próximo domingo: viene la abuela, y mira todo.',
  4: 'Próximo domingo: mollejas, y más líos.',
  5: 'Próximo domingo: cae el tío Rubén.',
  6: 'Próximo domingo: el más difícil. Todos a la mesa.',
};
/** A finished run: the record and the next Sunday. Returns what changed, for the end screen. */
export function afterRun(p: Progress, total: number, stars: number): { record: boolean; up: boolean; news: string | null } {
  const record = total > p.best; p.runs += 1; if (record) p.best = total; p.bestStars = Math.max(p.bestStars, stars);
  const up = stars >= 2 && p.level < LAST; if (up) p.level += 1;
  return { record, up, news: up ? NEWS[p.level] ?? null : p.level < LAST ? `Con dos estrellas pasás al domingo ${p.level + 1}.` : null };
}
