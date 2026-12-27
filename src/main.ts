import { SHOTS } from './gameplay/rig';
import { Vector3 } from 'three/webgpu';
import { View } from './render/view';
import type { Quality } from './render/post';
import { SimClient } from './sim/client';
import { AudioEngine } from './audio/engine';
import { Hud, type Verdict, type View as ViewName, type Tool } from './ui/hud';
import { Game } from './gameplay/game';
import { Overlay } from './debug/overlay';
import { Governor, firstPreset, type Preset, type State } from './render/calidad';
import { cardOf, hardware } from './render/placa';
import { Medidor, notice } from './ui/medidor';
import { Post } from './render/post';
import { FIREBOX } from './config/layout';
import { onlyOne } from './gameplay/cuts';
import { LEVELS, finish, orderFor, parse, title as famed, type Career } from './gameplay/career';
import { CUT_KINDS, type CutKind, type FuelLoad, type Piece } from './shared/cuts';
import type { SimPreset, Snapshot } from './shared/protocol';
import { ShopView } from './shop/view';
import { ShopGame } from './shop/game';
import { NO_MEMORY, type Purchase, type ShopMemory, type ShopSfx } from './shop/types';
import type { OneShot } from './audio/engine';

/* URL (debug): ?estado=crudo|mitad|listo|quemado|llamarada  &corte=vacio|chorizo|... (one piece only)  &camara=parrilla|brasas|tabla|titulo|corte  &calidad=  &semilla=
   &webgl=1  &debug=1  &limpio=1 (no HUD)  &captura=1 (frame-exact stepping through window.asador) */
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } }, write = (k: string, v: unknown): void => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const P = new URLSearchParams(location.search), canvas = document.getElementById('escena') as HTMLCanvasElement, ui = document.getElementById('ui')!;
const capture = P.has('captura'), fixed = P.get('semilla'); let seed = +(fixed ?? (capture ? 7 : 1 + Math.floor(Math.random() * 9999)));

const solo = P.get('corte') as CutKind | null, order = (): Piece[] => (solo && CUT_KINDS.includes(solo) ? onlyOne(solo, seed) : orderFor(LEVELS[career.at]!, seed));
const SAVE = 'asador.carrera'; let career: Career = parse(capture && !P.has('nivel') ? null : read(SAVE)); if (P.has('nivel')) career.at = career.open = Math.max(0, Math.min(LEVELS.length - 1, +(P.get('nivel') ?? 1) - 1));

// ?prendido=1 starts with the fire already going
const hearth: { lit?: boolean; fuel?: FuelLoad } = P.has('prendido') ? {} : { lit: false, fuel: { logs: 10, wood: 'quebracho', paper: 4, kindling: 4, charcoalKg: 0 } };

/** What Cacho remembers between Sundays. */
const NOTEBOOK = 'asador.cacho', remembered = (): ShopMemory => { try { return { ...NO_MEMORY, ...(JSON.parse(read(NOTEBOOK) ?? '{}') as Partial<ShopMemory>) }; } catch { return NO_MEMORY; } };
/** Sounds of the shop that go by another name in the engine. The rest share the name; what has none stays silent. */
const SHOP_SOUND: Partial<Record<ShopSfx, [OneShot, number]>> = { golpe_tabla: ['leno', 0.5], agarrar: ['apoyar', 0.35], dejar: ['apoyar', 0.6], tiza: ['sal', 0.5], ...Object.fromEntries((['cuchillo', 'timbre', 'cortina', 'papel', 'bolsa', 'sierra', 'balanza', 'plata', 'gato', 'paso'] as const).map((k) => [k, [k, 1]])) };

/** What "automática" learnt on this machine: card, preset and how far it had to give in. A different card starts over. */
const LEARNT = 'asador.auto', learnt = (gpu: string): { preset: Preset; state?: State } | null => { try { const o = JSON.parse(read(LEARNT) ?? 'null') as { gpu: string; preset: Preset; state?: State } | null; return o && o.gpu === gpu && ['baja', 'media', 'alta'].includes(o.preset) ? o : null; } catch { return null; } };

async function boot(): Promise<void> {
  let pieces = order();
  let game: Game | null = null, audio: AudioEngine | null = null, view: View, sim: SimClient, snap: Snapshot;
  const hud = new Hud(ui, {
    onPlay: (direct) => { audio ??= AudioEngine.live(); void audio.resume(); audio.setVolume(hud.settings.volumen > 1 ? hud.settings.volumen / 100 : hud.settings.volumen); if (!game) return; game.audio = audio; if (!direct) void visit(); else if (stale) void restart(null); else game.start(); },
    onTool: (t) => game?.setTool(t), onView: (v) => game?.setView(v),
    onPause: (p) => { if (game) { game.paused = p; hud.pause(p); audio?.setMuted(p); } }, onSpeed: (x) => game?.setSpeed(x), onRestart: (shop) => { void (shop ? visit() : restart()); },
    onSetting: (k, v) => { if (k === 'volumen') audio?.setVolume(+v > 1 ? +v / 100 : +v); if (k === 'sensibilidad' && game) game.rig.sens = +v > 3 ? +v / 50 : +v; if (k === 'medidor') meter.show(v === 'si'); },
    onLevel: (i) => { if (i > career.open || i === career.at) return; career = { ...career, at: i }; write(SAVE, career); shown(); stale = true; },
    onReply: (id) => game?.reply(id), onFuel: (f) => game?.fuel(f), onOrder: (id) => game?.serveTo(id), onServe: () => game?.serve(),
  });
  /** The piece on the counter behind the title belongs to another table: lay it again before cooking. */
  let stale = false;
  const shown = (): void => { hud.career = { at: career.at, fame: famed(career.fame), levels: LEVELS.map((l, i) => ({ name: l.name, brief: l.brief, best: career.best[i]!, open: i <= career.open })) }; };
  const table = () => { const at = career.at, L = LEVELS[at]!; return [L, (v: Verdict): Verdict => { const o = finish(career, at, v.total); career = o.career; write(SAVE, career); shown(); return { ...v, title: L.name, news: o.news, next: o.opened ? 'El que sigue' : 'Otro domingo' }; }] as const; };
  shown();
  let dead = false; const die = (why: string): void => { if (dead) return; dead = true; audio?.setMuted(true); hud.error(why); };
  /** A new run in place: fresh fire and meat, same compiled picture. */
  const restart = async (bought: Purchase | null = lastBuy): Promise<void> => {
    if (!game) return; if (!fixed && !capture && !bought) seed = 1 + Math.floor(Math.random() * 9999); lastBuy = bought;
    game.dispose(); game.paused = true; pieces = bought?.pieces.length ? bought.pieces : order(); view.setPieces(pieces); sim.send({ t: 'init', seed, preset: 'inicio', pieces, ...hearth, ...(bought ? { lit: false, fuel: bought.fuel } : {}) });
    const s = await sim.step(0); s.events = []; snap = s; game = new Game(view, sim, hud, seed, pieces, ...table()); stale = false; game.bind(canvas); game.adopt(s, 'inicio'); game.audio = audio; game.rig.sens = hud.settings.sensibilidad; view.apply(s); audio?.setMuted(false); game.start(); game.rig.snap();
    if (bought && !bought.pieces.length) game.note('Volviste sin carne. Por suerte tu suegro trajo la suya, y lo va a contar toda la vida.');
    else if (bought && !bought.extras.sal) game.note('Te olvidaste la sal. Te prestó la vecina, y ya lo sabe todo el barrio.');
  };
  /** Saturday at Don Cacho's: whatever goes into the bag is what there is to cook. The stage is built on the first visit and kept. */
  let lastBuy: Purchase | null = null, shopView: ShopView | null = null, shop: ShopGame | null = null, visiting = false;
  const visit = async (): Promise<Purchase | null> => {
    if (visiting || !game) return null; visiting = true; game.paused = true; audio?.setMuted(true); if (!fixed && !capture) seed = 1 + Math.floor(Math.random() * 9999);
    try {
      const why = 'Don Cacho está levantando la persiana...', memory = { ...remembered(), fame: career.fame }; hud.loading(0, why); await new Promise((r) => setTimeout(r, 30));
      if (shopView) shopView.restock(seed); else shopView = await ShopView.create(view.renderer, view.mats, quality, { seed, memory, budget: LEVELS[career.at]!.budget, guests: LEVELS[career.at]!.guests, onProgress: (p) => hud.loading(p, why) });
      view.post.rest(); resize(); hud.hidden(true); audio?.setMuted(false);
      shop = new ShopGame(shopView, ui, (n, x, y, z, g) => { const s = SHOP_SOUND[n]; if (s) audio?.play(s[0], x, y, z, s[1] * g); }, { seed, quality, memory, budget: LEVELS[career.at]!.budget, guests: LEVELS[career.at]!.guests }); shop.bind(canvas);
      const buy = await shop.done, m = shop.memory(); write(NOTEBOOK, m);
      hud.loading(0.9, 'Volviendo a casa con la bolsa...'); hud.hidden(false); shop.dispose(); shop = null; shopView.post.rest(); await new Promise((r) => setTimeout(r, 30));
      await restart(buy); return buy;
    } finally { visiting = false; }
  };
  let resize = (): void => {}; hud.loading(0);
  const SCALE: Record<Quality, number> = { alta: 1.25, media: 1, baja: 0.75 }, hw = hardware(), auto = !P.has('calidad') && hud.settings.calidad === 'auto', was = learnt(hw.gpu), pick: Preset = was?.preset ?? firstPreset(hw).preset, quality = (P.get('calidad') ?? (auto ? pick : hud.settings.calidad)) as Quality;
  const scaleMax = capture ? 1 : Math.min(SCALE[quality], Math.max(0.5, devicePixelRatio)), start: State = auto && was?.state ? { scale: Math.min(scaleMax, Math.max(0.5, was.state.scale)), level: was.state.level } : { scale: scaleMax, level: 0 }; let scale = start.scale;
  const again = (to?: Quality): void => { if (to) { if (auto) write(LEARNT, { gpu: hw.gpu, preset: to }); else hud.set('calidad', to); } const u = new URL(location.href), kept = read('el-asador.ajustes') !== null || auto && read(LEARNT) !== null; if (kept) u.searchParams.delete('calidad'); else u.searchParams.set('calidad', to ?? (hud.settings.calidad === 'auto' ? pick : hud.settings.calidad)); if (u.href === location.href) location.reload(); else location.replace(u); };
  hud.quality = { loaded: quality, auto: pick, reload: () => again() }; const drawn = { d: 0, t: 0 };
  const meter = new Medidor(ui, () => { const c = view ? cardOf(view.renderer.backend) : { name: hw.gpu, api: 's/d' }; return { gpu: c.name, api: c.api, quality, auto, scale, level: view?.post?.level ?? 0, width: canvas.width, height: canvas.height, draws: drawn.d, triangles: drawn.t }; }); if (!capture) meter.show(hud.settings.medidor === 'si');
  window.addEventListener('keydown', (e) => { if (e.key !== 'F3') return; e.preventDefault(); if (!e.repeat) { const on = !meter.on; hud.set('medidor', on ? 'si' : 'no'); } });
  const preset = (P.get('estado') ?? 'inicio') as SimPreset, simP = SimClient.create(seed, preset, preset === 'inicio' ? { pieces, ...hearth } : { pieces });
  view = await View.create(canvas, { quality, pieces, forceWebGL: P.has('webgl'), onProgress: (p) => hud.loading(p), onLost: () => die('La placa de video se quedó sin fuego. Recargá y arrancamos de nuevo.') });
  sim = await simP; hud.loading(0.85); sim.onFail = () => die('Se cortó la cocción: algo falló en la simulación.');
  snap = await sim.step(1);
  resize = () => { view.resize(innerWidth, innerHeight, scale); shopView?.resize(innerWidth, innerHeight, scale); }; resize(); addEventListener('resize', () => resize());
  game = new Game(view, sim, hud, seed, pieces, ...table()); game.bind(canvas); game.adopt(snap, preset); game.rig.sens = hud.settings.sensibilidad;
  view.apply(snap); view.vfx.wind.set(-0.10, 0, 0.05);
  if (!capture) { hud.loading(0.92); await view.post.compile().catch(() => undefined); }
  const over = P.has('debug') ? new Overlay(view.renderer) : null;
  const cam = P.get('camara'); if (cam) { game.rig.shot = cam as ViewName; game.rig.snap(); }

  const counted = (f: () => void): void => { const i = view.renderer.info.render, d = i.drawCalls, t = i.triangles; f(); drawn.d = i.drawCalls - d; drawn.t = i.triangles - t; };
  const draw = (dt: number, s: Snapshot, fresh: boolean) => { game!.update(dt, s, fresh); counted(() => view.render(dt, game!.time, s)); if (fresh) s.events = []; };
  if (capture) {
    // frame-exact path for tools/: the sim, the game and the picture advance only when asked to
    Object.assign(window, { asador: { get game() { return game; }, get shop() { return shop; }, meter, view, sim, hud, restart, visit, frame: async (dt: number, picture = true) => { if (shop && shopView) { shop.update(dt); if (picture) shopView.render(dt); else shopView.update(dt); await view.finish(); await new Promise((r) => requestAnimationFrame(r)); return true; }  snap = await sim.step(game!.phase === 'titulo' ? 0 : Math.max(1, Math.round(dt * 60))); if (!picture) { game!.update(dt, snap, true); snap.events = []; view.camera.updateMatrixWorld(); return true; } view.apply(snap); draw(dt, snap, true); await view.finish(); await new Promise((r) => requestAnimationFrame(r)); return true; }, snapshot: () => snap, preset: async (name: SimPreset) => { for (const m of view.meats.values()) m.setCut(null); sim.send({ t: 'preset', preset: name }); snap = await sim.step(1); game!.adopt(snap, name); view.apply(snap); }, camera: (c: ViewName) => { game!.rig.shot = c; game!.rig.snap(); }, look: (p: [number, number, number], t: [number, number, number], fov = 40) => { Object.assign(SHOTS.libre, { p, t, fov }); game!.rig.shot = 'libre'; game!.rig.snap(); } } });
    if (P.has('limpio')) hud.hidden(true); if (!cam && preset === 'inicio') hud.title(); Object.assign(window, { listo: true }); return;
  }
  let last = performance.now(), acc = 0, busy = false, fresh = false, simMs = 0;
  hud.title(); if (P.has('limpio')) hud.hidden(true);
  let wait = 0; const dir = new Vector3();
  const loop = (now: number) => {
    requestAnimationFrame(loop); const ms = now - last, dt = Math.min(0.05, ms / 1000); last = now; const t0 = performance.now();
    if (dead) return; if (visiting) { acc = 0; wait = 0; if (shop && shopView) { const c = shopView.camera, d = c.getWorldDirection(dir); audio?.setListener(c.position.x, c.position.y, c.position.z, d.x, d.y, d.z); shop.update(dt); counted(() => shopView!.render(dt)); adapt(ms); } else gov.reset(); return; }
    if (!game!.paused && game!.phase !== 'titulo') acc = Math.min(acc + dt * 60, 12); // the fire waits for the player
    wait = busy ? wait + dt : 0; if (wait > 10) { die('La simulación dejó de contestar. Probá de nuevo.'); return; }
    if (!busy && acc >= 1) { const n = Math.floor(acc); acc -= n; busy = true; const s0 = performance.now(); void sim.step(n).then((s) => { snap = s; busy = false; fresh = true; simMs = (performance.now() - s0) / n; view.apply(s); audio?.update(s, audio.ctx.currentTime); }); }
    const st = over?.begin() ?? false; draw(game!.paused ? 0 : dt, snap, fresh); fresh = false; over?.sample(); over?.end(st);
    over?.frame(dt, performance.now() - t0, simMs, scale);
    adapt(ms);
  };
  /** Automatic picture: the decisions are in render/calidad.ts, here they are carried out. A preset chosen by hand only gives way in sharpness. */
  const posts = (): Post[] => (shopView ? [view.post, shopView.post] : [view.post]), LOWER: Partial<Record<Quality, Quality>> = { alta: 'media', media: 'baja' };
  const gov = new Governor(start, { min: Math.min(0.5, scaleMax), max: scaleMax, levels: auto ? Post.LIGHTER.length : 0 }), set = (s: State): void => { const sharp = s.scale !== scale; scale = s.scale; for (const p of posts()) p.level = s.level; view.gate.calm = s.level > 0; if (sharp) resize(); };
  document.addEventListener('visibilitychange', () => gov.reset()); addEventListener('resize', () => gov.reset()); set(start);
  const adapt = (ms: number): void => {
    meter.frame(ms); if (document.hidden) return; for (const p of posts()) if (p.level !== gov.state.level) p.level = gov.state.level; const v = gov.frame(ms); if (v.do === 'nada') return; if (v.do === 'cambiar') { set(v.state); if (auto) write(LEARNT, { gpu: hw.gpu, preset: quality, state: v.state }); return; }
    const to = LOWER[quality]; if (to) notice(ui, `En esta máquina la imagen ${quality} va a los tirones. ¿La pasamos a ${to}? Se recarga el juego y el asado arranca de nuevo.`, [`Pasar a ${to}`, () => again(to)], ['Seguir así']); else notice(ui, 'Esta máquina va justa y la imagen ya está en lo mínimo. Cerrar otras pestañas puede ayudar.', ['Listo']);
  };
  requestAnimationFrame(loop);
}
boot().catch((e: unknown) => { console.error(e); const d = document.createElement('div'); d.className = 'fatal'; d.textContent = 'Se apagó el fuego: tu navegador no pudo arrancar los gráficos. Probá con Chrome o Edge actualizados y con la aceleración por hardware activada.'; ui.replaceChildren(d); });
void FIREBOX; export type { Tool };
