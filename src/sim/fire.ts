import { BRASERO, FIREBOX } from '../config/layout';
import { KINDLING, type FuelSpec } from '../config/fuels';
import type { FuelLoad } from '../shared/cuts';
import { HEAT_H, HEAT_W, type FireSnap } from '../shared/protocol';
import { clamp, smooth, type Rng } from '../shared/rng';
import type { EmberBed, EmberEvent } from './embers';
import { HDX, HDZ, HEAT_N } from './radiosity';

export type LogStage = 'cold' | 'ignition' | 'flame' | 'charring' | 'embers';
export interface Log {
  stage: LogStage; age: number;
  heat: number;         // cold log: progress towards catching, 1 = it catches
  water: number;        // kg left to boil off
  volatiles: number;    // kg left to burn as flame
  volatiles0: number;
  char: number;         // kg of charcoal made and not yet dropped
  flame: number;        // 0..1
  x: number; z: number; // where it lies in the basket
}
const MAX_LOGS = 8;
/** Live charcoal in the basket that dries and lights a log by itself, kg. */
const EMBERS_FULL = 0.5;

/**
 * The fire basket: burns logs, bathes itself in flame and lets glowing embers fall through its bars. With a FuelLoad it
 * has to be lit from nothing: paper lights sticks, sticks light logs, and nothing skips a step.
 */
export class Brasero {
  readonly logs: Log[] = [];
  /** Flame of the logs, 0..1. */
  flame = 0;
  /** Flame of paper and sticks, 0..1. */
  small = 0;
  /** Logs and small stuff together: what heats the basket and licks the grill. */
  blaze = 0;
  /** 0..1, share of the visible smoke column that comes from the basket. */
  smoke = 0;
  paper = 0; sticks = 0;                                     // 0..1 of a full basket
  private paperLit = false; private sticksLit = false; private sticksHeat = 0; private sticksAge = 0;
  coal = 0; private coal0 = 0; private coalHeat = 0;         // kg of charcoal not glowing yet
  private draft = 0;
  readonly pile: { logs: number; paper: number; kindling: number };
  /** Radiant contribution of the flames on the heat grid, W/m². */
  readonly source = new Float32Array(HEAT_N);
  private debt = 0;                                          // kg of char waiting to fall
  onEvent: EmberEvent = () => {};
  constructor(readonly fuel: FuelSpec, private rng: Rng, private bed: EmberBed, private load: FuelLoad | null = null) {
    this.pile = load ? { logs: load.logs, paper: load.paper, kindling: load.kindling } : { logs: 99, paper: 99, kindling: 99 };
  }

  addLog(progress = 0): boolean {
    if (this.logs.length >= MAX_LOGS || this.pile.logs <= 0) return false;
    if (this.load && progress === 0) this.pile.logs--;
    const L = this.fuel.log, k = 0.85 + 0.3 * this.rng.next(), dry = L.massKg * k * (1 - L.moisture), v = dry * (1 - L.charYield);
    const log: Log = {
      stage: this.load ? 'cold' : 'ignition', heat: 0, age: 0, water: L.massKg * k * L.moisture, volatiles: v, volatiles0: v, char: 0, flame: 0,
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
  addPaper(): boolean {
    if (this.pile.paper <= 0 || this.paper > 0.99) return false;
    if (this.load) this.pile.paper--;
    this.paper = Math.min(1, this.paper + 1 / KINDLING.ballsPerLoad); return true;
  }
  /** Any bought charcoal goes in with the sticks. */
  addKindling(): boolean {
    if (this.pile.kindling <= 0 || this.sticks > 0.99) return false;
    if (this.load) {
      this.pile.kindling--;
      if (this.coal0 === 0) this.coal = this.coal0 = this.load.charcoalKg;
    }
    this.sticks = Math.min(1, this.sticks + 1 / KINDLING.handfulsPerLoad); return true;
  }
  /** Returns whether the match lit something. A match alone only singes sticks and does nothing to a log. */
  match(): boolean {
    if (this.paper > 0 && !this.paperLit) { this.paperLit = true; this.onEvent('spark', this.midX, BRASERO.barsY - 0.03, this.midZ, 0.3); return true; }
    if (this.paper <= 0 && this.sticks > 0 && !this.sticksLit) this.sticksHeat += 0.28;
    return false;
  }
  blow(x: number, z: number, strength: number): void {
    if (x < BRASERO.x1 + 0.12) this.draft = Math.min(1, this.draft + strength * Math.exp(-((z - this.midZ) ** 2) / 0.05));
  }
  private readonly midX = (BRASERO.x0 + BRASERO.x1) / 2; private readonly midZ = (BRASERO.z0 + BRASERO.z1) / 2;

  /** Paper, sticks and charcoal over dt; fills `drive` with what heats a cold log. */
  private tinder(dt: number, glow: number): number {
    const K = KINDLING;
    let pf = 0, sf = 0;
    if (this.paperLit) {
      pf = clamp(this.paper * 4) * (0.6 + 0.4 * this.paper);
      this.paper -= dt * (0.5 + 0.5 * this.paper) / (0.9 * K.paperS); if (this.paper <= 0.004) { this.paper = 0; this.paperLit = false; }
    } else if (this.paper > 0 && glow > 0.3) this.paperLit = true;                                 // falls on live coals
    if (this.sticks > 0 && !this.sticksLit) {
      const got = pf * (1 + 0.4 * this.draft) + 0.5 * glow + 0.4 * this.flame;
      this.sticksHeat += got > 0.05 ? got * dt / K.sticksNeed : -this.sticksHeat * dt / 150;
      if (this.sticksHeat >= 1) { this.sticksLit = true; this.sticksAge = 0; this.onEvent('pop', this.midX, BRASERO.barsY + 0.02, this.midZ, 0.35); }
    }
    if (this.sticksLit) {
      this.sticksAge += dt;
      sf = (1 - Math.exp(-this.sticksAge / 18)) * clamp(this.sticks * 5) * (0.55 + 0.45 * this.sticks) * (1 + 0.25 * this.draft);
      const b = Math.min(this.sticks, dt * (0.5 + 0.5 * this.sticks) * (1 + 0.5 * this.draft) / (0.75 * K.sticksS)); this.sticks -= b; this.debt += b * 0.10;
      if (this.rng.next() < 1 - Math.exp(-dt * 0.05 * sf)) this.onEvent('spark', this.midX + this.rng.range(-0.1, 0.1), BRASERO.barsY + 0.03, this.midZ + this.rng.range(-0.1, 0.1), 0.15 + 0.4 * this.rng.next());
      if (this.sticks <= 0.004) { this.sticks = 0; this.sticksLit = false; this.sticksHeat = 0; }
    }
    if (this.coal > 0) {
      if (this.coalHeat < 1) { const got = sf + 0.6 * glow + 0.4 * this.flame; this.coalHeat = clamp(this.coalHeat + (got > 0.05 ? got * (1 + 0.6 * this.draft) * dt / K.coalNeed : -this.coalHeat * dt / 300)); }
      else {                                                                                         // the glow creeps from lump to lump
        const b = Math.min(this.coal, (this.coal * 0.75 + this.coal0 * 0.25) * dt / K.coalSpreadS * (1 + 0.6 * this.draft)); this.coal -= b; this.debt += b;
        while (this.debt > 0.004) this.dropEmber(this.midX + this.rng.range(-0.06, 0.06), this.midZ + this.rng.range(-0.08, 0.08));
      }
    }
    this.small = clamp(Math.max(0.75 * pf, sf));
    this.draft *= Math.exp(-dt / 30);
    return sf + 0.12 * pf;
  }

  step(dt: number): void {
    const L = this.fuel.log, rng = this.rng, managed = this.load !== null;
    let sum = 0, cold = 0;
    for (const g of this.logs) { sum += g.flame; if (g.stage === 'cold') cold++; }
    const glow = managed ? clamp(this.liveBelow() / EMBERS_FULL) : 1, sticks = managed || this.paper > 0 || this.sticks > 0 ? this.tinder(dt, glow) : 0;
    const around = managed ? clamp(0.20 + 0.45 * sum + 0.35 * glow + 0.3 * this.draft) : clamp(0.35 + 0.45 * sum);   // the ember pile below plus burning neighbours
    const wetness = clamp((L.moisture - 0.12) / 0.28), vigor = 1 - 0.38 * wetness;
    let fumes = 0;
    for (let i = this.logs.length - 1; i >= 0; i--) {
      const g = this.logs[i]!; g.age += dt;
      if (g.stage === 'cold') {
        // what reaches it is shared with the other cold logs; too little and it only smokes and cools down again
        const got = sticks / (0.4 + 0.6 * cold) * (1 + 0.5 * this.draft) + 0.5 * glow + 0.45 * (sum - g.flame);
        g.heat += dt * (got / (KINDLING.logNeed * (1 + 1.7 * wetness)) - Math.max(0, 0.30 - got) * g.heat / 110); if (g.heat < 0) g.heat = 0;
        const smoulder = clamp(g.heat * 2.2) * (0.35 + 0.65 * clamp(got * 2));
        g.flame = 0.10 * clamp(g.heat) * clamp(got * 2); fumes += 0.30 * smoulder;
        if (g.heat >= 1) { g.stage = 'ignition'; g.age = 0; }
        continue;
      }
      if (g.stage === 'ignition') {
        g.water = Math.max(0, g.water - dt * 0.6 / L.ignitionS * around * (0.4 + g.age / L.ignitionS));
        if (g.water < 0.25 * L.massKg * L.moisture) { g.stage = 'flame'; this.onEvent('pop', g.x, BRASERO.barsY + 0.06, g.z, 0.9); }
        g.flame = Math.min(managed ? 0.30 * vigor : 0.12, g.flame + dt * (managed ? 0.004 : 0.001));
        if (this.fuel.hiss > 0 && rng.next() < 1 - Math.exp(-dt * this.fuel.hiss)) this.onEvent('pop', g.x, BRASERO.barsY + 0.04, g.z, 0.08 + 0.12 * rng.next());
        fumes += 0.35;
      } else {
        const left = g.volatiles / g.volatiles0;
        const target = left > 0.004 ? (0.35 + 0.65 * smooth(0, 0.45, left)) * vigor : 0;
        g.flame += (target - g.flame) * (1 - Math.exp(-dt / 40));
        const b = Math.min(g.volatiles, g.volatiles0 / L.flameS * (0.35 + 0.9 * g.flame) * dt * (0.8 + 0.4 * around));
        g.volatiles -= b; g.char += b * L.charYield / (1 - L.charYield);
        g.stage = left > 0.45 ? 'flame' : left > 0.004 ? 'charring' : 'embers';
        fumes += 0.12 * g.flame;
        // charcoal breaks off once a good part of the log has charred through
        const drop = g.char * (1 - Math.exp(-dt / L.dropS * smooth(0.95, 0.4, left) * (g.stage === 'embers' ? 2.2 : 1)));
        g.char -= drop; this.debt += drop;
        while (this.debt > 0.004) this.dropEmber(g.x, g.z);
        if (rng.next() < 1 - Math.exp(-dt * this.fuel.sparkiness * 0.05 * g.flame)) this.onEvent('pop', g.x + rng.range(-0.08, 0.08), BRASERO.barsY + 0.05, g.z + rng.range(-0.06, 0.06), 0.25 + 0.75 * rng.next());
        if (rng.next() < 1 - Math.exp(-dt * this.fuel.sparkiness * 0.10 * g.flame)) this.onEvent('spark', g.x + rng.range(-0.08, 0.08), BRASERO.barsY + 0.05, g.z + rng.range(-0.06, 0.06), 0.2 + 0.8 * rng.next());
        if (g.stage === 'embers' && g.char < 0.012) { this.debt += g.char; this.logs.splice(i, 1); }
      }
    }
    sum = 0;
    for (const g of this.logs) sum += g.flame;
    this.flame = 1 - Math.exp(-sum * 0.85); this.blaze = this.small > 0 ? 1 - Math.exp(-(sum + 0.5 * this.small) * 0.85) : this.flame;
    this.smoke = managed ? clamp(1 - Math.exp(-fumes * this.fuel.smoke) + 0.12 * this.small) : 0.12 * this.flame;
    this.updateSource();
  }

  /** kg of glowing charcoal in the basket's footprint. */
  private liveBelow(): number {
    const b = this.bed; let s = 0;
    for (let i = 0; i < b.n; i++) if (!b.dead[i] && b.x[i]! < BRASERO.x1 + 0.03 && b.temp[i]! > 520) s += b.m[i]!;
    return s;
  }

  private dropEmber(gx: number, gz: number): void {
    const r = this.rng;
    const x = clamp(gx + r.range(-0.12, 0.12), BRASERO.x0 + 0.03, BRASERO.x1 - 0.03), z = clamp(gz + r.range(-0.12, 0.12), BRASERO.z0 + 0.03, BRASERO.z1 - 0.03);
    const i = this.bed.add(x, BRASERO.barsY - 0.025, z, r.range(790, 900));
    this.debt -= this.bed.m[i]!;
    if (r.next() < 0.3) this.onEvent('spark', x, BRASERO.barsY - 0.03, z, 0.2 + 0.4 * r.next());
  }

  private updateSource(): void {
    for (let z = 0; z < HEAT_H; z++) for (let x = 0; x < HEAT_W; x++) {
      const wx = FIREBOX.x0 + (x + 0.5) * HDX, wz = FIREBOX.z0 + (z + 0.5) * HDZ;
      const k = smooth(BRASERO.x1 + 0.02, BRASERO.x1 - 0.06, wx) * smooth(0.30, 0.18, Math.abs(wz + 0.02));
      this.source[x + HEAT_W * z] = 26000 * this.blaze * k;
    }
  }

  snap(): FireSnap {
    return {
      paper: this.paper, kindling: this.sticks, small: this.small, lit: this.small > 0.02 || this.flame > 0.02 || this.bed.glowing(),
      logs: this.logs.map(g => ({ x: g.x, z: g.z, flame: g.flame, burnt: 1 - g.volatiles / g.volatiles0 })),
      logsLeft: this.pile.logs, paperLeft: this.pile.paper, kindlingLeft: this.pile.kindling,
    };
  }
}
