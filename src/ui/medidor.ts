/** The little panel with real numbers (F3 or Ajustes), and the notice that offers a lighter picture. */
import { isSoftware } from '../render/calidad';

export interface Readings { gpu: string; api: string; quality: string; auto: boolean; scale: number; level: number; width: number; height: number; draws: number; triangles: number; }
const CSS = `
.md { position: absolute; left: 1em; top: 1em; z-index: 20; font: 400 13px/1.45 "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", P052, Charter, Cambria, Georgia, serif; font-variant-numeric: lining-nums tabular-nums; color: #f8edd3; background: rgba(18, 8, 3, .78); border: 1px solid rgba(230, 171, 69, .42); border-radius: .35em .5em .3em .45em; padding: .55em .8em .6em; max-width: min(24em, 82vw); pointer-events: none; }
.md b { color: #e6ab45; font-weight: 600; font-size: 1.5em; line-height: 1.1; } .md p { margin: 0; } .md .flojo { color: #ff9d7a; } .md small { opacity: .75; font-size: .92em; }
.md button { font: inherit; color: #1a0d08; background: #e6ab45; border: 0; border-radius: .3em .4em .25em .35em; padding: .3em .9em; min-height: 2.2em; margin: .7em .5em 0 0; cursor: pointer; pointer-events: auto; } .md button.otro { background: none; color: #f8edd3; border: 1px solid rgba(248, 237, 211, .45); } .md button:focus-visible { outline: 2px solid #f8edd3; outline-offset: 2px; }
.md .copiar { float: right; margin: 0 0 0 .8em; }
.eh:is([data-paused], [data-screen=title], [data-screen=loading]) ~ .md:not(.aviso) { left: auto; right: 1em; }   /* the menus live on the left */
@media (max-height: 520px), (max-width: 560px) { .md:not(.aviso) { font-size: 11px; left: .5em; top: .5em; padding: .4em .6em; max-width: 19em; } }
.md.aviso { z-index: 21; background: rgba(18, 8, 3, .94); left: 50%; top: 4.6em; transform: translateX(-50%); width: max-content; max-width: min(30em, 88vw); font-size: 15px; pointer-events: auto; }`;
const el = <K extends keyof HTMLElementTagNameMap>(t: K, cls = '', text = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(t); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const button = (text: string, fn: () => void, cls = ''): HTMLButtonElement => { const b = el('button', cls, text); b.type = 'button'; for (const t of ['pointerdown', 'mousedown', 'click', 'dblclick', 'touchstart'] as const) b.addEventListener(t, (e) => e.stopPropagation(), { passive: true }); b.addEventListener('click', () => { fn(); b.blur(); }); return b; };
const num = (x: number, d = 0): string => x.toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d }), big = (n: number): string => (n >= 1e6 ? num(n / 1e6, 1) + ' M' : n >= 1e4 ? num(n / 1e3) + ' mil' : num(n));

/** Average and worst hundredth of the last ten seconds, from the real time between frames. Null until there are enough of them. */
export class Pace {
  private ms: number[] = []; private sum = 0;
  add(ms: number): void { if (!(ms > 0)) return; this.ms.push(ms); this.sum += ms; while (this.sum > 10000 && this.ms.length > 1) this.sum -= this.ms.shift()!; }
  clear(): void { this.ms = []; this.sum = 0; }
  get avg(): number | null { return this.sum < 1000 ? null : (1000 * this.ms.length) / this.sum; }
  get low(): number | null { if (this.ms.length < 100) return null; const w = this.ms.slice().sort((a, b) => b - a), n = Math.max(1, Math.round(w.length / 100)); return (1000 * n) / w.slice(0, n).reduce((a, b) => a + b, 0); }
}
export const lineOf = (r: Readings, avg: number | null, low: number | null): string => { const v = (x: number | null): string => (x === null ? 's/d' : num(x)); return `El Asador: ${v(avg)} cuadros/s (peor 1 %: ${v(low)}) | placa: ${card(r.gpu)} | ${r.api} | calidad ${r.quality}${r.auto ? ' (automática)' : ''}, nitidez ${num(r.scale * 100)} %${r.level ? `, ahorro ${r.level}` : ''} | ${r.width}x${r.height} | dibujos ${num(r.draws)} | triángulos ${big(r.triangles)}`; };
const card = (g: string): string => (!g ? 's/d' : isSoftware(g) ? `render por software (${g})` : g);

export class Medidor {
  readonly pace = new Pace(); private box: HTMLElement | null = null; private out!: { fps: HTMLElement; low: HTMLElement; card: HTMLElement; how: HTMLElement; work: HTMLElement }; private last = 0;
  constructor(private root: HTMLElement, private read: () => Readings) { const s = el('style', '', CSS); document.head.append(s); document.addEventListener('visibilitychange', () => this.pace.clear()); }
  get on(): boolean { return !!this.box; }
  show(on: boolean): void {
    if (on === this.on) return; if (!on) { this.box!.remove(); this.box = null; return; }
    const b = (this.box = el('div', 'md')); b.lang = 'es-AR'; b.setAttribute('role', 'group'); b.setAttribute('aria-label', 'Medidor de rendimiento'); const p = el('p'), o = (this.out = { fps: el('b'), low: el('span'), card: el('p'), how: el('p'), work: el('p') }); p.append(o.fps, ' cuadros por segundo', el('br'), o.low); b.append(p, o.card, o.how, o.work);
    const copy = button('Copiar', () => { void this.copy(copy); }, 'copiar'); b.prepend(copy); this.root.append(b); this.paint();
  }
  /** `ms`: real time since the previous frame. */
  frame(ms: number): void { if (ms > 1000) { this.pace.clear(); return; } this.pace.add(ms); if (this.box && performance.now() - this.last > 500) this.paint(); }
  private paint(): void {
    this.last = performance.now(); const r = this.read(), a = this.pace.avg, l = this.pace.low, o = this.out; o.fps.textContent = a === null ? 's/d' : num(a); o.fps.className = a !== null && a < 40 ? 'flojo' : ''; o.low.textContent = `Lo peor (1 %): ${l === null ? 's/d' : num(l)}`;
    o.card.textContent = isSoftware(r.gpu) ? 'Render por software, sin placa de video' : `Placa: ${r.gpu || 's/d'}`; o.how.textContent = `${r.api} · calidad ${r.quality}${r.auto ? ' (automática)' : ''} · nitidez ${num(r.scale * 100)} %${r.level ? ` · ahorro ${r.level}` : ''}`; o.work.textContent = `${r.width}x${r.height} · ${num(r.draws)} dibujos · ${big(r.triangles)} triángulos`;
  }
  private async copy(b: HTMLButtonElement): Promise<void> {
    const t = lineOf(this.read(), this.pace.avg, this.pace.low); let ok = false; try { await navigator.clipboard.writeText(t); ok = true; } catch { const a = el('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.append(a); a.select(); try { ok = document.execCommand('copy'); } catch { /* blocked */ } a.remove(); }
    if (!ok) { const q = el('p', '', t); q.style.cssText = 'user-select:text;pointer-events:auto;margin-top:.5em'; this.box?.querySelector('p.linea')?.remove(); q.classList.add('linea'); b.after(q); } b.textContent = ok ? 'Copiado' : 'Copialo a mano'; setTimeout(() => { b.textContent = 'Copiar'; }, 1800);
  }
}
/** A notice that does not stop the game. Every button closes it. */
export function notice(root: HTMLElement, text: string, ...acts: [string, (() => void)?][]): () => void {
  root.querySelector('.md.aviso')?.remove(); const b = el('div', 'md aviso'); b.lang = 'es-AR'; b.setAttribute('role', 'status'); b.append(el('p', '', text)); const close = (): void => b.remove(); acts.forEach(([t, f], i) => b.append(button(t, () => { close(); f?.(); }, i ? 'otro' : ''))); root.append(b); return close;
}
