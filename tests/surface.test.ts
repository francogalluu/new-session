import { describe, expect, it } from 'vitest';
import { cook, minutes, pose, slow } from './helpers';

slow();

describe('surface physics', () => {
  it('holds the surface near 100 °C while it is wet, then lets it climb', () => {
    const w = cook(0.24), f = w.meat.face[0]; let wetSeen = 0, wetMax = 0;
    for (let k = 0; k < 150; k++) { w.step(24); for (const i of w.meat.g.cells) if (f.water[i]! > 0.045 && f.contact[i]! < 0.05) { wetSeen++; wetMax = Math.max(wetMax, f.T[i]!); } }
    expect(wetSeen).toBeGreaterThan(5000); expect(wetMax).toBeLessThan(106);
    w.step(minutes(1)); expect(f.meanT).toBeGreaterThan(130);
  });
  it('never un-cooks: browning, char, marks and maximum temperatures are monotonic', () => {
    const w = cook(0.13), m = w.meat; w.step(minutes(0.7));
    const keep = m.face.map(f => ({ b: f.brown.slice(), c: f.char.slice(), d: f.dose.slice(), t: f.Tmax.slice() })), tm = m.Tm.slice(), frac = m.stats.fracRaw;
    w.handle({ t: 'pose', pose: pose(true) }); w.step(600); w.handle({ t: 'pose', pose: pose(true, 'tabla') }); w.step(1200);
    let undone = 0;
    m.face.forEach((f, k) => { const o = keep[k]!; for (const i of m.g.cells) if (f.brown[i]! < o.b[i]! || f.char[i]! < o.c[i]! || f.dose[i]! < o.d[i]! || f.Tmax[i]! < o.t[i]!) undone++; });
    for (let i = 0; i < tm.length; i++) if (m.Tm[i]! < tm[i]!) undone++;
    expect(undone).toBe(0);
    expect(m.stats.fracRaw).toBeLessThanOrEqual(frac); expect(m.stats.restedS).toBeGreaterThan(150);
  });
  it('bars leave marks only where they touch', () => {
    const w = cook(0.24); w.step(minutes(1.5)); const f = w.meat.face[0]; let on = 0, nOn = 0, off = 0, nOff = 0;
    for (const i of w.meat.g.cells) { if (f.contact[i]! > 0.7) { on += f.dose[i]!; nOn++; } else if (f.contact[i]! < 0.01) { off += f.dose[i]!; nOff++; } }
    expect(on / nOn).toBeGreaterThan(0.4); expect(off / nOff).toBeLessThan(0.02);
    expect(Math.max(...w.meat.face[1].dose)).toBe(0);
  });
});
