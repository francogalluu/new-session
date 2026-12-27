import * as THREE from 'three/webgpu';
import { tsl, type N } from '../render/tsl';
import { SUN_DIR } from '../render/lighting';
import { FIREBOX } from '../config/layout';
const { attribute, texture, vec2, vec3, vec4, float, mix, smoothstep, positionGeometry, cameraPosition, cameraViewMatrix, cameraProjectionMatrix, uniform, varying, uv, Fn, floor, fract, exp, pow, dot, max, sqrt } = tsl;

export const premul = (m: THREE.NodeMaterial, node: N): void => {
  m.fragmentNode = node; m.transparent = true; m.depthWrite = false; m.depthTest = false; m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor; m.fog = false;
};
const blank = (r: number, g: number, b: number, a: number) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; };

/**
 * Filmed gas: 8 x 8 frames of a real fluid simulation (tools/fuego/humo.cpp), with the drift of the gas from frame to frame, so any moment in between is rebuilt by moving the smoke instead of cross-fading it.
 * `main` = sqrt of optical depth, light from the right, from the left, from above. `drift` = displacement per frame.
 */
export class Film {
  readonly main: N = texture(blank(0, 255, 255, 255)); readonly drift: N = texture(blank(128, 128, 0, 255));
  constructor(url: string, readonly tau: number, readonly step: number, half: boolean) { if (typeof document !== 'undefined') void this.load(url, half).catch((e) => console.error('humo', url, e)); }
  private async load(url: string, half: boolean): Promise<void> {
    const r = await fetch(url); if (!r.ok) throw new Error(`${r.status}`);
    const im = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), w = (im.width / 3) * 2, h = (im.height / 5) * 4, k = half ? 2 : 1;
    const read = (sx: number, sy: number, sw: number, sh: number, W: number, H: number) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true })!; x.imageSmoothingQuality = 'high'; x.drawImage(im, sx, sy, sw, sh, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; };
    const pack = (W: number, H: number, ch: (Uint8ClampedArray | null)[]) => { const d = new Uint8Array(W * H * 4); ch.forEach((s, c) => { for (let i = 0, n = W * H * 4; i < n; i += 4) d[i + c] = s ? s[i]! : 255; }); const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    const W = w / k, H = h / k, m = pack(W, H, [read(0, 0, w, h, W, H), read(w, 0, w / 2, h / 2, W, H), read(w, h / 2, w / 2, h / 2, W, H), read(w / 2, h, w / 4, h / 4, W, H)]); m.generateMipmaps = true; m.minFilter = THREE.LinearMipmapLinearFilter;
    this.main.value = m; this.drift.value = pack(w / 4, h / 4, [read(0, h, w / 4, h / 4, w / 4, h / 4), read(w / 4, h, w / 4, h / 4, w / 4, h / 4), null, null]); im.close();
  }
  /** The gas at `u` (0..1, y up) and frame `f` (0..64, any fraction): optical depth, light from the right, left, above. */
  at(u: N, f: N, loops: boolean): N {
    const f0 = floor(f), f1 = loops ? f0.add(1).mod(64) : f0.add(1).min(63), b = fract(f), cell = (q: N, i: N) => vec2(q.x.clamp(0.004, 0.996).add(i.mod(8)), float(1).sub(q.y.clamp(0.004, 0.996)).add(floor(i.div(8)))).div(8);
    const mv = (i: N) => this.drift.sample(cell(u, i)).xy.sub(128 / 255).mul((255 / 127) * this.step), a = this.main.sample(cell(u.sub(mv(f0).mul(b)), f0)), c = this.main.sample(cell(u.add(mv(f1).mul(b.oneMinus())), f1)), p = a.x.mul(a.x).mul(b.oneMinus()), q = c.x.mul(c.x).mul(b), s = p.add(q);
    return vec4(s.mul(this.tau), a.yzw.mul(p).add(c.yzw.mul(q)).div(s.max(1e-4)));
  }
}

/** Light on smoke at `wp`: the low sun scattered forward and cut by the leaves and the wall, the sky, and the embers from below. */
export function smokeLight(wp: N, right: N, L: N, thick: N, opt: N, gobo: (p: N) => N, warm: N): N {
  const S = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z), v = wp.sub(cameraPosition).normalize(), mu = dot(v, S), hg = float(0.36).div(pow(float(1.36).sub(mu.mul(1.2)).max(0.05), 1.5)).mul(0.9).add(0.30);
  const sx = dot(S, right), wr = max(sx, 0).pow(2), wl = max(sx.negate(), 0).pow(2), wt = float(SUN_DIR.y ** 2), wb = max(mu, 0).pow(2), sun = L.x.mul(wr).add(L.y.mul(wl)).add(L.z.mul(wt)).add(exp(opt.mul(-0.5)).mul(wb)).div(wr.add(wl).add(wt).add(wb));
  const crossX = wp.x.add(wp.z.sub(FIREBOX.z0).mul(SUN_DIR.x / -SUN_DIR.z)), lit = smoothstep(FIREBOX.x1 + 0.04, FIREBOX.x1 + 0.22, crossX).mul(smoothstep(1.00, 1.09, wp.y));
  return vec3(3.8, 2.68, 1.74).mul(hg).mul(lit).mul(gobo(wp)).mul(pow(sun.max(0.02), thick)).add(vec3(0.275, 0.33, 0.395).mul(L.z.mul(thick.min(1)).add(thick.min(1).oneMinus()).mul(0.6).add(0.4))).add(vec3(1.0, 0.33, 0.08).mul(smoothstep(1.42, 0.86, wp.y)).mul(warm));
}

export interface Column { x: number; y: number; z: number; /** 1 = the simulated size: a hot patch 0.34 m long, 1.2 m of smoke. */ scale: number; /** Optical strength. */ dens: number; /** 0 blue-white, 1 dirty grey. */ soot: number; /** Playing speed. */ speed: number; }

/** Standing columns of smoke: each one a filmed sheet that turns to the camera about its own axis and leans with the wind. */
export class Columns {
  readonly mesh: THREE.Mesh; private a: THREE.InstancedBufferAttribute; private b: THREE.InstancedBufferAttribute; private live: (Column & { t: number; flip: number; want: number })[] = []; private wind = uniform(new THREE.Vector3()); private order: number[] = [];
  constructor(film: Film, sceneViewZ: N, time: N, tile: THREE.Texture, gobo: (p: N) => N, readonly cap: number) {
    const q = new THREE.PlaneGeometry(1, 1, 2, 10).translate(0, 0.5, 0), g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.setAttribute('position', q.attributes.position!); g.setAttribute('uv', q.attributes.uv!); g.instanceCount = 0;
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.a.setUsage(THREE.DynamicDrawUsage); this.b.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iPos', this.a); g.setAttribute('iPar', this.b);
    for (let i = 0; i < cap; i++) { this.live.push({ x: 0, y: -9, z: 0, scale: 1, dens: 0, soot: 0, speed: 0.8, t: (i * 23.7) % 64, flip: i % 2 ? -1 : 1, want: 0 }); this.order.push(i); }
    const m = new THREE.NodeMaterial(), P = attribute('iPos', 'vec4'), A = attribute('iPar', 'vec4');   // iPos: x y z, scale with the sign of the mirror. iPar: frame, density, soot, seed
    const sc = P.w.abs(), to = cameraPosition.sub(P.xyz), flat = vec2(to.x, to.z).normalize(), side = vec3(flat.y, 0, flat.x.negate()), tip = to.normalize().y.clamp(0, 0.95), pg = positionGeometry, hy = pg.y.mul(sc).mul(1.2).toVar();
    const lean = hy.pow(1.35), sway = vec3(time.mul(0.63).add(P.x.mul(5)).sub(hy.mul(2.2)).sin(), 0, time.mul(0.47).add(P.z.mul(9)).sub(hy.mul(1.9)).sin()).mul(hy.mul(hy)).mul(0.045);
    const wp = P.xyz.add(side.mul(pg.x.mul(sc).mul(0.72))).add(vec3(0, hy, 0)).add(vec3(flat.x, 0, flat.y).mul(hy.mul(tip).mul(-0.22))).add(this.wind.mul(lean)).add(sway), cv = cameraViewMatrix.mul(vec4(wp, 1)); m.vertexNode = cameraProjectionMatrix.mul(cv);
    const W = varying(wp), z = varying(cv.z), par = varying(A), R = varying(side), fl = varying(P.w.sign()); m.side = THREE.DoubleSide;
    premul(m, Fn(() => {
      const u = uv(), up = pow(u.y, 0.74);   /* the smooth stretch is shorter over real meat: more film per metre near the root */
      const w1 = texture(tile, vec2(par.w.add(u.x.mul(0.16)), W.y.mul(0.55).sub(time.mul(0.20)))).level(2).r.sub(0.5), w2 = texture(tile, vec2(par.w.mul(3).add(u.x.mul(0.5)), W.y.mul(1.4).sub(time.mul(0.55)))).level(1.5).a.sub(0.5);   // each column wanders its own way, so two of them never show the same film
      const k = film.at(vec2(u.x.sub(0.5).add(w1.mul(0.22).add(w2.mul(0.05)).mul(smoothstep(0, 0.30, u.y))).mul(fl).add(0.5), up), par.x, true).toVar(), Lr = fl.greaterThan(0).select(k.yzw, k.zyw);
      const soft = smoothstep(0, mix(float(0.008), 0.10, u.y), z.sub(sceneViewZ)), near = smoothstep(0.15, 0.55, z.negate()), o = k.x.mul(par.y).toVar(), al = exp(o.negate()).oneMinus().mul(soft).mul(near).toVar();
      const tint = mix(mix(vec3(0.87, 0.94, 1.03), vec3(0.95, 0.95, 0.94), smoothstep(0.05, 0.7, o)), vec3(0.36, 0.335, 0.31), par.z);
      return vec4(smokeLight(W, R, Lr, sqrt(par.y.div(26)).min(1.6), o, gobo, par.z.mul(0.35).add(0.16)).mul(tint).mul(al), al);
    })());
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
  }
  /** Asks slot `i` for this column; what is not asked for again fades out by itself. */
  set(i: number, x: number, y: number, z: number, scale: number, dens: number, soot: number, speed = 0.8): void {
    const c = this.live[i]; if (!c) return; c.want = dens; if (c.dens < 0.15) { c.x = x; c.y = y; c.z = z; c.scale = scale; } c.soot += (soot - c.soot) * 0.05; c.speed = speed;
    if (Math.hypot(c.x - x, c.z - z) > 0.07) c.want = 0;                  // moved: the old smoke thins out first, the new column starts at the new place
    else { c.x += (x - c.x) * 0.1; c.y += (y - c.y) * 0.1; c.z += (z - c.z) * 0.1; c.scale += (scale - c.scale) * 0.03; }
  }
  update(dt: number, wx: number, wz: number, cam: THREE.Vector3 | null): void {
    (this.wind.value as THREE.Vector3).set(wx, 0, wz); const A = this.a.array as Float32Array, B = this.b.array as Float32Array; let n = 0;
    if (cam) this.order.sort((p, q) => { const a = this.live[p]!, b = this.live[q]!; return Math.hypot(b.x - cam.x, b.z - cam.z) - Math.hypot(a.x - cam.x, a.z - cam.z); });
    for (const i of this.order) { const c = this.live[i]!; c.dens += (c.want - c.dens) * Math.min(1, dt * (c.want > c.dens ? 1.1 : 1.6)); c.want = 0; c.t = (c.t + dt * 15 * c.speed) % 64; if (c.dens < 0.12) continue; A.set([c.x, c.y, c.z, c.scale * c.flip], n * 4); B.set([c.t, c.dens, c.soot, i * 0.371], n * 4); n++; }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n; this.mesh.visible = n > 0; this.a.needsUpdate = this.b.needsUpdate = true;
  }
}

interface Puff { age: number; life: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; grow: number; seed: number; dens: number; warm: number; }
/** Single breaths of smoke: a small hot ball that rolls up into a ring and thins out. */
export class Puffs {
  readonly mesh: THREE.Mesh; private a: THREE.InstancedBufferAttribute; private b: THREE.InstancedBufferAttribute; private p: Puff[] = [];
  constructor(film: Film, sceneViewZ: N, gobo: (p: N) => N, readonly cap: number) {
    const q = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.setAttribute('position', q.attributes.position!); g.setAttribute('uv', q.attributes.uv!); g.instanceCount = 0;
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.a.setUsage(THREE.DynamicDrawUsage); this.b.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iPos', this.a); g.setAttribute('iPar', this.b);
    for (let i = 0; i < cap; i++) this.p.push({ age: 1, life: 0, x: 0, y: -9, z: 0, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, seed: 0, dens: 0, warm: 0 });
    const m = new THREE.NodeMaterial(), P = attribute('iPos', 'vec4'), A = attribute('iPar', 'vec4');   // iPar: age 0..1, seed, density, warm
    const an = A.y.sub(0.5).mul(1.0), s = an.sin(), k = an.cos(), pg = positionGeometry, r = vec2(pg.x.mul(k).sub(pg.y.mul(s)), pg.x.mul(s).add(pg.y.mul(k))).mul(P.w), cv = cameraViewMatrix.mul(vec4(P.xyz, 1)).add(vec4(r, 0, 0)); m.vertexNode = cameraProjectionMatrix.mul(cv);
    const inv = tsl.cameraWorldMatrix, wp = varying(inv.mul(cv).xyz), R = varying(inv.mul(vec4(1, 0, 0, 0)).xyz), par = varying(A), z = varying(cv.z), siz = varying(P.w);
    premul(m, Fn(() => {
      const fl = fract(par.y.mul(7.3)).greaterThan(0.5).select(float(1), float(-1)), u = uv(), age = par.x, f = pow(age, 0.72).mul(62), K = film.at(vec2(u.x.sub(0.5).mul(fl).add(0.5), u.y), f, false).toVar(), Lr = fl.greaterThan(0).select(K.yzw, K.zyw);
      const life = smoothstep(0, 0.06, age).mul(pow(age.oneMinus().max(0), 1.15)), soft = smoothstep(0, siz.mul(0.30).add(0.015), z.sub(sceneViewZ)), near = smoothstep(0.18, 0.55, z.negate()), o = K.x.mul(par.z).mul(1.7).toVar(), al = exp(o.negate()).oneMinus().mul(life).mul(soft).mul(near).toVar();
      return vec4(smokeLight(wp, R, Lr, float(0.8), o, gobo, par.w.add(0.4).mul(0.22)).mul(mix(vec3(0.87, 0.94, 1.03), vec3(0.95, 0.95, 0.94), smoothstep(0.05, 0.6, o))).mul(al), al);
    })());
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 2;
  }
  add(o: Omit<Puff, 'age'>): void { let best = this.p[0]!, k = -1; for (const p of this.p) { const a = p.age / Math.max(0.01, p.life); if (a > k) { k = a; best = p; } } Object.assign(best, o, { age: 0 }); }
  update(dt: number, t: number, wx: number, wz: number): void {
    const A = this.a.array as Float32Array, B = this.b.array as Float32Array; let n = 0;
    for (const p of this.p) { p.age += dt; if (p.age >= p.life) continue; const k = 0.2 + Math.max(0, p.y - 1.0), sw = Math.sin(t * 1.7 + p.seed * 40 + p.y * 5) * 0.05, e = dt * 0.9; p.vx += (wx * k + sw - p.vx) * e; p.vz += (wz * k - p.vz) * e; p.vy += (0.24 - p.vy) * dt * 0.5; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.size += p.grow * dt; A.set([p.x, p.y, p.z, p.size], n * 4); B.set([p.age / p.life, p.seed, p.dens, p.warm], n * 4); n++; }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n; this.mesh.visible = n > 0; this.a.needsUpdate = this.b.needsUpdate = true;
  }
}
