import { describe, expect, it } from 'vitest';
import { QUEBRACHO } from '../src/config/fuels';
import { BRASERO, FIREBOX, GRILL } from '../src/config/layout';
import { HEAT_H, HEAT_W } from '../src/shared/protocol';
import { Rng } from '../src/shared/rng';
import { EmberBed } from '../src/sim/embers';
import { Brasero } from '../src/sim/fire';
import { patchViewFactor, Radiosity } from '../src/sim/radiosity';

const bedOf = (seed = 1) => { const b = new EmberBed(QUEBRACHO, new Rng(seed)); b.seedBed(); return b; };

/** Overlap in units of the smaller radius, and share of embers resting on nothing. */
function packing(b: EmberBed) {
  let worst = 0, deep = 0, floating = 0, outside = 0;
  for (let i = 0; i < b.n; i++) {
    const r = b.r[i]!, x = b.x[i]!, y = b.y[i]!, z = b.z[i]!;
    if (x < FIREBOX.x0 + r - 1e-4 || x > FIREBOX.x1 - r + 1e-4 || z < FIREBOX.z0 + r - 1e-4 || z > FIREBOX.z1 - r + 1e-4 || y < FIREBOX.floorY + r - 1e-4) outside++;
    if (!b.awake[i] && b.supportGap(i) > 0.25 * r) floating++;
    for (let j = i + 1; j < b.n; j++) {
      const s = r + b.r[j]!, dx = x - b.x[j]!, dz = z - b.z[j]!; if (Math.abs(dx) > s || Math.abs(dz) > s) continue;
      const p = (s - Math.hypot(dx, y - b.y[j]!, dz)) / Math.min(r, b.r[j]!); if (p > worst) worst = p; if (p > 0.22) deep++;
    }
  }
  return { worst, deep, floating, outside };
}

describe('ember bed', () => {
  it('starts packed: nothing floats, overlap stays near 20% of the radius, 60% under the grill', () => {
    for (const seed of [1, 2, 3]) {
      const b = bedOf(seed), p = packing(b);
      expect(b.n).toBe(1500);
      expect(p.floating).toBe(0); expect(p.outside).toBe(0);
      expect(p.worst).toBeLessThan(0.35); expect(p.deep / b.n).toBeLessThan(0.02);
      let under = 0, left = 0, right = 0, top = 0;
      for (let i = 0; i < b.n; i++) { if (b.x[i]! > BRASERO.x1 + 0.06) under++; if (b.x[i]! > -0.35 && b.x[i]! < -0.05) left++; if (b.x[i]! > 0.24 && b.x[i]! < GRILL.x1) right++; top = Math.max(top, b.y[i]! + b.r[i]!); }
      expect(under / b.n).toBeGreaterThan(0.5); expect(under / b.n).toBeLessThan(0.68);
      expect(left).toBeGreaterThan(1.5 * right);          // hot zone and cooler zone
      expect(top).toBeLessThan(FIREBOX.floorY + 0.12);
    }
  });

  it('keeps its packing while it burns down and settles', () => {
    const b = bedOf(); for (let k = 0; k < 900; k++) { b.burn(2, 0); b.mech(1 / 60); }
    for (let k = 0; k < 120; k++) b.mech(1 / 60);
    const p = packing(b);
    expect(p.floating / b.n).toBeLessThan(0.01); expect(p.worst).toBeLessThan(0.4); expect(p.deep / b.n).toBeLessThan(0.02);
  });

  it('rake drags embers from the brasero to under the grill and they come to rest', () => {
    const b = bedOf(), before = b.mass(GRILL.x0), n = b.n;
    for (const z of [-0.12, 0.10]) for (let i = 0; i < 50; i++) { b.rake(-0.93 + i * 0.015, z, 0.015, 0, 0.18); b.mech(1 / 60); }
    expect(b.mass(GRILL.x0) - before).toBeGreaterThan(0.3);
    expect(b.n).toBe(n);
    for (let k = 0; k < 240; k++) b.mech(1 / 60);
    b.burn(1, 0);
    const p = packing(b);
    expect(b.awakeCount).toBeLessThan(40);
    expect(p.outside).toBe(0); expect(p.floating / b.n).toBeLessThan(0.01); expect(p.deep / b.n).toBeLessThan(0.05);
  });

  it('blowing brightens the coals', () => {
    const a = bedOf(), b = bedOf(), ra = new Radiosity(), rb = new Radiosity();
    b.blow(0, 0, 1); for (let k = 0; k < 20; k++) { a.burn(1, 0); b.burn(1, 0); }
    ra.emit(a); rb.emit(b); ra.solve(0.24); rb.solve(0.24);
    expect(rb.sample(rb.rad, 0, 0)).toBeGreaterThan(1.15 * ra.sample(ra.rad, 0, 0));
  });
});

describe('brasero', () => {
  it('a log catches, flames, and turns into embers that stay in the basket footprint', () => {
    const b = new EmberBed(QUEBRACHO, new Rng(4)), f = new Brasero(QUEBRACHO, new Rng(5), b), ev: string[] = [];
    f.onEvent = t => ev.push(t);
    f.addLog(); expect(f.logs[0]!.stage).toBe('ignition');
    let peak = 0;
    for (let k = 0; k < 4000; k++) { f.step(1); b.mech(1 / 60); peak = Math.max(peak, f.flame); }
    expect(peak).toBeGreaterThan(0.4); expect(f.logs.length).toBe(0); expect(f.flame).toBeLessThan(0.05);
    expect(b.n).toBeGreaterThan(60); expect(ev).toContain('pop'); expect(ev).toContain('spark');
    for (let i = 0; i < b.n; i++) { expect(b.x[i]!).toBeLessThan(BRASERO.x1 + 0.06); expect(b.x[i]!).toBeGreaterThan(FIREBOX.x0); }
  });
});

describe('view factors', () => {
  it('a very large plane fills the hemisphere, a distant patch follows the point formula', () => {
    let s = 0; const w = 0.02;
    for (let z = -150; z <= 150; z++) for (let x = -150; x <= 150; x++) s += patchViewFactor(x * w, z * w, 0.1, w, w, 1);
    expect(s).toBeGreaterThan(0.985); expect(s).toBeLessThan(1.001);
    expect(patchViewFactor(0, 0, 1, 0.05, 0.05)).toBeCloseTo(0.0025 / Math.PI, 5);
  });
  it('flux over a uniform bed is below its emission and falls with height', () => {
    const r = new Radiosity(); r.heat.fill(10000);
    let last = 10000;
    for (const h of [0.10, 0.14, 0.20, 0.26, 0.34, 0.42]) { r.solve(h); const q = r.sample(r.rad, -0.2, 0); expect(q).toBeLessThan(last); last = q; }
    expect(r.gridFlux.length).toBe(HEAT_W * HEAT_H);
  });
});
