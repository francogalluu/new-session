import { describe, expect, it } from 'vitest';
import { GRILL } from '../src/config/layout';
import { SimWorld } from '../src/sim/world';
import { cook, minutes, pose, slow } from './helpers';

slow();

/** Player-facing calibration at TIME_SCALE 10; minutes are REAL minutes. Runs through the same path as live play. */
describe('calibration: the fire', () => {
  it('gridFlux at the centre of the grill is about 6-10 kW/m² at the starting height', () => {
    for (const seed of [1, 2, 3]) { const w = new SimWorld(seed); w.step(60); const q = w.rad.sample(w.rad.gridFlux, 0.05, 0); expect(q).toBeGreaterThan(6000); expect(q).toBeLessThan(10400); }
  });
  it('the untended bed fades: about half its power is left at 3.5 minutes, a third at 5', () => {
    const w = new SimWorld(1); w.step(60); const p0 = w.rad.power(GRILL.x0);
    w.step(minutes(3.5)); const a = w.rad.power(GRILL.x0) / p0; w.step(minutes(1.5)); const b = w.rad.power(GRILL.x0) / p0;
    expect(a).toBeGreaterThan(0.4); expect(a).toBeLessThan(0.6); expect(b).toBeGreaterThan(0.25); expect(b).toBeLessThan(0.45);
  });
  it('a cook who never touches the fire gets a pale second side', () => {
    const w = cook(GRILL.startH), S = w.meat.stats; w.step(minutes(2.2)); w.handle({ t: 'pose', pose: pose(true) });
    for (let t = 2.2; t < 6 && S.coreC < 57; t += 0.05) w.step(minutes(0.05));
    expect(S.coreC).toBeGreaterThanOrEqual(57); expect(S.brown[1]).toBeLessThan(0.42);
  });
});
