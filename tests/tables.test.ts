import { describe, expect, it } from 'vitest';
import { LEVELS } from '../src/gameplay/career';
import { SHOWS, showOf } from '../src/gameplay/tables';
import { LINES } from '../src/gameplay/dialogue/lines';
import { ShopCore } from '../src/shop/talk';
import { DATOS } from '../src/shop/dato';
import { NAMES } from '../src/gameplay/dialogue/types';

describe('each table its own Sunday', () => {
  it('every level has a show whose host and speakers are at the table, and whose own trouble it can bring', () => {
    for (const L of LEVELS) {
      const s = showOf(L.id); expect(SHOWS[L.id]).toBeDefined(); expect(s.cast).toContain(s.host); expect(s.kinds).toContain(s.first);
      for (const [who] of s.intro) expect(s.cast).toContain(who);
      if (!s.cast.includes('primo')) expect(s.kinds).not.toContain('pelota');
    }
    expect(showOf('suegro').cast).toContain('suegro'); for (const id of ['familia', 'pibes', 'abuela', 'treinta']) expect(showOf(id).cast).not.toContain('suegro');
    expect(new Set(LEVELS.map((L) => showOf(L.id).first)).size).toBeGreaterThanOrEqual(4);
  });
  it('lines kept for one table are spoken by someone who sits at it', () => {
    for (const l of LINES) for (const t of l.table ?? []) expect(showOf(t).cast).toContain(l.who);
  });
});

describe('Don Cacho: the tip, the haggling and the yapa', () => {
  const buy = (table: string, ids: string[], visits = 0) => { const c = new ShopCore(5, { visits, last: [], forgot: [], debt: 0 }, 130000, 8, table); c.greet(); c.open(); for (const id of ids) c.choose(id); return c; };
  it('greets with the table\'s tip, and following it is what the tip says', () => {
    const c = new ShopCore(5, undefined, 100000, 5, 'suegro'); expect(c.greet().some((s) => s.text === DATOS.suegro!.say)).toBe(true);
    const thin = buy('suegro', ['corte', 'k:bife', 'kg:1', 'g:fino', 'si', 'siempre']), thick = buy('suegro', ['corte', 'k:bife', 'kg:1', 'g:grueso', 'si', 'siempre']);
    expect(DATOS.suegro!.met(thin.purchase())).toBe(false); expect(DATOS.suegro!.met(thick.purchase())).toBe(true);
  });
  it('only who comes asks for things, and Don Héctor writes only for his own table', () => {
    for (const L of LEVELS) for (let seed = 1; seed < 12; seed++) { const names = showOf(L.id).cast.map((c) => NAMES[c]), l = new ShopCore(seed, undefined, 100000, 6, L.id).list; for (const w of l) expect(names).toContain(w.who); expect(l.length).toBeGreaterThan(1); }
    expect(new ShopCore(3).list.some((w) => w.who === 'Don Héctor')).toBe(false);
  });
  it('a regular gets a better price than a newcomer, and calling him a thief costs the yapa', () => {
    const a = buy('familia', ['precio', 'r:cliente', 'siempre'], 3), b = buy('familia', ['precio', 'r:cliente', 'siempre'], 0); expect(a.basket.discount).toBeLessThan(1); expect(b.basket.discount).toBe(1); expect(a.basket.spent).toBeLessThan(b.basket.spent);
    const nice = buy('familia', ['chisme', 'siempre']); expect(nice.tryLeave().ok).toBe(true); expect(nice.purchase().yapa).toBe(true); expect(nice.purchase().pieces.filter((p) => p.spec.kind === 'chorizo').length).toBeGreaterThan(buy('familia', ['chisme', 'siempre']).basket.pieces.filter((o) => o.spec.kind === 'chorizo').length);
    const rude = buy('familia', ['precio', 'r:caro', 'chisme', 'siempre']); rude.tryLeave(); expect(rude.purchase().yapa).toBeUndefined();
    const ids = nice.purchase().pieces.map((p) => p.id); expect(new Set(ids).size).toBe(ids.length);
  });
});
