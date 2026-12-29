import './express.css';
import { lettering } from './brush';
import { icon } from './icons';

/** What the express run shows over the picture: the order of the moment, its clock, the points, a ring over each piece and the tally. Built from plain DOM, sized from the HUD's font. */
export type Tone = 'top' | 'ok' | 'meh' | 'bad';
export interface Ring { id: number; x: number; y: number; fill: number; state: 'cook' | 'ya' | 'listo' | 'quema' | 'idle'; label?: string }
export interface Tally { rows: [string, number][]; total: number; stars: number; title: string; line: string; /** The record and what next Sunday brings. */ note?: string[]; record?: boolean }
const el = (tag: string, cls: string, ...kids: (Node | string)[]): HTMLElement => { const e = document.createElement(tag); e.className = cls; e.append(...kids); return e; };

export class ExpressHud {
  readonly root: HTMLElement; private banner: HTMLElement; private clock: HTMLElement; private score: HTMLElement; private rings = new Map<number, HTMLElement>(); private ringLayer: HTMLElement; private pops: HTMLElement; private alert: HTMLElement; private meter: HTMLElement; private end: HTMLElement | null = null; private taps: HTMLElement;
  private phone: boolean; private sub: HTMLElement; private shown = 0; private target = 0; private bannerKey = '';
  constructor(parent: HTMLElement, private onAgain: () => void, private onMenu: () => void, /** Given on a phone: finger-sized controls and a pause button. */ onPause: (() => void) | null = null) {
    this.phone = !!onPause; this.root = el('div', onPause ? 'xp xp-celu' : 'xp');
    this.ringLayer = el('div', 'xp-rings'); this.pops = el('div', 'xp-pops'); this.taps = el('div', 'xp-taps');
    this.banner = el('div', 'xp-banner'); this.clock = el('div', 'xp-clock', el('i', '')); this.score = el('div', 'xp-score', '0');
    this.alert = el('div', 'xp-alert'); this.meter = el('div', 'xp-meter', el('i', 'xp-zone'), el('b', 'xp-needle'));
    this.alert.hidden = true; this.meter.hidden = true; this.sub = el('div', 'xp-line2'); this.sub.hidden = true;
    this.root.append(this.ringLayer, this.taps, this.pops, this.banner, this.clock, this.score, this.alert, this.meter, this.sub);
    if (onPause) { const b = el('button', 'xp-pause', icon('pausa')) as HTMLButtonElement; b.type = 'button'; b.setAttribute('aria-label', 'Pausa'); b.addEventListener('click', () => { if (!this.end) onPause(); }); this.root.append(b); }
    parent.append(this.root);
  }
  dispose(): void { this.root.remove(); }
  /** The order of the moment in big painted letters; `sub` a few plain words under it. Empty hides it. */
  say(big: string, sub = ''): void {
    const k = big + '|' + sub; if (k === this.bannerKey) return; this.bannerKey = k; this.banner.replaceChildren();
    if (!big) { this.banner.classList.remove('xp-in'); return; }
    this.banner.append(el('div', 'xp-big', lettering(big, 17, big.length % 7 + 2)), ...(sub ? [el('div', 'xp-sub', sub)] : []));
    this.banner.classList.remove('xp-in'); void this.banner.offsetWidth; this.banner.classList.add('xp-in');
  }
  /** 0..1 of the step's time left; null hides the bar. */
  time(k: number | null): void { this.clock.hidden = k === null; if (k !== null) (this.clock.firstChild as HTMLElement).style.width = `${Math.max(0, Math.min(1, k)) * 100}%`; }
  points(n: number): void { this.target = n; }
  /** A mark that rises from where it was earned. x,y: 0..1 of the screen. */
  pop(text: string, pts: number, tone: Tone, x = 0.5, y = 0.42): void {
    const p = el('div', `xp-pop xp-${tone}`, el('b', '', text), ...(pts ? [el('span', '', `+${pts}`)] : []));
    this.pops.append(p); const m = Math.min(0.5, (p.offsetWidth * 0.58 + 5) / innerWidth); /* it swells to 1.15 */ x = Math.max(m, Math.min(1 - m, x)); p.style.left = `${x * 100}%`; const W = p.offsetWidth, H = p.offsetHeight; let top = Math.max(y * innerHeight, H * 1.65);
    if (this.phone) {   // narrow screen: one word a piece, just over it; a newer word takes the place of any it would overlap, so two never sit on each other
      const over = y !== 0.42, ring = 1.75 * parseFloat(getComputedStyle(this.ringLayer).fontSize || '16'); if (over) top = Math.max(H * 1.65, y * innerHeight - ring - H * 0.5 - 4);   // never so high that its rise at the end leaves the screen
      if (!over && this.banner.classList.contains('xp-in')) { const b = this.banner.getBoundingClientRect(); if (b.width && Math.abs(x * innerWidth - (b.left + b.width / 2)) < W / 2 + 90) top = Math.max(top, b.bottom + H * 0.6); }
      for (const q of [...this.live]) if (Math.abs(q.x - x * innerWidth) < (q.w + W) / 2 + 4 && Math.abs(q.y - top) < (q.h + H) / 2 + 4) { q.el.remove(); this.live.delete(q); }
      top = Math.min(top, innerHeight - H); const m = { x: x * innerWidth, y: top, w: W, h: H, el: p }; this.live.add(m); setTimeout(() => this.live.delete(m), 1350);
    }
    p.style.top = `${(top / innerHeight) * 100}%`; setTimeout(() => p.remove(), 1500);
  }
  private live = new Set<{ x: number; y: number; w: number; h: number; el: HTMLElement }>();
  /** A finger that taps where the player should tap; it fades by itself. */
  hint(x: number, y: number): void { const t = el('div', 'xp-tap'); t.style.left = `${x * 100}%`; t.style.top = `${y * 100}%`; this.taps.replaceChildren(t); }
  noHint(): void { this.taps.replaceChildren(); }
  /** Rings over pieces. Pieces not listed lose their ring. */
  setRings(list: Ring[]): void {
    const seen = new Set<number>();
    for (const r of list) {
      seen.add(r.id); let e = this.rings.get(r.id); if (!e) { e = el('div', 'xp-ring', el('i', ''), el('b', '')); this.ringLayer.append(e); this.rings.set(r.id, e); }
      e.style.left = `${r.x * 100}%`; e.style.top = `${r.y * 100}%`; e.style.setProperty('--f', `${Math.max(0, Math.min(1, r.fill)) * 360}deg`); e.dataset.s = r.state; const b = e.lastChild as HTMLElement, l = r.label ?? '';
      if (b.textContent !== l) { b.textContent = l; e.dataset.w = l ? String(b.offsetWidth * 0.6 + 6) : '0'; }
      // a label at the edge of a narrow screen slides in; its ring stays on the meat
      const want = b.offsetWidth * 0.6 + 6; if (l && b.offsetWidth && e.dataset.w !== String(want)) e.dataset.w = String(want);   /* 0.6, not 0.5: a burning ring beats up to 1.15 its size */   // measured again once it shows: set while hidden it measured nothing, and the word got cut at the edge
      const w = +(e.dataset.w ?? 0), px = r.x * innerWidth, half = e.offsetWidth / 2; e.style.visibility = px < half || px > innerWidth - half ? 'hidden' : '';   /* a piece out at the edge of the view loses its ring instead of showing half of one */ b.style.marginLeft = w ? `${Math.round(Math.max(w - px, Math.min(innerWidth - w - px, 0)))}px` : '0';
    }
    for (const [id, e] of this.rings) if (!seen.has(id)) { e.remove(); this.rings.delete(id); }
  }
  /** Something coming: an arrow at the edge of the screen pointing at it. x,y: 0..1, may be off screen. */
  warn(text: string | null, x = 0.5, y = 0.5): void {
    this.alert.hidden = !text; if (!text) return; if (this.alert.textContent !== text) { this.alert.textContent = text; this.alertW = this.alert.offsetWidth; } const [cx, cy] = this.warnSpot(x, y);
    this.alert.style.left = `${cx * 100}%`; this.alert.style.top = `${cy * 100}%`; this.alert.dataset.off = x < 0 || x > 1 || y < 0 || y > 1 ? '1' : '0';
  }
  private alertW = 0;
  /** Where the warning for something at x,y (0..1, may be off screen) really stands: whole inside the picture. */
  warnSpot(x: number, y: number): [number, number] { const m = Math.max(0.07, Math.min(0.5, (this.alertW / 2 + 10) / Math.max(1, innerWidth))); return [Math.max(m, Math.min(1 - m, x)), Math.max(0.12, Math.min(0.88, y))]; }
  /** True when the tap falls on the painted sign itself, with a margin for the finger. */
  onWarn(x: number, y: number): boolean { if (this.alert.hidden) return false; const r = this.alert.getBoundingClientRect(), o = this.root.getBoundingClientRect(), px = o.left + x * o.width, py = o.top + y * o.height; return px > r.left - 14 && px < r.right + 14 && py > r.top - 14 && py < r.bottom + 14; }
  /** A swinging needle: `zone` [from, to] in 0..1 is the good part. null hides it. */
  gauge(v: number | null, zone: [number, number] = [0.4, 0.6], x = 0.5, y = 0.7): void {
    this.meter.hidden = v === null; if (v === null) return; this.meter.style.left = `${x * 100}%`; this.meter.style.top = `${y * 100}%`;
    const z = this.meter.firstChild as HTMLElement, n = this.meter.lastChild as HTMLElement; z.style.left = `${zone[0] * 100}%`; z.style.width = `${(zone[1] - zone[0]) * 100}%`; n.style.left = `${Math.max(0, Math.min(1, v)) * 100}%`;
  }
  /** Who says what, at the bottom. null hides it. */
  line(who: string | null, text = ''): void { this.sub.hidden = !who; if (who) this.sub.replaceChildren(el('b', '', who), el('span', '', text)); }
  frame(dt: number): void { if (this.shown !== this.target) { this.shown = Math.min(this.target, this.shown + Math.max(1, Math.ceil((this.target - this.shown) * dt * 6))); this.score.textContent = String(this.shown); this.score.classList.toggle('xp-up', this.shown < this.target); } }
  tally(t: Tally): void {
    this.say(''); this.time(null); this.pops.replaceChildren(); this.setRings([]); this.warn(null); this.gauge(null);
    const again = el('button', 'xp-btn xp-again', lettering('Otra vuelta', 15, 3)), menu = el('button', 'xp-btn', 'Menú');
    again.addEventListener('click', () => this.onAgain()); menu.addEventListener('click', () => this.onMenu());
    const stars = el('div', 'xp-stars', ...[0, 1, 2].map((i) => el('i', i < t.stars ? 'xp-on' : '')));
    this.end = el('div', 'xp-end', el('div', 'xp-endtitle', lettering(t.title, 17, 5)), stars, el('p', 'xp-line', t.line),
      el('ul', 'xp-rows', ...t.rows.map(([n, p]) => el('li', '', el('span', '', n), el('b', '', String(p))))), el('div', 'xp-total', 'Total ', el('b', '', String(t.total))), ...(t.note ?? []).map((n, i) => el('p', i === 0 ? (t.record ? 'xp-note xp-record' : 'xp-note') : 'xp-note xp-news', n)), el('div', 'xp-btns', again, menu));
    this.root.append(this.end); setTimeout(() => again.focus(), 300);
  }
}
