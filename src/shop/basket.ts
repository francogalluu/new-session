/** Money and what is in the bags. Totals are always derived, so they can never drift from the contents. */
import type { CutSpec, FuelLoad, Piece } from '../shared/cuts';
import { GOOD, piecePrice, type Offer, type Prices } from './stock';
import type { GoodId, Purchase } from './types';

export type AddResult = 'ok' | 'sin_plata' | 'sin_stock';
export interface GoodLine { id: GoodId; n: number; price: number; }

export class Basket {
  readonly pieces: Offer[] = []; readonly goods = new Map<GoodId, number>();
  /** Pesos Cacho is willing to write in the notebook. 0 until he says so. */
  credit = 0;
  /** What Cacho takes off the meat after a bit of haggling: 1 = list price. */
  discount = 1;
  /** Don Cacho's gift at the door: one chorizo nobody paid for. */
  yapa: Piece | null = null;
  constructor(readonly budget: number, readonly prices: Prices) {}
  priceOf(s: CutSpec): number { return Math.round(piecePrice(s, this.prices) * this.discount); }
  get spent(): number { let t = 0; for (const o of this.pieces) t += this.priceOf(o.spec); for (const [id, n] of this.goods) t += this.prices.good[id] * n; return t; }
  get left(): number { return Math.max(0, this.budget - this.spent); }
  get fiado(): number { return Math.max(0, this.spent - this.budget); }
  canPay(x: number): boolean { return this.spent + x <= this.budget + this.credit; }
  addPiece(o: Offer): AddResult { return this.addAll([o]); }
  /** Several pieces of one order: all or nothing. */
  addAll(list: Offer[]): AddResult { let t = 0; for (const o of list) { if (this.pieces.includes(o)) return 'sin_stock'; t += this.priceOf(o.spec); } if (!this.canPay(t)) return 'sin_plata'; for (const o of list) this.pieces.push(o); return 'ok'; }
  removePiece(id: number): Offer | null { const i = this.pieces.findIndex((o) => o.id === id); return i < 0 ? null : this.pieces.splice(i, 1)[0]!; }
  count(id: GoodId): number { return this.goods.get(id) ?? 0; }
  addGood(id: GoodId): AddResult { const n = this.count(id); if (n >= GOOD[id].stock) return 'sin_stock'; if (!this.canPay(this.prices.good[id])) return 'sin_plata'; this.goods.set(id, n + 1); return 'ok'; }
  removeGood(id: GoodId): boolean { const n = this.count(id); if (!n) return false; if (n === 1) this.goods.delete(id); else this.goods.set(id, n - 1); return true; }
  lines(): GoodLine[] { return [...this.goods].map(([id, n]) => ({ id, n, price: this.prices.good[id] * n })); }
  get empty(): boolean { return !this.pieces.length && !this.goods.size; }
  get size(): number { let n = this.pieces.length; for (const k of this.goods.values()) n += k; return n; }
  /** Kilos of actual meat; cheese does not feed the viejo. */
  get meatKg(): number { let k = 0; for (const o of this.pieces) if (o.spec.kind !== 'provoleta') k += o.spec.massKg; return k; }
  /** Mixed bundles burn like most of the logs in them; on a tie, like the worse ones. */
  fuel(): FuelLoad {
    const logs = { quebracho: 0, comun: 0, humeda: 0 }; let charcoalKg = 0;
    for (const [id, n] of this.goods) { const g = GOOD[id]; if (g.wood) logs[g.wood] += g.logs! * n; charcoalKg += (g.charcoalKg ?? 0) * n; }
    const wood = logs.humeda && logs.humeda >= Math.max(logs.comun, logs.quebracho) ? 'humeda' : logs.comun && logs.comun >= logs.quebracho ? 'comun' : logs.quebracho ? 'quebracho' : 'comun';
    return { logs: logs.quebracho + logs.comun + logs.humeda, wood, paper: this.count('diario'), kindling: this.count('astillas'), charcoalKg };
  }
  get hasFire(): boolean { const f = this.fuel(); return f.logs > 0 || f.charcoalKg > 0; }
  purchase(): Purchase {
    const extras: Record<string, number> = {}; for (const [id, n] of this.goods) if (GOOD[id].kind === 'extra') extras[id] = n;
    const pieces: Piece[] = this.pieces.map((o) => ({ id: o.id, spec: o.spec })); if (this.yapa) pieces.push(this.yapa);
    return { pieces, fuel: this.fuel(), extras, spent: this.spent, left: this.left, fiado: this.fiado, ...(this.yapa ? { yapa: true } : {}) };
  }
}
