import { afterEach, describe, expect, it } from 'vitest';
import { tallShot } from '../src/gameplay/rig';
import { asset, goLight, light } from '../src/render/ligero';
import { Pace, sizes } from '../src/render/ritmo';

/** Plays `frames` frames on a pretend phone and returns how the pace ended. */
const play = (p: Pace, frames: number, ms: (scale: number, lean: number) => number): Pace => { for (let i = 0; i < frames; i++) p.frame(ms(p.scale, p.lean)); return p; };
describe('the picture finds its own size on a phone', () => {
  it('leaves a fast phone at full size', () => { const p = play(new Pace(1.4, 0.6, 2), 6000, () => 16.7); expect(p.scale).toBe(2); expect(p.lean).toBe(0); });
  it('shrinks until a slow graphics chip holds the pace, and no further', () => {
    const cost = (s: number) => Math.max(16.7, 4 + 22 * s * s), p = play(new Pace(1.5, 0.5, 2), 4000, cost); expect(cost(p.scale)).toBeLessThan(21); expect(p.scale).toBeGreaterThan(0.6);
  });
  it('does not keep trying a size that proved too much', () => {
    const p = new Pace(0.8, 0.5, 2); let changes = 0; for (let i = 0; i < 20000; i++) if (p.frame(Math.max(16.7, 4 + 22 * p.scale ** 2))) changes++; expect(changes).toBeLessThan(25);
  });
  it('gives the pixels back when the system holds the phone at 30', () => { const p = play(new Pace(1.4, 0.5, 2), 3000, () => 33.3); expect(p.scale).toBeGreaterThan(1.2); });
  it('drops the extras when nothing else helps', () => { const p = play(new Pace(1, 0.5, 2), 4000, (s, l) => 30 + 40 * s * s - 8 * l); expect(p.lean).toBe(1); expect(p.scale).toBeLessThan(0.7); });
  it('reacts within seconds on a phone that crawls from the first frame', () => { const p = new Pace(1.2, 0.5, 2); let t = 0; while (p.scale > 0.55 && t < 60000) { const ms = 500 * p.scale ** 2 + 20; t += ms; p.frame(ms); } expect(t).toBeLessThan(15000); });
  it('ignores a long stop', () => { const p = new Pace(1, 0.5, 2); for (let i = 0; i < 300; i++) expect(p.frame(i % 30 ? 16.7 : 900)).toBeNull(); });
});
describe('sizes of the picture', () => {
  it.each([[390, 844, 3], [844, 390, 3], [320, 568, 2], [820, 1180, 2], [360, 800, 1]])('%i x %i at %i', (w, h, d) => {
    const s = sizes(w, h, d); expect(s.min).toBeLessThanOrEqual(s.start); expect(s.start).toBeLessThanOrEqual(s.max); expect(s.max).toBeLessThanOrEqual(Math.min(d, 2)); expect(w * h * s.max ** 2).toBeLessThanOrEqual(1.31e6);
  });
  it('remembers the last visit, within reason', () => { expect(sizes(390, 844, 3, 1).start).toBe(1); expect(sizes(390, 844, 3, 99).start).toBe(sizes(390, 844, 3).max); expect(sizes(390, 844, 3, NaN).start).toBe(sizes(390, 844, 3).start); });
});
describe('upright framing', () => {
  it('fits the same width of grill on any upright phone', () => {
    const wide = (a: number) => { const s = tallShot('parrilla', a)!; return 2 * Math.hypot(...s.p.map((v, i) => v - s.t[i]!)) * Math.tan((s.fov * Math.PI) / 360) * a; };
    expect(wide(390 / 844)).toBeCloseTo(0.84, 3); expect(wide(375 / 667)).toBeCloseTo(0.84, 3);
  });
  it('leaves a lying phone and a computer as they were', () => { expect(tallShot('parrilla', 844 / 390)).toBeNull(); expect(tallShot('parrilla', 1.78)).toBeNull(); });
});
describe('light load', () => {
  afterEach(() => { light.on = false; light.cast = []; });
  it('only a phone gets the small copies, and only where there is one', () => {
    expect(asset('vfx/humo_columna.webp')).not.toContain('celu/'); goLight(); expect(asset('vfx/humo_columna.webp')).toContain('celu/vfx/humo_columna.webp'); expect(asset('models/people/pancho.glb')).not.toContain('celu/');
  });
  it('sits Tincho and two different others', () => { for (let i = 0; i < 20; i++) { goLight(); expect(light.cast[0]).toBe('tincho'); expect(new Set(light.cast).size).toBe(3); } });
});
