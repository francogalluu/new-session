import { beforeAll, describe, expect, it } from 'vitest';
import { GRILL } from '../src/config/layout';
import type { SimPreset, Snapshot } from '../src/shared/protocol';
import { SimWorld } from '../src/sim/world';
import { slow } from './helpers';

slow();

describe('presets', () => {
  const out = {} as Record<SimPreset, { s: Snapshot; ms: number }>;
  beforeAll(() => { for (const p of ['inicio', 'crudo', 'mitad', 'listo', 'quemado', 'llamarada'] as const) { const t = performance.now(), w = new SimWorld(1, p); out[p] = { s: w.snapshot(), ms: performance.now() - t }; } });
  it('inicio is raw on the board, crudo raw on the grill', () => {
    expect(out.inicio.s.pose.place).toBe('tabla'); expect(out.inicio.s.meat.fracRaw).toBeCloseTo(1);
    expect(out.crudo.s.pose.place).toBe('parrilla'); expect(out.crudo.s.meat.brown[0]).toBeLessThan(0.01);
    for (const p of ['crudo', 'mitad', 'listo', 'quemado', 'llamarada'] as const) { expect(out[p].s.pose.x).toBeCloseTo(0.08); expect(out[p].s.pose.yaw).toBeCloseTo(0.08); }
  });
  it('mitad: browned face up, core about 45', () => {
    const { s } = out.mitad; expect(s.pose.flipped).toBe(true); expect(s.meat.brown[0]).toBeGreaterThan(0.55); expect(s.meat.brown[1]).toBeLessThan(0.05);
    expect(s.meat.coreC).toBeGreaterThan(41); expect(s.meat.coreC).toBeLessThan(48);
  });
  it('listo: crust on both sides, core 58-60, almost no char, juicy', () => {
    const m = out.listo.s.meat; expect(m.coreC).toBeGreaterThan(58); expect(m.coreC).toBeLessThan(60.5); expect(Math.min(...m.brown)).toBeGreaterThan(0.55);
    expect(Math.max(...m.charArea)).toBeLessThan(0.06); expect(m.fracRaw).toBeLessThan(0.02); expect(m.moisture).toBeGreaterThan(0.6);
  });
  it('quemado: black outside, dry inside', () => {
    const m = out.quemado.s.meat; expect(m.coreC).toBeGreaterThan(80); expect(Math.min(...m.charArea)).toBeGreaterThan(0.6); expect(m.fracCocido).toBeGreaterThan(0.9);
  });
  it('llamarada: fat down, low, on fire', () => {
    const { s } = out.llamarada; expect(s.flares.length).toBeGreaterThanOrEqual(2); expect(s.grillH).toBeCloseTo(GRILL.minH); expect(s.pose.flipped).toBe(true);
    for (const f of s.flares) { expect(Math.abs(f.x - s.pose.x)).toBeLessThan(0.3); expect(f.s).toBeGreaterThan(0.1); }
  });
  it('are quick to compute', () => { for (const p of Object.values(out)) expect(p.ms).toBeLessThan(25000); });   // 1-4 s from a built bundle; vitest's module wrappers are ~3x slower and the box may be busy
});
