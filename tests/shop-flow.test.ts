import { describe, expect, it } from 'vitest';
import { ShopFlow, type Panel, type PanelState, type Stage, type Station, type Summary } from '../src/shop/flow';
import { ShopCore } from '../src/shop/talk';
import type { GoodId } from '../src/shop/types';

/** Stage that finishes everything at once, panel that remembers the last thing it was told. */
function shop(budget = 95000) {
  const log: string[] = [], seen: { state?: PanelState; summary?: Summary | null; nope: number } = { nope: 0 };
  const stage = { station: 'mostrador' as Station, busy: 0, goTo(s: Station) { this.station = s; }, highlight() {}, speak() {}, serve(_id: number, a: () => void, b: () => void) { log.push('serve'); a(); b(); return true; }, serveGood(id: GoodId, b: () => void) { log.push('good:' + id); b(); }, addOffer() { log.push('add'); }, removeOffer() { log.push('remove'); }, show(_i: number[], a: () => void) { log.push('show'); a(); }, bagShown(_i: number[], b: () => void) { log.push('bagShown'); b(); }, returnShown() { log.push('return'); }, putBack() { log.push('putBack'); }, setBag() {} };
  const panel: Panel = { state: (s) => (seen.state = s), say() {}, label() {}, ticket() {}, talk() {}, summary: (s) => (seen.summary = s), nope: () => seen.nope++ };
  const core = new ShopCore(1, undefined, budget), flow = new ShopFlow(core, stage as Stage, panel); flow.start(); return { core, flow, stage, log, seen };
}
describe('visit to the shop', () => {
  it('buys a piece and an article with one click each', () => {
    const { core, flow, log, seen } = shop(), o = core.stock[0]!; flow.click({ t: 'pieza', id: o.id }); expect(core.basket.pieces).toContain(o); expect(log).toContain('serve');
    flow.click({ t: 'cosa', id: 'sal' }); expect(core.basket.count('sal')).toBe(1); expect(seen.state!.items).toBe(2); flow.takeOut('p' + o.id); expect(core.basket.pieces).toHaveLength(0); expect(log).toContain('putBack');
  });
  it('is out in three presses with the usual order, inside the budget', async () => {
    const { flow, seen } = shop(); flow.usual(); expect(seen.state!.ready).toBe(true); flow.pay(); expect(seen.summary!.miss).toEqual([]); flow.leave(); const p = await flow.done; expect(p.pieces.length).toBeGreaterThan(0); expect(p.fuel.logs + p.fuel.charcoalKg).toBeGreaterThan(0); expect(p.spent).toBeLessThanOrEqual(95000);
  });
  it('warns once when something basic is missing and lets you go anyway', async () => {
    const { core, flow, seen } = shop(); flow.click({ t: 'pieza', id: core.stock[0]!.id }); flow.pay(); expect(flow.paid).toBe(false); expect(flow.talking).toBe(true); flow.pay(); expect(flow.paid).toBe(true); expect(seen.summary!.miss).toContain('sal'); flow.leave(); expect((await flow.done).pieces).toHaveLength(1);
  });
  it('refuses what you cannot pay', () => { const { core, flow, seen } = shop(100); flow.click({ t: 'pieza', id: core.stock[0]!.id }); expect(seen.nope).toBe(1); expect(core.basket.empty).toBe(true); });
  it('cuts to order: shown on the scale, then bagged or taken away', () => {
    const { core, flow, log } = shop(); flow.talk(); for (const c of ['corte', 'k:tira', 'kg:1', 'g:medio']) flow.choose(c); expect(log).toContain('show'); flow.choose('si'); expect(log).toContain('bagShown'); expect(core.basket.pieces.length).toBeGreaterThan(0);
    for (const c of ['corte', 'k:tira', 'kg:1', 'g:fino']) flow.choose(c); flow.choose('no'); expect(log).toContain('remove'); flow.endTalk(); expect(flow.talking).toBe(false);
  });
});
