/** Keeps the graphics card from drawing what nobody sees. Works on the finished scene, so whoever builds things does not have to think about it. */
import * as THREE from 'three/webgpu';
import type { People } from './people/people';
import { BONES } from './people/figure';
import { FIREBOX } from '../config/layout';

/** Layer of things that only the sun's shadow camera sees: plain boxes standing in for detailed bricks. */
export const SHADOW_ONLY = 5;
const tris = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.attributes.position!.count) / 3;
const M = new THREE.Matrix4(), S = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Quaternion();
let boxMat: THREE.Material | null = null;

/** Splits a list of places in two, along its longest side, until each bunch is light or small. */
export function bunches(at: Float32Array, per: number, budget: number, minSize = 0.6): Uint32Array[] {
  const out: Uint32Array[] = [], cut = (ids: Uint32Array): void => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const i of ids) for (let k = 0; k < 3; k++) { const v = at[i * 3 + k]!; if (v < lo[k]!) lo[k] = v; if (v > hi[k]!) hi[k] = v; }
    const d = hi.map((v, k) => v - lo[k]!), k = d.indexOf(Math.max(...d)); if (ids.length < 2 || ids.length * per <= budget || d[k]! < minSize) { out.push(ids); return; }
    const s = ids.slice().sort((a, b) => at[a * 3 + k]! - at[b * 3 + k]!), h = s.length >> 1; cut(s.subarray(0, h)); cut(s.subarray(h));
  }; cut(Uint32Array.from({ length: at.length / 3 }, (_, i) => i)); return out;
}

/**
 * Static instanced things (bricks, leaves, blades of grass, tiles, salt) come as one lump that is always drawn whole, also behind the player. Here each heavy lump becomes bunches
 * with bounds of their own, so the usual frustum test drops what each camera (the player's, the sun's) does not see. Same geometry and material, so no new shaders.
 */
export function slim(root: THREE.Object3D, quality: 'alta' | 'media' | 'baja', budget = 45000): { before: number; bunches: number } {
  const list: THREE.InstancedMesh[] = [], sheets: THREE.Mesh[] = []; let before = 0, n = 0; root.updateMatrixWorld(true);
  root.traverse((o) => { const m = o as THREE.InstancedMesh; if (!m.isMesh) return; if (m.isInstancedMesh) { if (m.instanceMatrix.usage !== THREE.DynamicDrawUsage && !m.userData.moves) list.push(m); } else if (m.castShadow && !(m as unknown as THREE.SkinnedMesh).isSkinnedMesh && tris(m.geometry) > 20000) sheets.push(m); });
  for (const m of sheets) { const g = m.geometry; g.computeBoundingBox(); const s = g.boundingBox!.getSize(S).toArray().sort((a, b) => a - b); if (s[0]! < 0.02 && s[1]! > 0.5) { m.castShadow = false; if (quality === 'baja') halve(g); } }   /* a finely wrinkled skin over a wall: the wall itself casts the shadow */
  for (const m of list) {
    let g = m.geometry; g.computeBoundingSphere(); m.getMatrixAt(0, M); const size = g.boundingSphere!.radius * M.getMaxScaleOnAxis(); if (size < 0.004 && quality !== 'alta' && tris(g) > 12) { g.computeBoundingBox(); const b = g.boundingBox!.getSize(new THREE.Vector3()); g = m.geometry = new THREE.BoxGeometry(b.x, b.y, b.z); g.computeBoundingSphere(); }   /* a crystal of salt is two pixels wide */
    const per = tris(g), total = per * m.count; before += total; g.computeBoundingBox();
    if (size < 0.004) m.castShadow = false;   /* grains of salt: finer than a texel of the shadow map */
    if (total < 6000) { m.computeBoundingSphere(); m.boundingSphere!.radius += 0.05; m.frustumCulled = true; continue; }
    const at = new Float32Array(m.count * 3); for (let i = 0; i < m.count; i++) { m.getMatrixAt(i, M); P.setFromMatrixPosition(M).toArray(at, i * 3); }
    const parent = m.parent!, make = (ids: Uint32Array, geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[]): THREE.InstancedMesh => { const c = new THREE.InstancedMesh(geo, mat, ids.length); ids.forEach((id, i) => { m.getMatrixAt(id, M); c.setMatrixAt(i, M); }); c.computeBoundingSphere(); c.boundingSphere!.radius += 0.05; c.frustumCulled = true; c.position.copy(m.position); c.quaternion.copy(m.quaternion); c.scale.copy(m.scale); c.renderOrder = m.renderOrder; c.receiveShadow = m.receiveShadow; c.name = m.name; c.updateMatrixWorld(); return c; };
    // solid things of many triangles cast the shadow of the box they fill, a hair smaller so they do not shade themselves
    const b = g.boundingBox!, sz = b.getSize(new THREE.Vector3()), solid = m.castShadow && per > 600 && filled(g, sz); let first = 0;
    if (solid) { const bg = new THREE.BoxGeometry(sz.x - 0.005, sz.y - 0.005, sz.z - 0.005); bg.translate((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2); const c = make(Uint32Array.from({ length: m.count }, (_, i) => i), bg, (boxMat ??= new THREE.MeshBasicNodeMaterial())); c.castShadow = true; c.receiveShadow = false; c.layers.set(SHADOW_ONLY); parent.add(c); }
    for (const ids of bunches(at, per, budget)) { const c = make(ids, g, m.material); c.castShadow = m.castShadow && !solid; c.userData.first = first; first += ids.length; parent.add(c); n++; }
    m.removeFromParent();
  }
  return { before, bunches: n };
}
/** A flat grid at half the resolution each way: same points, every other one skipped. */
function halve(g: THREE.BufferGeometry): void {
  const q = (g as THREE.PlaneGeometry).parameters as { widthSegments?: number; heightSegments?: number } | undefined, nx = q?.widthSegments, ny = q?.heightSegments; if (!nx || !ny || g.attributes.position!.count !== (nx + 1) * (ny + 1)) return;
  const steps = (n: number): number[] => { const o: number[] = []; for (let i = 0; i < n; i += 2) o.push(i); o.push(n); return o; }, X = steps(nx), Y = steps(ny), I: number[] = [], W = nx + 1;
  for (let j = 0; j + 1 < Y.length; j++) for (let i = 0; i + 1 < X.length; i++) { const a = X[i]! + W * Y[j]!, b = X[i]! + W * Y[j + 1]!, c = X[i + 1]! + W * Y[j + 1]!, d = X[i + 1]! + W * Y[j]!; I.push(a, b, d, b, c, d); } g.setIndex(I);
}
/** Does the shape fill its box? Volume by the divergence theorem over the triangles. */
function filled(g: THREE.BufferGeometry, s: THREE.Vector3): boolean {
  const p = g.attributes.position!, ix = g.index, n = ix ? ix.count : p.count, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); let v = 0;
  for (let i = 0; i < n; i += 3) { const k = (j: number): number => (ix ? ix.getX(i + j) : i + j); a.fromBufferAttribute(p, k(0)); b.fromBufferAttribute(p, k(1)); c.fromBufferAttribute(p, k(2)); v += a.dot(b.cross(c)) / 6; } return Math.abs(v) > 0.85 * s.x * s.y * s.z;
}

/** Under each scanned guest the sculpted body is folded to a point but its triangles still went through the card three times a frame. Only what the hands hold and the dog stay. */
export function trimGuests(people: People): number {
  interface Rig { hidden?: boolean; keep?: number[]; } const pe = people as unknown as { rigs: Rig[]; meshes: THREE.SkinnedMesh[]; }; let gone = 0;
  const live = (b: number): boolean => { const r = pe.rigs[Math.floor(b / BONES)]; return !r || !r.hidden || !!r.keep?.includes(b % BONES); };
  for (const m of pe.meshes) {
    const g = m.geometry, si = g.attributes.skinIndex!, sw = g.attributes.skinWeight!, ix = g.index!, map = new Int32Array(si.count).fill(-1), keep: number[] = []; let n = 0;
    const lives = (v: number): boolean => { for (let k = 0; k < 4; k++) if (sw.getComponent(v, k) > 0 && live(si.getComponent(v, k))) return true; return false; };
    for (let i = 0; i < ix.count; i += 3) { const t = [ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)]; if (!t.some(lives)) { gone++; continue; } for (const v of t) { if (map[v]! < 0) map[v] = n++; keep.push(map[v]!); } }
    if (keep.length === ix.count) continue; if (!keep.length) { m.visible = false; continue; }
    const h = new THREE.BufferGeometry(); for (const [name, a] of Object.entries(g.attributes)) { const k = a.itemSize, src = a.array as Float32Array, dst = new (src.constructor as Float32ArrayConstructor)(n * k); for (let v = 0; v < map.length; v++) if (map[v]! >= 0) for (let j = 0; j < k; j++) dst[map[v]! * k + j] = src[v * k + j]!; h.setAttribute(name, new THREE.BufferAttribute(dst, k, a.normalized)); }
    h.setIndex(new THREE.BufferAttribute(new Uint32Array(keep), 1)); h.boundingSphere = g.boundingSphere; m.geometry = h; g.dispose();
  }
  // the scans ignored the view altogether: a ball round each chair lets the usual test drop them
  for (const { rig, a } of (people as unknown as { avatars: { rig: { place: number[] }; a: { mesh: THREE.SkinnedMesh[] } }[] }).avatars) for (const m of a.mesh) { m.boundingSphere = new THREE.Sphere(new THREE.Vector3(rig.place[0], 0.75, rig.place[1]), 1.15); m.frustumCulled = true; }
  people.stats.triangles -= gone; return gone;
}

/**
 * Draws the sun's shadow map only when something that casts a shadow has moved enough to change a texel; leaves and other slow drifts are caught by a refresh every few frames.
 * Bodies with bones (the family at the table) count as always moving, at half the rate below high.
 */
export class ShadowGate {
  private seen = new Map<THREE.Object3D, Float64Array>(); private age = 0; private fr = new THREE.Frustum(); private pv = new THREE.Matrix4(); private sph = new THREE.Sphere(); private at = new THREE.Vector3(1e9, 0, 0); private count = 0; private step: number;
  /** Frames between refreshes when nothing moves, and for bodies with bones. */ rest = 12; bodies: number; /** Saving mode: half as many shadow maps. */ calm = false; /** Is the family on screen? If not, nobody can tell that their shadows stand still. */ watched = true;
  readonly stats = { frames: 0, drawn: 0 };
  constructor(private sun: THREE.DirectionalLight, bodies: number) { const s = sun.shadow; s.autoUpdate = false; s.needsUpdate = true; s.camera.layers.enable(SHADOW_ONLY); this.bodies = bodies; this.step = 0.35 * (s.camera.right - s.camera.left) / s.mapSize.x; }
  update(scene: THREE.Scene): void {
    const s = this.sun, sh = s.shadow; this.stats.frames++; this.age++; let need = sh.needsUpdate || this.age >= this.rest * (this.calm ? 2 : 1) || s.target.position.distanceToSquared(this.at) > 1e-8, n = 0, bones = false; const step = this.step * (this.calm ? 2 : 1);
    if (!need) {
      this.fr.setFromProjectionMatrix(this.pv.multiplyMatrices(sh.camera.projectionMatrix, sh.camera.matrixWorldInverse));
      scene.traverseVisible((o) => {
        const m = o as THREE.InstancedMesh; if (need || !m.isMesh || !m.castShadow) return; n++; const e = m.matrixWorld.elements, a = this.seen.get(m); if (!a) { need = true; return; }
        if ((m as unknown as THREE.SkinnedMesh).isSkinnedMesh) { if (this.watched && !bones && this.inside(m)) bones = true; return; }
        const r = a[12]!; if (Math.abs(e[12]! - a[9]!) + Math.abs(e[13]! - a[10]!) + Math.abs(e[14]! - a[11]!) > step || (m.isInstancedMesh ? m.instanceMatrix.version + m.count * 1e4 : (m.geometry.attributes.position as THREE.BufferAttribute).version) !== a[13]) { if (this.inside(m)) need = true; return; }
        for (let k = 0; k < 9; k++) if (Math.abs(e[k + (k / 3 | 0)]! - a[k]!) * r > step) { if (this.inside(m)) need = true; return; }
      }); if (n !== this.count || bones && this.age >= this.bodies * (this.calm ? 2 : 1)) need = true;
    }
    if (!need) return; sh.needsUpdate = true; this.age = 0; this.at.copy(s.target.position); this.stats.drawn++; this.count = 0;
    scene.traverseVisible((o) => { const m = o as THREE.InstancedMesh; if (!m.isMesh || !m.castShadow) return; this.count++; let a = this.seen.get(m); if (!a) { this.seen.set(m, (a = new Float64Array(14))); if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); a[12] = Math.max(0.05, m.geometry.boundingSphere!.radius); } const e = m.matrixWorld.elements; for (let k = 0; k < 9; k++) a[k] = e[k + (k / 3 | 0)]!; a[9] = e[12]!; a[10] = e[13]!; a[11] = e[14]!; a[13] = m.isInstancedMesh ? m.instanceMatrix.version + m.count * 1e4 : (m.geometry.attributes.position as THREE.BufferAttribute).version; });
    if (this.seen.size > this.count * 2 + 200) this.seen.clear();
  }
  private inside(m: THREE.Mesh): boolean { const b = (m as unknown as THREE.InstancedMesh).boundingSphere ?? m.geometry.boundingSphere; if (!b) return true; return this.fr.intersectsSphere(this.sph.copy(b).applyMatrix4(m.matrixWorld)); }
}

/**
 * The brick back of the parrilla hides most of the garden from whoever cooks. Things wholly behind it are not drawn; those that cast a shadow stay in the sun's picture only.
 * A thing is behind when the ball around it, seen from the eye, falls inside the wall's outline with room to spare.
 */
export class Backstage {
  private list: { m: THREE.Mesh; c: THREE.Vector3; r: number; casts: boolean; out: boolean; mask: number }[] = []; private from = new THREE.Vector3(1e9, 0, 0); private roots: THREE.Object3D[]; private age = 0;
  private x0 = FIREBOX.x0 - 0.11; private x1 = FIREBOX.x1 + 0.115; private top = 2.17; private z = FIREBOX.z0 - 0.10; hidden = 0;
  constructor(roots: THREE.Object3D[]) { this.roots = roots; this.gather(); }
  /** Everything that stands still behind the wall, or sits in a chair there. */
  private gather(): void {
    for (const r of this.roots) { r.updateMatrixWorld(true); r.traverse((o) => { const m = o as THREE.InstancedMesh; if (!m.isMesh || m.layers.mask !== 1 || !m.frustumCulled) return; if (!m.boundingSphere && !m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); const s = (m.boundingSphere ?? m.geometry.boundingSphere!).clone().applyMatrix4(m.matrixWorld); if (s.center.z + s.radius < this.z) this.list.push({ m, c: s.center, r: s.radius, casts: m.castShadow, out: false, mask: m.layers.mask }); }); }
  }
  update(eye: THREE.Vector3): void {
    if (eye.distanceToSquared(this.from) < 1e-4) return; this.from.copy(eye); this.hidden = 0; const front = eye.z > this.z + 0.25;
    for (const q of this.list) {
      let out = false; if (front) { const near = eye.z - (q.c.z + q.r), d = eye.z - this.z, t = d / (eye.z - q.c.z), px = eye.x + (q.c.x - eye.x) * t, py = eye.y + (q.c.y - eye.y) * t, k = d / near, r = q.r * k * (1 + (Math.abs(px - eye.x) + Math.abs(py - eye.y)) / d) * 1.15 + 0.03; out = px - r > this.x0 && px + r < this.x1 && py + r < this.top; }
      if (out !== q.out) { q.out = out; q.m.layers.mask = out ? (q.casts ? 1 << SHADOW_ONLY : 0) : q.mask; } if (out) this.hidden++;
    }
  }
}
