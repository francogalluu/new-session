import { describe, expect, it } from 'vitest';
import { VACIO_THERMAL, type CutThermal } from '../src/config/cuts';
import { VOX_X, VOX_Z } from '../src/shared/protocol';
import { Rng } from '../src/shared/rng';
import { cutGrid } from '../src/sim/cutgrid';
import { juiceCap, Meat } from '../src/sim/meat';

/** Same geometry, one material: lets the 3D solver be compared with 1D closed forms in every thick column. */
const HOMOGENEOUS: CutThermal = { ...VACIO_THERMAL, startC: 20, fat: VACIO_THERMAL.muscle };
const K = HOMOGENEOUS.muscle.alpha * HOMOGENEOUS.muscle.rhoC, ALPHA = HOMOGENEOUS.muscle.alpha;

function erfc(x: number): number {                      // Numerical Recipes, relative error < 1.2e-7
  const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
/** A slab of constant thickness: every column is then an exact 1D problem. */
const slab = () => { const g = cutGrid(HOMOGENEOUS.spec); return new Meat(HOMOGENEOUS, { ...g, thick: g.thick.slice().fill(0.043) }); };
const thickCols = (m: Meat) => Array.from(m.g.cols).filter(c => m.g.thick[c]! > 0.040);

describe('volume conduction', () => {
  const fixedT = (m: Meat, dt: number, end: number, Ts: number) => {
    for (let t = 0; t < end; t += dt) {
      for (const c of m.g.cols) { const dz = m.g.thick[c]! / VOX_Z, cap = HOMOGENEOUS.muscle.rhoC * dz; m.pend[0][c] = (Ts - m.T[VOX_Z * c]!) * Math.min(0.4 * cap, K / (dz / 2) * dt); }
      m.conduct(dt);
    }
    let worst = 0;
    for (const c of thickCols(m)) for (let z = 0; z < 8; z++) {
      const x = (z + 0.5) * m.g.thick[c]! / VOX_Z; worst = Math.max(worst, Math.abs(m.T[z + VOX_Z * c]! - 20 - (Ts - 20) * erfc(x / (2 * Math.sqrt(ALPHA * end)))));
    }
    return worst;
  };
  it('fixed surface temperature on a slab: within 1 °C of the semi-infinite solution for an 80 °C step', () => {
    expect(fixedT(slab(), 2, 600, 100)).toBeLessThan(1.0);
  });
  it('fixed surface temperature on the real, uneven cut: lateral smoothing stays under 5 °C', () => {
    expect(fixedT(new Meat(HOMOGENEOUS), 2, 600, 100)).toBeLessThan(5);
  });
  it('constant flux on a slab: within 2% of the surface rise', () => {
    const m = slab(), dt = 2, end = 600, q = 2500;
    for (let t = 0; t < end; t += dt) { for (const c of m.g.cols) m.pend[1][c] = q * dt; m.conduct(dt); }
    const s = Math.sqrt(ALPHA * end), rise = 2 * q * s / (Math.sqrt(Math.PI) * K);
    let worst = 0;
    for (const c of m.g.cols) for (let d = 0; d < 6; d++) {
      const x = (d + 0.5) * 0.043 / VOX_Z, exact = 20 + rise * Math.exp(-x * x / (4 * s * s)) - q * x / K * erfc(x / (2 * s));
      worst = Math.max(worst, Math.abs(m.T[VOX_Z - 1 - d + VOX_Z * c]! - exact));
    }
    expect(worst / rise).toBeLessThan(0.02);
  });

  it('conserves energy with insulated boundaries, heterogeneous material included', () => {
    const m = new Meat(VACIO_THERMAL), rng = new Rng(3);
    for (const c of m.g.cols) for (let z = 0; z < VOX_Z; z++) m.T[z + VOX_Z * c] = rng.range(5, 95);
    const e0 = m.energy();
    for (let k = 0; k < 400; k++) m.conduct(3);
    expect(Math.abs(m.energy() / e0 - 1)).toBeLessThan(2e-5);
  });

  it('stores exactly the heat that crosses the surface', () => {
    const m = new Meat(VACIO_THERMAL), e0 = m.energy(), A = m.cut.spec.length / VOX_X * m.cut.spec.width / 34;
    for (let k = 0; k < 100; k++) { for (const c of m.g.cols) { m.pend[0][c] = 3000; m.pend[1][c] = -500; } m.conduct(2); }
    const put = m.g.cols.length * A * 100 * 2500;
    expect(Math.abs((m.energy() - e0) / put - 1)).toBeLessThan(2e-3);
  });

  it('stays bounded (maximum principle) for steps far beyond the raw explicit limit', () => {
    for (const dt of [1, 6.5, 20]) {
      const m = new Meat(VACIO_THERMAL), rng = new Rng(9);
      for (const c of m.g.cols) for (let z = 0; z < VOX_Z; z++) m.T[z + VOX_Z * c] = rng.next() < 0.5 ? 0 : 100;
      let raw = 1e9; for (const c of m.g.cols) raw = Math.min(raw, m.stableDt(c));
      expect(raw).toBeLessThan(1);                       // the thin rim needs substeps even at dt = 1
      for (let k = 0; k < 60; k++) m.conduct(dt);
      let lo = 1e9, hi = -1e9;
      for (const c of m.g.cols) for (let z = 0; z < VOX_Z; z++) { const t = m.T[z + VOX_Z * c]!; lo = Math.min(lo, t); hi = Math.max(hi, t); }
      expect(lo).toBeGreaterThanOrEqual(-0.01); expect(hi).toBeLessThanOrEqual(100.01);
    }
  });
});

describe('biology', () => {
  it('juice capacity only falls with the maximum temperature', () => {
    for (let t = 20; t < 120; t++) expect(juiceCap(t + 1)).toBeLessThanOrEqual(juiceCap(t));
    expect(juiceCap(30)).toBe(1); expect(juiceCap(58)).toBeGreaterThan(0.85); expect(juiceCap(90)).toBeLessThan(0.7);
  });
  it('doneness fractions follow the thresholds of the MAXIMUM temperature and survive cooling', () => {
    const m = new Meat(VACIO_THERMAL);
    const set = (T: number) => { m.T.fill(T); m.biology(1e-3); return m.stats; };
    expect(set(53).fracRaw).toBeCloseTo(1); expect(set(55).fracJugoso).toBeCloseTo(1); expect(set(63).fracPunto).toBeCloseTo(1); expect(set(71).fracCocido).toBeCloseTo(1);
    const s = set(20); expect(s.fracCocido).toBeCloseTo(1); expect(s.fracRaw).toBeCloseTo(0);
  });
  it('wet meat cannot be hotter than boiling water', () => {
    const m = new Meat(VACIO_THERMAL);
    for (let k = 0; k < 50; k++) { for (const c of m.g.cols) m.pend[0][c] = 8000; m.conduct(1); m.biology(1); }
    for (const c of m.g.cols) for (let z = 0; z < VOX_Z; z++) { const i = z + VOX_Z * c; if (m.juice[i]! > 0.05 && m.g.fat[i]! < 0.9) expect(m.T[i]!).toBeLessThan(100.5); }
  });
});
