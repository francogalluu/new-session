import { View } from './render/view';
import type { Quality } from './render/post';
import { SimClient } from './sim/client';
import { AudioEngine } from './audio/engine';
import { Hud, type View as ViewName, type Tool } from './ui/hud';
import { Game } from './gameplay/game';
import { Overlay } from './debug/overlay';
import { FIREBOX } from './config/layout';
import type { SimPreset, Snapshot } from './shared/protocol';

/* URL (debug): ?estado=crudo|mitad|listo|quemado|llamarada  &camara=parrilla|brasas|tabla|titulo|corte  &calidad=  &semilla=
   &webgl=1  &debug=1  &limpio=1 (no HUD)  &captura=1 (frame-exact stepping through window.asador) */
const P = new URLSearchParams(location.search), canvas = document.getElementById('escena') as HTMLCanvasElement, ui = document.getElementById('ui')!;
const capture = P.has('captura'), seed = +(P.get('semilla') ?? 7);

async function boot(): Promise<void> {
  let game: Game | null = null, audio: AudioEngine | null = null, view: View;
  const hud = new Hud(ui, {
    onPlay: () => { audio ??= AudioEngine.live(); void audio.resume(); audio.setVolume(hud.settings.volumen > 1 ? hud.settings.volumen / 100 : hud.settings.volumen); if (game) { game.audio = audio; game.start(); } },
    onTool: (t) => game?.setTool(t), onView: (v) => game?.setView(v),
    onPause: (p) => { if (game) { game.paused = p; hud.pause(p); audio?.setMuted(p); } }, onSpeed: (x) => game?.setSpeed(x), onRestart: () => { try { sessionStorage.setItem('asador:otra', '1'); } catch { /* storage blocked */ } location.reload(); },
    onSetting: (k, v) => { if (k === 'volumen') audio?.setVolume(+v > 1 ? +v / 100 : +v); if (k === 'sensibilidad' && game) game.rig.sens = +v > 3 ? +v / 50 : +v; if (k === 'calidad') { scaleMax = SCALE[v as Quality]; scale = Math.min(scale, scaleMax); resize(); } },
    onReply: (id) => game?.reply(id), onLog: () => game?.log(),
  });
  hud.loading(0);
  const SCALE: Record<Quality, number> = { alta: 1.25, media: 1, baja: 0.75 }, quality = (P.get('calidad') ?? hud.settings.calidad) as Quality;
  let scaleMax = capture ? 1 : SCALE[quality], scale = Math.min(scaleMax, Math.max(0.5, capture ? 1 : devicePixelRatio));
  const preset = (P.get('estado') ?? 'inicio') as SimPreset, simP = SimClient.create(seed, preset);
  view = await View.create(canvas, { quality, forceWebGL: P.has('webgl'), onProgress: (p) => hud.loading(p) });
  const sim = await simP; hud.loading(0.85);
  let snap: Snapshot = await sim.step(1);
  const resize = () => view.resize(innerWidth, innerHeight, scale); resize(); addEventListener('resize', resize);
  game = new Game(view, sim, hud, seed); game.bind(canvas); game.adopt(snap, preset);
  view.apply(snap); view.vfx.wind.set(-0.10, 0, 0.05);
  if (!capture) { hud.loading(0.92); await view.post.compile().catch(() => undefined); }
  const over = P.has('debug') ? new Overlay(view.renderer) : null;
  const cam = P.get('camara'); if (cam) { game.rig.shot = cam as ViewName; game.rig.snap(); }

  const draw = (dt: number, s: Snapshot, fresh: boolean) => { game!.update(dt, s, fresh); view.render(dt, game!.time, s); if (fresh) s.events = []; };
  if (capture) {
    // frame-exact path for tools/: the sim, the game and the picture advance only when asked to
    Object.assign(window, { asador: { game, view, sim, hud, frame: async (dt: number, picture = true) => { snap = await sim.step(Math.max(1, Math.round(dt * 60))); if (!picture) { game!.update(dt, snap, true); snap.events = []; view.camera.updateMatrixWorld(); return true; } view.apply(snap); draw(dt, snap, true); await view.finish(); await new Promise((r) => requestAnimationFrame(r)); return true; }, snapshot: () => snap, preset: async (name: SimPreset) => { sim.send({ t: 'preset', preset: name }); snap = await sim.step(1); game!.adopt(snap, name); view.apply(snap); }, camera: (c: ViewName) => { game!.rig.shot = c; game!.rig.snap(); } } });
    if (P.has('limpio')) hud.hidden(true); if (!cam && preset === 'inicio') hud.title(); Object.assign(window, { listo: true }); return;
  }
  let last = performance.now(), acc = 0, busy = false, fresh = false, simMs = 0, slow = 0, fast = 0, avg = 16;
  hud.title(); if (P.has('limpio')) hud.hidden(true);
  let again = false; try { again = sessionStorage.getItem('asador:otra') === '1'; sessionStorage.removeItem('asador:otra'); } catch { /* storage blocked */ } void again;
  const loop = (now: number) => {
    requestAnimationFrame(loop); const dt = Math.min(0.05, (now - last) / 1000); last = now; const t0 = performance.now();
    if (!game!.paused) acc = Math.min(acc + dt * 60, 12);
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
