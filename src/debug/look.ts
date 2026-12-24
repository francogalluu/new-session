/** Look-development harness driven by tools/look.cjs: window.go({cam, mock, flare, flip, frames, cut}) renders and resolves. */
import { View } from '../render/view';
import { mockSnapshot } from './mock';
import { FIREBOX, GRILL } from '../config/layout';
const P = new URLSearchParams(location.search), c = document.getElementById('c') as HTMLCanvasElement;
interface Go { cam: string; mock?: number; flare?: number; flip?: boolean; frames?: number; focus?: number; bokeh?: number; dbg?: number; h?: number; }
const W = window as unknown as { go: (g: Go) => Promise<string>; ready: boolean };
(async () => {
  const v = await View.create(c, { quality: (P.get('q') ?? 'media') as 'alta', forceWebGL: !P.has('gpu') }); v.resize(+(P.get('w') ?? 1280), +(P.get('h') ?? 720), 1);
  let t = 5;
  W.go = async (g) => {
    const s = mockSnapshot(g.mock ?? 0); if (g.flare) s.flares.push({ x: 0.05, z: 0.08, s: g.flare }); s.pose.flipped = !!g.flip;
    const k = g.cam.split(',').map(Number); v.camera.fov = k[6]!; v.camera.position.set(k[0]!, k[1]!, k[2]!); v.camera.lookAt(k[3]!, k[4]!, k[5]!); v.camera.updateProjectionMatrix();
    v.post.focus.value = g.focus ?? Math.hypot(k[0]! - k[3]!, k[1]! - k[4]!, k[2]! - k[5]!); if (g.bokeh !== undefined) v.post.bokeh.value = g.bokeh;
    const D = (globalThis as unknown as { __d?: { value: number } }).__d; if (D) D.value = g.dbg ?? 0;
    const h = g.h ?? GRILL.startH; v.apply(s); v.yard.setGrill(h); v.meat.place(s.pose, FIREBOX.floorY + h, 0, g.flip ? 1 : 0, 0.08, 0.08, 0);
    for (let i = 0; i < 90; i++) v.vfx.update(1 / 30, (t += 1 / 30), s);
    const t0 = performance.now(), n = g.frames ?? 7; let info = ''; for (let i = 0; i < n; i++) { v.render(1 / 60, (t += 1 / 60), s); if (!i) info = `${v.renderer.info.render.drawCalls} calls ${(v.renderer.info.render.triangles / 1e6).toFixed(2)}M tris`; await new Promise((r) => requestAnimationFrame(r)); }
    return `${info} ${((performance.now() - t0) / n).toFixed(0)}ms/frame`;
  };
  W.ready = true;
})().catch((e) => { console.error('FATAL', e.stack ?? e); W.ready = true; });
