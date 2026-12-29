import { CREDITS } from './creditos';
/** Heads-up display and menus. Plain DOM over the canvas; all lettering, icons and ornaments are painted by ./brush. */
import './hud.css';
import { lettering, svgEl, type Pt } from './brush';
import { filete, line, ring, sign, swoosh, truco } from './filete';
import { icon, type IconName } from './icons';
import { hash3 } from '../shared/rng';
import { keyOf, shortcut } from './teclas';
import { readMs } from '../gameplay/dialogue/types';

export type Tool = 'pinza' | 'pala' | 'sal' | 'abanico' | 'mano' | 'cuchillo';
export type View = 'parrilla' | 'brasas' | 'tabla';
export type SettingKey = 'calidad' | 'volumen' | 'sensibilidad' | 'dificultad';
export interface HudCallbacks {
  /** `direct` skips the butcher and cooks the usual order. */
  onPlay(direct: boolean): void; onTool(t: Tool): void; onView(v: View): void; onPause(p: boolean): void; onSpeed(x: 1 | 2): void;
  onRestart(shop: boolean): void; onLevel(i: number): void; onSetting(k: SettingKey, v: string | number): void; onReply(id: string): void; onFuel(f: Fuel): void; onServe(): void; onOrder(id: string): void;
  /** Back to the title: the run in hand is thrown away. */
  onTitle(): void;
  /** Three minutes of choripán: the quick mode. */
  onExpress(): void;
}
export interface Verdict {
  total: number;                                               // 0..10
  items: { label: string; score: number; note: string }[];     // 0..10 each
  phrase: string; who: string; applause: boolean; title?: string; news?: string; next?: string; /** One thing to change next time. */ tip?: string; /** The table's three requests. */ goals?: { name: string; how: string; done: boolean; fresh: boolean }[]; /** run facts, read by the career */ facts?: import('../gameplay/career').RunFacts;   // news: what it means for the career; next: label of the button
}
export type Fuel = 'diario' | 'astillas' | 'lenio' | 'fosforo';
const FUELS: [Fuel, string, string, string][] = [['diario', 'Diario', 'Poner un bollo de diario', 'D'], ['astillas', 'Astillas', 'Poner un puñado de astillas', 'A'], ['lenio', 'Leño', 'Echar un leño', 'L'], ['fosforo', 'Fósforo', 'Prender un fósforo', 'P']];
export interface PieceInfo { name: string; rows: [label: string, text: string, tone: string][]; x: number; y: number }   // x,y: 0..1 of the screen
export interface StatusRow { name: string; text: string; tone: string; k: number }                                     // k: 0..1 how far along
export interface OrderInfo { who: string; text: string; options: { id: string; label: string; sub: string; left: number }[] }
export interface HudLine { who: string; text: string; ms?: number; replies?: { id: string; label: string }[]; interrupt?: boolean }
export interface Settings { calidad: 'baja' | 'media' | 'alta'; volumen: number; sensibilidad: number; dificultad: 'facil' | 'normal' | 'dificil' }

/** `how` is read in the help screen; `now` is what to do with the mouse, shown beside the tool the first time it is picked up. */
const TOOLS: { id: Tool; name: string; how: string; now: string }[] = [
  { id: 'pinza', name: 'Pinza', how: 'Mantené apretado sobre la carne y llevala adonde quieras.', now: 'Mantené apretado sobre la carne y llevala.' },
  { id: 'pala', name: 'Pala', how: 'Mantené apretado y arrastrá la brasa del brasero hasta abajo de la parrilla.', now: 'Mantené apretado y arrastrá la brasa.' },
  { id: 'sal', name: 'Sal', how: 'Mantené apretado arriba de la carne. De los dos lados, si te acordás.', now: 'Mantené apretado arriba de la carne.' },
  { id: 'abanico', name: 'Abanico', how: 'Mantené apretado y avivás la brasa. Suave, que vuela la ceniza.', now: 'Mantené apretado y avivás la brasa.' },
  { id: 'mano', name: 'Mano', how: 'Apretada arriba de la brasa, contás cuánto aguantás. Con un clic en la carne, la tocás. Ese es el termómetro.', now: 'Apretá arriba de la brasa y contás. Clic en la carne y la tocás.' },
  { id: 'cuchillo', name: 'Cuchillo', how: 'Un clic donde quieras el corte. Para el final, y después de que descanse.', now: 'Clic en la carne, donde quieras el corte.' },
];
/** The express asado, told by the colours of its rings. */
const EXPRESS_HOW: [cls: string, name: string, how: string][] = [
  ['blanco', 'El anillo se llena', 'La pieza se está dorando. Esperá.'], ['amarillo', '¡Vuelta!', 'Amarillo: tocala y se da vuelta.'], ['verde', '¡Sacalo!', 'Verde: tocala y va a la tabla.'],
  ['rojo', '¡Se quema!', 'Rojo: tocala ya, antes de que sea carbón.'], ['lio', 'Los líos', 'Pelota, Tincho o Pancho: tocá el cartel rojo antes de que lleguen.'], ['aguja', 'La aguja', 'Tocá en cualquier lado cuando pasa por el verde.'],
];
/** The rest of the keys, for the help screen. */
const KEYS: [keys: string[], what: string][] = [
  [['F', 'Clic derecho'], 'Dar vuelta lo que apuntás'], [['G'], 'Dar vuelta todo, de a uno'], [['Rueda', 'W', 'S'], 'Subir o bajar la parrilla. Más abajo, más fuerte'], [['Rueda', 'R'], 'Girar la pieza que llevás en la pinza'],
  [['Q', 'E'], 'Mirar las brasas, la parrilla o la tabla'], [['D', 'A', 'L', 'P'], 'Diario, astillas, leño y fósforo'], [['C'], 'Chorizo listo en la tabla: choripán para la mesa, y esperan mejor'], [['Enter'], 'Servir. Después, llevá la tabla con W o apretando'],
  [['Z', 'X', 'C'], 'Contestarle a la familia'], [['×2'], 'Arriba a la derecha: el tiempo va al doble'], [['Esc'], 'Pausa. La única manera de que esperen'],
];
const KEYS_SHOP: [keys: string[], what: string][] = [[['Clic'], 'Elegir lo que señalás'], [['Clic derecho'], 'Mantenerlo: mirar de cerca'], [['T'], 'Charlar: te corta a medida'], [['F'], '«Dame lo de siempre»'], [['L', 'B'], 'La lista y la bolsa'], [['Enter'], 'Pagar']];
const VIEWS: { id: View; name: string }[] = [{ id: 'brasas', name: 'Brasas' }, { id: 'parrilla', name: 'Parrilla' }, { id: 'tabla', name: 'Tabla' }];
const CRANK = 'Rueda o W y S: subís y bajás la parrilla', TURN = 'Rueda o R: girás la pieza';
const REPLY_KEYS = ['z', 'x', 'c'];
const LOADING = [
  'Prendiendo el fuego...', 'Buscando los fósforos que estaban acá recién...', 'Limpiando la parrilla con media cebolla...', 'Esperando al Tincho. Bueno, arrancamos sin el Tincho.',
  'Discutiendo si va con tapa o sin tapa...', 'Preguntándole al tío Rubén. Fue un error.', 'Contando cuántos somos al final...', 'Explicándole a Pancho que todavía no...',
  'Haciendo de cuenta que la ensalada se ve rica...', 'Soplando el diario. El diario no quiere.',
];
/** Storage can hold anything: keep only values the game understands. */
function clean(o: unknown): Settings {
  const s = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>, pick = <T extends string>(k: string, all: readonly T[], d: T): T => (all.includes(s[k] as T) ? s[k] as T : d);
  const num = (k: string, a: number, b: number, d: number): number => (typeof s[k] === 'number' && Number.isFinite(s[k]) ? Math.min(b, Math.max(a, s[k])) : d);
  return { calidad: pick('calidad', ['baja', 'media', 'alta'], DEFAULTS.calidad), volumen: num('volumen', 0, 1, DEFAULTS.volumen), sensibilidad: num('sensibilidad', 0.4, 2, DEFAULTS.sensibilidad), dificultad: pick('dificultad', ['facil', 'normal', 'dificil'], DEFAULTS.dificultad) };
}
const DEFAULTS: Settings = { calidad: 'alta', volumen: 0.8, sensibilidad: 1, dificultad: 'normal' };
const STORE = 'el-asador.ajustes', SEEN = 'el-asador.visto';
/** Driven by tools/: a headless page loses and gains focus on its own. */
const AUTO = typeof location !== 'undefined' && new URLSearchParams(location.search).has('captura');
const DIFF: Record<Settings['dificultad'], string> = {
  facil: 'Con termómetro. No se lo cuentes a nadie.', normal: 'A ojo, a oído y a mano. Como corresponde.', dificil: 'Brasa caprichosa y familia con hambre.',
};

type El = HTMLElement;
function h(tag: string, cls = '', ...kids: (Node | string)[]): El { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; }
const reading = (s: number): string =>
  s < 2 ? 'Eso es la boca de un horno. Subí la parrilla o sacá brasa.'
    : s < 4 ? 'Fuego fuerte. Dora rápido y arrebata más rápido.'
      : s < 7 ? 'Fuego de vacío. Así, tranquilo.'
        : s < 10 ? 'Está flojo. Sirve para terminar, no para empezar.'
          : 'Con esto no calentás ni el mate. Arrimá brasa.';

export class Hud {
  private el: El;
  private cb: HudCallbacks;
  private screen: 'none' | 'loading' | 'title' | 'play' | 'verdict' | 'error' = 'none';
  private paused = false;
  private speed: 1 | 2 = 1;
  private _settings: Settings;
  // in-game parts
  private game!: El; private clock!: El; private thermo!: El; private thermoN!: El; private hintEl!: El; private speedB!: El; private fuelBox!: El; private fuelB = new Map<Fuel, { b: El; n: El }>(); private fuelK = '';
  private tools = new Map<Tool, El>(); private views = new Map<View, El>();
  private subs!: El; private hand!: El; private stage!: El; private live!: El; private pieceEl!: El; private statusEl!: El; private serveB!: El; private crankEl!: El; private orderEl!: El; private orderIds: string[] = []; private pieceK = ''; private statusK = '';
  private crankT!: El; private now1!: El; private carrying = false; private minute = -1; private thermoV = NaN; private hintT: string | null = null; private handLeft = 0;
  // subtitles
  private queue: HudLine[] = []; private cur: { l: HudLine; left: number } | null = null; private gap = 0;
  private timer: number; private last = performance.now();
  private loadI = 0; private loadT = 0; private loadFixed = false;
  private menuBack: (() => void) | null = null; private menuAt = 0;
  private onKey = (e: KeyboardEvent) => this.key(e);
  /** Gone to another window, or to the page around the game: keys no longer arrive, so the fire waits instead of burning the meat. */
  private onAway = () => { if (this.screen === 'play' && !this.paused && !this.el.classList.contains('eh-off') && !AUTO) { this.away = true; this.togglePause(true); } };
  private onHide = () => { if (document.hidden) this.onAway(); };
  private onSize = () => this.fit();
  private away = false; private tipLeft = 0; private seen = new Set<string>();

  constructor(root: HTMLElement, cb: HudCallbacks) {
    this.cb = cb;
    let saved: Partial<Settings> = {};
    try { saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Settings>; } catch { /* first visit or storage blocked */ }
    this._settings = clean(saved);
    this.el = h('div', 'eh'); this.el.lang = 'es-AR';
    this.live = h('div', 'eh-sr'); this.live.setAttribute('aria-live', 'polite');
    this.stage = h('div', 'eh-stage');
    this.buildGame();
    this.el.append(this.game, this.subs, this.stage, this.live);
    root.append(this.el);
    window.addEventListener('keydown', this.onKey, true); window.addEventListener('blur', this.onAway); window.addEventListener('focus', this.onBack); document.addEventListener('visibilitychange', this.onHide); window.addEventListener('resize', this.onSize);
    try { this.seen = new Set(JSON.parse(localStorage.getItem(SEEN) ?? '[]') as string[]); } catch { /* storage blocked: tips come back every time */ }
    this.timer = window.setInterval(() => this.tick(), 100);
  }
  /** Came in through the door for phones (./celular): fingers only. */
  private get visitor(): boolean { return this.el.parentElement?.dataset.visita !== undefined; }
  /** Came in to play the express asado with a finger, with the light load: nothing of the long game is there to choose. */
  private get celu(): boolean { return this.el.parentElement?.dataset.celu !== undefined; }
  /** The pause button of the express run. */
  askPause(): void { if (this.screen === 'play' && !this.paused) this.togglePause(true); }
  /** Saved settings, so the game can apply them at start-up. */
  get settings(): Readonly<Settings> { return this._settings; }

  /* ---------------------------------------------------------------- small builders */
  private btn(cls: string, label: string, fn: () => void, ...kids: (Node | string)[]): El {
    const b = h('button', 'eh-btn ' + cls, ...kids) as HTMLButtonElement;
    b.type = 'button'; b.setAttribute('aria-label', label);
    for (const t of ['pointerdown', 'mousedown', 'click', 'dblclick', 'touchstart'] as const) b.addEventListener(t, (e) => e.stopPropagation(), { passive: true });
    b.addEventListener('click', (e) => { fn(); if (e.detail > 0 && this.screen === 'play' && !this.paused) b.blur(); }); // so space/enter go back to the game
    return b;
  }
  /** Which express Sunday comes next, and the record, under the menu item. */
  private xpRec: { level: number; best: number; runs: number } | null = null;
  expressRecord(p: { level: number; best: number; runs: number }): void { this.xpRec = { ...p }; }
  private xpNote(): El[] { const r = this.xpRec; return r && r.runs ? [h('p', 'eh-xpnote', `Domingo ${r.level} · Récord ${r.best}`)] : []; }
  private menuItem(label: string, fn: () => void): El {
    const b = this.btn('eh-item', label, fn, swoosh(label.length), lettering(label, 15, label.length));
    return b;
  }
  private setScreen(s: Hud['screen']): void {
    this.screen = s; this.el.dataset.screen = s;
    this.stage.replaceChildren(); this.stage.className = 'eh-stage'; this.menuBack = null;
  }
  /** Menus and the verdict shrink a little when the window is short; past that they scroll, so nothing is ever out of reach. */
  private fit(): void {
    const e = this.stage.querySelector<HTMLElement>('.eh-col, .eh-paper'); if (!e) return; const paper = e.classList.contains('eh-paper'), S = this.stage; e.style.removeProperty('zoom'); S.classList.remove('eh-tall');
    const room = S.clientHeight * (paper ? 0.985 : 0.96), need = (): number => (paper ? e.offsetHeight + e.offsetWidth * 0.02 /* it hangs a little crooked */ : [...e.children].reduce((a, c) => { const m = getComputedStyle(c); return a + (c as HTMLElement).getBoundingClientRect().height + Math.max(0, parseFloat(m.marginTop)) + Math.max(0, parseFloat(m.marginBottom)); }, 0));
    const n = need(); if (!room || n <= room) return; const least = Math.min(1, 11.5 / parseFloat(getComputedStyle(this.el).fontSize)), z = Math.max(least, (room / n) * 0.995); e.style.setProperty('zoom', z.toFixed(3)); if (n * z > room * 1.01) S.classList.add('eh-tall');
  }
  private focusFirst(): void { this.fit(); this.menuAt = performance.now(); this.focusOn(this.stage.querySelector('.eh-btn') as HTMLElement | null); }
  /** Focus moves only while the player is here: inside a page (or with another window in front) it would pull them out of what they are typing. It waits for them instead. */
  private focusOn(e: HTMLElement | null): void { this.due = null; if (document.hasFocus()) e?.focus({ preventScroll: true }); else this.due = e; }
  private due: HTMLElement | null = null;
  private onBack = () => { const e = this.due; this.due = null; if (e?.isConnected && this.inMenu) e.focus({ preventScroll: true }); };

  /* ---------------------------------------------------------------- loading */
  loading(p: number, text?: string): void {
    if (this.screen !== 'loading') {
      this.setScreen('loading'); this.loadI = 0; this.loadT = 0;
      const bar = h('div', 'eh-bar', filete('dim'), filete('lit'));
      bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', 'Prendiendo el fuego'); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100');
      this.stage.append(h('div', 'eh-load', h('div', 'eh-loadsign', sign()), bar, h('p', 'eh-loadtext', LOADING[0]!)));
    }
    const pct = Math.round(Math.max(0, Math.min(1, p)) * 100), bar = this.stage.querySelector('.eh-bar') as HTMLElement;
    bar.style.setProperty('--p', pct + '%'); bar.setAttribute('aria-valuenow', String(pct));
    this.loadFixed = text !== undefined;
    if (text !== undefined) (this.stage.querySelector('.eh-loadtext') as HTMLElement).textContent = text;
  }

  /* ---------------------------------------------------------------- title, pause, settings, help */
  /** Tables to choose from, and how the barrio sees you. Set before title(). */
  career: { at: number; fame: string; levels: { name: string; brief: string; best: number; open: boolean; goals?: { name: string; how: string; done: boolean }[] }[] } | null = null;
  title(): void {
    this.paused = false; this.el.removeAttribute('data-paused'); this.clearLines();
    this.setScreen('title'); this.titleMenu();
  }
  private side(cls: string, ...kids: Node[]): void { this.stage.className = 'eh-stage eh-side ' + cls; this.stage.replaceChildren(h('div', 'eh-col', ...kids)); }
  private titleMenu(): void {
    this.menuBack = null;
    if (this.celu) {
      this.side('eh-title', sign(), h('p', 'eh-motto', 'El fuego no se apura. La familia, sí.'), h('nav', 'eh-menu', this.menuItem('Asado express', () => this.cb.onExpress()), ...this.xpNote(), this.menuItem('Cómo se juega', () => this.helpMenu(() => this.titleMenu())), this.menuItem('Volumen', () => this.settingsMenu(() => this.titleMenu())), this.menuItem('Créditos', () => this.creditsMenu(() => this.titleMenu()))));
      this.focusFirst(); return;
    }
    const nav = h('nav', 'eh-menu',
      this.menuItem('Jugar', () => this.cb.onPlay(false)),
      this.menuItem('Directo al fuego', () => this.cb.onPlay(true)),
      this.menuItem('Asado express', () => this.cb.onExpress()), ...this.xpNote(),
      ...(this.career ? [this.menuItem('Elegir asado', () => this.levelMenu())] : []),
      this.menuItem('Ajustes', () => this.settingsMenu(() => this.titleMenu())),
      this.menuItem('Cómo se juega', () => this.helpMenu(() => this.titleMenu())),
      this.menuItem('Créditos', () => this.creditsMenu(() => this.titleMenu())));
    const c = this.career, l = c?.levels[c.at];
    this.side('eh-title', sign(), h('p', 'eh-motto', this.visitor ? 'Estás de visita: para cocinar en serio, una compu.' : 'El fuego no se apura. La familia, sí.'), ...(c && l ? [h('p', 'eh-now', h('b', '', l.name), ` · ${c.fame}`)] : []), nav);
    this.focusFirst();
  }
  private levelMenu(): void {
    const c = this.career!; this.menuBack = () => this.titleMenu();
    const items = c.levels.map((l, i) => {
      const b = this.btn('eh-item eh-level', l.open ? `${l.name}. ${l.brief}` : `Asado ${i + 1}, todavía no te llamaron`, () => { if (!l.open) return; this.cb.onLevel(i); this.titleMenu(); }, swoosh(i + 3), lettering(l.open ? l.name : 'Todavía no te llamaron', 15, i + 4), h('span', 'eh-brief', l.open ? l.brief : 'Primero que salga bien el anterior.'), ...(l.open && l.goals?.length ? [h('span', 'eh-goals', ...l.goals.map((g) => h('span', g.done ? 'eh-goal hecho' : 'eh-goal', `${g.done ? '✓' : '○'} ${g.name}`)))] : []), ...(l.best ? [h('span', 'eh-best', (Math.round(l.best * 10) / 10).toString().replace('.', ','))] : []));
      if (!l.open) b.setAttribute('aria-disabled', 'true'); if (i === c.at) b.setAttribute('aria-current', 'true'); return b;
    });
    this.side('eh-levels', h('h2', 'eh-h', lettering('¿Quiénes vienen?', 17, 3)), h('p', 'eh-motto', `En el barrio: ${c.fame.toLowerCase()}.`), h('nav', 'eh-menu', ...items, this.menuItem('Volver', () => this.titleMenu())));
    this.fit(); this.focusOn(items[c.at] ?? items[0] ?? null); this.menuAt = performance.now();
  }
  private pauseMenu(): void {
    this.menuBack = () => this.togglePause(false);
    const twice = (label: string, fn: () => void): El => { let sure = false; const b = this.menuItem(label, () => { if (sure) { this.pause(false); fn(); return; } sure = true; b.replaceChildren(swoosh(5), lettering('¿Seguro? Se tira todo', 15, 4)); b.setAttribute('aria-label', '¿Seguro? Se tira todo'); }); return b; };
    const again = twice('Empezar de nuevo', () => this.cb.onRestart(false)), home = twice('Volver al inicio', () => this.cb.onTitle());
    this.side('eh-paused', h('h2', 'eh-h', lettering('Pausa', 17, 3)), h('p', 'eh-motto', this.away ? 'Te fuiste un segundo y paramos el reloj.' : 'El fuego te espera. La familia, no tanto.'),
      h('nav', 'eh-menu', this.menuItem('Seguir', () => this.togglePause(false)), this.menuItem('Ajustes', () => this.settingsMenu(() => this.pauseMenu())),
        this.menuItem('Cómo se juega', () => this.helpMenu(() => this.pauseMenu())), again, home));
    this.focusFirst();
  }
  private set<K extends SettingKey>(k: K, v: Settings[K]): void {
    this._settings[k] = v;
    try { localStorage.setItem(STORE, JSON.stringify(this._settings)); } catch { /* private mode */ }
    this.cb.onSetting(k, v);
  }
  private settingsMenu(back: () => void): void {
    this.menuBack = back; const celu = this.celu;
    const row = (label: string, ctl: Node, note?: El) => h('div', 'eh-row', h('div', 'eh-rowl', lettering(label, 14, label.length), h('i', 'eh-dots'), ctl), ...(note ? [note] : []));
    const choice = <K extends 'calidad' | 'dificultad'>(k: K, name: string, opts: [Settings[K], string][], after?: () => void): El => {
      const g = h('div', 'eh-opts'); g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-label', name);
      for (const [v, t] of opts) {
        const b = this.btn('eh-opt', `${name}: ${t}`, () => { this.set(k, v); for (const x of g.children) x.setAttribute('aria-checked', String(x === b)); after?.(); }, lettering(t, 13, t.length), line(200, 8, t.length));
        b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(this._settings[k] === v)); g.append(b);
      }
      return g;
    };
    const range = (k: 'volumen' | 'sensibilidad', name: string, min: number, max: number, step: number, fmt: (v: number) => string): El => {
      const i = document.createElement('input'); i.type = 'range'; i.min = String(min); i.max = String(max); i.step = String(step); i.value = String(this._settings[k]); i.className = 'eh-range eh-btn'; i.setAttribute('aria-label', name);
      const out = h('span', 'eh-num');
      const show = () => { const v = Number(i.value); out.replaceChildren(lettering(fmt(v), 14, 3)); i.style.setProperty('--v', ((v - min) / (max - min)) * 100 + '%'); i.setAttribute('aria-valuetext', fmt(v)); };
      i.addEventListener('input', () => { show(); this.set(k, Number(i.value)); });
      i.addEventListener('pointerdown', (e) => e.stopPropagation());
      show();
      return h('div', 'eh-rangew', i, out);
    };
    const note = h('p', 'eh-note', DIFF[this._settings.dificultad]);
    if (celu) { this.side('eh-settings', h('h2', 'eh-h', lettering('Volumen', 17, 3)), h('div', 'eh-rows', row('Volumen', range('volumen', 'Volumen', 0, 1, 0.05, (v) => (v === 0 ? 'Nada' : String(Math.round(v * 100))))), h('p', 'eh-note', 'La imagen se ajusta sola a tu teléfono.')), h('nav', 'eh-menu', this.menuItem('Listo', back))); this.focusFirst(); return; }
    this.side('eh-settings', h('h2', 'eh-h', lettering('Ajustes', 17, 3)),
      h('div', 'eh-rows',
        row('Dificultad', choice('dificultad', 'Dificultad', [['facil', 'Fácil'], ['normal', 'Normal'], ['dificil', 'Difícil']], () => { note.textContent = DIFF[this._settings.dificultad]; }), note),
        row('Calidad', choice('calidad', 'Calidad de imagen', [['baja', 'Baja'], ['media', 'Media'], ['alta', 'Alta']]), h('p', 'eh-note', 'Si la compu hace más ruido que la carne, bajala.')),
        row('Volumen', range('volumen', 'Volumen', 0, 1, 0.05, (v) => (v === 0 ? 'Nada' : String(Math.round(v * 100))))),
        row('Sensibilidad', range('sensibilidad', 'Sensibilidad del mouse', 0.4, 2, 0.1, (v) => String(Math.round(v * 10)))),
      ), h('nav', 'eh-menu', this.menuItem('Listo', back)));
    this.focusFirst();
  }
  /** Who made what the game borrows: short, one line a group, as the licences ask. */
  private creditsMenu(back: () => void): void {
    this.menuBack = back;
    this.side('eh-credits', h('h2', 'eh-h', lettering('Créditos', 17, 3)), h('div', 'eh-credlist', ...CREDITS.map(([t, lines]) => h('section', '', h('b', '', t), ...lines.map((l) => h('p', '', l))))), h('nav', 'eh-menu', this.menuItem('Volver', back)));
    this.focusFirst();
  }
  private helpMenu(back: () => void): void {
    this.menuBack = back;
    if (this.celu) {
      this.side('eh-help eh-dedo', h('h2', 'eh-h', lettering('Cómo se juega', 17, 3)), h('ul', 'eh-tools', ...EXPRESS_HOW.map(([k, name, how]) => h('li', '', h('i', 'eh-aro ' + k), h('div', '', h('b', '', lettering(name, 15, name.length)), h('span', '', how))))), h('nav', 'eh-menu', this.menuItem('Entendido', back)));
      this.focusFirst(); return;
    }
    const li = (key: string, ic: IconName, name: string, how: string) => h('li', '', h('kbd', '', key), icon(ic), h('div', '', h('b', '', lettering(name, 15, name.length)), h('span', '', how)));
    const keys = (title: string, l: typeof KEYS, cls = '') => h('section', 'eh-keys ' + cls, h('h3', '', lettering(title, 15, title.length)), h('dl', '', ...l.map(([k, what]) => h('div', '', h('dt', '', ...k.map((x) => h('kbd', '', x))), h('dd', '', what)))));
    this.side('eh-help', h('h2', 'eh-h', lettering('Cómo se juega', 17, 3)),
      h('p', 'eh-lead', 'Un asado completo y una sola parrilla. Lo grande va primero, lo chico tarda menos, y todo tiene que llegar junto a la mesa. Apuntale a cada cosa y te dice cómo está.'),
      h('div', 'eh-helpg', h('ul', 'eh-tools', ...TOOLS.map((t, i) => li(String(i + 1), t.id, t.name, t.how))), h('div', '', keys('Las teclas', KEYS), keys('En lo de Don Cacho', KEYS_SHOP, 'two'))),
      h('nav', 'eh-menu', this.menuItem('Entendido', back)));
    this.focusFirst();
  }

  /* ---------------------------------------------------------------- in game */
  private buildGame(): void {
    const rail = h('div', 'eh-rail'); rail.setAttribute('role', 'toolbar'); rail.setAttribute('aria-label', 'Herramientas'); rail.setAttribute('aria-orientation', 'vertical');
    TOOLS.forEach((t, i) => {
      const b = this.btn('eh-tool', `${t.name}, tecla ${i + 1}`, () => { this.setTool(t.id); this.cb.onTool(t.id); }, swoosh(i + 2), h('kbd', '', String(i + 1)), icon(t.id), h('span', 'eh-name', lettering(t.name, 15, i + 1)));
      b.setAttribute('aria-pressed', 'false'); b.title = t.how; this.tools.set(t.id, b); rail.append(b);
    });
    this.now1 = h('p', 'eh-now1'); this.now1.setAttribute('role', 'status'); rail.append(this.now1);
    const vs = h('div', 'eh-views'); vs.setAttribute('role', 'group'); vs.setAttribute('aria-label', 'Mirar');
    for (const v of VIEWS) {
      const b = this.btn('eh-view', `Mirar: ${v.name}, teclas Q y E`, () => { this.setView(v.id); this.cb.onView(v.id); }, lettering(v.name, 15, v.name.length), line(200, 9, v.name.length));
      b.setAttribute('aria-pressed', 'false'); this.views.set(v.id, b); vs.append(b);
    }
    vs.prepend(h('kbd', '', 'Q')); vs.append(h('kbd', '', 'E'));
    this.fuelBox = h('div', 'eh-fuel'); this.fuelBox.setAttribute('role', 'group'); this.fuelBox.setAttribute('aria-label', 'Fuego');
    for (const [id, name, say, key] of FUELS) { const n = h('i', ''), b = this.btn('eh-log', say, () => this.cb.onFuel(id), icon(id), h('span', '', name), n, h('kbd', '', key)); this.fuelB.set(id, { b, n }); this.fuelBox.append(b); }
    const crank = this.crankEl = h('div', 'eh-crank', icon('manija'), (this.crankT = h('span', '', CRANK)));
    this.clock = h('div', 'eh-clock'); this.clock.setAttribute('role', 'timer'); this.clock.setAttribute('aria-label', 'Hora');
    this.thermoN = h('span'); this.thermo = h('div', 'eh-thermo', icon('termo'), this.thermoN); this.thermo.hidden = true;
    this.speedB = this.btn('eh-speed', 'Velocidad', () => { const x = this.speed === 1 ? 2 : 1; this.setSpeed(x); this.cb.onSpeed(x); });
    const pauseB = this.btn('eh-pauseb', 'Pausa', () => this.togglePause(true), icon('pausa'));
    this.hintEl = h('div', 'eh-hint'); this.hintEl.setAttribute('role', 'status');
    this.orderEl = h('div', 'eh-order'); this.orderEl.hidden = true;
    this.pieceEl = h('div', 'eh-piece'); this.statusEl = h('ul', 'eh-status'); this.statusEl.setAttribute('aria-label', 'Lo que hay en la parrilla');
    this.serveB = this.btn('eh-serve', 'Servir en la mesa', () => this.cb.onServe(), swoosh(6), lettering('Servir en la mesa', 16, 6), h('kbd', '', 'Enter')); this.serveB.hidden = true;
    this.subs = h('div', 'eh-subs'); this.hand = h('div', 'eh-hand'); this.hand.setAttribute('role', 'status');
    this.game = h('div', 'eh-game', rail, h('div', 'eh-tr', this.clock, h('div', 'eh-ctl', this.speedB, pauseB), this.thermo, this.statusEl), h('div', 'eh-br', this.fuelBox, crank, vs), this.hintEl, this.hand, this.pieceEl, this.serveB, this.orderEl);
    this.setTool('pinza'); this.setView('parrilla'); this.setClock(0); this.setSpeed(1);
  }
  play(): void {
    this.paused = false; this.el.removeAttribute('data-paused'); this.clearLines(); this.handLeft = 0; this.hand.replaceChildren(); this.hand.classList.remove('on');
    this.setScreen('play');
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }
  setTool(t: Tool): void { for (const [k, b] of this.tools) { const on = k === t; if (on && b.getAttribute('aria-pressed') !== 'true') this.tip(t); b.setAttribute('aria-pressed', String(on)); } }
  /** The first time a tool is picked up it says what to do with the mouse; it goes on its own, or with the next tool. */
  private tip(t: Tool): void {
    this.now1.classList.remove('on'); this.tipLeft = 0; if (this.screen !== 'play' || this.seen.has(t)) return; this.seen.add(t); try { localStorage.setItem(SEEN, JSON.stringify([...this.seen])); } catch { /* private mode */ }
    const T = TOOLS.find((q) => q.id === t)!; this.now1.replaceChildren(h('b', '', `${T.name}: `), T.now); this.now1.classList.add('on'); this.tipLeft = 8000;
  }
  /** The wheel turns the piece while the tongs hold it: the label by the crank says so. */
  holding(on: boolean): void { if (on === this.carrying) return; this.carrying = on; this.crankT.textContent = on ? TURN : CRANK; this.crankEl.classList.toggle('on', on); }
  setView(v: View): void { for (const [k, b] of this.views) b.setAttribute('aria-pressed', String(k === v)); this.fuelBox.hidden = v !== 'brasas'; this.crankEl.hidden = v !== 'parrilla'; }
  /** What is left in the pile; null hides a button. `next` marks the step that is due. */
  fuel(left: Record<Fuel, number | null>, next: Fuel | null): void {
    const k = JSON.stringify(left) + next; if (k === this.fuelK) return; this.fuelK = k;
    for (const [id, { b, n }] of this.fuelB) { const q = left[id]; b.hidden = q === null; n.textContent = q && q < 90 && id !== 'fosforo' ? `×${q}` : q === 0 ? 'no hay más' : ''; b.classList.toggle('next', id === next); b.classList.toggle('out', q === 0); }
  }
  setClock(simSeconds: number): void {
    const m = Math.floor(17 * 60 + 40 + simSeconds / 60) % 1440;
    if (m === this.minute) return;
    this.minute = m;
    this.clock.replaceChildren(lettering(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, 15, 2));
  }
  setThermometer(c: number | null): void {
    const v = c === null ? NaN : Math.round(c);
    if (Object.is(v, this.thermoV)) return;
    this.thermoV = v; this.thermo.hidden = c === null;
    if (c !== null) { this.thermoN.replaceChildren(lettering(`${v}°`, 15, 5)); this.thermo.setAttribute('aria-label', `Centro de la carne: ${v} grados`); }
  }
  setSpeed(x: 1 | 2): void {
    this.speed = x; this.speedB.replaceChildren(lettering('×' + x, 16, 2)); this.speedB.setAttribute('aria-label', x === 1 ? 'Velocidad normal. Tocá para ir al doble' : 'Velocidad doble. Tocá para volver a la normal');
    this.speedB.setAttribute('aria-pressed', String(x === 2));
  }
  hint(text: string | null): void {
    if (text === this.hintT) return;
    this.hintT = text;
    if (text === null) { this.hintEl.classList.remove('on'); return; }
    this.hintEl.replaceChildren(line(90, 6, 2), h('span', '', text), line(90, 6, 4)); this.hintEl.classList.add('on');
  }

  /** Name and state of what the cursor is on. */
  piece(p: PieceInfo | null): void {
    const k = p ? p.name + p.rows.map((r) => r.join()).join() : ''; if (k !== this.pieceK) { this.pieceK = k; this.pieceEl.classList.toggle('on', !!p); if (p) this.pieceEl.replaceChildren(h('b', '', p.name), ...p.rows.map(([a, b, t]) => h('div', 't-' + t, h('i', '', a), h('span', '', b)))); }
    if (p) { this.pieceEl.style.left = `${Math.min(88, Math.max(16, p.x * 100))}%`; this.pieceEl.style.top = `${Math.min(84, Math.max(20, p.y * 100))}%`;
      /* above the cursor it can land on the hint at the top: then it goes below, so both stay readable */
      const e = this.pieceEl; e.classList.remove('below'); if (this.hintEl.classList.contains('on')) { const r = e.getBoundingClientRect(), q = this.hintEl.getBoundingClientRect(); if (r.top < q.bottom + 6 && r.bottom > q.top && r.right > q.left && r.left < q.right) e.classList.add('below'); } }
  }
  /** What is on the grill, one row per kind of cut. */
  status(rows: StatusRow[]): void {
    const k = rows.map((r) => r.name + r.text + r.tone + Math.round(r.k * 25)).join(); if (k === this.statusK) return; this.statusK = k;
    this.statusEl.replaceChildren(...rows.map((r) => { const b = h('div', 'bar'); b.style.setProperty('--k', String(r.k)); return h('li', 't-' + r.tone, h('b', '', r.name), h('span', '', r.text), ...(r.k > 0 ? [b] : [])); }));
  }
  /** Somebody at the table asks for something; every option is a piece of what is on the board. */
  order(o: OrderInfo | null): void {
    this.orderEl.hidden = !o; this.orderIds = o ? o.options.map((q) => q.id) : []; if (!o) return;
    const w = h('div', 'eh-who', lettering(o.who, 16, o.who.length)); w.style.setProperty('--hue', this.hue(o.who));
    this.orderEl.replaceChildren(w, h('p', '', o.text), h('div', 'eh-opts', ...o.options.map((q, i) => this.btn('eh-opt', `Servir ${q.label}, ${q.sub}`, () => this.cb.onOrder(q.id), swoosh(i + 4), h('kbd', '', String(i + 1)), h('span', '', q.label, h('i', '', `${q.sub}${q.left > 1 ? ` · quedan ${q.left}` : ' · la última'}`))))));
    this.live.textContent = `${o.who}: ${o.text}`;
  }
  /** Carrying and serving: the grill's own controls step aside. */
  setServing(on: boolean): void { this.el.toggleAttribute('data-serving', on); }
  /** A spirit level while the board is carried: the bubble runs to the high side, the ring turns red where things start to slide. */
  level(roll: number | null, pitch = 0, slip = 0.12): void {
    if (roll === null) { this.levelEl?.classList.remove('on'); return; }
    if (!this.levelEl) { this.levelEl = h('div', 'eh-burbuja', h('i', ''), h('b', '')); this.levelEl.setAttribute('aria-hidden', 'true'); this.el.append(this.levelEl); }
    const k = 1 / (slip * 1.6), x = Math.max(-1, Math.min(1, -roll * k)), y = Math.max(-1, Math.min(1, -pitch * k)), bad = Math.hypot(roll, pitch) > slip;
    this.levelEl.classList.add('on'); this.levelEl.classList.toggle('mal', bad); (this.levelEl.lastChild as HTMLElement).style.transform = `translate(${(x * 1.9).toFixed(2)}em, ${(y * 1.9).toFixed(2)}em)`;
  }
  private levelEl: HTMLElement | null = null;
  /** Digits choose at the table. */
  orderKey(n: number): boolean { const id = this.orderIds[n - 1]; if (!id) return false; this.cb.onOrder(id); return true; }
  serve(on: boolean): void { this.serveB.hidden = !on; }

  /* ---------------------------------------------------------------- subtitles */
  /** Called as each line goes up on screen (the game makes the speaker mumble it). */
  onLine: ((l: HudLine) => void) | null = null;
  say(l: HudLine): void {
    if (l.interrupt && this.cur) { this.queue = []; this.cur = null; this.gap = 0; this.queue.unshift(l); return this.next(); }
    this.queue.push(l);
    if (this.queue.length > 3) { const i = this.queue.findIndex((q) => !q.replies); this.queue.splice(i < 0 ? 0 : i, 1); }
    if (!this.cur && this.gap <= 0) this.next();
  }
  /** Forgets what is being said and what was waiting: the scene moved on. */
  clearLines(): void { this.queue = []; this.cur = null; this.gap = 0; this.subs.replaceChildren(); this.subs.classList.remove('on'); }
  private next(): void {
    const l = this.queue.shift();
    if (!l) { this.subs.classList.remove('on'); return; }
    this.onLine?.(l);
    const has = !!l.replies?.length;
    this.cur = { l, left: l.ms ?? readMs(l.text) + (has ? 6000 : 0) };
    const noise = l.text.startsWith('(');
    const kids: Node[] = [];
    if (!noise) { const w = h('div', 'eh-who', lettering(l.who, 16, l.who.length)); w.style.setProperty('--hue', this.hue(l.who)); kids.push(w); }
    kids.push(h('p', noise ? 'eh-noise' : '', l.text));
    if (has) kids.push(h('div', 'eh-replies', ...l.replies!.slice(0, 3).map((r, i) => this.btn('eh-reply', r.label, () => this.answer(i), swoosh(i + 5), h('kbd', '', REPLY_KEYS[i]!.toUpperCase()), h('span', '', r.label)))));
    this.subs.replaceChildren(...kids); this.subs.classList.remove('on'); void this.subs.offsetWidth; this.subs.classList.add('on');
    this.live.textContent = noise ? l.text : `${l.who}: ${l.text}`;
  }
  private hue(who: string): string {
    const k = who.toLowerCase();
    return k.includes('vieja') ? '#f0b7a0' : k.includes('viejo') ? '#e9c46f' : k.includes('rub') ? '#f09a5c' : k.includes('abuela') ? '#cfc3ea' : k.includes('tincho') ? '#a9cfe0' : k.includes('caro') ? '#b9d59b' : '#f3e08b';
  }
  private answer(i: number): void {
    const r = this.cur?.l.replies?.[i]; if (!r) return;
    this.cur = null; this.gap = 250; this.subs.classList.remove('on'); this.cb.onReply(r.id);
  }

  handTest(seconds: number): void {
    const n = Math.max(0, Math.round(seconds));
    const head = n === 0 ? 'No aguantaste ni uno' : n >= 10 ? 'Diez segundos, y podías seguir' : `Aguantaste ${n} ${n === 1 ? 'segundo' : 'segundos'}`;
    this.hand.replaceChildren(truco(Math.min(10, n), n > 5 ? 10 : 5, 3), h('div', 'eh-handh', lettering(head, 16, 6)), h('p', '', reading(seconds)));
    this.hand.classList.remove('on'); void this.hand.offsetWidth; this.hand.classList.add('on'); this.handLeft = 4600;
  }

  /* ---------------------------------------------------------------- end */
  verdict(v: Verdict): void {
    this.paused = false; this.el.removeAttribute('data-paused'); this.clearLines(); this.hint(null);
    this.setScreen('verdict');
    const nice = (n: number) => (Math.round(n * 10) / 10).toString().replace('.', ',');
    const rows = v.items.map((it, i) => {
      const n = h('span', 'eh-vn', lettering(String(Math.round(it.score)), 15, i)), t = truco(Math.round(it.score), 10, i + 2); t.style.setProperty('--d', `${0.35 + i * 0.16}s`);
      const li = h('li', it.score < 4 ? 'low' : '', h('div', 'eh-vl', lettering(it.label, 15, i + 3), h('span', 'eh-vs', t, n)), h('p', '', it.note));
      li.setAttribute('aria-label', `${it.label}: ${Math.round(it.score)} de 10. ${it.note}`);
      return li;
    });
    const total = h('div', 'eh-total', ring(), lettering(nice(v.total), 17, 9)); total.setAttribute('aria-label', `Nota final: ${nice(v.total)} de 10`);
    const again = this.btn('eh-item eh-again', v.next ?? 'Otro domingo', () => this.cb.onRestart(true), swoosh(8), lettering(v.next ?? 'Otro domingo', 16, 8));
    const home = this.btn('eh-item eh-again eh-home', 'Volver al inicio', () => this.cb.onTitle(), swoosh(4), lettering('Volver al inicio', 14, 4));
    const h2 = h('h2', 'eh-vh', lettering(v.title ?? 'El vacío del domingo', 15, 5));
    const paper = h('section', 'eh-paper', paperBg(), h('header', '', h2, total), h('ol', 'eh-vi', ...rows), h('blockquote', '', lettering(v.phrase, 15, 11), h('cite', '', v.who)), ...(v.goals?.length ? [h('ul', 'eh-vgoals', ...v.goals.map((g) => h('li', g.done ? (g.fresh ? 'hecho nuevo' : 'hecho') : '', h('i', '', g.done ? '✓' : '○'), h('b', '', g.name), h('span', '', g.fresh ? ' ¡salió!' : g.done ? '' : `: ${g.how}`))))] : []), ...(v.tip ? [h('p', 'eh-tip', h('b', '', 'Para la próxima: '), v.tip)] : []), ...(v.news ? [h('p', 'eh-news', v.news)] : []), h('div', 'eh-after', again, home));
    paper.setAttribute('aria-label', 'Veredicto de la familia');
    this.stage.className = 'eh-stage eh-end';
    this.stage.append(paper);
    if (v.applause) this.stage.append(h('div', 'eh-applause', lettering('¡Un aplauso', 18, 2), lettering('para el asador!', 18, 6), filete()));
    this.fit(); this.menuAt = performance.now(); this.focusOn(again);
  }

  /* ---------------------------------------------------------------- state */
  private togglePause(p: boolean): void { this.pause(p); this.cb.onPause(p); }
  pause(p: boolean): void {
    if (p === this.paused || this.screen !== 'play') return;
    this.paused = p;
    if (p) { this.el.dataset.paused = ''; this.pauseMenu(); }
    else { this.away = false; this.el.removeAttribute('data-paused'); this.menuBack = null; this.stage.className = 'eh-stage'; this.stage.replaceChildren(); if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); }
  }
  error(text: string): void {
    this.setScreen('error');
    this.stage.className = 'eh-stage eh-err';
    const box = h('div', 'eh-col', h('h2', 'eh-h', lettering('Se pudrió todo', 17, 4)), h('p', 'eh-lead', text), h('nav', 'eh-menu', this.menuItem('Probar de nuevo', () => location.reload())));
    box.setAttribute('role', 'alert'); this.stage.append(box); this.focusFirst();
  }
  hidden(b: boolean): void { this.el.classList.toggle('eh-off', b); }
  /** The express run draws its own controls: the long game's rail, panels, hints and subtitles step aside; the menus stay. */
  express(b: boolean): void { this.el.classList.toggle('eh-express', b); }
  dispose(): void { window.clearInterval(this.timer); window.removeEventListener('keydown', this.onKey, true); window.removeEventListener('blur', this.onAway); window.removeEventListener('focus', this.onBack); document.removeEventListener('visibilitychange', this.onHide); window.removeEventListener('resize', this.onSize); this.el.remove(); }

  private get inMenu(): boolean { return this.paused || this.screen === 'title' || this.screen === 'verdict' || this.screen === 'error'; }
  private key(e: KeyboardEvent): void {
    if (/^F\d/.test(e.key) || shortcut(e)) return;
    if (this.inMenu) {
      // a key held from the game must not press a button that has just appeared
      if ((e.key === 'Enter' || e.key === ' ') && (e.repeat || performance.now() - this.menuAt < 400)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      e.stopImmediatePropagation();                    // game shortcuts stay asleep; native focus/enter/slider keys still work
      if (e.key === 'Escape' && this.menuBack && !e.repeat && performance.now() - this.menuAt > 80) { e.preventDefault(); this.menuBack(); return; }
      const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (d) {
        e.preventDefault();
        const all = [...this.stage.querySelectorAll<HTMLElement>('.eh-btn')], i = all.indexOf(document.activeElement as HTMLElement);
        all[(i + d + all.length) % all.length]?.focus();
      }
      return;
    }
    if (this.screen === 'play' && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) { this.togglePause(true); this.menuAt = performance.now(); } return; }
    if (this.screen === 'play' && this.cur?.l.replies && !e.repeat) {
      const i = REPLY_KEYS.indexOf(keyOf(e));
      if (i >= 0 && i < this.cur.l.replies.length) { e.preventDefault(); e.stopImmediatePropagation(); this.answer(i); }
    }
  }
  private tick(): void {
    const now = performance.now(), dt = Math.min(250, now - this.last); this.last = now;
    if (this.screen === 'loading' && !this.loadFixed && (this.loadT += dt) > 2400) {
      this.loadT = 0; this.loadI = (this.loadI + 1) % LOADING.length;
      const p = this.stage.querySelector('.eh-loadtext') as HTMLElement | null; if (p) p.textContent = LOADING[this.loadI]!;
    }
    if ((this.screen !== 'play' && this.screen !== 'verdict') || this.paused || this.el.classList.contains('eh-off')) return;
    if (this.tipLeft > 0 && (this.tipLeft -= dt) <= 0) this.now1.classList.remove('on');
    if (this.handLeft > 0 && (this.handLeft -= dt) <= 0) this.hand.classList.remove('on');
    if (this.cur) { if ((this.cur.left -= dt) <= 0) { this.cur = null; this.gap = 200; this.subs.classList.remove('on'); } }
    else if (this.gap > 0) this.gap -= dt;
    else if (this.queue.length) this.next();
  }
}

/** Butcher's paper: torn lower edge, folds and a couple of honest grease stains. */
function paperBg(): SVGSVGElement {
  const s = svgEl('svg', { viewBox: '0 0 1000 1000', preserveAspectRatio: 'none', class: 'eh-paperbg', 'aria-hidden': 'true' });
  const pts: Pt[] = [], j = (i: number, k: number, a: number) => (hash3(i, k, 4, 21) - 0.5) * a;
  for (let i = 0; i <= 26; i++) pts.push([12 + i * 37.6, 9 + j(i, 0, 3)]);
  for (let i = 1; i <= 26; i++) pts.push([990 + j(i, 1, 4), 9 + i * 37]);
  for (let i = 1; i <= 60; i++) pts.push([990 - i * 16.3, 980 + j(i, 2, 15) + 6 * Math.sin(i * 0.5)]);
  for (let i = 1; i <= 26; i++) pts.push([12 + j(i, 3, 4), 975 - i * 37]);
  const d = 'M' + pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'Z';
  s.innerHTML = `<defs><linearGradient id="eh-pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3e7cb"/><stop offset=".55" stop-color="#ead9b4"/><stop offset="1" stop-color="#d9c396"/></linearGradient>
<radialGradient id="eh-pr"><stop offset="0" stop-color="#8a5a22" stop-opacity=".2"/><stop offset=".82" stop-color="#8a5a22" stop-opacity=".16"/><stop offset=".93" stop-color="#7a4a18" stop-opacity=".27"/><stop offset="1" stop-color="#7a4a18" stop-opacity="0"/></radialGradient>
<filter id="eh-pn" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".035 .4" numOctaves="3" seed="4"/><feColorMatrix values="0 0 0 0 .42  0 0 0 0 .27  0 0 0 0 .1  0 0 0 .55 -.2"/></filter><clipPath id="eh-pc"><path d="${d}"/></clipPath></defs>
<g clip-path="url(#eh-pc)"><rect width="1000" height="1000" fill="url(#eh-pg)"/><rect width="1000" height="1000" filter="url(#eh-pn)" opacity=".5"/>
<ellipse cx="905" cy="800" rx="120" ry="82" fill="url(#eh-pr)"/><ellipse cx="800" cy="905" rx="52" ry="33" fill="url(#eh-pr)"/><ellipse cx="70" cy="560" rx="74" ry="50" fill="url(#eh-pr)"/>
<path d="M0 498L1000 503L1000 509L0 505Z" fill="#fff" opacity=".28"/><path d="M0 505L1000 509L1000 513L0 508Z" fill="#6b4517" opacity=".2"/></g>`;
  return s;
}
