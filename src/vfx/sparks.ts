import * as THREE from 'three/webgpu';
import { tsl, type N } from '../render/tsl';
import { BRASERO, FIREBOX } from '../config/layout';
import type { Rng } from '../shared/rng';
import { premul } from './smoke';
const { attribute, vec2, vec3, vec4, float, mix, smoothstep, positionGeometry, cameraViewMatrix, cameraProjectionMatrix, varying, uv, Fn, length, max, min, screenSize, abs } = tsl;

const SPARK = 0, SALT = 1, ASH = 2;
interface Bit { kind: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; ax: number; ay: number; az: number; age: number; life: number; /** Diameter, metres. */ size: number; /** 0..1, how hot. */ heat: number; seed: number; /** How fast it takes the speed of the gas, 1/s: dust follows, crumbs fly on. */ drag: number; crack: number; }

/** Glowing crumbs, falling salt and flakes of ash. Each one is drawn as the curve it flew during one shutter time. */
export class Sparks {
  readonly mesh: THREE.Mesh; private a: THREE.InstancedBufferAttribute; private b: THREE.InstancedBufferAttribute; private c: THREE.InstancedBufferAttribute; private p: Bit[] = [];
  constructor(sceneViewZ: N, private rng: Rng, readonly cap: number) {
    const q = new THREE.PlaneGeometry(1, 1, 1, 6), g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.setAttribute('position', q.attributes.position!); g.setAttribute('uv', q.attributes.uv!); g.instanceCount = 0;
    const at = () => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); a.setUsage(THREE.DynamicDrawUsage); return a; }; this.a = at(); this.b = at(); this.c = at(); g.setAttribute('iPos', this.a); g.setAttribute('iVel', this.b); g.setAttribute('iAcc', this.c);
    for (let i = 0; i < cap; i++) this.p.push({ kind: SPARK, x: 0, y: -9, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, age: 1, life: 0, size: 0, heat: 0, seed: 0, drag: 1, crack: 9 });
    // iPos: x y z, diameter. iVel: velocity, heat. iAcc: acceleration, kind (+ seed)
    const m = new THREE.NodeMaterial(), P = attribute('iPos', 'vec4'), V = attribute('iVel', 'vec4'), A = attribute('iAcc', 'vec4'), pg = positionGeometry, kind = A.w.floor(), ash = kind.greaterThan(1.5), T = ash.select(float(0.004), kind.greaterThan(0.5).select(float(0.012), float(0.026)));
    const s = pg.y.add(0.5).mul(T), wp = P.xyz.sub(V.xyz.mul(s)).add(A.xyz.mul(s.mul(s).mul(0.5))), cv = cameraViewMatrix.mul(vec4(wp, 1)), t = cameraViewMatrix.mul(vec4(V.xyz.sub(A.xyz.mul(s)), 0)).xy, tl = length(t).max(1e-4), dir = t.div(tl);
    // never thinner than a pixel of the effects picture: what a crumb loses in size it loses in brightness, so far ones do not flicker
    const px = cv.z.negate().mul(2).div(cameraProjectionMatrix.element(1).y.mul(screenSize.y)), wide = max(P.w, px.mul(1.15)), dim = P.w.div(wide), spin = A.w.fract().mul(40).add(P.y.mul(26)), flap = spin.sin().abs().mul(0.8).add(0.2);
    const cap2 = dir.mul(pg.y.negate().mul(wide)), across = vec2(dir.y.negate(), dir.x).mul(pg.x.mul(wide)).mul(ash.select(flap, float(1)));
    m.vertexNode = cameraProjectionMatrix.mul(cv.add(vec4(cap2.add(across), 0, 0))); m.side = THREE.DoubleSide;
    const heat = varying(V.w), z = varying(cv.z), k = varying(kind), d = varying(dim), W = varying(wide), sl = varying(tl.mul(T).div(wide));   // sl: length of the trail in widths
    premul(m, Fn(() => {
      const u = uv(), x = u.x.sub(0.5).mul(2), len = sl.add(1), y = u.y.mul(len), e = min(y, len.sub(y)).mul(2), core = smoothstep(1.0, 0.15, length(vec2(x, max(float(1).sub(e), 0)))), front = smoothstep(-0.004, 0.004, z.sub(sceneViewZ)), f = core.mul(front).toVar();
      const tail = mix(float(1), 0.35, u.y.oneMinus().oneMinus().mul(smoothstep(0.5, 3, sl)));
      const glow = mix(mix(vec3(1.3, 0.09, 0.004), vec3(9, 2.1, 0.16), smoothstep(0.05, 0.45, heat)), vec3(30, 13, 3.4), smoothstep(0.45, 1, heat)), one = glow.mul(f).mul(tail).mul(d.mul(d.mul(0.4).add(0.6))).mul(smoothstep(0, 0.12, heat));
      const salt = vec4(vec3(1.9, 1.7, 1.45).mul(f), f), grey = vec4(vec3(0.62, 0.55, 0.48).add(vec3(1.4, 0.22, 0.02).mul(heat)).mul(f).mul(d), f.mul(d)).mul(0.8);
      return k.lessThan(0.5).select(vec4(one, 0), k.lessThan(1.5).select(salt, grey));
    })());
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; void W; void abs;
  }
  private put(o: Partial<Bit>): Bit { let b = this.p[0]!, k = -1; for (const s of this.p) { const a = s.age / Math.max(0.01, s.life); if (a > k) { k = a; b = s; } } return Object.assign(b, { ax: 0, ay: 0, az: 0, age: 0, seed: this.rng.next(), crack: 9, kind: SPARK }, o); }
  private crumb(x: number, y: number, z: number, vx: number, vy: number, vz: number, small = 1): void {
    const r = this.rng, big = r.next() ** 3; this.put({ x, y, z, vx, vy, vz, size: (0.0007 + 0.0014 * big) * small, life: (0.30 + 0.9 * r.next() + 1.3 * big) * (0.6 + 0.4 * small), heat: 0.75 + 0.25 * r.next(), drag: 7 - 4.6 * big, crack: small === 1 && r.next() < 0.10 ? 0.12 + 0.5 * r.next() : 9 });
  }
  /** `n` sparks thrown from a point; `v` scales how hard. A pop throws most of them one way, as the crack in the wood points. */
  spark(x: number, y: number, z: number, n: number, v: number): void {
    const r = this.rng, a = r.next() * 6.283, c = Math.cos(a) * 0.55, s = Math.sin(a) * 0.55;
    for (let i = 0; i < n; i++) { const q = (0.35 + 1.5 * r.next() ** 2) * v; this.crumb(x + r.gauss() * 0.010, y, z + r.gauss() * 0.010, (c + r.gauss() * 0.42) * q, (0.75 + 0.6 * r.next()) * q + 0.25, (s + r.gauss() * 0.42) * q); }
    if (n > 8) for (let i = 0; i < Math.min(5, n / 8); i++) this.ash(x + r.gauss() * 0.04, y + 0.02, z + r.gauss() * 0.04);
  }
  /** One flake of burnt paper or bark that floats up, tumbling. */
  ash(x: number, y: number, z: number): void { const r = this.rng; this.put({ kind: ASH, x, y, z, vx: r.gauss() * 0.05, vy: 0.3, vz: r.gauss() * 0.05, size: r.range(0.0014, 0.0034), life: r.range(2.5, 5), heat: 0.5, drag: 5 }); }
  /** Coarse salt leaving the fingers at (x,y,z), landing at height `floor`. */
  salt(x: number, y: number, z: number, n: number, floor: number): void { const r = this.rng; for (let i = 0; i < n; i++) this.put({ kind: SALT, x: x + r.gauss() * 0.016, y: y + r.next() * 0.03, z: z + r.gauss() * 0.016, vx: r.gauss() * 0.05, vy: -0.3, vz: r.gauss() * 0.05, life: Math.sqrt((2 * Math.max(0.02, y - floor)) / 9.8), heat: 0, size: 0.0016, drag: 0 }); }

  /** `fire` 0..1: how strongly the basket draws the air up. */
  update(dt: number, t: number, wx: number, wz: number, fire: number): void {
    const A = this.a.array as Float32Array, B = this.b.array as Float32Array, C = this.c.array as Float32Array, bx = (BRASERO.x0 + BRASERO.x1) / 2, bz = (BRASERO.z0 + BRASERO.z1) / 2; let n = 0;
    for (const p of this.p) {
      p.age += dt; if (p.age >= p.life) continue; const a = p.age / p.life; p.ax = p.ay = p.az = 0;
      if (p.kind === SALT) p.ay = -9.8;
      else { // speed of the hot gas here: a rising column that swirls, shared by neighbours, finer and quicker close to the fire
        const h = Math.max(0, p.y - 0.9), dx = p.x - bx - wx * h * 0.8, dz = p.z - bz - wz * h * 0.8, w = 0.15 + 0.16 * h, up = Math.exp(-(dx * dx + dz * dz) / (w * w)) * (0.25 + 0.95 * fire), S = Math.sin, X = p.x * 17, Y = p.y * 13 - t * 7, Z = p.z * 17, j = p.seed * 6.283, m = 0.20 + 0.42 * up;
        const gx = wx * 1.2 * Math.min(1, h * 2) + m * (S(Y + Z * 0.7 + 1.3) + 0.7 * S(Y * 2.3 - X + j) + 0.5 * S(t * 23 + j * 5)) - dx * up * 1.6, gz = wz * 1.2 * Math.min(1, h * 2) + m * (S(Y * 1.1 + X * 0.8 + 4.1) + 0.7 * S(Y * 2.1 + Z + j * 2) + 0.5 * S(t * 19 + j * 9)) - dz * up * 1.6, gy = 0.10 + up + 0.3 * m * S(X + Z + t * 5);
        const g = p.kind === ASH ? -0.35 : -9.8 * Math.min(1, 1.1 / p.drag); p.ax = (gx - p.vx) * p.drag; p.ay = (gy - p.vy) * p.drag + g; p.az = (gz - p.vz) * p.drag;
      }
      p.vx += p.ax * dt; p.vy += p.ay * dt; p.vz += p.az * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.kind !== SALT) { if (p.z < FIREBOX.z0 + 0.01) { p.z = FIREBOX.z0 + 0.01; p.vz = Math.abs(p.vz) * 0.4; p.az = 0; } if (p.y < FIREBOX.floorY + 0.005 && p.x < FIREBOX.x1) { p.y = FIREBOX.floorY + 0.005; p.vy = Math.abs(p.vy) * 0.35; p.vx *= 0.7; p.vz *= 0.7; p.ay = 0; } }
      if (p.age > p.crack) { p.crack = 9; const r = this.rng, k = 3 + r.int(3); for (let i = 0; i < k; i++) this.crumb(p.x, p.y, p.z, p.vx + r.gauss() * 0.55, p.vy + r.gauss() * 0.5, p.vz + r.gauss() * 0.55, 0.7); }   // a crumb cracks open in the air
      // it burns bright, holds, then goes red and out, breathing a little as it turns
      const hot = p.kind === SPARK ? p.heat * Math.pow(1 - a, 0.75) * (1 + 0.14 * Math.sin(t * 31 + p.seed * 50)) * Math.min(1, p.age * 40 + 0.3) : p.kind === ASH ? p.heat * Math.max(0, 1 - a * 3) : 0, o = n * 4;
      A[o] = p.x; A[o + 1] = p.y; A[o + 2] = p.z; A[o + 3] = p.kind === ASH ? p.size * Math.min(1, (1 - a) * 4) : p.size; B[o] = p.vx; B[o + 1] = p.vy; B[o + 2] = p.vz; B[o + 3] = hot; const lim = Math.min(1, 60 / (Math.hypot(p.ax, p.ay, p.az) + 1e-6)); C[o] = p.ax * lim; C[o + 1] = p.ay * lim; C[o + 2] = p.az * lim; C[o + 3] = p.kind + p.seed * 0.99; n++;
    }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n; this.mesh.visible = n > 0; this.a.needsUpdate = this.b.needsUpdate = this.c.needsUpdate = true;
  }
}
