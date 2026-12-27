/** The shop's screen: list, price labels, scale ticket, talk, bag and the bill. Shows what the flow says, decides nothing. NOT YET SEEN RENDERED. */
import '../ui/hud.css';
import './ui.css';
import { lettering } from '../ui/brush';
import { keyOf } from '../ui/teclas';
import type { BagRow, Hit, LabelInfo, ListRow, Panel, PanelState, Station, Summary, Ticket } from './flow';
import type { Choice, Said } from './talk';
export interface UiCalls { usual(): void; pay(): void; talk(): void; endTalk(): void; choose(id: string): void; station(s: Station): void; takeOut(key: string): void; leave(): void; }
type Kid = Node | string;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: Kid[]): HTMLElementTagNameMap[K] { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; }
const btn = (cls: string, f: () => void, ...kids: Kid[]): HTMLButtonElement => { const b = el('button', 'eh-btn ' + cls, ...kids); b.type = 'button'; b.addEventListener('click', () => { b.blur(); f(); }); return b; };
const span = (cls: string, t = ''): HTMLSpanElement => el('span', cls, t);
const move = (e: HTMLElement, x: number, y: number, ok: boolean): void => { e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; e.style.visibility = ok ? 'visible' : 'hidden'; };

export class ShopUi implements Panel {
  readonly root = el('div', 'eh'); target: Hit | null = null; ticketOn = false;
  private box = el('div', 'ti'); private hint = el('div', 'ti-hint'); private list = el('div', 'ti-list'); private ul = el('ul'); private lab = el('div', 'ti-label'); private tick = el('div', 'ti-ticket'); private sayB = el('div', 'ti-say'); private who = span('who'); private line = el('p'); private talkB = el('div', 'ti-talk');
  private big = span('big'); private left = span('sm'); private pay: HTMLButtonElement; private usual: HTMLButtonElement; private st: Record<Station, HTMLButtonElement>; private bag: HTMLElement | null = null; private end: HTMLElement | null = null; private last: PanelState | null = null; private choices: Choice[] = []; private size: [number, number] = [0, 0];
  constructor(host: HTMLElement, private calls: UiCalls) {
    this.root.lang = 'es-AR'; this.list.append(el('h2', '', lettering('La lista', 14, 5), el('kbd', '', 'L')), this.ul); this.list.addEventListener('click', () => this.toggleList()); this.hint.setAttribute('role', 'status'); this.sayB.setAttribute('aria-live', 'polite'); this.sayB.append(this.who, this.line); this.talkB.hidden = true;
    this.pay = btn('ti-big', () => calls.pay(), span('', 'Listo, cobrame'), el('kbd', '', 'Enter')); this.usual = btn('ti-big quiet', () => calls.usual(), span('', 'Dame lo de siempre'), el('kbd', '', 'F'));
    const nav = (s: Station, k: string, t: string) => btn('ti-st', () => calls.station(s), el('kbd', '', k), span('', t)); this.st = { mostrador: nav('mostrador', 'Q', 'Mostrador'), almacen: nav('almacen', 'E', 'Leña y almacén') };
    this.box.append(this.hint, this.list, this.lab, this.tick, this.sayB, this.talkB, el('div', 'ti-money', btn('ti-total', () => this.toggleBag(), span('sm', 'Llevás'), this.big, this.left), this.usual, this.pay), el('div', 'ti-nav', this.st.mostrador, this.st.almacen, btn('ti-st', () => calls.talk(), el('kbd', '', 'T'), span('', 'Hablar con Cacho')), btn('ti-st', () => this.toggleBag(), el('kbd', '', 'B'), span('', 'Ver la bolsa')), el('div', 'ti-tip', el('kbd', '', 'Clic derecho'), span('', 'mantenelo y mirás de cerca')))); this.root.append(this.box); host.append(this.root);
  }
  state(s: PanelState): void {
    this.last = s; this.hint.textContent = s.hint; this.big.textContent = s.spent; this.left.textContent = s.fiado ? `Le debés ${s.fiado} a Cacho` : `Te quedan ${s.left}`; this.left.classList.toggle('low', s.low);
    this.pay.classList.toggle('go', s.ready); this.pay.classList.toggle('quiet', s.items === 0); this.usual.classList.toggle('quiet', s.items > 0); this.pay.classList.toggle('urge', s.urge === 'cobrar'); this.usual.classList.toggle('urge', s.urge === 'siempre');
    for (const k of ['mostrador', 'almacen'] as const) { this.st[k].setAttribute('aria-pressed', String(s.station === k)); this.st[k].classList.toggle('urge', s.urge === k); }
    this.ul.replaceChildren(...s.list.map((r, i) => { const li = el('li', (r.ok ? 'ok' : '') + (i > 0 && s.list[i - 1]!.basic && !r.basic ? ' w1' : ''), el('i'), el('b', '', r.text)); if (r.quote) li.append(el('em', '', `${r.who}: «${r.quote}»`)); return li; })); if (this.bag) this.paintBag(s.bag);
  }
  say(s: Said | null): void { this.sayB.classList.toggle('on', !!s); if (s) { this.who.textContent = s.who; this.line.textContent = s.text; } }
  label(l: LabelInfo | null, h: Hit | null): void {
    this.target = l ? h : null; this.lab.classList.toggle('on', !!l); if (!l) return; this.lab.classList.toggle('no', l.tone === 'no'); this.lab.classList.toggle('ya', l.tone === 'ya'); const nm = span('nm'); nm.append(lettering(l.title, 15, l.title.length));
    this.lab.replaceChildren(el('div', 'top', nm, span('pr', l.price)), el('p', 'sb', l.sub), el('p', 'us', l.use), ...l.more.map((m) => el('p', 'mo', m)), el('p', 'ac', l.action)); this.size = [this.lab.offsetWidth, this.lab.offsetHeight];
  }
  /** x, y in 0..1 of the screen: above the thing, or below when there is no room. */
  placeLabel(x: number, y: number, ok: boolean): void { const W = this.root.clientWidth, H = this.root.clientHeight, [w, h] = this.size; let Y = y * H - h - 18; if (Y < 64) Y = Math.min(H - h - 8, y * H + 46); move(this.lab, Math.max(8, Math.min(W - w - 8, x * W - w / 2)), Y, ok); }
  ticket(t: Ticket | null): void { this.ticketOn = !!t; this.tick.classList.toggle('on', !!t); if (t) this.tick.replaceChildren(span('', t.name), span('', t.kg), span('p', t.price)); }
  placeTicket(x: number, y: number, ok: boolean): void { const W = this.root.clientWidth, H = this.root.clientHeight, w = this.tick.offsetWidth; move(this.tick, Math.max(8, Math.min(W - w - 8, x * W - w - 70)), Math.max(8, Math.min(H * 0.6, y * H - 90)), ok); }
  talk(c: Choice[] | null): void { this.choices = c ?? []; this.talkB.hidden = !c; if (c) this.closeBag(); this.talkB.replaceChildren(...this.choices.map((q, i) => { const b = btn('ti-ch', () => this.calls.choose(q.id), el('kbd', '', String(i + 1)), span('', q.label)); if (q.note) b.append(el('small', '', q.note)); return b; })); }
  nope(): void { this.lab.classList.remove('nope'); void this.lab.offsetWidth; this.lab.classList.add('nope'); }
  summary(s: Summary | null): void {
    this.end?.remove(); this.end = null; this.closeBag(); this.box.toggleAttribute('data-end', !!s); if (!s) return; const ok = s.wishes.filter((w) => w.ok), no = s.wishes.filter((w) => !w.ok), names = (l: ListRow[]) => l.map((w) => w.who).join(', '), rows = el('div', 'rows', ...s.rows.map((r) => el('div', 'row', span('', r.text), span('', r.price))));
    const p = el('div', 'ti-paper ti-sum', el('h2', '', lettering('Te llevás', 15, 8)), rows, el('div', 'tot', span('', 'Total'), span('', s.total)), el('p', '', s.fiado ? `Le debés ${s.fiado} a Cacho. Lo anotó.` : `Te sobran ${s.left}. Carne: ${s.meat}.`));
    if (s.miss.length) p.append(el('p', 'bad', `Te faltó: ${s.miss.join(', ')}.`)); if (ok.length) p.append(el('p', '', `Contentos: ${names(ok)}.`)); if (no.length) p.append(el('p', '', `Van a protestar: ${names(no)}.`)); p.append(btn('ti-big go', () => this.calls.leave(), span('', 'A prender el fuego'), el('kbd', '', 'Enter'))); this.end = p; this.box.append(p);
  }
  toggleList(): void { this.list.classList.toggle('open'); }
  toggleBag(): void { if (this.bag) this.closeBag(); else if (this.last && !this.end) { this.bag = el('div', 'ti-paper ti-bag'); this.box.append(this.bag); this.paintBag(this.last.bag); } }
  private closeBag(): void { this.bag?.remove(); this.bag = null; }
  private paintBag(r: BagRow[]): void { this.bag!.replaceChildren(el('h2', '', lettering('En la bolsa', 14, 6)), r.length ? el('div', 'rows', ...r.map((q) => el('div', 'row', span('', q.text), span('', q.price), btn('x', () => this.calls.takeOut(q.key), 'Sacar')))) : el('p', '', 'Nada todavía. Ni un chorizo.')); }
  key(e: KeyboardEvent): boolean {
    const k = keyOf(e), c = this.calls; if (this.end) { if (k === 'enter') { c.leave(); return true; } return false; }
    if (!this.talkB.hidden) { const n = Number(k); if (n >= 1 && n <= this.choices.length) { c.choose(this.choices[n - 1]!.id); return true; } if (k === 'escape') { c.endTalk(); return true; } }
    const act: Record<string, () => void> = { q: () => c.station('mostrador'), e: () => c.station('almacen'), t: () => c.talk(), l: () => this.toggleList(), b: () => this.toggleBag(), f: () => c.usual(), enter: () => c.pay(), escape: () => this.closeBag() }; if (!act[k]) return false; act[k]!(); return true;
  }
  dispose(): void { this.root.remove(); }
}
