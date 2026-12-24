import { FIREBOX } from '../config/layout';
import { AMBIENT_C } from '../config/tuning';
import { HEAT_H, HEAT_W } from '../shared/protocol';
import { clamp, smooth } from '../shared/rng';
import { SIGMA, type EmberBed } from './embers';

export const HEAT_N = HEAT_W * HEAT_H;
export const HDX = (FIREBOX.x1 - FIREBOX.x0) / HEAT_W, HDZ = (FIREBOX.z1 - FIREBOX.z0) / HEAT_H;
/** The bed radiates from its upper surface, not from the floor. */
export const BED_TOP = 0.028;
const H_MIN = 0.03, H_STEP = 0.01, H_BUCKETS = 48;

/**
 * View factor from a horizontal differential receiver to a parallel w×d patch whose centre is offset by (dx,dz) and
 * h below: ∫ h²/(π s⁴) dA, integrated with n×n midpoints.
 */
export function patchViewFactor(dx: number, dz: number, h: number, w: number, d: number, n = 5): number {
  let s = 0;
  for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
    const px = dx + ((a + 0.5) / n - 0.5) * w, pz = dz + ((b + 0.5) / n - 0.5) * d, q = px * px + pz * pz + h * h;
    s += (h * h) / (Math.PI * q * q);
  }
  return s * w * d / (n * n);
}

let kernels: Float32Array | null = null;                             // bucket, |iz|, |ix|
function kernelTable(): Float32Array {
  if (kernels) return kernels;
  const k = new Float32Array(H_BUCKETS * HEAT_N);
  for (let b = 0; b < H_BUCKETS; b++) for (let z = 0; z < HEAT_H; z++) for (let x = 0; x < HEAT_W; x++) {
    k[x + HEAT_W * (z + HEAT_H * b)] = patchViewFactor(x * HDX, z * HDZ, H_MIN + b * H_STEP, HDX, HDZ, 4);
  }
  return (kernels = k);
}

export class Radiosity {
  /** W/m² leaving the bed upward (embers only). */
  readonly heat = new Float32Array(HEAT_N);
  /** Mean live temperature and coverage of the bed under each cell, used by dripping fat. */
  readonly cellTemp = new Float32Array(HEAT_N); readonly cover = new Float32Array(HEAT_N);
  /** Radiant flux and hot-gas temperature on the horizontal plane at the last solved height. */
  readonly rad = new Float32Array(HEAT_N); readonly gas = new Float32Array(HEAT_N);
  readonly gridFlux = new Float32Array(HEAT_N);
  private area = new Float32Array(HEAT_N); private wT = new Float32Array(HEAT_N);
  private src = new Float32Array(HEAT_N);
  private k = new Float32Array(HEAT_N); private kH = -1;
  private open = new Float32Array(HEAT_N);

  /** Bins eps·sigma·T⁴ (ash-attenuated) of the visible embers. */
  emit(bed: EmberBed): void {
    const { heat, area, wT, cellTemp, cover } = this, E = bed.fuel.ember;
    heat.fill(0); area.fill(0); wT.fill(0);
    for (let i = 0; i < bed.n; i++) {
      const c = heatIndex(bed.x[i]!, bed.z[i]!), r = bed.r[i]!, T = bed.temp[i]! + 273;
      const vis = 0.12 + 0.88 * bed.expo[i]!, a = Math.PI * r * r * vis;
      area[c]! += a; wT[c]! += a * bed.temp[i]!;
      heat[c]! += a * E.emissivity * (1 - E.ashMask * bed.ash[i]!) * SIGMA * T * T * T * T;
    }
    const inv = 1 / (HDX * HDZ);
    for (let c = 0; c < HEAT_N; c++) {
      const a = area[c]!, cov = 1 - Math.exp(-a * inv * 1.3);
      cover[c] = cov; cellTemp[c] = a > 0 ? wT[c]! / a : AMBIENT_C;
      heat[c] = a > 0 ? heat[c]! / a * cov : 0;
    }
  }

  private setHeight(h: number): void {
    if (Math.abs(h - this.kH) < 1e-5) return;
    this.kH = h;
    const t = kernelTable(), p = clamp((h - H_MIN) / H_STEP, 0, H_BUCKETS - 1.001), b = Math.floor(p), f = p - b;
    for (let i = 0; i < HEAT_N; i++) { const a = t[i + HEAT_N * b]!; this.k[i] = a + (t[i + HEAT_N * (b + 1)]! - a) * f; }
    for (let z = 0; z < HEAT_H; z++) for (let x = 0; x < HEAT_W; x++) {
      let s = 0;
      for (let j = 0; j < HEAT_H; j++) for (let i = 0; i < HEAT_W; i++) s += this.k[Math.abs(i - x) + HEAT_W * Math.abs(j - z)]!;
      this.open[x + HEAT_W * z] = Math.max(0, 1 - s);
    }
  }

  /**
   * Radiant flux on the plane `h` above the firebox floor. Bricks around the bed re-radiate part of what they receive,
   * which fills the solid angle the bed does not cover. `extra` is an optional additional source (log flames).
   */
  solve(h: number, extra?: Float32Array): void {
    this.setHeight(Math.max(0.03, h - BED_TOP));
    const { src, heat, k, rad } = this;
    let mean = 0;
    for (let c = 0; c < HEAT_N; c++) { src[c] = heat[c]! + (extra ? extra[c]! : 0); mean += src[c]!; }
    mean /= HEAT_N;
    rad.fill(0);
    for (let j = 0; j < HEAT_H; j++) for (let i = 0; i < HEAT_W; i++) {
      const s = src[i + HEAT_W * j]!; if (s < 1) continue;
      for (let z = 0; z < HEAT_H; z++) {
        const kz = HEAT_W * Math.abs(j - z), o = HEAT_W * z;
        for (let x = 0; x < HEAT_W; x++) rad[o + x]! += s * k[kz + (x < i ? i - x : x - i)]!;
      }
    }
    const pl = plume(h), sh = shelter(h);
    for (let c = 0; c < HEAT_N; c++) {
      const q = (rad[c]! + this.open[c]! * 0.16 * mean) * sh;
      rad[c] = q;
      this.gas[c] = AMBIENT_C + gasRise(q) * pl;
      this.gridFlux[c] = q + 14 * gasRise(q) * pl;
    }
  }

  sample(f: Float32Array, x: number, z: number): number {
    const px = clamp((x - FIREBOX.x0) / HDX - 0.5, 0, HEAT_W - 1.001), pz = clamp((z - FIREBOX.z0) / HDZ - 0.5, 0, HEAT_H - 1.001);
    const ix = Math.floor(px), iz = Math.floor(pz), fx = px - ix, fz = pz - iz, c = ix + HEAT_W * iz;
    const a = f[c]! + (f[c + 1]! - f[c]!) * fx, b = f[c + HEAT_W]! + (f[c + HEAT_W + 1]! - f[c + HEAT_W]!) * fx;
    return a + (b - a) * fz;
  }
  /** Total power leaving the bed under the grill, W. */
  power(xMin: number): number {
    let s = 0;
    for (let z = 0; z < HEAT_H; z++) for (let x = 0; x < HEAT_W; x++) if (FIREBOX.x0 + (x + 0.5) * HDX > xMin) s += this.heat[x + HEAT_W * z]!;
    return s * HDX * HDZ;
  }
}
/** Hot-gas excess over ambient that accompanies a radiant flux q at the same spot, °C. */
const gasRise = (q: number) => 150 * (1 - Math.exp(-q / 9000));
/** Just over the coals the gas has not mixed with fresh air yet; high up it has. */
export const plume = (h: number) => 1 + 1.9 * smooth(0.235, 0.10, h) - 0.6 * smooth(0.25, 0.42, h);
/** Above the firebox rim the cross draught strips hot gas and the bricks stop returning radiation. */
const shelter = (h: number) => 1 - 0.24 * smooth(0.24, 0.44, h);
export function heatIndex(x: number, z: number): number {
  const ix = Math.min(HEAT_W - 1, Math.max(0, Math.floor((x - FIREBOX.x0) / HDX))), iz = Math.min(HEAT_H - 1, Math.max(0, Math.floor((z - FIREBOX.z0) / HDZ)));
  return ix + HEAT_W * iz;
}
