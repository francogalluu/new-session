import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FIREBOX, GRILL } from '../src/config/layout';
import { EMBER_STRIDE, HEAT_H, HEAT_W, SKIN_H, SKIN_W, VOX_X, VOX_Y, VOX_Z, type MeatPose, type SimPreset, type Snapshot } from '../src/shared/protocol';
import { SimClient } from '../src/sim/client';
import { PRESET_POSE, SimWorld } from '../src/sim/world';

vi.setConfig({ testTimeout: 90000, hookTimeout: 180000 });                 // real cooking runs; the box may be busy

const pose = (flipped: boolean, place: MeatPose['place'] = 'parrilla'): MeatPose => ({ ...PRESET_POSE, flipped, place });
const minutes = (m: number) => Math.round(m * 3600);
const cook = (h: number, flipped = false, seed = 1) => { const w = new SimWorld(seed); w.saltFace(0); w.saltFace(1); w.handle({ t: 'grill', h }); w.handle({ t: 'pose', pose: pose(flipped) }); return w; };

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

/** Player-facing calibration at TIME_SCALE 10; minutes are REAL minutes. Runs through the same path as live play. */
describe('calibration', () => {
  it('gridFlux at the centre of the grill is 6-10 kW/m² at the starting height', () => {
    for (const seed of [1, 2, 3]) { const w = new SimWorld(seed); w.step(60); const q = w.rad.sample(w.rad.gridFlux, 0.05, 0); expect(q).toBeGreaterThan(6000); expect(q).toBeLessThan(10800); }
  });
  it('the untended bed loses about half its power in 5 minutes', () => {
    const w = new SimWorld(1); w.step(60); const p0 = w.rad.power(GRILL.x0); w.step(minutes(5)); const k = w.rad.power(GRILL.x0) / p0;
    expect(k).toBeGreaterThan(0.38); expect(k).toBeLessThan(0.65);
  });
  it('start height: browned first face, flip at 2.75 min, core 57-60 °C between 4.5 and 5 min, no char', () => {
    const w = cook(GRILL.startH), S = w.meat.stats;
    w.step(minutes(2.75)); expect(S.brown[0]).toBeGreaterThan(0.5); expect(S.char[0]).toBeLessThan(0.05); expect(S.coreC).toBeGreaterThan(34); expect(S.coreC).toBeLessThan(47);
    w.handle({ t: 'pose', pose: pose(true) });
    let at57 = 0, at60 = 0;
    for (let t = 2.75; t < 5.4; t += 0.05) { w.step(minutes(0.05)); if (!at57 && S.coreC >= 57) { at57 = t; expect(S.brown[1]).toBeGreaterThan(0.45); } if (!at60 && S.coreC >= 60) at60 = t; }
    expect(at57).toBeGreaterThan(4.2); expect(at57).toBeLessThan(4.9); expect(at60).toBeGreaterThan(4.5); expect(at60).toBeLessThan(5.2);
    expect(S.brown[1]).toBeGreaterThan(0.5); expect(S.charArea[0] + S.charArea[1]).toBeLessThan(0.08);
  });
  it('minimum height chars the outside while the core is raw', () => {
    const w = cook(GRILL.minH); w.step(minutes(2.5)); expect(w.meat.stats.charArea[0]).toBeGreaterThan(0.5); expect(w.meat.stats.coreC).toBeLessThan(50);
  });
  it('maximum height is more than twice as slow and pale', () => {
    const w = cook(GRILL.maxH), S = w.meat.stats; w.step(minutes(4.8)); expect(S.brown[0]).toBeLessThan(0.15);
    w.handle({ t: 'pose', pose: pose(true) }); w.step(minutes(4.4)); expect(S.coreC).toBeLessThan(59); expect(S.brown[1]).toBeLessThan(0.15);
  });
  it('low grill with the fat down flares up, a proper height hardly does', () => {
    const burn = (h: number) => { const w = cook(h, true); let s = 0, drips = 0; for (let k = 0; k < 300; k++) { w.step(24); const n = w.snapshot(); for (const f of n.flares) s += f.s * 0.4; drips += n.events.filter(e => e.type === 'drip').length; w.recycle(n); } return { s, drips }; };
    const low = burn(GRILL.minH), mid = burn(GRILL.startH);
    expect(low.s).toBeGreaterThan(25); expect(mid.s).toBeLessThan(0.3 * low.s); expect(mid.drips).toBeGreaterThan(20);
  });
});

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
    const m = out.listo.s.meat; expect(m.coreC).toBeGreaterThan(58); expect(m.coreC).toBeLessThan(60.5); expect(Math.min(...m.brown)).toBeGreaterThan(0.6);
    expect(Math.max(...m.charArea)).toBeLessThan(0.06); expect(m.fracRaw).toBeLessThan(0.02); expect(m.moisture).toBeGreaterThan(0.6);
  });
  it('quemado: black outside, dry inside', () => {
    const m = out.quemado.s.meat; expect(m.coreC).toBeGreaterThan(80); expect(Math.min(...m.charArea)).toBeGreaterThan(0.6); expect(m.fracCocido).toBeGreaterThan(0.9);
  });
  it('llamarada: fat down, low, on fire', () => {
    const { s } = out.llamarada; expect(s.flares.length).toBeGreaterThanOrEqual(2); expect(s.grillH).toBeCloseTo(GRILL.minH); expect(s.pose.flipped).toBe(true);
    for (const f of s.flares) { expect(Math.abs(f.x - s.pose.x)).toBeLessThan(0.3); expect(f.s).toBeGreaterThan(0.1); }
  });
  it('are quick to compute', () => { for (const p of Object.values(out)) expect(p.ms).toBeLessThan(12000); });   // ~4 s alone; generous for a loaded CI box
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
