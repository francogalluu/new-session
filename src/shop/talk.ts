/** Conversation with Don Cacho as a pure state machine: say something, offer choices, return effects for the 3D side to act out. */
import { makeSpec, type CutKind, type CutSpec } from '../shared/cuts';
import { datoOf, type Dato } from './dato';
import { showOf } from '../gameplay/tables';
import { NAMES } from '../gameplay/dialogue/types';
import { Rng } from '../shared/rng';
import { Basket } from './basket';
import { GESTURES, GOSSIP, SAY, TABLE_GOSSIP, type Tag } from './lines';
import { calculate, company, makeList, missing, usualOrder, type CalcIn, type Usual, type Wish } from './list';
import { canTrim, CUTS, cutOrder, isOld, makePrices, makeStock, trimFat, type Offer, type Prices, type Thick } from './stock';
import { fem } from './words';
import { kilos, NO_MEMORY, pesos, type GoodId, type Purchase, type ShopMemory } from './types';

export interface Said { who: string; text: string; }
export interface Choice { id: string; label: string; note?: string; }
export type Effect =
  | { t: 'cortar'; offers: Offer[] }                 // Cacho cuts these at the block or the saw, then weighs them
  | { t: 'recortar'; offers: Offer[] }               // trims the fat of what is on the scale
  | { t: 'mostrar'; offer: Offer }                   // takes a piece out of the counter and puts it on the scale
  | { t: 'embolsar'; offers: Offer[]; goods: GoodId[] }
  | { t: 'devolver'; offers: Offer[] }               // back to the tray (or off the block)
  | { t: 'cerrar' };


/** A different answer each Sunday, in order, for the things you will ask every time. */
const turn = (l: readonly string[], visit: number): string => l[visit % l.length]!;

export class ShopCore {
  readonly prices: Prices; readonly stock: Offer[]; readonly basket: Basket; readonly list: Wish[]; readonly guests: CalcIn;
  readonly said = new Set<string>(); readonly log: Said[] = [];
  private r: Rng; private nextId: number; private gossip: number[]; private gesture = 0;
  /** What is on the scale waiting for a yes or a no. */
  pending: Offer[] = []; node: 'cerrado' | 'regateo' | 'raiz' | 'corte' | 'kilos' | 'grosor' | 'unidades' | 'pieza' | 'recomienda' | 'fiado' | 'salida' = 'cerrado';
  private kind: CutKind = 'tira'; private kg = 1; private shown = new Set<number>(); fiadoAsked = false; warned = false; done = false;
  readonly fiadoLimit: number; readonly usualKg: number;

  readonly dato: Dato | null; private chats = 0; private haggled = false; private rude = false;
  constructor(readonly seed: number, readonly mem: ShopMemory = NO_MEMORY, budget = 95000, guests = 8, private table?: string) {
    this.dato = datoOf(table);
    this.r = new Rng(seed * 101 + 3); this.prices = makePrices(seed); this.stock = makeStock(seed); this.nextId = this.stock.length + 1;
    this.basket = new Basket(Math.max(0, Math.round(budget - mem.debt)), this.prices); this.list = makeList(seed, 3, table ? showOf(table).cast.map((c) => NAMES[c]) : undefined); this.guests = company(guests);
    // one fixed order, each Sunday further along it, so the queue has news on the third visit too; the table's own gossip first
    const order = GOSSIP.map((_, i) => i), o = new Rng(77); for (let i = order.length - 1; i > 0; i--) { const j = o.int(i + 1); [order[i], order[j]] = [order[j]!, order[i]!]; }
    const at = (mem.visits * 3) % order.length; this.gossip = [...order.slice(at), ...order.slice(0, at)].reverse();
    const own = table ? TABLE_GOSSIP[table] : undefined; if (own) this.gossip.push(-1); this.own = own ?? null; void this.r;
    // somebody who already owes gets nothing; otherwise most Sundays he gives in, never by much
    this.fiadoLimit = mem.debt > 0 || new Rng(seed * 17 + 11).next() < 0.3 ? 0 : 8000 + 2000 * new Rng(seed * 19 + 2).int(5);
    this.usualKg = calculate(this.guests, 0).kg;
  }
  /** Never the same line twice in a visit; when a subject runs dry he makes a gesture instead. */
  line(tag: Tag, fill: Record<string, string> = {}): Said {
    const left = SAY[tag].filter((t) => !this.said.has(t)); let text: string;
    if (left.length) { const raw = this.r.pick(left); this.said.add(raw); text = raw.replace(/\{(\w+)\}/g, (_, k: string) => fill[k] ?? ''); } else text = GESTURES[this.gesture++ % GESTURES.length]!;
    return this.push({ who: 'Don Cacho', text });
  }
  has(tag: Tag): boolean { return SAY[tag].some((t) => !this.said.has(t)); }
  private push(s: Said): Said { this.log.push(s); return s; }

  greet(): Said[] {
    const m = this.mem, out: Said[] = [this.line(m.visits ? 'saludo_vuelta' : 'saludo')];
    if (m.debt > 0) out.push(this.line('deuda', { plata: pesos(m.debt) })); else if (m.forgot.length) out.push(this.line('olvido_previo', { cosa: m.forgot[0] === 'fuego' ? 'leña' : m.forgot[0]! })); else if (m.last.length) out.push(this.line('recuerdo', { corte: CUTS[m.last[0]!].one }));
    if (this.dato) out.push(this.push({ who: 'Don Cacho', text: this.dato.say }));
    if (m.visits && (m.fame ?? 0) >= 45) out.push(this.line('fama_alta')); else if (m.visits > 1 && m.fame !== undefined && m.fame < 10) out.push(this.line('fama_baja'));
    return out;
  }
  private own: readonly [string, string, string] | null = null;
  nextGossip(): Said[] { const i = this.gossip.pop(); if (i === undefined) return [this.line('espera')]; const [who, a, b] = i < 0 ? this.own! : GOSSIP[i]!; return [this.push({ who, text: a }), this.push({ who: 'Don Cacho', text: b })]; }

  /* ---------------------------------------------------------------- panel */
  open(): Said { this.node = this.pending.length ? 'pieza' : 'raiz'; return this.line('charla'); }
  close(): Effect[] { const p = this.pending; this.pending = []; this.node = 'cerrado'; return p.length ? [{ t: 'devolver', offers: p }, { t: 'cerrar' }] : [{ t: 'cerrar' }]; }
  choices(): Choice[] {
    const b = this.basket, C = (id: string, label: string, note?: string): Choice => ({ id, label, note });
    switch (this.node) {
      case 'raiz': return [
        C('corte', 'Quiero que me cortes algo', 'Por kilo y a tu gusto'), C('siempre', 'Dame lo de siempre', 'Carne, fuego, sal y pan en un minuto'), C('recomienda', '¿Qué me recomendás?'),
        C('cuenta', '¿Cuánto llevo para todos?'), ...(this.dato ? [C('dato', '¿Algún dato para el domingo?')] : []), ...(this.haggled ? [] : [C('precio', '¿Me hacés precio?', 'Según cómo se lo pidas')]), ...(this.fiadoAsked ? [] : [C('fiado', '¿Me fiás?')]), C('chisme', '¿Qué se cuenta en el barrio?'), C('cerrar', 'Sigo mirando')];
      case 'corte': return [...(['tira', 'vacio', 'bife', 'matambre', 'chorizo', 'morcilla', 'molleja'] as CutKind[]).map((k) => C('k:' + k, CUTS[k].name, `${pesos(this.prices.cut[k])} el kilo`)), C('volver', 'Mejor no')];
      case 'kilos': { const o = this.kind === 'vacio' ? [1, 1.5, 2, 2.5] : [0.75, 1, 1.5, 2]; return [...o.map((x) => C('kg:' + x, x === 0.75 ? 'Tres cuartos' : x === 1 ? 'Un kilo' : x === 1.5 ? 'Kilo y medio' : x === 2 ? 'Dos kilos' : 'Dos kilos y medio', 'unos ' + pesos(this.prices.cut[this.kind] * x))), C('volver', 'Otro corte')]; }
      case 'grosor': return [C('g:fino', this.kind === 'tira' ? 'Finita, banderita' : 'Más bien finito', 'Se hace volando'), C('g:medio', 'Dos dedos', 'Lo clásico'), C('g:grueso', 'Tres dedos', 'Lento y jugoso')];
      case 'unidades': { const free = this.free(this.kind).length; return [...[1, 2, 4, 6, 8].filter((n) => n <= free).map((n) => C('n:' + n, n === 1 ? (fem({ kind: this.kind }) ? 'Una' : 'Uno') : ['Dos', 'Cuatro', 'Seis', 'Ocho'][n / 2 - 1]!)), C('volver', 'Otro corte')]; }
      case 'pieza': { const t = this.pending.reduce((s, o) => s + b.priceOf(o.spec), 0), big = !CUTS[this.pending[0]!.spec.kind].unit, f = fem(this.pending[0]!.spec); return [C('si', (f ? 'La' : 'Lo') + (this.pending.length > 1 ? 's' : '') + ' llevo', pesos(t)), ...(big && this.pending.some((o) => canTrim(o.spec)) ? [C('grasa', 'Sacale un poco de grasa')] : []), ...(big ? [C('otro', f ? 'Mostrame otra' : 'Mostrame otro')] : []), C('no', 'No, dejá')]; }
      case 'recomienda': return [C('ese', this.pending[0] && fem(this.pending[0].spec) ? 'Dale, esa' : 'Dale, ese'), C('ayer', '¿No será de ayer?'), C('volver', 'Dejá, veo yo')];
      case 'salida': return [C('irse', 'Me voy igual'), C('quedarse', 'Uy, cierto. Me quedo')];
      case 'regateo': return [C('r:cliente', 'Soy cliente de toda la vida'), C('r:familia', 'El domingo que viene te traigo a la familia'), C('r:caro', 'Está todo carísimo, Cacho')];
      default: return [];
    }
  }
  private free(k: CutKind): Offer[] { return this.stock.filter((o) => o.spec.kind === k && !this.basket.pieces.includes(o) && !this.pending.includes(o)); }
  private offer(spec: CutSpec): Offer { return { id: this.nextId++, spec, origin: 'pedido' }; }

  choose(id: string): { said: Said[]; fx: Effect[] } {
    const said: Said[] = [], fx: Effect[] = [], b = this.basket, S = (t: Tag, f?: Record<string, string>) => said.push(this.line(t, f)), [op, arg = ''] = id.split(':');
    const show = (list: Offer[]): void => { this.pending = list; this.node = 'pieza'; };
    const cut = (th: Thick): void => { const l = cutOrder(this.kind, this.kg, th, this.r).map((s) => this.offer(s)); show(l); S(this.kind === 'tira' || this.kind === 'bife' ? 'sierra' : 'corta'); fx.push({ t: 'cortar', offers: l }); };
    switch (op) {
      case 'corte': this.node = 'corte'; S('corte'); break;
      case 'volver': this.node = this.node === 'kilos' || this.node === 'unidades' ? 'corte' : 'raiz'; break;
      case 'cerrar': fx.push(...this.close()); break;
      case 'k': this.kind = arg as CutKind; if (CUTS[this.kind].unit) { if (this.free(this.kind).length < 1) S('no_hay_otro'); else { this.node = 'unidades'; S('unidades'); } } else { this.node = 'kilos'; S('kilos'); } break;
      case 'kg': this.kg = Number(arg); if (this.kind === 'matambre') cut('medio'); else { this.node = 'grosor'; S('grosor'); } break;
      case 'g': cut(arg as Thick); break;
      case 'n': { const l = this.free(this.kind).slice(0, Number(arg)); show(l); S('pesa'); for (const o of l) fx.push({ t: 'mostrar', offer: o }); break; }
      case 'si': { const l = this.pending, r = b.addAll(l); if (r !== 'ok') { S('sin_plata', { plata: pesos(b.spent + l.reduce((t, o) => t + b.priceOf(o.spec), 0) - b.budget - b.credit) }); break; } this.pending = []; this.node = 'raiz'; this.praise(l[0]!, said); fx.push({ t: 'embolsar', offers: l, goods: [] }); break; }
      case 'grasa': { const l = this.pending.map((o) => (canTrim(o.spec) ? this.replace(o, trimFat(o.spec)) : o)); this.pending = l; S('grasa'); fx.push({ t: 'recortar', offers: l }); break; }
      case 'otro': { const k = this.pending[0]!.spec.kind, old = this.pending; if (old[0]!.origin === 'pedido') { this.pending = []; S('otro'); const kg = old.reduce((s, o) => s + o.spec.massKg, 0), th = old[0]!.spec.thickness; const g: Thick = k === 'tira' ? (th < 0.026 ? 'fino' : th < 0.042 ? 'medio' : 'grueso') : k === 'bife' ? (th < 0.030 ? 'fino' : th < 0.041 ? 'medio' : 'grueso') : th < 0.038 ? 'fino' : th < 0.049 ? 'medio' : 'grueso'; const l = cutOrder(k, this.kg || kg, g, this.r).map((s) => this.offer(s)); show(l); fx.push({ t: 'devolver', offers: old }, { t: 'cortar', offers: l }); break; }
        for (const o of old) this.shown.add(o.id); const n = this.free(k).find((o) => !this.shown.has(o.id)); if (!n) { S('no_hay_otro'); break; } S('otro'); fx.push({ t: 'devolver', offers: old }, { t: 'mostrar', offer: n }); show([n]); break; }
      case 'no': { const l = this.pending; this.pending = []; this.node = 'raiz'; S('devuelve'); fx.push({ t: 'devolver', offers: l }); break; }
      case 'recomienda': { const all = this.stock.filter((o) => !CUTS[o.spec.kind].unit && !b.pieces.includes(o) && !this.shown.has(o.id)), old = all.filter((o) => isOld(o.spec)), pool = old.length && this.r.next() < 0.6 ? old : all.filter((o) => !isOld(o.spec)).sort((x, y) => y.spec.freshness + y.spec.marbling - x.spec.freshness - x.spec.marbling), o = pool[0] ?? all[0]; if (!o) { S('no_hay_otro'); break; }
        this.pending = [o]; this.node = 'recomienda'; S(isOld(o.spec) ? 'recomienda_vieja' : 'recomienda', { corte: CUTS[o.spec.kind].one }); fx.push({ t: 'mostrar', offer: o }); break; }
      case 'ese': this.node = 'pieza'; S('pesa'); break;
      case 'ayer': { const o = this.pending[0]!; this.shown.add(o.id); if (!isOld(o.spec)) { S('honesto'); this.node = 'pieza'; break; } S('pescado'); const n = this.stock.filter((q) => q.spec.kind === o.spec.kind && !isOld(q.spec) && !b.pieces.includes(q)).sort((x, y) => y.spec.freshness - x.spec.freshness)[0]; fx.push({ t: 'devolver', offers: [o] }); if (n) { show([n]); fx.push({ t: 'mostrar', offer: n }); } else { this.pending = []; this.node = 'raiz'; } break; }
      case 'cuenta': { const c = calculate(this.guests, b.meatKg), n = this.guests.grandes + this.guests.chicos; if (b.meatKg > c.kg * 1.4 && this.has('mucho')) S('mucho', { kg: kilos(b.meatKg) }); else if (b.meatKg > 0 && b.meatKg < c.kg * 0.6 && this.has('poco')) S('poco', { kg: kilos(b.meatKg), n: String(n) }); else S('cuenta', { n: String(n), kg: `${c.kg.toFixed(1).replace('.', ',')} kilos` }); break; }
      case 'fiado': this.fiadoAsked = true; if (this.fiadoLimit > 0) { b.credit = this.fiadoLimit; S('fiado_si', { plata: pesos(this.fiadoLimit) }); } else S('fiado_no'); break;
      case 'chisme': this.chats++; said.push(...this.nextGossip()); break;
      case 'dato': said.push(this.push({ who: 'Don Cacho', text: this.dato?.again ?? 'Dato no tengo. Tengo carne.' })); break;
      case 'precio': this.haggled = true; this.node = 'regateo'; said.push(this.push({ who: 'Don Cacho', text: turn(['¿Precio? A ver, convenceme. Tenés una sola bala.', '¿Otra vez con el precio? Dale. Una bala, como siempre.', 'Ya sabía que me ibas a pedir precio. Te leo la cara. Disparale.'], this.mem.visits) })); break;
      case 'r': { this.node = 'raiz'; const P = (t: string) => said.push(this.push({ who: 'Don Cacho', text: t }));
        if (arg === 'cliente') { if (this.mem.visits >= 2) { b.discount = 0.92; P('Eso es verdad. Para vos, ocho por ciento menos en la carne. No le digas a nadie.'); } else P('¿Toda la vida? Viniste una vez y preguntaste dónde estaba la sal. No, querido.'); }
        else if (arg === 'familia') { b.discount = 0.95; P(this.table === 'suegro' ? 'Si me traés a Don Héctor, diez. Ah, que hoy viene a tu casa. Bueno, cinco, y que no se entere que regateaste.' : turn(['Si me traés a tu viejo, cinco por ciento. Si traés a tu suegro, diez. Pero no lo vas a traer. Cinco.', 'La familia, la familia. La otra vez dijiste lo mismo y vino tu primo solo, a pedir hielo. Cinco, igual.', 'Ya me lo prometiste dos veces. Te creo por cariño, no por lógica. Cinco.'], this.mem.visits)); }
        else { this.rude = true; P('¿Carísimo? Andá al súper, a ver qué te dan. (Te mira feo. Anota algo en el cuaderno.)'); } break; }
      case 'siempre': { const u: Usual = usualOrder(b, this.stock, this.usualKg); if (!u.offers.length && !u.goods.length) { S('siempre_nada'); break; } S('siempre'); if (b.addAll(u.offers) === 'ok') for (const g of u.goods) b.addGood(g); fx.push({ t: 'embolsar', offers: u.offers, goods: u.goods }); S('siempre_listo'); break; }
      case 'irse': this.done = true; said.push(...this.giveYapa(), this.goodbye()); fx.push({ t: 'cerrar' }); break;
      case 'quedarse': this.node = 'cerrado'; fx.push({ t: 'cerrar' }); break;
    }
    return { said, fx };
  }
  private replace(o: Offer, spec: CutSpec): Offer { const i = this.stock.indexOf(o); if (i >= 0) this.stock.splice(i, 1); return this.offer(spec); }
  private praise(o: Offer, said: Said[]): void { const t = ('lleva_' + o.spec.kind) as Tag; said.push(this.line(isOld(o.spec) && this.has('lleva_vieja') ? 'lleva_vieja' : this.has(t) && this.r.next() < 0.6 ? t : 'lleva')); }

  /* ---------------------------------------------------------------- self service */
  /** The player takes a piece straight from the tray. */
  takePiece(o: Offer): { ok: boolean; said: Said[] } {
    const said: Said[] = [], r = this.basket.addPiece(o); if (r === 'sin_plata') { said.push(this.line('sin_plata', { plata: pesos(this.short(this.basket.priceOf(o.spec))) })); return { ok: false, said }; }
    if (r === 'ok' && (!CUTS[o.spec.kind].unit || this.basket.pieces.filter((q) => q.spec.kind === o.spec.kind).length === 1)) this.praise(o, said); return { ok: r === 'ok', said };
  }
  short(price: number): number { return Math.max(0, this.basket.spent + price - this.basket.budget - this.basket.credit); }
  takeGood(id: GoodId): { ok: boolean; why: 'ok' | 'sin_plata' | 'sin_stock'; said: Said[] } {
    const said: Said[] = [], b = this.basket, r = b.addGood(id); if (r === 'sin_plata') said.push(this.line('sin_plata', { plata: pesos(this.short(this.prices.good[id])) }));
    if (r === 'ok' && b.count(id) === 1) { const T: Partial<Record<GoodId, Tag>> = { quebracho: 'lenia_buena', comun: 'lenia_comun', humeda: 'lenia_mala', carbon: 'carbon', sal: 'sal', pan: 'pan', lechuga: 'verdura', tomate: 'verdura', fernet: 'fernet', hielo: 'hielo', chimichurri: 'chimi', vino: 'bebida', cola: 'bebida' }, t = T[id]; if (t && this.has(t)) said.push(this.line(t)); }
    return { ok: r === 'ok', why: r, said };
  }
  putBack(id: number): { offer: Offer | null; said: Said[] } { const offer = this.basket.removePiece(id); return { offer, said: offer && this.has('devuelve') ? [this.line('devuelve')] : [] }; }
  look(o: Offer): Said | null { const t: Tag = isOld(o.spec) ? 'mira_vieja' : 'mira'; return this.has(t) ? this.line(t) : null; }

  /* ---------------------------------------------------------------- leaving */
  /** First try at the door: if something basic is missing Cacho shouts it once. True = you may go. */
  tryLeave(): { ok: boolean; said: Said[] } {
    const m = missing(this.basket); if (m.length && !this.warned) { this.warned = true; this.node = 'salida'; return { ok: false, said: [this.line(m[0] === 'carne' ? 'falta_carne' : m[0] === 'fuego' ? 'falta_fuego' : m[0] === 'sal' ? 'falta_sal' : 'falta_pan')] }; }
    if (m.length) { this.node = 'salida'; return { ok: false, said: [] }; } this.done = true; return { ok: true, said: [...this.giveYapa(), this.goodbye()] };
  }
  /** If you stopped to chat with him (gossip or a fair bit of haggling) and did not call him a thief: one chorizo for the cook. */
  private giveYapa(): Said[] {
    const b = this.basket; if (this.rude || b.yapa || b.empty || !(this.chats > 0 || this.haggled)) return [];
    b.yapa = { id: this.nextId++, spec: makeSpec('chorizo', new Rng(this.seed * 7 + 5)) }; return [this.push({ who: 'Don Cacho', text: turn(['Tomá, la yapa: un chorizo para el que cocina. Ese no lo convidás.', 'Y esto va de yapa: un chorizo para vos. Comelo parado al lado del fuego, como corresponde.', 'La yapa, como siempre: un chorizo. Si te lo pide el Tincho, decile que es medicinal.'], this.mem.visits) })];
  }
  goodbye(): Said { const b = this.basket; return b.empty ? this.line('chau_nada') : b.fiado > 0 ? this.line('chau_fiado', { plata: pesos(b.fiado) }) : b.left > 0 && b.left < 2500 ? this.line('chau_justo', { plata: pesos(b.left) }) : this.line('chau'); }
  purchase(): Purchase { return this.basket.purchase(); }
  memory(): ShopMemory { const b = this.basket; return { visits: this.mem.visits + 1, last: [...new Set(b.pieces.map((o) => o.spec.kind))], forgot: missing(b).filter((k): k is 'sal' | 'pan' | 'fuego' => k !== 'carne'), debt: b.fiado }; }
}
