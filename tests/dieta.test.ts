import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { Backstage, ShadowGate, bunches, slim } from '../src/render/diet';
import { Pace, lineOf } from '../src/ui/medidor';

const field = (n: number): THREE.InstancedMesh => { const m = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 0.05, 0.1, 6, 4, 6), new THREE.MeshBasicMaterial(), n), M = new THREE.Matrix4(); for (let i = 0; i < n; i++) m.setMatrixAt(i, M.makeTranslation((i % 40) * 0.25, 0, Math.floor(i / 40) * 0.25 - 12)); m.castShadow = true; m.frustumCulled = false; return m; };
describe('no dibujar lo que no se ve', () => {
  it('parte lo grande en montones sin perder ni repetir nada', () => {
    const at = new Float32Array(900).map((_, i) => Math.sin(i * 12.9) * 5), b = bunches(at, 100, 4000), all = b.flatMap((x) => [...x]).sort((p, q) => p - q); expect(b.length).toBeGreaterThan(7); expect(all).toEqual(Array.from({ length: 300 }, (_, i) => i));
  });
  it('mismos lugares, numeración corrida y sombra de caja', () => {
    const root = new THREE.Group(), m = field(800); root.add(m); slim(root, 'media', 20000); const kids = root.children as THREE.InstancedMesh[]; expect(kids).not.toContain(m); const seen = kids.filter((k) => k.layers.mask === 1), box = kids.filter((k) => k.layers.mask !== 1);
    expect(seen.reduce((a, k) => a + k.count, 0)).toBe(800); expect(seen.every((k) => k.frustumCulled && k.boundingSphere)).toBe(true); expect(new Set(seen.map((k) => k.userData.first)).size).toBe(seen.length); expect(box.length).toBeLessThanOrEqual(1);
  });
  it('lo que se mueve no se toca', () => { const root = new THREE.Group(), m = field(800); m.userData.moves = true; root.add(m); slim(root, 'baja', 20000); expect(root.children).toEqual([m]); });
  it('detrás de la pared de la parrilla no se dibuja, al costado sí', () => {
    const root = new THREE.Group(), at = (x: number, y: number, z: number): THREE.Mesh => { const o = new THREE.Mesh(new THREE.SphereGeometry(0.2), new THREE.MeshBasicMaterial()); o.position.set(x, y, z); root.add(o); return o; }, back = at(-0.2, 0.8, -2.5), side = at(3.3, 0.8, -2.5), edge = at(1.6, 0.8, -2.5), front = at(-0.2, 1, 0.1), B = new Backstage([root]);
    B.update(new THREE.Vector3(0.065, 1.39, 0.55)); expect([back, side, edge, front].map((o) => o.layers.mask)).toEqual([0, 1, 1, 1]); B.update(new THREE.Vector3(2.4, 1.5, -1.1)); expect(back.layers.mask).toBe(1);
  });
  it('la sombra se redibuja cuando algo se mueve, no siempre', () => {
    const scene = new THREE.Scene(), sun = new THREE.DirectionalLight(); sun.position.set(3, 4, 0); sun.castShadow = true; const c = sun.shadow.camera; c.left = c.bottom = -2; c.right = c.top = 2; sun.shadow.mapSize.setScalar(1024); const box = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), new THREE.MeshBasicMaterial()); box.castShadow = true; scene.add(sun, sun.target, box);
    const g = new ShadowGate(sun, 1), step = (): boolean => { scene.updateMatrixWorld(); sun.shadow.updateMatrices(sun); g.update(scene); const n = sun.shadow.needsUpdate; sun.shadow.needsUpdate = false; return n; }; expect(step()).toBe(true); const still = Array.from({ length: 24 }, step); expect(still.filter(Boolean).length).toBe(2);
    step(); box.position.x += 0.0004; const tiny = step(); box.position.x += 0.02; expect([tiny, step()]).toEqual([false, true]); box.position.x += 9; step(); box.visible = false; expect(step()).toBe(true);
  });
});
describe('medidor', () => {
  it('promedio y peor centésimo, o nada si no hay datos', () => { const p = new Pace(); expect(p.avg).toBeNull(); for (let i = 0; i < 200; i++) p.add(i % 100 ? 10 : 100); expect(p.avg!).toBeCloseTo(200 / 2.18, 0); expect(p.low!).toBeCloseTo(10, 5); });
  it('no inventa: lo que no se sabe queda en s/d y el render por software se dice', () => {
    const r = { gpu: '', api: 'WebGL2', quality: 'baja', auto: true, scale: 0.75, level: 0, width: 1440, height: 810, draws: 300, triangles: 2.1e6 }; expect(lineOf(r, null, null)).toContain('s/d cuadros/s'); expect(lineOf(r, 60, 41)).toContain('placa: s/d'); expect(lineOf({ ...r, gpu: 'SwiftShader' }, 3, 2)).toContain('render por software');
  });
});
