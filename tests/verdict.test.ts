import { describe, expect, it } from 'vitest';
import type { MeatStats } from '../src/shared/protocol';
import { makeVerdict, type VerdictExtra } from '../src/gameplay/dialogue/verdict';

const meat = (o: Partial<MeatStats> = {}) => ({ coreC: 60, saltG: 14, moisture: 0.75, brown: [0.6, 0.6], char: [0, 0], charArea: [0, 0], fracRaw: 0, fracJugoso: 0.12, fracPunto: 0.3, fracCocido: 0.58, ...o }) as MeatStats;
const run = (o: Partial<VerdictExtra> = {}): VerdictExtra => ({ target: 'punto', realSeconds: 310, flips: 1, flares: 0, rested: 300, evenness: 1, ...o });

describe('verdict', () => {
  it('rewards a good piece', () => { const v = makeVerdict(meat(), run()); expect(v.total).toBeGreaterThan(8.4); expect(v.applause).toBe(true); });
  it('never applauds an overcooked piece ordered a punto', () => {
    for (const coreC of [76, 85]) { const v = makeVerdict(meat({ coreC, fracJugoso: 0, fracPunto: 0, fracCocido: 1 }), run()); expect(v.items[0]!.score).toBeLessThan(5); expect(v.total).toBeLessThanOrEqual(7); expect(v.applause).toBe(false); expect(v.items[0]!.note).not.toMatch(/Tal cual|Como la pidieron/); }
  });
  it('remembers the hottest the centre got', () => { expect(makeVerdict(meat({ coreC: 50, fracJugoso: 0, fracPunto: 0, fracCocido: 1 }), run({ coreMax: 80 })).items[0]!.score).toBeLessThan(5); });
  it('raw all through is not even', () => { expect(makeVerdict(meat({ coreC: 19, brown: [0, 0], fracRaw: 1, fracJugoso: 0, fracPunto: 0, fracCocido: 0 }), run()).items[2]!.score).toBeLessThan(3); });
  it('a pale second side costs the score', () => { expect(makeVerdict(meat({ brown: [0.42, 0.18] }), run()).total).toBeLessThan(7.6); });
  it('making everyone wait costs the score', () => { expect(makeVerdict(meat(), run({ realSeconds: 900 })).total).toBeLessThan(makeVerdict(meat(), run()).total - 1); });
});

import { lesson } from '../src/gameplay/dialogue/verdict';
it('says what to change next time, with the right article', () => {
  const c = { kind: 'vacio', cooked: true, grilled: 300, stats: { char: [0, 0], brown: [0.5, 0.5] } } as unknown as Parameters<typeof lesson>[0];
  expect(lesson(c, 'cruda')).toMatch(/^al vacío le faltó fuego\. Antes de sacarlo/);
  expect(lesson({ ...c, kind: 'tira' } as typeof c, 'quemada')).toContain('dala vuelta');
  expect(lesson({ ...c, cooked: false, grilled: 0 } as typeof c, null)).toMatch(/no llegó al fuego/);
});
