import { BRASERO, FIREBOX } from '../config/layout';
import type { FuelSpec } from '../config/fuels';
import { HEAT_H, HEAT_W } from '../shared/protocol';
import { clamp, smooth, type Rng } from '../shared/rng';
import type { EmberBed, EmberEvent } from './embers';
import { HDX, HDZ, HEAT_N } from './radiosity';

export type LogStage = 'ignition' | 'flame' | 'charring' | 'embers';
export interface Log {
  stage: LogStage; age: number;
  water: number;        // kg left to boil off
  volatiles: number;    // kg left to burn as flame
  volatiles0: number;
  char: number;         // kg of charcoal made and not yet dropped
  flame: number;        // 0..1
  x: number; z: number; // where it lies in the basket
}
const MAX_LOGS = 8;

/** The fire basket: burns logs, bathes itself in flame and lets glowing embers fall through its bars. */
export class Brasero {
  readonly logs: Log[] = [];
  flame = 0;
  /** Radiant contribution of the flames on the heat grid, W/m². */
  readonly source = new Float32Array(HEAT_N);
  private debt = 0;                                          // kg of char waiting to fall
  onEvent: EmberEvent = () => {};
  constructor(readonly fuel: FuelSpec, private rng: Rng, private bed: EmberBed) {}

  addLog(progress = 0): boolean {
    if (this.logs.length >= MAX_LOGS) return false;
    const L = this.fuel.log, k = 0.85 + 0.3 * this.rng.next(), dry = L.massKg * k * (1 - L.moisture), v = dry * (1 - L.charYield);
    const log: Log = {
      stage: 'ignition', age: 0, water: L.massKg * k * L.moisture, volatiles: v, volatiles0: v, char: 0, flame: 0,
      x: this.rng.range(BRASERO.x0 + 0.08, BRASERO.x1 - 0.08), z: this.rng.range(BRASERO.z0 + 0.08, BRASERO.z1 - 0.08),
    };
    if (progress > 0) {
      log.water *= Math.max(0, 1 - progress * 3); log.volatiles = v * (1 - progress);
      log.char = v * progress * L.charYield / (1 - L.charYield) * 0.6; log.flame = progress < 1 ? 0.7 : 0; log.age = 200;
      log.stage = progress > 0.55 ? 'charring' : 'flame';
    }
    this.logs.push(log);
    return true;
  }

  step(dt: number): void {
    const L = this.fuel.log, rng = this.rng;
    let sum = 0;
    for (const g of this.logs) sum += g.flame;
    const around = clamp(0.35 + 0.45 * sum);                 // the ember pile below plus burning neighbours
    for (let i = this.logs.length - 1; i >= 0; i--) {
      const g = this.logs[i]!; g.age += dt;
      if (g.stage === 'ignition') {
        g.water = Math.max(0, g.water - dt * 0.6 / L.ignitionS * around * (0.4 + g.age / L.ignitionS));
        if (g.water < 0.25 * L.massKg * L.moisture) { g.stage = 'flame'; this.onEvent('pop', g.x, BRASERO.barsY + 0.06, g.z, 0.9); }
        g.flame = Math.min(0.12, g.flame + dt * 0.001);
      } else {
        const left = g.volatiles / g.volatiles0;
        const target = left > 0.004 ? (0.35 + 0.65 * smooth(0, 0.45, left)) : 0;
        g.flame += (target - g.flame) * (1 - Math.exp(-dt / 40));
        const b = Math.min(g.volatiles, g.volatiles0 / L.flameS * (0.35 + 0.9 * g.flame) * dt * (0.8 + 0.4 * around));
        g.volatiles -= b; g.char += b * L.charYield / (1 - L.charYield);
        g.stage = left > 0.45 ? 'flame' : left > 0.004 ? 'charring' : 'embers';
        // charcoal breaks off once a good part of the log has charred through
        const drop = g.char * (1 - Math.exp(-dt / L.dropS * smooth(0.95, 0.4, left) * (g.stage === 'embers' ? 2.2 : 1)));
        g.char -= drop; this.debt += drop;
        while (this.debt > 0.004) this.dropEmber(g);
        if (rng.next() < 1 - Math.exp(-dt * this.fuel.sparkiness * 0.05 * g.flame)) this.onEvent('pop', g.x + rng.range(-0.08, 0.08), BRASERO.barsY + 0.05, g.z + rng.range(-0.06, 0.06), 0.25 + 0.75 * rng.next());
        if (rng.next() < 1 - Math.exp(-dt * this.fuel.sparkiness * 0.10 * g.flame)) this.onEvent('spark', g.x + rng.range(-0.08, 0.08), BRASERO.barsY + 0.05, g.z + rng.range(-0.06, 0.06), 0.2 + 0.8 * rng.next());
        if (g.stage === 'embers' && g.char < 0.012) { this.debt += g.char; this.logs.splice(i, 1); }
      }
    }
    sum = 0;
    for (const g of this.logs) sum += g.flame;
    this.flame = 1 - Math.exp(-sum * 0.85);
    this.updateSource();
  }

  private dropEmber(g: Log): void {
    const r = this.rng;
    const x = clamp(g.x + r.range(-0.12, 0.12), BRASERO.x0 + 0.03, BRASERO.x1 - 0.03), z = clamp(g.z + r.range(-0.12, 0.12), BRASERO.z0 + 0.03, BRASERO.z1 - 0.03);
    const i = this.bed.add(x, BRASERO.barsY - 0.025, z, r.range(790, 900));
    this.debt -= this.bed.m[i]!;
    if (r.next() < 0.3) this.onEvent('spark', x, BRASERO.barsY - 0.03, z, 0.2 + 0.4 * r.next());
  }

  private updateSource(): void {
    for (let z = 0; z < HEAT_H; z++) for (let x = 0; x < HEAT_W; x++) {
      const wx = FIREBOX.x0 + (x + 0.5) * HDX, wz = FIREBOX.z0 + (z + 0.5) * HDZ;
      const k = smooth(BRASERO.x1 + 0.02, BRASERO.x1 - 0.06, wx) * smooth(0.30, 0.18, Math.abs(wz + 0.02));
      this.source[x + HEAT_W * z] = 26000 * this.flame * k;
    }
  }
}
