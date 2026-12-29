/** Look-development harness driven by tools/look.cjs: window.go({cam, mock, flare, flip, frames, cut}) renders and resolves. */
import { View } from '../render/view';
import { mockSnapshot } from './mock';
import { FIREBOX, GRILL } from '../config/layout';
import * as THREE from 'three/webgpu';
import { GRIPS, fit, rollFor, shoulderDir, backRoll, type Grip, type PoseName } from '../render/hands';
const P = new URLSearchParams(location.search), c = document.getElementById('c') as HTMLCanvasElement;
interface Go { cam: string; small?: number; mock?: number; flare?: number; flip?: boolean; frames?: number; focus?: number; bokeh?: number; dbg?: number; h?: number; tongs?: number[]; jaw?: number; grip?: number[]; pose?: string; fit?: number[][]; roll?: number; auto?: boolean; back?: number[]; orbit?: number[]; }
const W = window as unknown as { go: (g: Go) => Promise<string>; ready: boolean };
(async () => {
  const v = await View.create(c, { quality: (P.get('q') ?? 'media') as 'alta', forceWebGL: !P.has('gpu') }); v.resize(+(P.get('w') ?? 1280), +(P.get('h') ?? 720), 1);
  let t = 5; (window as unknown as { v: View }).v = v;
  W.go = async (g) => {
    const s = mockSnapshot(g.mock ?? 0); if (g.flare) s.flares.push({ x: 0.05, z: 0.08, s: g.flare }); s.pose.flipped = !!g.flip; if (g.small !== undefined) s.fire.small = g.small;
    const k = g.cam.split(',').map(Number); v.camera.fov = k[6]!; v.camera.position.set(k[0]!, k[1]!, k[2]!); v.camera.lookAt(k[3]!, k[4]!, k[5]!); v.camera.updateProjectionMatrix();
    v.post.focus.value = g.focus ?? Math.hypot(k[0]! - k[3]!, k[1]! - k[4]!, k[2]! - k[5]!); if (g.bokeh !== undefined) v.post.bokeh.value = g.bokeh;
    const D = (globalThis as unknown as { __d?: { value: number } }).__d; if (D) D.value = g.dbg ?? 0;
    const h = g.h ?? GRILL.startH; v.apply(s); v.yard.setGrill(h); v.meat.place(FIREBOX.floorY + h, 0, g.flip ? 1 : 0, 0.08, 0.08, 0);
    if (g.tongs) { // the cook's hand on the tongs, as the game places them; grip = [x, y, z, rx, ry, rz] overrides GRIPS.pinza
      const T = v.yard.tongs, [x, y, z] = g.tongs as [number, number, number], j = g.jaw ?? 1, gap = j ? 0.012 : 0.017; T.position.set(x, y, z); T.rotation.set(-0.45, 0.78 - Math.max(-0.4, Math.min(0.4, x)) * 0.45, g.roll ?? 1.38 * j, 'YXZ');
      v.yard.tongArms.forEach((a, i) => { const s = i ? -1 : 1; a.position.x = s * gap; a.rotation.y = -s * gap / 0.40; });
      const G: Grip = g.fit ? fit((g.pose ?? 'pinza') as PoseName, g.fit[0] as [number, number, number], g.fit[1] as [number, number, number], g.fit[2] as [number, number, number], g.fit[3] as [number, number, number], g.fit[4] as [number, number, number] | undefined) : g.grip ? { pose: (g.pose ?? 'pinza') as PoseName, at: new THREE.Vector3(g.grip[0], g.grip[1], g.grip[2]), rot: new THREE.Euler(g.grip[3], g.grip[4], g.grip[5], 'YXZ') } : GRIPS.pinza; if (g.auto) { v.hands.hold(T, G, v.camera); T.rotation.z = !g.fit && !g.back ? backRoll(G, T.rotation.y, T.rotation.x, v.camera, T.position) : g.back ? rollFor(G, T.rotation.y, T.rotation.x, new THREE.Vector3(...(g.back as [number, number, number])).add(v.camera.position.clone().sub(T.position).normalize()).normalize(), [0, 1, 0]) : rollFor(G, T.rotation.y, T.rotation.x, shoulderDir(v.camera, T.position, new THREE.Vector3())); } v.hands.hold(T, G, v.camera); if (P.has('marca') && !T.userData.m) { T.userData.m = 1; for (const z of [0.30, 0.362, 0.40]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.004), new THREE.MeshBasicNodeMaterial({ color: 0xffff00 })); b.position.set(0, 0, z); T.add(b); } }
      if (g.orbit) { const hp = new THREE.Vector3(); hp.copy(v.hands.wrist); hp.add(new THREE.Vector3(0, 0, 0)); v.camera.position.copy(hp).add(new THREE.Vector3(g.orbit[0], g.orbit[1], g.orbit[2])); v.camera.fov = g.orbit[3]!; v.camera.lookAt(hp); v.camera.updateProjectionMatrix(); v.post.focus.value = Math.hypot(g.orbit[0]!, g.orbit[1]!, g.orbit[2]!); }
    }
    for (let i = 0; i < 90; i++) v.vfx.update(1 / 30, (t += 1 / 30), s);
    const t0 = performance.now(), n = g.frames ?? 7; let info = ''; for (let i = 0; i < n; i++) { v.render(1 / 60, (t += 1 / 60), s); if (!i) info = `${v.renderer.info.render.drawCalls} calls ${(v.renderer.info.render.triangles / 1e6).toFixed(2)}M tris`; await new Promise((r) => requestAnimationFrame(r)); }
    return `${info} ${((performance.now() - t0) / n).toFixed(0)}ms/frame`;
  };
  W.ready = true;
})().catch((e) => { console.error('FATAL', e.stack ?? e); W.ready = true; });
