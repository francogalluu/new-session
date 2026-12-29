import { SHOTS } from './gameplay/rig';
import { Vector3 } from 'three/webgpu';
import { View } from './render/view';
import type { Quality } from './render/post';
import { SimClient } from './sim/client';
import { AudioEngine } from './audio/engine';
import { Hud, type Verdict, type View as ViewName, type Tool } from './ui/hud';
import { entry } from './ui/celular';
import { calm } from './ui/teclas';
import { Game } from './gameplay/game';
import { Express, expressOrder } from './gameplay/express';
import { afterRun, LAST, readProgress, saveProgress, sunday } from './gameplay/domingos';
import { Overlay } from './debug/overlay';
import { FIREBOX } from './config/layout';
import { onlyOne } from './gameplay/cuts';
import { showOf } from './gameplay/tables';
import { datoOf } from './shop/dato';
import { LEVELS, finish, goalsOf, greeting, orderFor, parse, title as famed, type Career } from './gameplay/career';
import { CUT_KINDS, type CutKind, type FuelLoad, type Piece } from './shared/cuts';
import type { SimPreset, Snapshot } from './shared/protocol';
import { ShopView } from './shop/view';
import { ShopGame } from './shop/game';
import { parseMemory, type Purchase, type ShopMemory, type ShopSfx } from './shop/types';
import type { OneShot } from './audio/engine';
import { goLight, light } from './render/ligero';
import { Pace, sizes } from './render/ritmo';

/* URL (debug): ?estado=crudo|mitad|listo|quemado|llamarada  &corte=vacio|chorizo|... (one piece only)  &camara=parrilla|brasas|tabla|titulo|corte  &calidad=  &semilla=
   &webgl=1  &debug=1  &limpio=1 (no HUD)  &captura=1 (frame-exact stepping through window.asador) */
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } }, write = (k: string, v: unknown): void => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const P = new URLSearchParams(location.search), canvas = document.getElementById('escena') as HTMLCanvasElement, ui = document.getElementById('ui')!;
const capture = P.has('captura'), fixed = P.get('semilla'); let seed = +(fixed ?? (capture ? 7 : 1 + Math.floor(Math.random() * 9999)));

const solo = P.get('corte') as CutKind | null, order = (): Piece[] => (solo && CUT_KINDS.includes(solo) ? onlyOne(solo, seed) : orderFor(LEVELS[career.at]!, seed));
/** The picture size this phone settled on last time. */ const PACE = 'asador.ritmo';
/** The express Sundays: ?domingo=N plays that Sunday and keeps nothing; a capture plays the third and keeps nothing. */
const pinned = P.has('domingo') || capture, store = pinned || typeof localStorage === 'undefined' ? null : localStorage, progress = readProgress(store); if (pinned) progress.level = Math.max(1, Math.min(LAST, +(P.get('domingo') ?? 3) || 3));
const SAVE = 'asador.carrera'; let career: Career = parse(capture && !P.has('nivel') && !P.has('guardado') ? null : read(SAVE)); if (P.has('nivel')) career.at = career.open = Math.max(0, Math.min(LEVELS.length - 1, +(P.get('nivel') ?? 1) - 1));

// ?prendido=1 starts with the fire already going
/** Some tables open with the embers ready (somebody came early); the rest with a cold hearth to light. */
const hearthFor = (at: number): { lit?: boolean; ready?: boolean; fuel?: FuelLoad } => P.has('prendido') ? {} : showOf(LEVELS[at]!.id).opening === 'brasas' ? { ready: true } : { lit: false, fuel: { logs: 10, wood: 'quebracho', paper: 4, kindling: 4, charcoalKg: 0 } };

/** What Cacho remembers between Sundays. */
const NOTEBOOK = 'asador.cacho', remembered = (): ShopMemory => parseMemory(read(NOTEBOOK));
/** Sounds of the shop that go by another name in the engine. The rest share the name; what has none stays silent. */
const SHOP_SOUND: Partial<Record<ShopSfx, [OneShot, number]>> = { golpe_tabla: ['leno', 0.5], agarrar: ['apoyar', 0.35], dejar: ['apoyar', 0.6], tiza: ['sal', 0.5], ...Object.fromEntries((['cuchillo', 'timbre', 'cortina', 'papel', 'bolsa', 'sierra', 'balanza', 'plata', 'gato', 'paso'] as const).map((k) => [k, [k, 1]])) };

async function boot(): Promise<void> {
  const how = !capture || P.has('puerta') ? await entry(ui) : 'normal', celu = how === 'express'; if (how !== 'normal') P.set('calidad', 'baja');   // a phone is asked before anything heavy loads
  /* the express asado with a finger: the light load, and the sound opened by the tap that came in (a phone only allows it there) */
  let live: AudioEngine | null = null; if (celu) { goLight(Math.random, sunday(progress.level).guests); try { live = AudioEngine.live(); live.setMuted(true); } catch { /* silent, but it plays */ } }
  let pieces = celu ? expressOrder(seed) : order();
  let game: Game | null = null, audio: AudioEngine | null = live, view: View, sim: SimClient, snap: Snapshot;
  const hud = new Hud(ui, {
    onPlay: (direct) => { audio ??= AudioEngine.live(); void audio.resume(); audio.setVolume(hud.settings.volumen > 1 ? hud.settings.volumen / 100 : hud.settings.volumen); if (!game) return; game.audio = audio; if (!direct) void visit(); else if (stale) void restart(null); else { game.start(); game.note(greeting(LEVELS[career.at]!)); } },
    onTool: (t) => game?.setTool(t), onView: (v) => game?.setView(v),
    onPause: (p) => { if (game) { game.paused = p; hud.pause(p); audio?.setMuted(p); if (celu && !p) { void audio?.resume(); pace?.rest(); } } }, onSpeed: (x) => game?.setSpeed(x), onRestart: (shop) => { void (xp ? express() : shop ? visit() : restart()); },
    onSetting: (k, v) => { if (k === 'volumen') audio?.setVolume(+v > 1 ? +v / 100 : +v); if (k === 'sensibilidad' && game) game.rig.sens = +v > 3 ? +v / 50 : +v; if (k === 'calidad' && !celu) { scaleMax = SCALE[v as Quality]; scale = Math.min(scale, scaleMax); resize(); } },
    onLevel: (i) => { if (i > career.open || i === career.at) return; career = { ...career, at: i }; write(SAVE, career); shown(); stale = true; },
    onReply: (id) => game?.reply(id), onFuel: (f) => game?.fuel(f), onOrder: (id) => game?.serveTo(id), onServe: () => game?.askServe(), onTitle: () => { leaveExpress(); void restart(null, false); }, onExpress: () => { audio ??= AudioEngine.live(); void audio.resume(); audio.setVolume(hud.settings.volumen > 1 ? hud.settings.volumen / 100 : hud.settings.volumen); void express(); },
  });
  hud.expressRecord(progress);
  if (live) live.setVolume(hud.settings.volumen);
  /** The piece on the counter behind the title belongs to another table: lay it again before cooking. */
  let stale = false;
  const shown = (): void => { hud.career = { at: career.at, fame: famed(career.fame), levels: LEVELS.map((l, i) => ({ name: l.name, brief: `${l.brief} ${showOf(l.id).tag}`, best: career.best[i]!, open: i <= career.open, goals: goalsOf(i).map((g, k) => ({ name: g.name, how: g.how, done: !!((career.goals[i] ?? 0) & (1 << k)) })) })) }; };
  const table = () => { const at = career.at, L = LEVELS[at]!; return [L, (v: Verdict): Verdict => { const o = finish(career, at, v.total, v.facts); career = o.career; write(SAVE, career); shown(); return { ...v, title: L.name, news: o.news, goals: o.goals, next: o.opened ? 'El que sigue' : 'Otro domingo' }; }] as const; };
  shown();
  let dead = false; const die = (why: string): void => { if (dead) return; dead = true; audio?.setMuted(true); hud.error(why); };
  let laying = false;   // a double click must not lay two tables
  /** A new run in place: fresh fire and meat, same compiled picture. */
  const restart = async (bought: Purchase | null = lastBuy, go = true): Promise<void> => {
    if (!game || laying) return; laying = true; if (!fixed && !capture && !bought) seed = 1 + Math.floor(Math.random() * 9999); lastBuy = bought;
    game.dispose(); game.paused = true; pieces = bought?.pieces.length ? bought.pieces : celu ? expressOrder(seed) : order(); view.setPieces(pieces); const h = celu ? { ready: true } as ReturnType<typeof hearthFor> : hearthFor(career.at); sim.send({ t: 'init', seed, preset: 'inicio', pieces, ...h, ...(bought ? { fuel: bought.fuel, ...(h.lit === false ? { lit: false } : {}) } : {}) });
    const s = await sim.step(0); laying = false; s.events = []; snap = s; game = new Game(view, sim, hud, seed, pieces, ...table()); stale = false; game.bind(canvas); game.adopt(s, 'inicio'); game.audio = audio; game.rig.sens = hud.settings.sensibilidad; view.apply(s); audio?.setMuted(false); if (!go) { game.rig.snap(); hud.title(); return; } game.start(); game.rig.snap();
    const dato = bought ? datoOf(LEVELS[career.at]!.id) : null; if (bought && dato) game.dato = { label: dato.label, met: dato.met(bought) }; const extra = `${bought?.yapa ? ' Don Cacho te tiró un chorizo de yapa.' : ''}${game.dato?.met ? ' Y seguiste su dato.' : ''}`;
    if (bought && !bought.pieces.length) game.note('Volviste sin carne. Por suerte tu suegro trajo la suya, y lo va a contar toda la vida.');
    else if (bought && !bought.extras.sal) game.note('Te olvidaste la sal. Te prestó la vecina, y ya lo sabe todo el barrio.');
    else { const left = goalsOf(career.at).filter((_, k) => !((career.goals[career.at] ?? 0) & (1 << k))).map((g) => g.name.toLowerCase()); game.note(greeting(LEVELS[career.at]!) + extra + (left.length ? ` La mesa también pide: ${left.join(', ')}.` : ''), 9); }
  };
  /** The express run: a fresh fire with embers ready, a few pieces, and the run's own director on top of the game. */
  let xp: Express | null = null;
  const leaveExpress = (): void => { if (!xp) return; xp.dispose(); xp = null; hud.express(false); stale = true; };
  const express = async (): Promise<void> => {
    if (!game || laying) return; laying = true; if (!fixed && !capture) seed = 1 + Math.floor(Math.random() * 9999); leaveExpress();
    game.dispose(); game.paused = true; pieces = expressOrder(seed, progress.level); view.setPieces(pieces); sim.send({ t: 'init', seed, preset: 'inicio', pieces, ready: true });
    const s = await sim.step(0); laying = false; s.events = []; snap = s; game = new Game(view, sim, hud, seed, pieces, { target: 'punto', hurry: 1, guests: 4 }); game.bind(canvas); game.adopt(s, 'inicio'); game.audio = audio; game.rig.sens = hud.settings.sensibilidad; view.apply(s); audio?.setMuted(false);
    game.rig.tall = celu; game.start(); game.rig.snap(); hud.express(true); stale = true;
    xp = new Express(game.host(), seed, ui, () => void express(), () => { leaveExpress(); void restart(null, false); }, celu ? () => hud.askPause() : null, sunday(progress.level),
      (total, stars) => { const r = afterRun(progress, total, stars); saveProgress(store, progress); hud.expressRecord(progress); return { record: r.record, best: progress.best, news: r.news }; }); game.x = xp; pace?.rest();
  };
  /** Saturday at Don Cacho's: whatever goes into the bag is what there is to cook. The stage is built on the first visit and kept. */
  let lastBuy: Purchase | null = null, shopView: ShopView | null = null, shop: ShopGame | null = null, visiting = false;
  const visit = async (): Promise<Purchase | null> => {
    if (visiting || !game) return null; visiting = true; game.paused = true; audio?.setMuted(true); if (!fixed && !capture) seed = 1 + Math.floor(Math.random() * 9999);
    try {
      const why = 'Don Cacho está levantando la persiana...', memory = { ...remembered(), fame: career.fame }; hud.loading(0, why); await new Promise((r) => setTimeout(r, 30));
      if (shopView) shopView.restock(seed); else shopView = await ShopView.create(view.renderer, view.mats, quality, { seed, memory, budget: LEVELS[career.at]!.budget, guests: LEVELS[career.at]!.guests, onProgress: (p) => hud.loading(p, why) });
      resize(); hud.hidden(true); audio?.setMuted(false);
      shop = new ShopGame(shopView, ui, (n, x, y, z, g) => { const s = SHOP_SOUND[n]; if (s) audio?.play(s[0], x, y, z, s[1] * g); }, { seed, quality, memory, budget: LEVELS[career.at]!.budget, guests: LEVELS[career.at]!.guests, table: LEVELS[career.at]!.id }); shop.bind(canvas);
      const buy = await shop.done, m = shop.memory(); write(NOTEBOOK, m);
      hud.loading(0.9, 'Volviendo a casa con la bolsa...'); hud.hidden(false); shop.dispose(); shop = null; await new Promise((r) => setTimeout(r, 30));
      await restart(buy); return buy;
    } finally { visiting = false; }
  };
  document.addEventListener('visibilitychange', () => { if (visiting) audio?.setMuted(document.hidden); });   // at the grill the HUD pauses, which mutes too
  let resize = (): void => {}; hud.loading(0);
  const SCALE: Record<Quality, number> = { alta: 1.25, media: 1, baja: 0.75 }, quality = (P.get('calidad') ?? hud.settings.calidad) as Quality;
  let scaleMax = capture ? 1 : SCALE[quality], scale = Math.min(scaleMax, Math.max(0.5, capture ? 1 : devicePixelRatio));
  const fit = sizes(innerWidth, innerHeight, devicePixelRatio, +(read(PACE) ?? 0) || null), pace = celu ? new Pace(fit.start, fit.min, fit.max) : null; if (pace) scale = P.has('escala') ? +P.get('escala')! : pace.scale;
  const preset = (P.get('estado') ?? 'inicio') as SimPreset, simP = SimClient.create(seed, preset, preset === 'inicio' ? { pieces, ...hearthFor(career.at) } : { pieces });
  view = await View.create(canvas, { quality, pieces, forceWebGL: celu || P.has('webgl'), onProgress: (p) => hud.loading(p), onLost: () => die('La placa de video se quedó sin fuego. Recargá y arrancamos de nuevo.') });
  sim = await simP; hud.loading(0.85); sim.onFail = () => die('Se cortó la cocción: algo falló en la simulación.');
  snap = await sim.step(1);
  resize = () => { view.resize(innerWidth, innerHeight, scale); shopView?.resize(innerWidth, innerHeight, scale); }; resize(); addEventListener('resize', () => { resize(); if (celu) { game?.rig.snap(); pace?.rest(); } });   // turning the phone changes the framing at once
  game = new Game(view, sim, hud, seed, pieces, ...table()); game.bind(canvas); game.adopt(snap, preset); game.rig.sens = hud.settings.sensibilidad;
  view.apply(snap); view.vfx.wind.set(-0.10, 0, 0.05); if (calm()) view.post.blur.value = 0;
  if (!capture) { hud.loading(0.92); await view.post.compile().catch(() => undefined); }
  const over = P.has('debug') ? new Overlay(view.renderer) : null;
  const cam = P.get('camara'); if (cam) { game.rig.shot = cam as ViewName; game.rig.snap(); }

  const draw = (dt: number, s: Snapshot, fresh: boolean) => { game!.update(dt, s, fresh); view.render(dt, game!.time, s); if (fresh) s.events = []; };
  if (capture) {
    // frame-exact path for tools/: the sim, the game and the picture advance only when asked to
    Object.assign(window, { asador: { get game() { return game; }, get shop() { return shop; }, view, sim, hud, restart, visit, express, frame: async (dt: number, picture = true) => { if (shop && shopView) { shop.update(dt); if (picture) shopView.render(dt); else shopView.update(dt); await view.finish(); await new Promise((r) => requestAnimationFrame(r)); return true; }  snap = await sim.step(game!.phase === 'titulo' ? 0 : Math.max(1, Math.round(dt * 60))); if (!picture) { view.apply(snap); game!.update(dt, snap, true); snap.events = []; view.camera.updateMatrixWorld(); return true; }   /* the view takes every snapshot: a meat surface comes only in the snapshot where it changed */ view.apply(snap); draw(dt, snap, true); await view.finish(); await new Promise((r) => requestAnimationFrame(r)); return true; }, snapshot: () => snap, preset: async (name: SimPreset) => { for (const m of view.meats.values()) m.setCut(null); sim.send({ t: 'preset', preset: name }); snap = await sim.step(1); game!.adopt(snap, name); view.apply(snap); }, camera: (c: ViewName) => { game!.rig.shot = c; game!.rig.snap(); }, look: (p: [number, number, number], t: [number, number, number], fov = 40) => { Object.assign(SHOTS.libre, { p, t, fov }); game!.rig.shot = 'libre'; game!.rig.snap(); } } });
    if (P.has('limpio')) hud.hidden(true); if (celu) await express(); else if (!cam && preset === 'inicio') hud.title(); Object.assign(window, { listo: true }); return;
  }
  let last = performance.now(), acc = 0, busy = false, fresh = false, simMs = 0, slow = 0, fast = 0, avg = 16;
  if (celu) { addEventListener('pointerdown', () => { if (!game?.paused) void audio?.resume(); }, { passive: true }); await express(); } else hud.title(); if (P.has('limpio')) hud.hidden(true);
  let wait = 0, raw = 16; const dir = new Vector3();
  const loop = (now: number) => {
    requestAnimationFrame(loop); raw = now - last; const dt = Math.min(0.05, raw / 1000); last = now; const t0 = performance.now();
    if (dead) return; if (visiting) { acc = 0; wait = 0; if (shop && shopView) { const c = shopView.camera, d = c.getWorldDirection(dir); audio?.setListener(c.position.x, c.position.y, c.position.z, d.x, d.y, d.z); shop.update(dt); shopView.render(dt); adapt(dt); } return; }
    if (!game!.paused && game!.phase !== 'titulo') acc = Math.min(acc + dt * 60, 12); // the fire waits for the player
    wait = busy ? wait + dt : 0; if (wait > 10) { die('La simulación dejó de contestar. Probá de nuevo.'); return; }
    if (!busy && acc >= 1) { const n = Math.floor(acc); acc -= n; busy = true; const s0 = performance.now(); void sim.step(n).then((s) => { snap = s; busy = false; fresh = true; simMs = (performance.now() - s0) / n; view.apply(s); audio?.update(s, audio.ctx.currentTime); }); }
    const st = over?.begin() ?? false; draw(game!.paused ? 0 : dt, snap, fresh); fresh = false; over?.sample(); over?.end(st);
    over?.frame(dt, performance.now() - t0, simMs, scale);
    adapt(dt);
  };
  /** Dynamic resolution: back off quickly, recover slowly. */
  const adapt = (dt: number): void => {
    if (pace) { const c = pace.frame(raw); if (c) { scale = c.scale; view.spare(c.lean); resize(); write(PACE, +c.scale.toFixed(2)); } return; }
    avg += (dt * 1000 - avg) * 0.05; if (avg > 19.5) { slow++; fast = 0; } else if (avg < 15) { fast++; slow = 0; } else { slow = 0; fast = 0; }
    if (slow > 45 && scale > 0.55) { scale = Math.max(0.55, scale * 0.87); slow = 0; avg = 16; resize(); } else if (fast > 600 && scale < scaleMax) { scale = Math.min(scaleMax, scale * 1.1); fast = 0; resize(); }
  };
  /* another tab, another window: the fire waits, with the pause menu up so nothing starts moving under a player who is still finding the mouse */
  document.addEventListener('visibilitychange', () => { if (document.hidden && game!.playing && !visiting) { game!.paused = true; hud.pause(true); audio?.setMuted(true); } });
  requestAnimationFrame(loop);
}
boot().catch((e: unknown) => { console.error(e); const d = document.createElement('div'); d.className = 'fatal'; d.textContent = 'Se apagó el fuego: tu navegador no pudo arrancar los gráficos. Probá con Chrome o Edge actualizados y con la aceleración por hardware activada.'; ui.replaceChildren(d); });
void FIREBOX; export type { Tool };
