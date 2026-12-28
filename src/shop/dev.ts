/** Debug page of the shop on its own: tienda.html?captura=1&webgl=1&calidad=baja&semilla=1 */
import * as THREE from 'three/webgpu';
import { makeNoise } from '../render/noise';
import { EmberLight } from '../render/lighting';
import { Materials } from '../render/materials';
import type { Quality } from '../render/post';
import { ShopView } from './view';
import { ShopGame } from './game';
let stat = {};
const q = new URLSearchParams(location.search), canvas = document.getElementById('c') as HTMLCanvasElement, quality = (q.get('calidad') ?? 'media') as Quality, w = window as unknown as Record<string, unknown>;
void (async () => {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL: q.has('webgl') }); await renderer.init(); renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const t0 = performance.now(), mats = new Materials(renderer, makeNoise(), new EmberLight(), quality === 'alta'), opts = { seed: Number(q.get('semilla') ?? 1), ...(q.get('mesa') ? { table: q.get('mesa')!, budget: 100000, guests: 5 } : {}) };
  const view = await ShopView.create(renderer, mats, quality, { ...opts, onProgress: (p) => { if (q.has('captura')) console.log('carga', p.toFixed(2), Math.round(performance.now() - t0) + 'ms'); } });
  view.resize(innerWidth, innerHeight, 1); addEventListener('resize', () => view.resize(innerWidth, innerHeight, 1));
  const log: string[] = [], game = new ShopGame(view, document.getElementById('ui')!, (n) => log.push(n), { ...opts, quality }); game.bind(canvas); void game.done.then((p) => { w.compra = p; console.log('compra', JSON.stringify({ piezas: p.pieces.length, fuego: p.fuel, extras: p.extras, gastado: p.spent, queda: p.left })); });
  const finish = async (): Promise<void> => { const b = renderer.backend as unknown as { device?: GPUDevice; gl?: WebGL2RenderingContext }; if (b.device) await b.device.queue.onSubmittedWorkDone(); else if (b.gl) { b.gl.bindFramebuffer(b.gl.FRAMEBUFFER, null); b.gl.readPixels(0, 0, 1, 1, b.gl.RGBA, b.gl.UNSIGNED_BYTE, new Uint8Array(4)); } };
  w.tienda = { view, game, log, renderer, frame: async (dt: number) => { await new Promise((r) => requestAnimationFrame(r)); game.update(dt); view.render(dt); stat = { draws: renderer.info.render.drawCalls, tris: renderer.info.render.triangles }; await finish(); }, info: () => stat }; w.listo = true;
  if (!q.has('captura')) { let last = performance.now(); renderer.setAnimationLoop((t) => { const dt = Math.min(0.05, (t - last) / 1000); last = t; game.update(dt); view.render(dt); }); }
})();
