import { describe, expect, it } from 'vitest';
import { GRILL } from '../src/config/layout';
import { cook, minutes, pose, slow } from './helpers';

slow();

/** Player-facing calibration at TIME_SCALE 10; minutes are REAL minutes. Runs through the same path as live play. */
describe('calibration: grill height', () => {
  it('minimum height chars the outside while the core is raw', () => {
    const w = cook(GRILL.minH); w.step(minutes(2.5)); expect(w.meat.stats.charArea[0]).toBeGreaterThan(0.5); expect(w.meat.stats.coreC).toBeLessThan(50);
  });
  it('maximum height is more than twice as slow and pale', () => {
    const w = cook(GRILL.maxH), S = w.meat.stats; w.step(minutes(4.8)); expect(S.brown[0]).toBeLessThan(0.15);
    w.handle({ t: 'pose', pose: pose(true) }); w.step(minutes(4.4)); expect(S.coreC).toBeLessThan(59); expect(S.brown[1]).toBeLessThan(0.15);
  });
});
