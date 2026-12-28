import { describe, expect, it } from 'vitest';
import { settle, type Table } from '../src/gameplay/dialogue/verdict';
import { kilosFor, LEVELS, orderFor } from '../src/gameplay/career';
import type { Verdict } from '../src/ui/hud';
import { missing } from '../src/shop/list';
import { ShopCore } from '../src/shop/talk';
import { parseMemory, NO_MEMORY } from '../src/shop/types';

const cooked = (total: number): Verdict => ({ total, items: ['Vacío', 'Chorizos'].map((label) => ({ label, score: total, note: 'x' })), phrase: 'gloria', who: 'El viejo', applause: total >= 7.5 });
const at = (x: Partial<Table> = {}): Table => ({ served: [{ name: 'La Caro', score: 9 }, { name: 'El viejo', score: 8 }], lost: 0, stolen: 0, kg: 5, need: 3, ...x });
describe('the table has the last word', () => {
  it('leaves a good run alone', () => { const v = settle(cooked(8.6), at()); expect(v.total).toBeGreaterThan(8); expect(v.phrase).toBe('gloria'); expect(v.items.map((i) => i.label)).toEqual(['Vacío', 'Chorizos', 'La mesa']); expect(v.applause).toBe(true); });
  it('an empty board is a disaster however well it was cooked', () => { const v = settle(cooked(9), at({ served: [], lost: 5, kg: 0 })); expect(v.total).toBeLessThan(2); expect(v.applause).toBe(false); expect(v.phrase).not.toBe('gloria'); expect(v.items.at(-1)!.note).toContain('vacía'); });
  it('two perfect chorizos do not feed six people', () => { const v = settle(cooked(9.5), at({ kg: 0.28, need: kilosFor(6) })); expect(v.total).toBeLessThan(LEVELS[0]!.pass + 1); expect(v.items.some((i) => i.label === 'Cantidad' && i.score < 3)).toBe(true); expect(v.phrase).not.toBe('gloria'); });
  it('a little short costs a little, and enough costs nothing', () => { const full = settle(cooked(8), at({ kg: 3 })).total, near = settle(cooked(8), at({ kg: 2 })).total; expect(full - near).toBeGreaterThan(0); expect(full - near).toBeLessThan(1); expect(settle(cooked(8), at({ kg: 2.3 })).total).toBe(full); });
  it('never shows more than seven rows', () => { const v = cooked(6); v.items = Array.from({ length: 7 }, (_, i) => ({ label: String(i), score: 6, note: '' })); for (const kg of [0.5, 5]) { const l = settle(v, at({ kg })).items; expect(l.length).toBeLessThanOrEqual(7); expect(l.at(-1)!.label).toBe('La mesa'); } });
});
describe('what to buy for each table', () => {
  it('the usual order without the shop feeds everybody, on every level', () => { for (const l of LEVELS) for (const s of [1, 5, 9]) expect(orderFor(l, s).reduce((a, p) => a + (p.spec.kind === 'provoleta' ? 0 : p.spec.massKg), 0) / kilosFor(l.guests), l.name).toBeGreaterThan(0.75); });
  it('"lo de siempre" brings enough meat, fire for it and at least a chorizo, inside every budget', () => {
    for (const l of LEVELS) for (let s = 1; s <= 25; s++) { const c = new ShopCore(s, undefined, l.budget, l.guests); c.open(); c.choose('siempre'); const b = c.basket, at = `${l.id} seed ${s} ${b.meatKg.toFixed(1)} kg`; expect(missing(b), at).toEqual([]); expect(b.spent).toBeLessThanOrEqual(l.budget); expect(b.meatKg / kilosFor(l.guests), at).toBeGreaterThan(l.guests > 20 ? 0.6 : 0.75); expect(b.meatKg / kilosFor(l.guests), at).toBeLessThan(2.1); expect(b.pieces.some((o) => o.spec.kind === 'chorizo'), at).toBe(true); const f = b.fuel(); expect(f.logs).toBeGreaterThanOrEqual(5); expect([f.paper, f.kindling]).toEqual([2, 2]); }
  }, 60000); /* 125 visits to the shop take about 5 s alone, more when the machine is busy: the 5 s default made it fail at random */
});
describe("Cacho's notebook", () => {
  it('survives anything written in it', () => {
    for (const t of [null, '', '{', 'null', '7', '[]', '"x"']) expect(parseMemory(t)).toEqual(NO_MEMORY);
    const m = parseMemory('{"visits":"dos","last":["dragon","tira",3],"forgot":"sal","debt":1e12,"fame":null}'); expect(m).toEqual({ visits: 0, last: ['tira'], forgot: [], debt: 16000 }); const c = new ShopCore(3, { ...m, visits: 2 }); expect(c.greet().map((l) => l.text).join()).not.toMatch(/undefined|NaN/); expect(c.basket.budget).toBeGreaterThan(0);
  });
  it('reads back what it wrote', () => { const c = new ShopCore(3); c.open(); c.choose('siempre'); const m = c.memory(); const back = parseMemory(JSON.stringify(m)); expect(back.visits).toBe(1); expect([...back.last].sort()).toEqual([...m.last].sort()); });
});
