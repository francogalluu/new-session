import { View } from './render/view';
import type { Quality } from './render/post';
import { SimClient } from './sim/client';
import { AudioEngine } from './audio/engine';
import { Hud, type View as ViewName, type Tool } from './ui/hud';
import { Game } from './gameplay/game';
import { Overlay } from './debug/overlay';
import { FIREBOX } from './config/layout';
import { onlyOne, usualOrder } from './gameplay/cuts';
import { CUT_KINDS, type CutKind, type FuelLoad, type Piece } from './shared/cuts';
import type { SimPreset, Snapshot } from './shared/protocol';

/* URL (debug): ?estado=crudo|mitad|listo|quemado|llamarada  &corte=vacio|chorizo|... (one piece only)  &camara=parrilla|brasas|tabla|titulo|corte  &calidad=  &semilla=
   &webgl=1  &debug=1  &limpio=1 (no HUD)  &captura=1 (frame-exact stepping through window.asador) */
const P = new URLSearchParams(location.search), canvas = document.getElementById('escena') as HTMLCanvasElement, ui = document.getElementById('ui')!;
const capture = P.has('captura'), fixed = P.get('semilla'); let seed = +(fixed ?? (capture ? 7 : 1 + Math.floor(Math.random() * 9999)));

const solo = P.get('corte') as CutKind | null, order = (): Piece[] => (solo && CUT_KINDS.includes(solo) ? onlyOne(solo, seed) : usualOrder(seed));

// ?prendido=1 starts with the fire already going
const hearth: { lit?: boolean; fuel?: FuelLoad } = P.has('prendido') ? {} : { lit: false, fuel: { logs: 10, wood: 'quebracho', paper: 4, kindling: 4, charcoalKg: 0 } };

async function boot(): Promise<void> {
  let pieces = order();
  let game: Game | null = null, audio: AudioEngine | null = null, view: View, sim: SimClient, snap: Snapshot;
  const hud = new Hud(ui, {
    onPlay: () => { audio ??= AudioEngine.live(); void audio.resume(); audio.setVolume(hud.settings.volumen > 1 ? hud.settings.volumen / 100 : hud.settings.volumen); if (game) { game.audio = audio; game.start(); } },
    onTool: (t) => game?.setTool(t), onView: (v) => game?.setView(v),
    onPause: (p) => { if (game) { game.paused = p; hud.pause(p); audio?.setMuted(p); } }, onSpeed: (x) => game?.setSpeed(x), onRestart: () => { void restart(); },
    onSetting: (k, v) => { if (k === 'volumen') audio?.setVolume(+v > 1 ? +v / 100 : +v); if (k === 'sensibilidad' && game) game.rig.sens = +v > 3 ? +v / 50 : +v; if (k === 'calidad') { scaleMax = SCALE[v as Quality]; scale = Math.min(scale, scaleMax); resize(); } },
    onReply: (id) => game?.reply(id), onFuel: (f) => game?.fuel(f), onOrder: (id) => game?.serveTo(id), onServe: () => game?.serve(),
  });
  let dead = false; const die = (why: string): void => { if (dead) return; dead = true; audio?.setMuted(true); hud.error(why); };
  /** A new run in place: fresh fire and meat, same compiled picture. */
  const restart = async (): Promise<void> => {
    if (!game) return; if (!fixed && !capture) seed = 1 + Math.floor(Math.random() * 9999);
    game.dispose(); game.paused = true; pieces = order(); view.setPieces(pieces); sim.send({ t: 'init', seed, preset: 'inicio', pieces, ...hearth });
    const s = await sim.step(0); s.events = []; snap = s; game = new Game(view, sim, hud, seed, pieces); game.bind(canvas); game.adopt(s, 'inicio'); game.audio = audio; game.rig.sens = hud.settings.sensibilidad; view.apply(s); audio?.setMuted(false); game.start(); game.rig.snap();
  };
  hud.loading(0);
  const SCALE: Record<Quality, number> = { alta: 1.25, media: 1, baja: 0.75 }, quality = (P.get('calidad') ?? hud.settings.calidad) as Quality;
  let scaleMax = capture ? 1 : SCALE[quality], scale = Math.min(scaleMax, Math.max(0.5, capture ? 1 : devicePixelRatio));
  const preset = (P.get('estado') ?? 'inicio') as SimPreset, simP = SimClient.create(seed, preset, preset === 'inicio' ? { pieces, ...hearth } : { pieces });
  view = await View.create(canvas, { quality, pieces, forceWebGL: P.has('webgl'), onProgress: (p) => hud.loading(p), onLost: () => die('La placa de video se quedó sin fuego. Recargá y arrancamos de nuevo.') });
  sim = await simP; hud.loading(0.85); sim.onFail = () => die('Se cortó la cocción: algo falló en la simulación.');
  snap = await sim.step(1);
  const resize = () => view.resize(innerWidth, innerHeight, scale); resize(); addEventListener('resize', resize);
  game = new Game(view, sim, hud, seed, pieces); game.bind(canvas); game.adopt(snap, preset); game.rig.sens = hud.settings.sensibilidad;
  view.apply(snap); view.vfx.wind.set(-0.10, 0, 0.05);
  if (!capture) { hud.loading(0.92); await view.post.compile().catch(() => undefined); }
  const over = P.has('debug') ? new Overlay(view.renderer) : null;
  const cam = P.get('camara'); if (cam) { game.rig.shot = cam as ViewName; game.rig.snap(); }

  const draw = (dt: number, s: Snapshot, fresh: boolean) => { game!.update(dt, s, fresh); view.render(dt, game!.time, s); if (fresh) s.events = []; };
  if (capture) {
    // frame-exact path for tools/: the sim, the game and the picture advance only when asked to
    Object.assign(window, { asador: { get game() { return game; }, view, sim, hud, restart, frame: async (dt: number, picture = true) => { snap = await sim.step(game!.phase === 'titulo' ? 0 : Math.max(1, Math.round(dt * 60))); if (!picture) { game!.update(dt, snap, true); snap.events = []; view.camera.updateMatrixWorld(); return true; } view.apply(snap); draw(dt, snap, true); await view.finish(); await new Promise((r) => requestAnimationFrame(r)); return true; }, snapshot: () => snap, preset: async (name: SimPreset) => { for (const m of view.meats.values()) m.setCut(null); sim.send({ t: 'preset', preset: name }); snap = await sim.step(1); game!.adopt(snap, name); view.apply(snap); }, camera: (c: ViewName) => { game!.rig.shot = c; game!.rig.snap(); } } });
    if (P.has('limpio')) hud.hidden(true); if (!cam && preset === 'inicio') hud.title(); Object.assign(window, { listo: true }); return;
  }
  let last = performance.now(), acc = 0, busy = false, fresh = false, simMs = 0, slow = 0, fast = 0, avg = 16;
  hud.title(); if (P.has('limpio')) hud.hidden(true);
  let wait = 0;
  const loop = (now: number) => {
    requestAnimationFrame(loop); const dt = Math.min(0.05, (now - last) / 1000); last = now; const t0 = performance.now();
    if (dead) return; if (!game!.paused && game!.phase !== 'titulo') acc = Math.min(acc + dt * 60, 12); // the fire waits for the player
    wait = busy ? wait + dt : 0; if (wait > 10) { die('La simulación dejó de contestar. Probá de nuevo.'); return; }
    if (!busy && acc >= 1) { const n = Math.floor(acc); acc -= n; busy = true; const s0 = performance.now(); void sim.step(n).then((s) => { snap = s; busy = false; fresh = true; simMs = (performance.now() - s0) / n; view.apply(s); audio?.update(s, audio.ctx.currentTime); }); }
    const st = over?.begin() ?? false; draw(game!.paused ? 0 : dt, snap, fresh); fresh = false; over?.sample(); over?.end(st);
    over?.frame(dt, performance.now() - t0, simMs, scale);
    // dynamic resolution: back off quickly, recover slowly
    avg += (dt * 1000 - avg) * 0.05; if (avg > 19.5) { slow++; fast = 0; } else if (avg < 15) { fast++; slow = 0; } else { slow = 0; fast = 0; }
    if (slow > 45 && scale > 0.55) { scale = Math.max(0.55, scale * 0.87); slow = 0; avg = 16; resize(); } else if (fast > 600 && scale < scaleMax) { scale = Math.min(scaleMax, scale * 1.1); fast = 0; resize(); }
  };
  requestAnimationFrame(loop);
}
boot().catch((e: unknown) => { console.error(e); const d = document.createElement('div'); d.className = 'fatal'; d.textContent = 'Se apagó el fuego: tu navegador no pudo arrancar los gráficos. Probá con Chrome o Edge actualizados y con la aceleración por hardware activada.'; ui.replaceChildren(d); });
void FIREBOX; export type { Tool };
