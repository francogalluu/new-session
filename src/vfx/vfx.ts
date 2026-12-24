import * as THREE from 'three/webgpu';
import { tsl, type N } from '../render/tsl';
import type { Materials } from '../render/materials';
import { SUN_DIR, leafGobo } from '../render/lighting';
import { BRASERO, FIREBOX, GRILL } from '../config/layout';
import type { Snapshot } from '../shared/protocol';
import { Rng } from '../shared/rng';
const { attribute, texture3D, vec2, vec3, vec4, float, mix, smoothstep, positionGeometry, positionWorld, cameraPosition, uniform, Fn, Loop, Break, screenUV, cameraViewMatrix, cameraProjectionMatrix, cameraWorldMatrix, interleavedGradientNoise, screenCoordinate, varying, modelWorldMatrix, modelWorldMatrixInverse, dot, exp, max, min, length, uv, positionView, If, pow } = tsl;

const premul = (m: THREE.NodeMaterial, node: N) => {
  m.fragmentNode = node; m.transparent = true; m.depthWrite = false; m.depthTest = false; m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor; m.fog = false;
};
const PUFFS = 110, SPARKS = 160, FLARES = 3;

interface Puff { age: number; life: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; grow: number; seed: number; dens: number; rot: number; warm: number; }

/** Transparent effects, rendered at reduced resolution after TAA and composited premultiplied. */
export class Vfx {
  readonly scene = new THREE.Scene();
  readonly wind = new THREE.Vector3(-0.10, 0, 0.05);
  private flame: THREE.Mesh; private uFlame = uniform(0); private began = false; private flares: { m: THREE.Mesh; u: N; s: number }[] = [];
  private plume!: THREE.Mesh; private uPlume = uniform(0); private uWide = uniform(1); private uSoot = uniform(0); private puffs: Puff[] = []; private pm: THREE.InstancedBufferAttribute; private pn: THREE.InstancedBufferAttribute; private emit = 0; private emitB = 0;
  private sp: { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; heat: number }[] = []; private sa: THREE.InstancedBufferAttribute; private sb: THREE.InstancedBufferAttribute;
  private rng = new Rng(4242); private frame = uniform(0); smokeScale = 1;

  /** viewZ: linear view-space depth (negative) of the opaque scene at screenUV. */
  constructor(private mats: Materials, private time: N, private sceneViewZ: N, steps: number) {
    this.flame = this.makeFlame(this.uFlame, 0.62, 0.60, 0.52, steps, 1); this.flame.position.set((BRASERO.x0 + BRASERO.x1) / 2, BRASERO.barsY + 0.02, (BRASERO.z0 + BRASERO.z1) / 2); this.scene.add(this.flame);
    for (let i = 0; i < FLARES; i++) { const u = uniform(0), m = this.makeFlame(u, 0.28, 0.46, 0.28, Math.round(steps * 0.8), 7 + i * 3); m.visible = false; this.flares.push({ m, u, s: 0 }); this.scene.add(m); }
    this.plume = this.makePlume(steps); this.scene.add(this.plume);
    // smoke
    const q = new THREE.PlaneGeometry(1, 1), g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.setAttribute('position', q.attributes.position!); g.setAttribute('uv', q.attributes.uv!); g.instanceCount = PUFFS;
    this.pm = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4); this.pn = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4); this.pm.setUsage(THREE.DynamicDrawUsage); this.pn.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iPos', this.pm); g.setAttribute('iPar', this.pn);
    const sm = new THREE.Mesh(g, this.smokeMat()); sm.frustumCulled = false; sm.renderOrder = 2; this.scene.add(sm);
    for (let i = 0; i < PUFFS; i++) this.puffs.push({ age: 1, life: 0, x: 0, y: -9, z: 0, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, seed: this.rng.next(), dens: 0, rot: 0, warm: 0 });
    // sparks
    const h = new THREE.InstancedBufferGeometry(); h.index = q.index; h.setAttribute('position', q.attributes.position!); h.setAttribute('uv', q.attributes.uv!); h.instanceCount = SPARKS;
    this.sa = new THREE.InstancedBufferAttribute(new Float32Array(SPARKS * 4), 4); this.sb = new THREE.InstancedBufferAttribute(new Float32Array(SPARKS * 4), 4); h.setAttribute('iPos', this.sa); h.setAttribute('iVel', this.sb);
    const s = new THREE.Mesh(h, this.sparkMat()); s.frustumCulled = false; s.renderOrder = 3; this.scene.add(s); for (let i = 0; i < SPARKS; i++) this.sp.push({ x: 0, y: -9, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 0, heat: 0 });
  }

  /** Raymarched flame in a box: domain-warped rising noise carved by a tapering envelope; emission sits on the reaction sheet. */
  private makeFlame(level: N, w: number, h: number, d: number, steps: number, seed: number): THREE.Mesh {
    const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); const m = new THREE.NodeMaterial(); m.side = THREE.BackSide; const vol = this.mats.noise.vol, T = this.time;
    premul(m, Fn(() => {
      const ro = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz, rd = modelWorldMatrixInverse.mul(vec4(positionWorld.sub(cameraPosition), 0)).xyz.normalize().toVar();
      const inv = vec3(1).div(rd.add(1e-5)), a = vec3(-w / 2, 0, -d / 2).sub(ro).mul(inv), b = vec3(w / 2, h, d / 2).sub(ro).mul(inv), lo = min(a, b), hi = max(a, b);
      const t0 = max(max(lo.x, lo.y), max(lo.z, 0)).toVar(), t1 = min(min(hi.x, hi.y), hi.z).toVar();
      const fwd = cameraWorldMatrix.mul(vec4(0, 0, -1, 0)).xyz, scene = this.sceneViewZ.negate().div(dot(rd, fwd).max(0.05)); t1.assign(min(t1, scene));
      const dt = t1.sub(t0).max(0).div(steps).toVar(), t = t0.add(dt.mul(interleavedGradientNoise(screenCoordinate.xy.add(this.frame.mul(5.588))).mul(0.8))).toVar(), acc = vec3(0).toVar(), al = float(0).toVar();
      Loop(steps, () => {
        If(t.greaterThan(t1), () => { Break(); });
        const p = ro.add(rd.mul(t)), y = p.y.div(h).toVar(), q = vec3(p.x.div(w * 0.5), y, p.z.div(d * 0.5)).toVar(), sp = T.mul(1.25);
        const wv = texture3D(vol, vec3(p.x.mul(2.3).add(seed * 0.137), p.y.mul(1.5).sub(sp.mul(0.62)), p.z.mul(2.3)).add(0)), k = y.mul(0.95).add(0.10);
        const qx = q.x.add(wv.r.sub(0.5).mul(2.0).mul(k)), qz = q.z.add(wv.a.sub(0.5).mul(2.0).mul(k)), r = length(vec2(qx, qz));
        const n = texture3D(vol, vec3(p.x.mul(6.2).add(wv.a.mul(0.45)), p.y.mul(1.55).sub(sp.mul(1.05)).add(seed * 0.31), p.z.mul(6.2))), n2 = texture3D(vol, vec3(p.x.mul(10), p.y.mul(4.6).sub(sp.mul(1.9)), p.z.mul(10))).r;
        const hgt = level.mul(1.15).add(0.02), body = float(0.86).sub(r.mul(mix(float(1.75), 1.05, smoothstep(0.02, 0.30, y)))).sub(pow(y.div(hgt), 1.35).mul(0.80)).add(n.r.sub(0.5).mul(2.75)).add(n2.sub(0.5).mul(0.50)).sub(0.10).toVar();
        const dens = smoothstep(0.0, 0.085, body).mul(smoothstep(0.0, 0.05, y)).mul(smoothstep(1.0, 0.86, max(q.x.abs(), q.z.abs()))).mul(smoothstep(1, 0.88, y)).mul(level.mul(3).clamp(0, 1));
        // reaction sheet hot at the rim, sooty yellow inside, reddening as it climbs and thins
        const sheet = smoothstep(0.0, 0.16, body).mul(smoothstep(0.60, 0.16, body).mul(0.70).add(0.30)), heat = body.mul(1.05).add(0.52).sub(y.div(hgt.max(0.15)).mul(0.62)).clamp(0, 1);
        const col = mix(vec3(1.3, 0.115, 0.002), mix(vec3(3.6, 0.70, 0.014), vec3(8.0, 3.1, 0.34), smoothstep(0.62, 1.0, heat)), smoothstep(0.14, 0.60, heat));
        acc.addAssign(col.mul(sheet).mul(dens).mul(dt).mul(6).mul(al.oneMinus())); al.addAssign(al.oneMinus().mul(float(1).sub(exp(dens.mul(dt).mul(-8.5)))));
        t.addAssign(dt);
      });
      return vec4(acc.mul(1.25), al.mul(0.20));
    })());
    const o = new THREE.Mesh(g, m); o.renderOrder = 1; return o;
  }

  /** One continuous column over the meat: threads near the drip points that merge and break up as they climb. */
  private makePlume(steps: number): THREE.Mesh {
    const w = 0.86, h = 0.92, d = 0.52, g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); const m = new THREE.NodeMaterial(); m.side = THREE.BackSide; const vol = this.mats.noise.vol, T = this.time, lv = this.uPlume;
    premul(m, Fn(() => {
      const ro = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz, rd = modelWorldMatrixInverse.mul(vec4(positionWorld.sub(cameraPosition), 0)).xyz.normalize().toVar(), inv = vec3(1).div(rd.add(1e-5));
      const a = vec3(-w / 2, 0, -d / 2).sub(ro).mul(inv), b = vec3(w / 2, h, d / 2).sub(ro).mul(inv), lo = min(a, b), hi = max(a, b), t0 = max(max(lo.x, lo.y), max(lo.z, 0.10)).toVar(), t1 = min(min(hi.x, hi.y), hi.z).toVar();
      const fwd = cameraWorldMatrix.mul(vec4(0, 0, -1, 0)).xyz; t1.assign(min(t1, this.sceneViewZ.negate().div(dot(rd, fwd).max(0.05))));
      const dt = t1.sub(t0).max(0).div(steps).toVar(), t = t0.add(dt.mul(interleavedGradientNoise(screenCoordinate.xy.add(this.frame.mul(5.588))))).toVar(), acc = vec3(0).toVar(), al = float(0).toVar();
      const mid = modelWorldMatrix.mul(vec4(ro.add(rd.mul(t0.add(t1).mul(0.5))), 1)).xyz, gob = this.gobo(mid), S = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z), mu = dot(rd, S), hg = float(0.36).div(pow(float(1.36).sub(mu.mul(1.2)).max(0.05), 1.5)).mul(0.9).add(0.30);
      Loop(steps, () => {
        If(t.greaterThan(t1).or(al.greaterThan(0.93)), () => { Break(); });
        const p = ro.add(rd.mul(t)), y = p.y.div(h).toVar(), wv = texture3D(vol, vec3(p.x.mul(1.25), p.y.mul(0.85).sub(T.mul(0.17)), p.z.mul(1.25))), k = y.mul(0.62).add(0.05);
        const qx = p.x.add(y.pow(1.4).mul(0.13)).add(wv.r.sub(0.5).mul(k).mul(1.5)).toVar(), qz = p.z.add(wv.a.sub(0.5).mul(k)).toVar();
        const rx = mix(float(0.175), 0.105, smoothstep(0.0, 0.30, y)).mul(this.uWide).add(y.mul(0.17)), rz = mix(float(0.095), 0.075, smoothstep(0, 0.3, y)).add(y.mul(0.12)), env = smoothstep(1.0, 0.25, length(vec2(qx.div(rx), qz.div(rz))));
        const n = texture3D(vol, vec3(qx.mul(3.4), p.y.mul(0.75).sub(T.mul(0.36)), qz.mul(3.4))), n2 = texture3D(vol, vec3(qx.mul(8.5).add(n.a.mul(0.5)), p.y.mul(2.6).sub(T.mul(0.62)), qz.mul(8.5))).r;
        const f = n.r.add(n2.sub(0.5).mul(0.30)), thread = smoothstep(0.050, 0.004, f.sub(0.5).abs()), cloud = smoothstep(0.44, 0.66, f.add(n2.sub(0.5).mul(0.35)));
        const dens = env.mul(mix(thread, cloud.mul(0.55).add(thread.mul(0.30)), smoothstep(0.12, 0.65, y.add(lv.mul(0.18))))).mul(smoothstep(0.0, 0.17, y).mul(0.85).add(0.15)).mul(smoothstep(0.0, 0.03, y)).mul(smoothstep(1.0, 0.72, y)).mul(lv).toVar();
        const wp = modelWorldMatrix.mul(vec4(p, 1)).xyz, crossX = wp.x.add(wp.z.sub(FIREBOX.z0).mul(SUN_DIR.x / -SUN_DIR.z)), lit = smoothstep(FIREBOX.x1 + 0.04, FIREBOX.x1 + 0.22, crossX).mul(smoothstep(1.00, 1.09, wp.y));
        const L = vec3(3.5, 2.2, 1.2).mul(hg).mul(lit).mul(gob).add(vec3(0.21, 0.245, 0.29)).add(vec3(1.0, 0.34, 0.09).mul(smoothstep(0.42, 0.0, y).mul(0.30))).mul(mix(vec3(0.86, 0.90, 0.96), vec3(0.40, 0.39, 0.38), this.uSoot));
        const o = float(1).sub(exp(dens.mul(dt).mul(-17))); acc.addAssign(L.mul(o).mul(al.oneMinus())); al.addAssign(al.oneMinus().mul(o)); t.addAssign(dt);
      });
      return vec4(acc, al);
    })());
    const o = new THREE.Mesh(g, m); o.renderOrder = 2; o.frustumCulled = false; return o;
  }
  private billboard(size: N, rot: N, c: N): N {
    const p = positionGeometry, s = rot.sin(), k = rot.cos(), r = vec2(p.x.mul(k).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(k))).mul(size);
    return cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(c, 1)).add(vec4(r, 0, 0)));
  }
  private smokeMat(): THREE.NodeMaterial {
    const m = new THREE.NodeMaterial(), P = attribute('iPos', 'vec4'), A = attribute('iPar', 'vec4'), vol = this.mats.noise.vol; // iPar: age01, seed, density, warm
    m.vertexNode = this.billboard(P.w, A.y.sub(0.5).mul(1.1).add(A.x.mul(A.y.sub(0.5)).mul(1.6)), P.xyz);
    const c = varying(P.xyz), par = varying(A), siz = varying(P.w), viewC = varying(cameraViewMatrix.mul(vec4(P.xyz, 1)).z);
    premul(m, Fn(() => {
      const q = uv().sub(0.5).mul(2), age = par.x, sd = par.y, cur = texture3D(this.mats.noise.vol, vec3(sd.mul(9.1), q.y.mul(0.16).add(sd.mul(2.7)), this.time.mul(0.07))).r.sub(0.5).mul(1.1), r = length(vec2(q.x.add(cur.mul(smoothstep(1, 0.4, q.y.abs()))).mul(float(1).add(age.oneMinus().pow(2.2).mul(3.2))), q.y));
      const w1 = texture3D(vol, vec3(q.x.mul(0.23).add(sd.mul(7.1)), q.y.mul(0.23).add(sd.mul(3.3)), this.time.mul(0.045).add(sd))), w2 = texture3D(vol, vec3(q.x.mul(0.55).add(w1.r.mul(0.35)).add(sd), q.y.mul(0.55).add(w1.a.mul(0.35)), this.time.mul(0.08).add(sd.mul(5))));
      const n = w1.r.mul(0.62).add(w2.r.mul(0.42)), shape = smoothstep(1.0, 0.12, r.add(n.sub(0.5).mul(0.9))), wisp = smoothstep(0.40, 0.70, n.add(age.oneMinus().mul(0.12)));
      const life = smoothstep(0.0, 0.12, age).mul(pow(age.oneMinus().max(0), 1.4)), soft = smoothstep(0.0, siz.mul(0.35).add(0.02), viewC.sub(this.sceneViewZ)), near = smoothstep(0.18, 0.55, viewC.negate());
      const a = shape.mul(wisp).mul(life).mul(par.z).mul(soft).mul(near).clamp(0, 0.5).toVar();
      // lighting: strong forward scatter from the low sun behind it, cut into shafts by the tree gobo and the back wall's shadow
      const wp = c.add(cameraWorldMatrix.mul(vec4(q.mul(siz).mul(0.5), 0, 0)).xyz), S = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z), v = wp.sub(cameraPosition).normalize(), mu = dot(v, S), hg = float(0.36).div(pow(float(1.36).sub(mu.mul(1.2)).max(0.05), 1.5)).mul(0.9).add(0.22);
      const crossX = wp.x.add(wp.z.sub(FIREBOX.z0).mul(SUN_DIR.x / -SUN_DIR.z)), lit = smoothstep(FIREBOX.x1 + 0.04, FIREBOX.x1 + 0.22, crossX).mul(smoothstep(1.00, 1.09, wp.y)), rim = smoothstep(0.62, 0.36, n).mul(0.6).add(0.6);
      const gob = this.gobo(wp), glow = smoothstep(1.35, 0.85, wp.y).mul(0.20).mul(par.w.add(0.4));
      const L = vec3(4.4, 2.75, 1.45).mul(hg).mul(lit).mul(gob).mul(rim).add(vec3(0.19, 0.225, 0.275)).add(vec3(1.0, 0.30, 0.07).mul(glow));
      return vec4(L.mul(a).mul(vec3(0.90, 0.92, 0.95)), a);
    })());
    return m;
  }
  private gobo(p: N): N {
    const s = SUN_DIR, a = new THREE.Vector3(0, 1, 0).cross(s).normalize(), b = s.clone().cross(a), q = vec2(dot(p, vec3(a.x, a.y, a.z)), dot(p, vec3(b.x, b.y, b.z))), tile = this.mats.noise.tile;
    const n1 = tsl.texture(tile, q.mul(0.21).add(vec2(0.13, 0.41))).level(3).r, n2 = tsl.texture(tile, q.mul(0.62)).level(2.6).g; return mix(float(0.16), 1, smoothstep(0.31, 0.50, n1.mul(0.75).add(n2.mul(0.35))));
  }
  private sparkMat(): THREE.NodeMaterial {
    const m = new THREE.NodeMaterial(), P = attribute('iPos', 'vec4'), V = attribute('iVel', 'vec4'), cv = cameraViewMatrix.mul(vec4(P.xyz, 1)), vv = cameraViewMatrix.mul(vec4(V.xyz, 0)).xy, sp = length(vv).max(0.001), dir = vv.div(sp), len = sp.mul(0.016).clamp(0.0012, 0.045), wd = float(0.0011);
    const o = dir.mul(positionGeometry.y.mul(len.add(wd))).add(vec2(dir.y.negate(), dir.x).mul(positionGeometry.x.mul(wd).mul(1.6)));
    m.vertexNode = cameraProjectionMatrix.mul(cv.add(vec4(o, 0, 0))); const heat = varying(P.w), z = varying(cv.z);
    premul(m, Fn(() => { const q = uv().sub(0.5).mul(2), f = smoothstep(1, 0.1, length(q)).mul(smoothstep(-0.004, 0.004, z.sub(this.sceneViewZ))); return heat.lessThan(0).select(vec4(vec3(1.9, 1.7, 1.45).mul(f), f), vec4(mix(vec3(6, 0.9, 0.05), vec3(26, 11, 2.6), heat).mul(f).mul(smoothstep(0, 0.35, heat)), 0)); })());
    return m;
  }

  puff(x: number, y: number, z: number, dens: number, size: number, up = 0.35, warm = 0): void {
    let best = this.puffs[0]!, k = -1; for (const p of this.puffs) { const a = p.age / Math.max(0.01, p.life); if (a > k) { k = a; best = p; } }
    const r = this.rng; Object.assign(best, { age: 0, life: r.range(2.2, 4.2), x, y, z, vx: r.gauss() * 0.02, vy: up * r.range(0.8, 1.25), vz: r.gauss() * 0.02, size, grow: r.range(0.12, 0.22), seed: r.next(), dens, warm });
  }
  spark(x: number, y: number, z: number, n: number, v: number): void {
    const r = this.rng; for (let i = 0; i < n; i++) { let b = this.sp[0]!, k = -1; for (const s of this.sp) { const a = s.age / Math.max(0.01, s.life); if (a > k) { k = a; b = s; } } Object.assign(b, { x: x + r.gauss() * 0.012, y, z: z + r.gauss() * 0.012, vx: r.gauss() * 0.28 * v, vy: r.range(0.5, 1.9) * v, vz: r.gauss() * 0.28 * v, age: 0, life: r.range(0.35, 1.5), heat: 1 }); }
  }

  /** Coarse salt leaving the fingers at (x,y,z), landing at height `floor`. */
  salt(x: number, y: number, z: number, n: number, floor: number): void {
    const r = this.rng; for (let i = 0; i < n; i++) { let b = this.sp[0]!, k = -1; for (const s of this.sp) { const a = s.age / Math.max(0.01, s.life); if (a > k) { k = a; b = s; } } Object.assign(b, { x: x + r.gauss() * 0.016, y: y + r.next() * 0.03, z: z + r.gauss() * 0.016, vx: r.gauss() * 0.05, vy: -0.3, vz: r.gauss() * 0.05, age: 0, life: Math.sqrt((2 * Math.max(0.02, y - floor)) / 9.8), heat: -1 }); }
  }

  update(dt: number, t: number, s: Snapshot): void {
    if (!this.began) { this.began = true; this.uFlame.value = s.bed.flame; }
    this.frame.value = (this.frame.value + 1) % 64; this.uFlame.value += (Math.max(s.bed.flame, s.fire.small * 0.55) - this.uFlame.value) * Math.min(1, dt * 3); this.flame.visible = this.uFlame.value > 0.03;
    const r = this.rng;
    for (let i = 0; i < FLARES; i++) { const f = this.flares[i]!, src = s.flares[i]; f.s += ((src ? src.s : 0) - f.s) * Math.min(1, dt * 7); f.u.value = f.s * 0.95; f.m.visible = f.s > 0.02; if (src) f.m.position.set(src.x, FIREBOX.floorY + 0.03, src.z); }
    for (const e of s.events) {
      if (e.type === 'drip') { this.puff(e.x, FIREBOX.floorY + 0.06, e.z, 0.10 + 0.18 * e.s, 0.05, 0.45, 1); }
      else if (e.type === 'pop' || e.type === 'spark') this.spark(e.x, e.y, e.z, 2 + ((e.s * 9) | 0), 0.7 + e.s * 0.6);
      else if (e.type === 'flare') this.spark(e.x, FIREBOX.floorY + 0.07, e.z, 10, 1);
    }
    // steady smoke: thin veil off the meat, a little more from the wood fire, thick when fat burns
    let W = 0, cx = 0, cz = 0, xx = 0, mk = 0, ch = 0, ar = 0; for (const m of s.meats) if (m.pose.place === 'parrilla') { const sp = m.stats, b = (sp.charArea[0] + sp.charArea[1]) / 2, w = 0.15 + m.rates.smoke + b; W += w; cx += w * m.pose.x; cz += w * m.pose.z; xx += w * m.pose.x ** 2; mk = Math.max(mk, m.rates.smoke); ch += b; ar++; }
    const flareS = s.flares.reduce((a, f) => a + f.s, 0);
    const on = W > 0, burnt = ar ? ch / ar : 0, want = on ? Math.min(1.5, 0.09 + 0.44 * mk + 0.14 * flareS + 0.7 * burnt) * this.smokeScale : 0;
    this.uPlume.value += (want - this.uPlume.value) * Math.min(1, dt * (on ? 1.6 : 3)); this.uSoot.value = Math.min(1, 0.5 * flareS + 1.2 * burnt); this.plume.visible = this.uPlume.value > 0.02; if (on) { const k = Math.min(1, dt * 2), P = this.plume.position, first = this.uPlume.value < 0.03; cx /= W; cz /= W; P.set(first ? cx : P.x + (cx - P.x) * k, FIREBOX.floorY + s.grillH + 0.012, first ? cz : P.z + (cz - P.z) * k); this.uWide.value += (Math.min(1.7, 0.75 + 5 * Math.sqrt(Math.max(0, xx / W - cx * cx))) - this.uWide.value) * k; }
    this.emit += dt * (on ? 0 : 4); while (this.emit > 1) { this.emit--; this.puff(r.range(GRILL.x0, GRILL.x1), FIREBOX.floorY + 0.2, r.range(-0.2, 0.2), 0.035 * this.smokeScale, 0.15, 0.32, 0.3); }
    this.emitB += dt * (s.fire.lit ? 2 + 5 * Math.max(s.bed.flame, s.fire.small) : 0); while (this.emitB > 1) { this.emitB--; this.puff(-0.78 + r.gauss() * 0.07, 1.22 + r.next() * 0.15, -0.02 + r.gauss() * 0.06, 0.16 * this.smokeScale, r.range(0.14, 0.22), 0.55, 0.2); }
    const gust = 1 + 0.6 * Math.sin(t * 0.5) + 0.3 * Math.sin(t * 1.27 + 1); const A = this.pm.array as Float32Array, B = this.pn.array as Float32Array;
    for (let i = 0; i < PUFFS; i++) { const p = this.puffs[i]!; p.age += dt; const a = Math.min(1, p.age / Math.max(0.01, p.life)), k = Math.max(0, p.y - 1.0); const sw = Math.sin(t * 1.7 + p.seed * 40 + p.y * 5) * 0.05; p.vx += (this.wind.x * gust * (0.2 + k) + sw - p.vx) * dt * 0.9; p.vz += (this.wind.z * gust * (0.2 + k) - p.vz) * dt * 0.9; p.vy += (0.24 - p.vy) * dt * 0.5; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.size += p.grow * dt; A[i * 4] = p.x; A[i * 4 + 1] = p.y; A[i * 4 + 2] = p.z; A[i * 4 + 3] = a >= 1 ? 0 : p.size; B[i * 4] = a; B[i * 4 + 1] = p.seed; B[i * 4 + 2] = p.dens; B[i * 4 + 3] = p.warm; }
    this.pm.needsUpdate = this.pn.needsUpdate = true;
    if (r.next() < dt * (s.fire.lit ? 0.4 + 5 * s.bed.flame + 2 * s.fire.small : 0)) this.spark(-0.78 + r.gauss() * 0.08, 1.0, -0.02 + r.gauss() * 0.08, 1 + r.int(3), 0.8);
    const C = this.sa.array as Float32Array, D = this.sb.array as Float32Array;
    for (let i = 0; i < SPARKS; i++) { const p = this.sp[i]!; p.age += dt; const a = p.age / Math.max(0.01, p.life), dr = Math.exp(-1.9 * dt); if (p.heat < 0) { p.vy -= 9.8 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; } else if (a < 1) { p.vx = p.vx * dr + (Math.sin(t * 9 + i) * 0.5 + this.wind.x) * dt; p.vy = p.vy * dr + (0.55 - a * 0.9) * dt; p.vz = p.vz * dr + Math.cos(t * 8 + i * 2) * 0.5 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; if (p.z < FIREBOX.z0 + 0.01) { p.z = FIREBOX.z0 + 0.01; p.vz *= -0.4; } if (p.y < FIREBOX.floorY + 0.005) { p.y = FIREBOX.floorY + 0.005; p.vy *= -0.35; } } C[i * 4] = p.x; C[i * 4 + 1] = a < 1 ? p.y : -9; C[i * 4 + 2] = p.z; C[i * 4 + 3] = p.heat < 0 ? -1 : Math.max(0, 1 - a); D[i * 4] = p.vx; D[i * 4 + 1] = p.vy; D[i * 4 + 2] = p.vz; }
    this.sa.needsUpdate = this.sb.needsUpdate = true;
  }
}
void leafGobo; void modelWorldMatrix; void positionView;
