import { describe, expect, it } from 'vitest';
import { GRILL } from '../src/config/layout';
import { cook, slow } from './helpers';

slow();

describe('flare-ups', () => {
  it('low grill with the fat down flares up, a proper height hardly does', () => {
    const burn = (h: number) => { const w = cook(h, true); let s = 0, drips = 0; for (let k = 0; k < 300; k++) { w.step(24); const n = w.snapshot(); for (const f of n.flares) s += f.s * 0.4; drips += n.events.filter(e => e.type === 'drip').length; w.recycle(n); } return { s, drips }; };
    const low = burn(GRILL.minH), mid = burn(GRILL.startH);
    expect(low.s).toBeGreaterThan(25); expect(mid.s).toBeLessThan(0.3 * low.s); expect(mid.drips).toBeGreaterThan(20);
  });
});
