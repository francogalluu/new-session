import { describe, expect, it } from 'vitest';
import { LEVELS, finish, fresh, orderFor, parse, title } from '../src/gameplay/career';
import { TYPICAL } from '../src/shared/cuts';
import { FIREBOX, GRILL } from '../src/config/layout';

describe('career', () => {
  it('asks a little more each time', () => { for (let i = 1; i < LEVELS.length; i++) expect(LEVELS[i]!.pass).toBeGreaterThan(LEVELS[i - 1]!.pass); expect(LEVELS.length).toBe(5); expect(new Set(LEVELS.map((l) => l.id)).size).toBe(5); });
  it('every order fits on the grill in at most two rounds', () => { const area = (GRILL.x1 - GRILL.x0) * (GRILL.z1 - GRILL.z0); for (const l of LEVELS) { const used = l.order.reduce((s, [k, n]) => s + n * TYPICAL[k].length * TYPICAL[k].width, 0); expect(used / area, l.name).toBeLessThan(2 * 0.7); } void FIREBOX; });
  it('gives unique ids and the same order for the same seed', () => { for (const l of LEVELS) { const a = orderFor(l, 5); expect(new Set(a.map((p) => p.id)).size).toBe(a.length); expect(orderFor(l, 5)).toEqual(a); } });
  it('opens the next table once, and only from the newest one', () => {
    let c = fresh(); let o = finish(c, 0, 4.9); expect([o.passed, o.opened, o.career.open]).toEqual([false, null, 0]); expect(o.news).toContain('5');
    o = finish(c, 0, 5); expect(o.opened?.id).toBe('pibes'); c = o.career; expect([c.open, c.at]).toEqual([1, 1]); o = finish(c, 0, 9); expect([o.opened, o.career.open, o.career.at]).toEqual([null, 1, 0]); expect(o.career.best[0]).toBe(9);
    const bad = finish(o.career, 0, 3); expect(bad.career.best[0]).toBe(9); expect(bad.news).toContain('sigue siendo 9');
  });
  it('can always be finished: every run can be repeated and the last one ends the story', () => { let c = fresh(); for (let i = 0; i < 5; i++) c = finish(c, c.at, 10).career; expect(c.open).toBe(4); expect(finish(c, 4, 10).opened).toBeNull(); expect(c.fame).toBeGreaterThan(60); expect(title(c.fame)).toBe('Asador oficial'); expect(title(0)).toBe('Nadie te conoce'); });
  it('survives broken saves', () => { for (const t of [null, '', '{', 'null', '7', '[]', '{"open":99,"at":-3,"best":["x",44],"fame":null}']) { const c = parse(t); expect(c.best.length).toBe(5); expect(c.at).toBeGreaterThanOrEqual(0); expect(c.at).toBeLessThanOrEqual(c.open); expect(c.open).toBeLessThan(5); expect(c.best.every((b) => b >= 0 && b <= 10)).toBe(true); } const c = finish(fresh(), 0, 8).career; expect(parse(JSON.stringify(c))).toEqual(c); });
});

import { GOALS, goalsOf, type RunFacts } from '../src/gameplay/career';
describe('the table asks for more', () => {
  const run = (o: Partial<RunFacts> = {}): RunFacts => ({ total: 8.5, flares: 0, fell: 0, choris: 0, seconds: 900, table: 7, items: [{ label: 'Vacío', score: 8.5 }], ...o });
  it('three requests per table, each named once', () => { for (const l of LEVELS) { expect(GOALS[l.id]!.length).toBe(3); expect(new Set(goalsOf(LEVELS.indexOf(l)).map((g) => g.name)).size).toBe(3); } });
  it('remembers what was met, marks what is new, and old saves keep working', () => {
    let c = parse('{"open":1,"at":0,"best":[6,0,0,0,0],"fame":20}'); expect(c.goals).toEqual([0, 0, 0, 0, 0]);
    let o = finish(c, 0, 8.5, run()); expect(o.goals.map((g) => [g.done, g.fresh])).toEqual([[true, true], [true, true], [true, true]]); c = o.career; expect(c.goals[0]).toBe(7);
    o = finish(c, 0, 5, run({ total: 5, flares: 2, fell: 1 })); expect(o.goals.every((g) => g.done && !g.fresh)).toBe(true); expect(o.career.goals[0]).toBe(7);
    expect(parse(JSON.stringify(o.career)).goals[0]).toBe(7); expect(parse('{"goals":[99,"x",-1]}').goals).toEqual([7, 0, 0, 0, 0]);
    expect(finish(fresh(), 0, 6).goals.every((g) => !g.done)).toBe(true);
  });
});
