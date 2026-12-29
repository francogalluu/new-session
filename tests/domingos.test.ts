import { describe, expect, it } from 'vitest';
import { afterRun, LAST, readProgress, saveProgress, sunday } from '../src/gameplay/domingos';
import { expressOrder } from '../src/gameplay/express';

const mem = (): Storage => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage; };

describe('express Sundays', () => {
  it('starts on the first Sunday and keeps the record and the Sunday', () => {
    const s = mem(), p = readProgress(s); expect(p).toEqual({ runs: 0, best: 0, bestStars: 0, level: 1 });
    expect(afterRun(p, 2400, 2)).toEqual({ record: true, up: true, news: expect.stringContaining('bife') }); saveProgress(s, p);
    const q = readProgress(s); expect(q.level).toBe(2); expect(q.best).toBe(2400); expect(q.runs).toBe(1);
    expect(afterRun(q, 1800, 1)).toEqual({ record: false, up: false, news: 'Con dos estrellas pasás al domingo 3.' }); expect(q.level).toBe(2); expect(q.best).toBe(2400);
  });
  it('never goes past the last Sunday, and a broken save starts over', () => {
    const p = { runs: 9, best: 3000, bestStars: 3, level: LAST }; expect(afterRun(p, 3100, 3).up).toBe(false); expect(p.level).toBe(LAST);
    const s = mem(); s.setItem('asador.express', '{nope'); expect(readProgress(s).level).toBe(1);
    s.setItem('asador.express', JSON.stringify({ level: 99, best: -5 })); expect(readProgress(s)).toMatchObject({ level: LAST, best: 0 });
    expect(readProgress(null).level).toBe(1);
  });
  it('each Sunday asks a little more than the one before', () => {
    for (let l = 2; l <= LAST; l++) {
      const a = sunday(l - 1), b = sunday(l);
      expect(b.troubles[0]).toBeGreaterThanOrEqual(a.troubles[0]); expect(b.gap).toBeLessThan(a.gap); expect(b.gauge).toBeGreaterThan(a.gauge);
      expect(b.turn[1] - b.turn[0]).toBeLessThan(a.turn[1] - a.turn[0]); expect(b.guests.length).toBeGreaterThanOrEqual(a.guests.length);
    }
    expect(sunday(1).guests).not.toContain('abuela'); expect(sunday(3).guests).toContain('abuela'); expect(sunday(5).guests).toContain('ruben');
  });
  it('the bife comes on the second Sunday and the mollejas on the fourth', () => {
    for (let seed = 1; seed < 30; seed++) {
      const k = (l: number) => expressOrder(seed, l).map((p) => p.spec.kind);
      expect(k(1)).not.toContain('bife'); expect(k(2)).toContain('bife'); expect(k(3)).not.toContain('molleja');
      expect(k(4)).toContain('molleja'); expect(k(4).length).toBeLessThanOrEqual(8); expect(k(1).filter((x) => x === 'chorizo').length).toBeGreaterThanOrEqual(4);
    }
  });
});
