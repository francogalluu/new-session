/** Glue between mouse, flow, screen and stage. `done` resolves with the purchase when the player walks out. */
import { ShopCore } from './talk';
import { ShopFlow, type Hit } from './flow';
import { ShopUi } from './ui';
import type { ShopView } from './view';
import type { Purchase, SfxFn, ShopMemory, ShopOpts } from './types';

const same = (a: Hit | null, b: Hit | null): boolean => !!a && a.t === b?.t && (a as { id?: unknown }).id === (b as { id?: unknown }).id;
export class ShopGame {
  readonly core: ShopCore; readonly flow: ShopFlow; readonly ui: ShopUi; readonly done: Promise<Purchase>;
  private nx = 0; private ny = 0; private inside = false; private off: (() => void)[] = []; private a = { x: 0, y: 0, ok: false }; private started = false;
  constructor(readonly view: ShopView, ui: HTMLElement, sfx: SfxFn, opts: ShopOpts) {
    this.core = new ShopCore(opts.seed, opts.memory, opts.budget, opts.guests, opts.table); let f!: ShopFlow;
    this.ui = new ShopUi(ui, { usual: () => f.usual(), pay: () => f.pay(), talk: () => f.talk(), endTalk: () => f.endTalk(), choose: (id) => f.choose(id), station: (s) => f.station(s), takeOut: (k) => f.takeOut(k), leave: () => f.leave() });
    f = this.flow = new ShopFlow(this.core, view, this.ui, sfx); this.done = f.done; void f.done.then(() => this.unbind());
  }
  bind(canvas: HTMLElement): void {
    const on = <K extends keyof WindowEventMap>(t: HTMLElement | Window, k: K, h: (e: WindowEventMap[K]) => void): void => { t.addEventListener(k, h as EventListener); this.off.push(() => t.removeEventListener(k, h as EventListener)); };
    const at = (e: PointerEvent): void => { const r = canvas.getBoundingClientRect(); this.nx = ((e.clientX - r.left) / r.width) * 2 - 1; this.ny = 1 - ((e.clientY - r.top) / r.height) * 2; this.inside = e.target === canvas; };
    on(window, 'pointermove', at);
    // on touch there is no hover: the first tap shows the price, the second one buys
    on(canvas, 'pointerdown', (e) => { at(e); if (e.button === 2) { this.view.zooming = true; return; } if (e.button) return; const h = this.view.pick(this.nx, this.ny), again = same(h, this.flow.hit); this.flow.point(h); if (e.pointerType !== 'touch' || again || h?.t === 'cacho' || h?.t === 'gato') this.flow.click(h); });
    on(window, 'pointerup', () => { this.view.zooming = false; }); on(window, 'blur', () => { this.view.zooming = false; }); on(canvas, 'contextmenu', (e) => e.preventDefault());
    on(window, 'keydown', (e) => { if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && this.ui.key(e)) e.preventDefault(); });
  }
  update(dt: number): void {
    if (!this.started) { this.started = true; this.flow.start(); } this.view.look(this.nx, this.ny); this.flow.point(this.inside ? this.view.pick(this.nx, this.ny) : null); this.flow.update(dt);
    const a = this.a; if (this.ui.target) { this.view.anchor(this.ui.target, a); this.ui.placeLabel(a.x, a.y, a.ok); } if (this.ui.ticketOn) { this.view.anchor('balanza', a); this.ui.placeTicket(a.x, a.y, a.ok); }
  }
  memory(): ShopMemory { return this.core.memory(); }
  private unbind(): void { for (const f of this.off) f(); this.off = []; }
  dispose(): void { this.unbind(); this.ui.dispose(); }
}
