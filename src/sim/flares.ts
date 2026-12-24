import { FIREBOX } from '../config/layout';
import { HEAT_H, HEAT_W, type Flare } from '../shared/protocol';
import { clamp, smooth, type Rng } from '../shared/rng';
import { HDX, HDZ, HEAT_N, heatIndex, type Radiosity } from './radiosity';


/** kg of burning fat within reach that sustains a full flame / that is needed for ignition to be likely. */
const FUEL_FULL = 7e-4, FUEL_IGNITE = 4.5e-4, FUEL_TAU = 9;

/** Fat that fell on the embers: smokes, and catches fire when enough of it meets very hot coals. */
export class Flares {
  readonly list: Flare[] = [];
  readonly fuel = new Float32Array(HEAT_N);
  /** Flames that can burn at once; a full grill gets more. */
  max = 6;
  smoke = 0;                                                  // kg/s of fat vapour
  onEvent: (type: 'flare' | 'flareOut', x: number, z: number, s: number) => void = () => {};
  constructor(private rng: Rng, private rad: Radiosity) {}

  drop(x: number, z: number, kg: number): void { this.fuel[heatIndex(x, z)]! += kg; }

  private near(x: number, z: number): number {
    const c = heatIndex(x, z), ix = c % HEAT_W, iz = Math.floor(c / HEAT_W); let s = 0;
    for (let b = Math.max(0, iz - 1); b <= Math.min(HEAT_H - 1, iz + 1); b++) for (let a = Math.max(0, ix - 1); a <= Math.min(HEAT_W - 1, ix + 1); a++) s += this.fuel[a + HEAT_W * b]!;
    return s;
  }

  step(dt: number, grillH: number): void {
    const { fuel, rad, rng, list } = this;
    // the lower the grill, the closer flame, fat and coals feed each other
    const close = smooth(0.34, 0.13, grillH);
    let vap = 0, bx = 0, bz = 0, best = 0;
    for (let c = 0; c < HEAT_N; c++) {
      const f = fuel[c]!; if (f < 1e-7) { fuel[c] = 0; continue; }
      const hot = smooth(430, 640, rad.cellTemp[c]!) * rad.cover[c]!;
      const g = f * (1 - Math.exp(-dt / FUEL_TAU * (0.35 + hot))); fuel[c] = f - g; vap += g;
      const x = FIREBOX.x0 + (c % HEAT_W + 0.5) * HDX, z = FIREBOX.z0 + (Math.floor(c / HEAT_W) + 0.5) * HDZ, s = this.near(x, z) * hot;
      if (s > best) { best = s; bx = x; bz = z; }
    }
    this.smoke += (vap / dt - this.smoke) * (1 - Math.exp(-dt / 6));
    if (best > 0.25 * FUEL_IGNITE && list.length < this.max) {
      const q = best / FUEL_IGNITE, p = 1 - Math.exp(-dt * 0.05 * q * q * q * (0.22 + 1.8 * close * close * close));
      if (rng.next() < p) {
        const x = bx + rng.range(-0.02, 0.02), z = bz + rng.range(-0.02, 0.02);
        let free = true; for (const f of list) if ((f.x - x) ** 2 + (f.z - z) ** 2 < 0.0049) free = false;
        if (free) { list.push({ x, z, s: 0.08 }); this.onEvent('flare', x, z, clamp(0.3 + 0.4 * q)); }
      }
    }
    for (let k = list.length - 1; k >= 0; k--) {
      const f = list[k]!, raw = this.near(f.x, f.z) / FUEL_FULL * (0.19 + 1.15 * close * close), target = clamp((raw - 0.16) * 1.19);   // below that the flame gutters out
      f.s += (target - f.s) * (1 - Math.exp(-dt / (target > f.s ? 5 : 11)));
      f.x += rng.range(-1, 1) * 0.0006 * Math.sqrt(dt); f.z += rng.range(-1, 1) * 0.0006 * Math.sqrt(dt);
      if (f.s < 0.035) { this.onEvent('flareOut', f.x, f.z, 0.2); list.splice(k, 1); }
    }
  }
}
