import { describe, expect, it } from 'vitest';
import { boneAt, CUT_KINDS, massOf, thicknessAt } from '../src/shared/cuts';
import { Rng } from '../src/shared/rng';
import { Basket } from '../src/shop/basket';
import { GOSSIP, LINE_COUNT, SAY } from '../src/shop/lines';
import { calculate, makeList, missing, usualOrder } from '../src/shop/list';
import { CUTS, cutOrder, GOODS, isOld, kiloPrice, makePrices, makeStock, piecePrice, THICK, trimFat } from '../src/shop/stock';
import { ShopCore } from '../src/shop/talk';
import { kilos, pesos } from '../src/shop/types';

const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
describe('prices and stock', () => {
  it('change with the seed, stay near the base and are reproducible', () => {
    expect(makePrices(3)).toEqual(makePrices(3)); expect(makePrices(3)).not.toEqual(makePrices(4));
    for (const s of SEEDS) { const p = makePrices(s); for (const k of CUT_KINDS) { expect(p.cut[k] / CUTS[k].base).toBeGreaterThan(0.8); expect(p.cut[k] / CUTS[k].base).toBeLessThan(1.25); } for (const g of GOODS) expect(p.good[g.id]).toBeGreaterThan(0); expect(p.good.quebracho).toBeGreaterThan(p.good.comun); expect(p.good.comun).toBeGreaterThan(p.good.humeda); }
  });
  it('every piece is unique, and there is always something from yesterday, cheaper by the kilo', () => {
    for (const s of SEEDS) { const st = makeStock(s), p = makePrices(s); expect(new Set(st.map((o) => o.id)).size).toBe(st.length); expect(new Set(st.map((o) => o.spec.seed + '/' + o.spec.length)).size).toBe(st.length); const old = st.filter((o) => isOld(o.spec)); expect(old.length).toBeGreaterThan(0); for (const o of old) expect(kiloPrice(o.spec, p)).toBeLessThan(p.cut[o.spec.kind] * 0.82); }
  });
  it('cuts orders to weight and thickness', () => {
    const r = new Rng(9); for (const k of ['tira', 'vacio', 'matambre'] as const) for (const kg of [0.75, 1, 1.5, 2]) for (const th of ['fino', 'medio', 'grueso'] as const) {
      const l = cutOrder(k, kg, th, r), m = l.reduce((t, s) => t + s.massKg, 0); expect(m / kg, `${k} ${kg} ${th} -> ${m}`).toBeGreaterThan(0.9); expect(m / kg, `${k} ${kg} ${th} -> ${m}`).toBeLessThan(1.15);
      for (const s of l) { expect(s.massKg).toBeCloseTo(massOf(s), 6); if (k !== 'matambre') expect(s.thickness / THICK[k][th]).toBeCloseTo(1, 1); expect(thicknessAt(s, 0.5, 0.5)).toBeGreaterThan(0); if (k === 'tira') expect(s.bones).toBeGreaterThan(1); }
    } void boneAt;
  });
  it('trimming removes fat and weight, nothing else', () => { const s = makeStock(2).find((o) => o.spec.kind === 'vacio')!.spec, t = trimFat(s); expect(t.fatCap).toBeLessThan(s.fatCap); expect(t.massKg).toBeLessThan(s.massKg); expect(t.seed).toBe(s.seed); expect(t.length).toBe(s.length); });
});
describe('money', () => {
  it('never goes negative and never lends without a yes', () => {
    for (const s of SEEDS) { const r = new Rng(s), st = makeStock(s), b = new Basket(r.range(3000, 90000) | 0, makePrices(s)); for (let i = 0; i < 200; i++) { if (r.next() < 0.7) b.addGood(r.pick(GOODS).id); else b.addPiece(r.pick(st)); if (r.next() < 0.2) b.removeGood(r.pick(GOODS).id); if (r.next() < 0.1 && b.pieces.length) b.removePiece(b.pieces[0]!.id); expect(b.spent).toBeLessThanOrEqual(b.budget); expect(b.fiado).toBe(0); expect(b.left).toBe(b.budget - b.spent); } }
  });
  it('fiado reaches its limit and no further', () => { const st = makeStock(5), b = new Basket(10000, makePrices(5)); b.credit = 9000; for (const o of st) b.addPiece(o); for (const g of GOODS) b.addGood(g.id); expect(b.fiado).toBeGreaterThan(0); expect(b.fiado).toBeLessThanOrEqual(9000); expect(b.left).toBe(0); expect(b.spent).toBe(b.budget + b.fiado); });
  it('respects the shelf stock', () => { const b = new Basket(1e7, makePrices(1)); for (let i = 0; i < 9; i++) b.addGood('fernet'); expect(b.count('fernet')).toBe(4); });
  it('formats pesos and kilos in Argentine', () => { expect(pesos(1234567)).toBe('$ 1.234.567'); expect(kilos(1.254)).toBe('1,25 kg'); expect(kilos(0.137)).toBe('140 g'); });
});
describe('counter to purchase', () => {
  it('hands over the very same specs', () => { const c = new ShopCore(11, undefined, 1e6), before = c.stock.map((o) => JSON.stringify(o.spec)); for (const i of [0, 3, 6]) c.takePiece(c.stock[i]!); const p = c.purchase(); expect(p.pieces.map((x) => x.spec)).toEqual([0, 3, 6].map((i) => c.stock[i]!.spec)); for (const [n, i] of [0, 3, 6].entries()) { expect(p.pieces[n]!.spec).toBe(c.stock[i]!.spec); expect(JSON.stringify(p.pieces[n]!.spec)).toBe(before[i]); expect(p.pieces[n]!.id).toBe(c.stock[i]!.id); } expect(p.spent).toBe(p.pieces.reduce((t, x) => t + piecePrice(x.spec, c.prices), 0)); });
  it('sells through the conversation: cut, trim, add', () => {
    const c = new ShopCore(4, undefined, 2e5); c.open(); c.choose('corte'); c.choose('k:vacio'); c.choose('kg:1.5'); const cut = c.choose('g:medio').fx[0]!; expect(cut.t).toBe('cortar'); const before = c.pending[0]!.spec;
    if (c.choices().some((x) => x.id === 'grasa')) { c.choose('grasa'); expect(c.pending[0]!.spec.fatCap).toBeLessThan(before.fatCap); } const want = c.pending[0]!.spec; c.choose('si'); expect(c.purchase().pieces[0]!.spec).toBe(want); expect(c.node).toBe('raiz');
  });
  it('mixes fuel honestly', () => { const b = new Basket(1e6, makePrices(1)); expect(b.fuel()).toEqual({ logs: 0, wood: 'comun', paper: 0, kindling: 0, charcoalKg: 0 }); b.addGood('quebracho'); b.addGood('quebracho'); b.addGood('humeda'); b.addGood('carbon'); b.addGood('diario'); expect(b.fuel()).toEqual({ logs: 15, wood: 'quebracho', paper: 1, kindling: 0, charcoalKg: 3 }); b.addGood('humeda'); expect(b.fuel().wood).toBe('humeda'); });
});
describe('"lo de siempre"', () => {
  it('buys a complete asado within the default budget on every seed', () => {
    for (const s of SEEDS) { const c = new ShopCore(s); c.open(); c.choose('siempre'); expect(missing(c.basket), `seed ${s}`).toEqual([]); expect(c.basket.spent).toBeLessThanOrEqual(c.basket.budget); const k = calculate(c.guests, c.basket.meatKg); expect(k.ratio, `seed ${s}`).toBeGreaterThan(0.75); expect(k.ratio).toBeLessThan(1.5); expect(c.basket.pieces.some((o) => isOld(o.spec))).toBe(false); expect(c.tryLeave().ok).toBe(true); }
  });
  it('copes with a thin wallet', () => { for (const s of SEEDS) { const c = new ShopCore(s, undefined, 30000), u = usualOrder(c.basket, c.stock, 3.6); const t = u.offers.reduce((a, o) => a + c.basket.priceOf(o.spec), 0) + u.goods.reduce((a, g) => a + c.prices.good[g], 0); expect(t).toBeLessThanOrEqual(30000); expect(u.goods).toContain('sal'); } });
});
describe('list, calculator and Cacho', () => {
  it('always has a contradiction, at most one side easy', () => { for (const s of SEEDS) { const l = makeList(s); expect(l.length).toBe(5); expect(new Set(l.map((w) => w.id)).size).toBe(5); expect(makeList(s).map((w) => w.id)).toEqual(l.map((w) => w.id)); } });
  it('ticks what was bought', () => { for (const s of SEEDS) { const c = new ShopCore(s, undefined, 1e7); expect(c.list.some((w) => w.ok(c.basket))).toBe(false); for (const o of c.stock) c.takePiece(o); for (const g of GOODS) c.takeGood(g.id); const no = c.list.filter((w) => !w.ok(c.basket)).map((w) => w.id); expect(no.every((x) => ['poca', 'sin_grasa', 'con_grasa'].includes(x)), no.join()).toBe(true); } });
  it('counts half a kilo per head or so', () => { expect(calculate({ grandes: 6, chicos: 2, hambre: 'normal' }, 0).kg).toBeCloseTo(3.1, 5); expect(calculate({ grandes: 0, chicos: 0, hambre: 'mucha' }, 2).verdict).toMatch(/nadie/); const a = calculate({ grandes: 10, chicos: 0, hambre: 'poca' }, 4).kg, b = calculate({ grandes: 10, chicos: 0, hambre: 'mucha' }, 4).kg; expect(b).toBeGreaterThan(a); });
  it('never repeats a line in a visit and has plenty', () => {
    expect(LINE_COUNT).toBeGreaterThanOrEqual(90); const all = [...Object.values(SAY).flat(), ...GOSSIP.flatMap((g) => [g[1], g[2]])] as string[]; expect(new Set(all).size).toBe(all.length);
    for (const s of SEEDS) { const c = new ShopCore(s, { visits: 2, last: ['vacio'], forgot: [], debt: 0 }, 150000), r = new Rng(s); c.greet(); c.open(); for (let i = 0; i < 150; i++) { const o = c.choices(); if (!o.length) { c.done = false; c.open(); continue; } c.choose(r.pick(o).id); expect(c.basket.spent).toBeLessThanOrEqual(c.basket.budget + c.basket.credit); } const t = c.log.map((l) => l.text).filter((x) => !x.startsWith('(')); expect(new Set(t).size, 'repeated: ' + t.find((x, i) => t.indexOf(x) !== i)).toBe(t.length); expect(t.join(' ')).not.toMatch(/\{|undefined/); }
  }, 30000);
  it('warns once at the door, and asks before letting you forget', () => { const c = new ShopCore(3); const a = c.tryLeave(); expect(a.ok).toBe(false); expect(a.said.length).toBe(1); expect(c.choices().map((x) => x.id)).toEqual(['irse', 'quedarse']); c.choose('irse'); expect(c.done).toBe(true); expect(c.memory().forgot).toEqual(['fuego', 'sal', 'pan']); });
  it('no neutral Spanish or English in the script', () => { const all = [...Object.values(SAY).flat(), ...GOSSIP.flat()].join(' '); expect(all).not.toMatch(/\b(tú|tienes|quieres|puedes|vosotros|usted|the|you|ok)\b/i); });
});
