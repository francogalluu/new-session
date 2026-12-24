import { describe, expect, it } from 'vitest';
import { FIREBOX } from '../src/config/layout';
import { EMBER_STRIDE, HEAT_H, HEAT_W, SKIN_H, SKIN_W, VOX_X, VOX_Y, VOX_Z } from '../src/shared/protocol';
import { SimClient } from '../src/sim/client';
import { SimWorld } from '../src/sim/world';
import { cook, minutes, pose, slow } from './helpers';

slow();

describe('snapshot', () => {
  it('has the shapes of the protocol and valid values', () => {
    const w = new SimWorld(1); w.step(30); const s = w.snapshot();
    expect(s.embers.length).toBeGreaterThanOrEqual(s.emberCount * EMBER_STRIDE);
    expect(s.heat.length).toBe(HEAT_W * HEAT_H); expect(s.gridFlux.length).toBe(HEAT_W * HEAT_H);
    expect(s.skinA.length).toBe(SKIN_W * SKIN_H * 2 * 4); expect(s.skinB.length).toBe(SKIN_W * SKIN_H * 2 * 4);
    expect(s.embers.every(Number.isFinite)).toBe(true);
    const v = w.vox(), n = VOX_X * VOX_Y * VOX_Z;
    expect(v.maxTemp.length).toBe(n); expect(v.temp.length).toBe(n); expect(v.juice.length).toBe(n);
    expect(s.meat.fracRaw + s.meat.fracJugoso + s.meat.fracPunto + s.meat.fracCocido).toBeCloseTo(1);
    w.recycle(s); expect(w.snapshot().skinA).toBe(s.skinA);           // buffers are pooled
  });
  it('cells outside the outline repeat the nearest inside cell', () => {
    const w = cook(0.24); w.step(minutes(0.8)); const s = w.snapshot(), g = w.meat.g;
    let bad = 0; for (const i of g.out) for (let k = 0; k < 4; k++) if (s.skinA[i * 4 + k] !== s.skinA[g.near[i]! * 4 + k]) bad++;
    expect(bad).toBe(0);
  });
});

describe('determinism', () => {
  const run = (seed: number) => {
    const w = new SimWorld(seed);
    w.handle({ t: 'salt', u: 0.4, v: 0.5, face: 0, amount: 4 }); w.handle({ t: 'pose', pose: pose(true) }); w.step(400);
    w.handle({ t: 'rake', x: -0.8, z: 0, dx: 0.3, dz: 0.02, width: 0.16 }); w.handle({ t: 'log' }); w.handle({ t: 'grill', h: 0.13 }); w.step(700);
    w.handle({ t: 'blow', x: 0, z: 0, strength: 0.8 }); w.step(400); return w.snapshot();
  };
  it('same seed and inputs give the same bytes, another seed does not', () => {
    const a = run(5), b = run(5), c = run(6);
    expect(a.embers).toEqual(b.embers); expect(a.skinA).toEqual(b.skinA); expect(a.skinB).toEqual(b.skinB); expect(a.events).toEqual(b.events); expect(a.meat).toEqual(b.meat);
    expect(a.embers).not.toEqual(c.embers);
  });
  it('splitting the ticks differently changes nothing', () => {
    const a = cook(0.2), b = cook(0.2); a.step(600); for (let k = 0; k < 200; k++) b.step(3);
    expect(a.snapshot().skinA).toEqual(b.snapshot().skinA);
  });
});

describe('SimClient', () => {
  it('falls back to the main thread when workers are missing, with the same interface', async () => {
    const c = await SimClient.create(3); expect(c.mode).toBe('main'); expect(c.latest.t).toBe('snap');
    c.send({ t: 'grill', h: 0.3 }); const s = await c.step(12); expect(s.tick).toBe(12); expect(s.grillH).toBeCloseTo(0.3); expect(c.latest).toBe(s);
    expect((await c.vox()).juice[0]).toBe(255); c.dispose();
  });
  it('drops land on the bed inside the firebox', () => {
    const w = cook(0.16, true); w.step(minutes(0.6)); for (const e of w.snapshot().events) if (e.type === 'drip') { expect(e.x).toBeGreaterThan(FIREBOX.x0); expect(e.y).toBeCloseTo(FIREBOX.floorY + 0.03); }
  });
});
