import './express.css';
import { lettering } from './brush';

/** What the express run shows over the picture: the order of the moment, its clock, the points, a ring over each piece and the tally. Built from plain DOM, sized from the HUD's font. */
export type Tone = 'top' | 'ok' | 'meh' | 'bad';
export interface Ring { id: number; x: number; y: number; fill: number; state: 'cook' | 'ya' | 'listo' | 'quema' | 'idle'; label?: string }
export interface Tally { rows: [string, number][]; total: number; stars: number; title: string; line: string }
const el = (tag: string, cls: string, ...kids: (Node | string)[]): HTMLElement => { const e = document.createElement(tag); e.className = cls; e.append(...kids); return e; };

export class ExpressHud {
  readonly root: HTMLElement; private banner: HTMLElement; private clock: HTMLElement; private score: HTMLElement; private rings = new Map<number, HTMLElement>(); private ringLayer: HTMLElement; private pops: HTMLElement; private alert: HTMLElement; private meter: HTMLElement; private end: HTMLElement | null = null; private taps: HTMLElement;
  private sub: HTMLElement; private shown = 0; private target = 0; private bannerKey = '';
  constructor(parent: HTMLElement, private onAgain: () => void, private onMenu: () => void) {
    this.root = el('div', 'xp');
    this.ringLayer = el('div', 'xp-rings'); this.pops = el('div', 'xp-pops'); this.taps = el('div', 'xp-taps');
    this.banner = el('div', 'xp-banner'); this.clock = el('div', 'xp-clock', el('i', '')); this.score = el('div', 'xp-score', '0');
    this.alert = el('div', 'xp-alert'); this.meter = el('div', 'xp-meter', el('i', 'xp-zone'), el('b', 'xp-needle'));
    this.alert.hidden = true; this.meter.hidden = true; this.sub = el('div', 'xp-line2'); this.sub.hidden = true;
    this.root.append(this.ringLayer, this.taps, this.pops, this.banner, this.clock, this.score, this.alert, this.meter, this.sub);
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
    p.style.left = `${x * 100}%`; p.style.top = `${y * 100}%`; this.pops.append(p); setTimeout(() => p.remove(), 1500);
  }
  /** A finger that taps where the player should tap; it fades by itself. */
  hint(x: number, y: number): void { const t = el('div', 'xp-tap'); t.style.left = `${x * 100}%`; t.style.top = `${y * 100}%`; this.taps.replaceChildren(t); }
  noHint(): void { this.taps.replaceChildren(); }
  /** Rings over pieces. Pieces not listed lose their ring. */
  setRings(list: Ring[]): void {
    const seen = new Set<number>();
    for (const r of list) {
      seen.add(r.id); let e = this.rings.get(r.id); if (!e) { e = el('div', 'xp-ring', el('i', ''), el('b', '')); this.ringLayer.append(e); this.rings.set(r.id, e); }
      e.style.left = `${r.x * 100}%`; e.style.top = `${r.y * 100}%`; e.style.setProperty('--f', `${Math.max(0, Math.min(1, r.fill)) * 360}deg`); e.dataset.s = r.state; (e.lastChild as HTMLElement).textContent = r.label ?? '';
    }
    for (const [id, e] of this.rings) if (!seen.has(id)) { e.remove(); this.rings.delete(id); }
  }
  /** Something coming: an arrow at the edge of the screen pointing at it. x,y: 0..1, may be off screen. */
  warn(text: string | null, x = 0.5, y = 0.5): void {
    this.alert.hidden = !text; if (!text) return; const cx = Math.max(0.07, Math.min(0.93, x)), cy = Math.max(0.12, Math.min(0.88, y));
    this.alert.style.left = `${cx * 100}%`; this.alert.style.top = `${cy * 100}%`; this.alert.textContent = text; this.alert.dataset.off = x < 0 || x > 1 || y < 0 || y > 1 ? '1' : '0';
  }
  /** A swinging needle: `zone` [from, to] in 0..1 is the good part. null hides it. */
  gauge(v: number | null, zone: [number, number] = [0.4, 0.6], x = 0.5, y = 0.7): void {
    this.meter.hidden = v === null; if (v === null) return; this.meter.style.left = `${x * 100}%`; this.meter.style.top = `${y * 100}%`;
    const z = this.meter.firstChild as HTMLElement, n = this.meter.lastChild as HTMLElement; z.style.left = `${zone[0] * 100}%`; z.style.width = `${(zone[1] - zone[0]) * 100}%`; n.style.left = `${Math.max(0, Math.min(1, v)) * 100}%`;
  }
  /** Who says what, at the bottom. null hides it. */
  line(who: string | null, text = ''): void { this.sub.hidden = !who; if (who) this.sub.replaceChildren(el('b', '', who), el('span', '', text)); }
  frame(dt: number): void { if (this.shown !== this.target) { this.shown = Math.min(this.target, this.shown + Math.max(1, Math.ceil((this.target - this.shown) * dt * 6))); this.score.textContent = String(this.shown); this.score.classList.toggle('xp-up', this.shown < this.target); } }
  tally(t: Tally): void {
    this.say(''); this.time(null); this.setRings([]); this.warn(null); this.gauge(null);
    const again = el('button', 'xp-btn xp-again', lettering('Otra vuelta', 15, 3)), menu = el('button', 'xp-btn', 'Menú');
    again.addEventListener('click', () => this.onAgain()); menu.addEventListener('click', () => this.onMenu());
    const stars = el('div', 'xp-stars', ...[0, 1, 2].map((i) => el('i', i < t.stars ? 'xp-on' : '')));
    this.end = el('div', 'xp-end', el('div', 'xp-endtitle', lettering(t.title, 17, 5)), stars, el('p', 'xp-line', t.line),
      el('ul', 'xp-rows', ...t.rows.map(([n, p]) => el('li', '', el('span', '', n), el('b', '', String(p))))), el('div', 'xp-total', 'Total ', el('b', '', String(t.total))), el('div', 'xp-btns', again, menu));
    this.root.append(this.end); setTimeout(() => again.focus(), 300);
  }
}
