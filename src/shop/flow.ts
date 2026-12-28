/** The visit, without a screen: clicks in, orders to the stage and the panel out. Runs in a unit test. */
import type { Said, Choice, Effect, ShopCore } from './talk';
import { missing, BASICS, hasBasic, BASIC, type Basic } from './list';
import { CUTS, GOOD, kiloPrice, type Offer } from './stock';
import { boneWords, fatWords, fireWords, freshWords, thicknessWords } from './words';
import { kilos, pesos, type GoodId, type Purchase, type ShopSfx } from './types';
import { AT, BLOCK, SAW, SCALE } from './plan';

export type Station = 'mostrador' | 'almacen';
export type Hit = { t: 'pieza'; id: number } | { t: 'cosa'; id: GoodId } | { t: 'cacho' } | { t: 'gato' };
/** What the 3D side has to be able to act out. Callbacks fire when the thing has visibly happened. */
export interface Stage {
  readonly station: Station; readonly busy: number;
  goTo(s: Station): void; highlight(h: Hit | null): void; speak(sec: number): void;
  serve(id: number, onScale: () => void, onBag: () => void): boolean; serveGood(id: GoodId, onBag: () => void): void;
  addOffer(o: Offer): void; removeOffer(id: number): void;
  /** Leaves these on the scale until bagShown or returnShown. */
  show(ids: number[], onScale: () => void): void; bagShown(ids: number[], onBag: () => void): void; returnShown(ids: number[]): void;
  putBack(id: number): void; setBag(n: number): void;
}
export interface LabelInfo { title: string; sub: string; price: string; use: string; more: string[]; action: string; tone: 'si' | 'no' | 'ya'; }
export interface ListRow { id: string; text: string; who: string; quote: string; ok: boolean; basic: boolean; }
export interface BagRow { key: string; text: string; price: string; }
export interface PanelState { hint: string; urge: 'nada' | 'siempre' | 'almacen' | 'mostrador' | 'cobrar'; spent: string; left: string; fiado: string; low: boolean; items: number; station: Station; list: ListRow[]; bag: BagRow[]; ready: boolean; }
export interface Ticket { name: string; kg: string; price: string; }
export interface Summary { rows: BagRow[]; total: string; left: string; fiado: string; miss: string[]; wishes: ListRow[]; meat: string; }
export interface Panel { state(s: PanelState): void; say(s: Said | null): void; label(l: LabelInfo | null, h: Hit | null): void; ticket(t: Ticket | null): void; talk(c: Choice[] | null): void; summary(s: Summary | null): void; nope(): void; }

/** Two or three words for the paper; the full complaint opens with the list. */
const SHORT: Record<string, string> = { ancha: 'Tira ancha', fina: 'Tira finita', sin_grasa: 'Algo sin grasa', con_grasa: 'Algo con grasa', poca: 'No más de 3,9 kg', mucha: 'Siete chorizos', mollejas: 'Dos mollejas', ensalada: 'Lechuga, tomate, cebolla', fernet: 'Fernet, cola y hielo', morcilla: 'Dos morcillas', provoleta: 'Provoleta y orégano', chimi: 'Todo para el chimi', vino: 'Un tinto', matambre: 'Un matambre', bife: 'Un bife con hueso' };
const NEED: Record<Basic, string> = { carne: 'carne', fuego: 'leña o carbón', sal: 'sal', pan: 'pan' };
const CAT = ['Prrr.', 'Te mira. Mira la molleja. Te mira.', '(Se deja. Pero lo anota.)', 'Abre un ojo. Lo cierra. Aprobado.'];
const and = (l: string[]): string => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1]);

export class ShopFlow {
  readonly done: Promise<Purchase>; private finish!: (p: Purchase) => void;
  hit: Hit | null = null; talking = false; paid = false; left = false; private voice: { s: Said; t: number }[] = []; private speaking = 0; private ticketT = 0; private looked = new Set<number>(); private stare = 0; private pats = 0; private time = 0;
  constructor(readonly core: ShopCore, private stage: Stage, private panel: Panel, private sfx: (n: ShopSfx, x: number, y: number, z: number, g: number) => void = () => {}) { this.done = new Promise((r) => (this.finish = r)); }
  start(): void { this.snd('cortina', -2.9, 1.2, 0, 0.8); this.snd('timbre', -2.7, 2.2, 0, 0.5); this.snd('heladera', 0, 0.6, -0.7, 0.4); this.snd('ventilador', -0.1, 2.6, -2.4, 0.3); this.snd('radio', 2.1, 2.1, -2.6, 0.4); this.snd('murmullo', -4, 1.4, 0, 0.3); this.say(this.core.greet()); this.refresh(); }
  private snd(n: ShopSfx, x: number, y: number, z: number, g: number): void { this.sfx(n, AT + x, y, z, g); }
  /** Newer lines push out what has not been said yet, so he never lags behind the player. */
  private say(l: Said[]): void { if (!l.length) return; if (this.voice.length > 1) this.voice.length = 1; for (const s of l) this.voice.push({ s, t: 1.5 + s.text.length * 0.045 }); }

  /* ------------------------------------------------ pointing */
  point(h: Hit | null): void {
    if (this.paid || this.talking) h = null; const a = this.hit; if (a?.t === h?.t && (a as { id?: unknown } | null)?.id === (h as { id?: unknown } | null)?.id) return;
    this.hit = h; this.stare = 0; this.stage.highlight(h); this.panel.label(h ? this.describe(h) : null, h);
  }
  private offer(id: number): Offer | undefined { return this.core.stock.find((o) => o.id === id) ?? this.core.basket.pieces.find((o) => o.id === id); }
  describe(h: Hit): LabelInfo {
    const c = this.core, b = c.basket;
    if (h.t === 'pieza') { const o = this.offer(h.id)!, s = o.spec, p = b.priceOf(s), sh = c.short(p); return { title: CUTS[s.kind].name, sub: `${kilos(s.massKg)} a ${pesos(kiloPrice(s, c.prices))} el kilo`, price: pesos(p), use: fireWords(s), more: [thicknessWords(s), fatWords(s), freshWords(s), boneWords(s)].filter((x): x is string => !!x), action: sh > 0 ? `Te faltan ${pesos(sh)}` : 'Clic: dame este', tone: sh > 0 ? 'no' : 'si' }; }
    if (h.t === 'cosa') { const g = GOOD[h.id], p = c.prices.good[h.id], n = b.count(h.id), sh = c.short(p), out = n >= g.stock; return { title: g.name, sub: g.per, price: pesos(p), use: g.note, more: n ? [`Ya llevás ${n}`] : [], action: out ? 'No queda más' : sh > 0 ? `Te faltan ${pesos(sh)}` : n ? 'Clic: sumá otro' : 'Clic: a la bolsa', tone: out ? 'ya' : sh > 0 ? 'no' : 'si' }; }
    if (h.t === 'cacho') return { title: 'Don Cacho', sub: 'Carnicero, filósofo, hincha', price: '', use: 'Te corta a medida, recomienda y opina', more: [], action: 'Clic: charlá con él', tone: 'si' };
    return { title: 'Bofe', sub: 'Gerente', price: '', use: 'No se vende. Trabaja acá', more: [], action: 'Clic: una caricia', tone: 'si' };
  }
  click(h: Hit | null = this.hit): void {
    if (this.paid || !h) return; const c = this.core;
    if (h.t === 'cacho') { this.talk(); return; } if (h.t === 'gato') { this.snd('gato', -2.02, 0.6, 0, 0.6); this.say([{ who: 'Bofe', text: CAT[this.pats++ % CAT.length]! }]); return; } if (this.talking) return;
    if (h.t === 'pieza') { const o = this.offer(h.id); if (!o || c.basket.pieces.includes(o)) return; const r = c.takePiece(o); this.say(r.said); if (r.ok) { this.weigh(o); this.point(null); } else this.panel.nope(); }
    else { const r = c.takeGood(h.id); this.say(r.said); if (r.ok) { this.snd('agarrar', 2.6, 1.2, 0.5, 0.7); this.stage.serveGood(h.id, () => this.snd('bolsa', 1.66, 1.1, -0.5, 0.6)); } else this.panel.nope(); this.panel.label(this.describe(h), h); }
    this.refresh();
  }
  private weigh(o: Offer): void {
    this.snd('agarrar', 0, 1, -0.7, 0.6);
    this.stage.serve(o.id, () => { this.snd('balanza', SCALE.x, SCALE.pan, SCALE.z, 0.8); this.ticket([o]); }, () => { this.snd('papel', 1.6, 1.1, -0.6, 0.7); this.snd('bolsa', 1.66, 1.1, -0.5, 0.6); });
  }
  private ticket(l: Offer[], hold = 1.9): void { const kg = l.reduce((s, o) => s + o.spec.massKg, 0), p = l.reduce((s, o) => s + this.core.basket.priceOf(o.spec), 0); this.panel.ticket({ name: (l.length > 1 ? l.length + ' × ' : '') + CUTS[l[0]!.spec.kind].name, kg: kilos(kg), price: pesos(p) }); this.ticketT = hold; }

  /* ------------------------------------------------ talking */
  talk(): void { if (this.paid || this.talking) return; this.point(null); this.stage.goTo('mostrador'); this.talking = true; this.say([this.core.open()]); this.refresh(); this.panel.talk(this.core.choices()); }
  choose(id: string): void {
    if (!this.talking || !this.core.choices().some((c) => c.id === id)) return; const { said, fx } = this.core.choose(id); this.say(said); for (const e of fx) this.act(e); if (this.core.done) { this.close(); return; }
    if (this.core.node === 'cerrado') this.endTalk(); else this.panel.talk(this.core.choices()); this.refresh();
  }
  endTalk(): void { if (!this.talking) return; this.talking = false; if (this.core.node !== 'cerrado') for (const e of this.core.close()) this.act(e); this.panel.talk(null); this.refresh(); }
  private act(e: Effect): void {
    const ids = (l: Offer[]) => l.map((o) => o.id);
    switch (e.t) {
      case 'cortar': { const saw = e.offers[0]!.spec.kind === 'tira' || e.offers[0]!.spec.kind === 'bife'; this.snd(saw ? 'sierra' : 'cuchillo', saw ? SAW.x : BLOCK.x, 1, saw ? SAW.z : BLOCK.z, 0.9); for (const o of e.offers) this.stage.addOffer(o); this.stage.show(ids(e.offers), () => { this.snd('balanza', SCALE.x, SCALE.pan, SCALE.z, 0.8); this.ticket(e.offers, 1e9); }); break; }
      case 'recortar': this.snd('cuchillo', BLOCK.x, 1, BLOCK.z, 0.7); for (const o of e.offers) this.stage.addOffer(o); this.stage.show(ids(e.offers), () => this.ticket(e.offers, 1e9)); break;
      case 'mostrar': { const l = this.core.pending; this.stage.show(ids(l), () => { this.snd('balanza', SCALE.x, SCALE.pan, SCALE.z, 0.8); this.ticket(l, 1e9); }); break; }
      case 'embolsar': { this.ticketT = Math.min(this.ticketT, 0.6); const onScale = e.offers.length > 0 && e.goods.length === 0 && this.shownNow(e.offers); if (onScale) this.stage.bagShown(ids(e.offers), () => this.snd('bolsa', 1.66, 1.1, -0.5, 0.6)); else for (const o of e.offers) this.weigh(o); for (const g of e.goods) this.stage.serveGood(g, () => this.snd('bolsa', 1.66, 1.1, -0.5, 0.5)); break; }
      case 'devolver': this.ticketT = 0; this.panel.ticket(null); this.snd('dejar', 0, 1, -0.7, 0.5); this.stage.returnShown(ids(e.offers)); for (const o of e.offers) if (o.origin === 'pedido') this.stage.removeOffer(o.id); break;
      case 'cerrar': break;
    }
  }
  private shownNow(l: Offer[]): boolean { return this.talking && l.length > 0; }

  /* ------------------------------------------------ the two big buttons */
  /** "Dame lo de siempre": a sensible order inside the budget, in one go. */
  usual(): void { if (this.paid) return; if (this.talking) this.endTalk(); const { said, fx } = this.core.choose('siempre'); this.say(said); for (const e of fx) this.act(e); this.point(null); this.refresh(); }
  /** "Listo, cobrame". The first time something basic is missing he says so and asks. */
  pay(): void {
    if (this.paid) return; if (this.talking && this.core.node === 'salida') { this.choose('irse'); return; } if (this.talking) this.endTalk(); const r = this.core.tryLeave(); this.say(r.said); if (r.ok) { this.close(); return; } this.point(null); this.talking = true; this.panel.talk(this.core.choices()); this.refresh();
  }
  private close(): void {
    this.talking = false; this.paid = true; this.panel.talk(null); this.panel.label(null, null); this.stage.highlight(null); this.hit = null; this.snd('plata', 1.4, 1.1, -0.7, 0.8); const b = this.core.basket; this.refresh();
    this.panel.summary({ rows: [...this.bagRows(), ...(b.yapa ? [{ key: 'y', text: 'Un chorizo de yapa', price: pesos(0) }] : [])], total: pesos(b.spent), left: pesos(b.left), fiado: b.fiado > 0 ? pesos(b.fiado) : '', miss: missing(b).map((k) => NEED[k]), wishes: this.rows().filter((r) => !r.basic), meat: kilos(b.meatKg) });
  }
  /** Out of the door. */
  leave(): void { if (!this.paid || this.left) return; this.left = true; this.snd('cortina', -2.9, 1.2, 0, 0.8); this.finish(this.core.purchase()); }

  station(s: Station): void { if (this.paid) return; if (this.talking) this.endTalk(); if (this.stage.station !== s) { this.snd('paso', s === 'almacen' ? 1.2 : 0.2, 0, 0.8, 0.5); this.point(null); this.stage.goTo(s); } this.refresh(); }
  /** `key` as in BagRow: "p12" a piece, "g:pan" one unit of an article. */
  takeOut(key: string): void {
    if (this.paid) return; const c = this.core; if (key[0] === 'p') { const r = c.putBack(Number(key.slice(1))); if (r.offer) { this.say(r.said); this.stage.putBack(r.offer.id); if (r.offer.origin === 'pedido') this.stage.removeOffer(r.offer.id); this.snd('dejar', 0, 1, -0.7, 0.5); } } else if (c.basket.removeGood(key.slice(2) as GoodId)) { this.stage.setBag(c.basket.size); this.snd('dejar', 2.6, 1.2, 0.5, 0.5); } this.refresh();
  }
  /* ------------------------------------------------ what the panel shows */
  private rows(): ListRow[] { const b = this.core.basket; return [...BASICS.map((k) => ({ id: k, text: BASIC[k], who: '', quote: '', ok: hasBasic(b, k), basic: true })), ...this.core.list.map((w) => ({ id: w.id, text: SHORT[w.id] ?? w.text, who: w.who, quote: w.text, ok: w.ok(b), basic: false }))]; }
  private bagRows(): BagRow[] { const c = this.core, b = c.basket; return [...b.pieces.map((o) => ({ key: 'p' + o.id, text: `${CUTS[o.spec.kind].name}, ${kilos(o.spec.massKg)}`, price: pesos(b.priceOf(o.spec)) })), ...b.lines().map((l) => ({ key: 'g:' + l.id, text: (l.n > 1 ? l.n + ' × ' : '') + GOOD[l.id].name, price: pesos(l.price) }))]; }
  hint(): { text: string; urge: PanelState['urge'] } {
    const c = this.core, b = c.basket, m = missing(b), st = this.stage.station; if (this.paid) return { text: '', urge: 'nada' }; if (this.talking) return { text: c.node === 'salida' ? '¿Te vas así nomás?' : 'Elegí qué le decís', urge: 'nada' };
    if (b.empty) return st === 'mostrador' ? { text: 'Señalá un corte y hacé clic, o pedí lo de siempre', urge: 'siempre' } : { text: 'Señalá lo que necesites y hacé clic', urge: 'nada' };
    if (m.includes('carne')) return st === 'mostrador' ? { text: 'Falta la carne: señalá un corte y hacé clic', urge: 'nada' } : { text: 'Falta la carne: volvé al mostrador', urge: 'mostrador' };
    if (m.length) { const t = and(m.map((k) => NEED[k])); return st === 'almacen' ? { text: `Falta ${t}: está en este estante`, urge: 'nada' } : { text: `Falta ${t}: andá al almacén`, urge: 'almacen' }; }
    const w = c.list.find((x) => !x.ok(b)); return { text: w && b.left > 6000 ? `Ya tenés lo básico. ${w.who} pidió: ${(SHORT[w.id] ?? '').toLowerCase()}` : 'Ya está todo: decile que te cobre', urge: 'cobrar' };
  }
  refresh(): void { const b = this.core.basket, h = this.hint(); this.panel.state({ hint: h.text, urge: h.urge, spent: pesos(b.spent), left: pesos(b.left), fiado: b.fiado > 0 ? pesos(b.fiado) : '', low: b.left < 6000, items: b.size, station: this.stage.station, list: this.rows(), bag: this.bagRows(), ready: !missing(b).length }); }
  update(dt: number): void {
    this.time += dt; if (this.speaking > 0) { this.speaking -= dt; if (this.speaking <= 0) this.panel.say(null); }
    if (this.speaking <= 0 && this.voice.length) { const v = this.voice.shift()!; this.speaking = v.t; this.panel.say(v.s); if (v.s.who === 'Don Cacho') this.stage.speak(Math.min(v.t - 0.6, v.s.text.length * 0.055)); }
    if (this.ticketT > 0) { this.ticketT -= dt; if (this.ticketT <= 0) this.panel.ticket(null); }
    // stare at a piece long enough and Cacho has something to say about it
    if (this.hit?.t === 'pieza' && this.speaking <= 0 && !this.voice.length) { this.stare += dt; if (this.stare > 1.6 && !this.looked.has(this.hit.id)) { this.looked.add(this.hit.id); const o = this.offer(this.hit.id), l = o && this.core.look(o); if (l) this.say([l]); } }
  }
}
