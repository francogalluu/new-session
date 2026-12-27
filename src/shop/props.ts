/** Collects small static geometry into one draw: position, normal, uv, tint and finish per vertex. */
import * as THREE from 'three/webgpu';
import { K } from './mats';
import type { Rect } from './labels';
export type RGB = [number, number, number];
export interface PropOpts { c?: RGB; r?: number; m?: number; k?: number; a?: number; at?: [number, number, number]; rot?: [number, number, number]; s?: number | [number, number, number]; rect?: Rect; tint?: (x: number, y: number, z: number, out: RGB) => void; }
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), N3 = new THREE.Matrix3(), v = new THREE.Vector3();
export class Props {
  private pos: number[] = []; private nor: number[] = []; private uv: number[] = []; private tint: number[] = []; private surf: number[] = []; private idx: number[] = [];
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  /** Where the builder is standing: a copy of the innermost frame. */
  get frame(): THREE.Matrix4 { return this.stack[this.stack.length - 1]!.clone(); }
  /** Everything added inside `f` is placed relative to this frame. */
  in(at: [number, number, number], rot: [number, number, number], f: () => void, s = 1): void { this.stack.push(this.stack[this.stack.length - 1]!.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(s, s, s)))); f(); this.stack.pop(); }
  add(g: THREE.BufferGeometry, o: PropOpts = {}): void {
    const s = o.s ?? 1; M.compose(P.set(...(o.at ?? [0, 0, 0])), Q.setFromEuler(E.set(...(o.rot ?? [0, 0, 0]))), typeof s === 'number' ? S.set(s, s, s) : S.set(...s)).premultiply(this.stack[this.stack.length - 1]!); N3.getNormalMatrix(M);
    const p = g.attributes.position!, n = g.attributes.normal!, u = g.attributes.uv, base = this.pos.length / 3, c = o.c ?? [0.5, 0.5, 0.5], k: RGB = [c[0], c[1], c[2]], cls = o.rect ? K.rotulo : o.k ?? K.liso;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); if (o.tint) { k[0] = c[0]; k[1] = c[1]; k[2] = c[2]; o.tint(v.x, v.y, v.z, k); } v.applyMatrix4(M); this.pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(N3).normalize(); this.nor.push(v.x, v.y, v.z);
      const a = u ? u.getX(i) : 0, b = u ? u.getY(i) : 0; if (o.rect) this.uv.push(o.rect[0] + a * (o.rect[2] - o.rect[0]), o.rect[1] + b * (o.rect[3] - o.rect[1])); else this.uv.push(0, 0);
      this.tint.push(k[0], k[1], k[2]); this.surf.push(o.r ?? 0.5, o.m ?? 0, cls, o.a ?? 0.5);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(base + g.index.getX(i)); else for (let i = 0; i < p.count; i++) this.idx.push(base + i); g.dispose();
  }
  /** Flat label facing +z. */
  label(rect: Rect, w: number, h: number, at: [number, number, number], rot: [number, number, number] = [0, 0, 0], r = 0.6): void { this.add(new THREE.PlaneGeometry(w, h), { rect, at, rot, r }); }
  /** Label wrapped on a bottle standing on y, facing +z. */
  wrap(rect: Rect, rad: number, h: number, at: [number, number, number], arc = 2.2, r = 0.55): void { this.add(new THREE.CylinderGeometry(rad, rad, h, 18, 1, true, -arc / 2, arc), { rect, at, r }); }
  build(mat: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry(), f = (a: number[], n: number) => new THREE.Float32BufferAttribute(a, n); g.setAttribute('position', f(this.pos, 3)); g.setAttribute('normal', f(this.nor, 3)); g.setAttribute('uv', f(this.uv, 2)); g.setAttribute('tint', f(this.tint, 3)); g.setAttribute('surf', f(this.surf, 4)); g.setIndex(this.idx);
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
  }
}
