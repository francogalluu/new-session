import { describe, expect, it } from 'vitest';
import { GRILL } from '../src/config/layout';
import { cook, minutes, pose, slow, tend } from './helpers';

slow();

/** Player-facing calibration at TIME_SCALE 10; minutes are REAL minutes. Runs through the same path as live play. */
describe('calibration: start height', () => {
  it('start height, embers raked in at the flip: both faces browned, core 57-60 °C between 4.2 and 5 min, no char to speak of', () => {
    const w = cook(GRILL.startH), S = w.meat.stats;
    w.step(minutes(2.75)); expect(S.brown[0]).toBeGreaterThan(0.5); expect(S.charArea[0]).toBeLessThan(0.02); expect(S.coreC).toBeGreaterThan(34); expect(S.coreC).toBeLessThan(47);
    w.handle({ t: 'pose', pose: pose(true) }); tend(w);
    let at57 = 0, at60 = 0;
    for (let t = 2.75; t < 5.2 && !at60; t += 0.05) { w.step(minutes(0.05)); if (!at57 && S.coreC >= 57) at57 = t; if (S.coreC >= 60) at60 = t; }
    expect(at57).toBeGreaterThan(4.2); expect(at57).toBeLessThan(4.8); expect(at60).toBeGreaterThan(4.4); expect(at60).toBeLessThan(5.1);
    expect(S.brown[1]).toBeGreaterThan(0.55); expect(Math.max(...S.charArea)).toBeLessThan(0.06);
  });
});
