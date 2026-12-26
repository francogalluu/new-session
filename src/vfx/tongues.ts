import * as THREE from 'three/webgpu';
import { tsl, type N } from '../render/tsl';
import type { Materials } from '../render/materials';
import { hash3 } from '../shared/rng';
const { attribute, texture, vec2, vec3, vec4, float, mix, smoothstep, positionGeometry, cameraPosition, cameraViewMatrix, cameraProjectionMatrix, varying, uv, Fn, fract, sin, abs, pow } = tsl;

/** A place that burns: a stretch of wood (or burning fat) of half length `half` turned by `yaw`, with the strength 0..1 of its fire. */
export interface Hearth { x: number; y: number; z: number; yaw: number; half: number; level: number; size: number; }

/**
 * Fire as separate tongues, each one a thin sheet standing on the wood that feeds it. A tongue swells, stretches, tears off its root and dies, then starts again somewhere else.
 * Drawn in the main picture at full resolution, purely additive: clean flame hides nothing behind it. Two or three texture reads per pixel instead of a raymarch.
 */
export class Tongues {
  readonly mesh: THREE.Mesh; private root: THREE.InstancedBufferAttribute; private par: THREE.InstancedBufferAttribute; private cyc: { t: number; k: number }[] = [];
  constructor(private mats: Materials, private time: N, sceneViewZ: N, private cap: number) {
    const q = new THREE.PlaneGeometry(2, 1, 1, 6).translate(0, 0.5, 0), g = new THREE.InstancedBufferGeometry(); g.index = q.index; g.setAttribute('position', q.attributes.position!); g.setAttribute('uv', q.attributes.uv!); g.instanceCount = cap;
    this.root = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.par = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.root.setUsage(THREE.DynamicDrawUsage); this.par.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iRoot', this.root); g.setAttribute('iPar', this.par);
    for (let i = 0; i < cap; i++) this.cyc.push({ t: hash3(i, 1, 9), k: 0 });
    this.mesh = new THREE.Mesh(g, this.material(sceneViewZ)); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }
  private material(sceneViewZ: N): THREE.Material {
    const m = new THREE.NodeMaterial(), R = attribute('iRoot', 'vec4'), A = attribute('iPar', 'vec4'), t = this.mats.noise.tile, T = this.time;   // iRoot: x y z seed. iPar: half width, height, age 0..1, level
    // upright card turned to the camera about its own axis; leaning back when looked at from above, so it never shows its edge
    const to = cameraPosition.sub(R.xyz), flat = vec2(to.x, to.z).normalize(), side = vec3(flat.y, 0, flat.x.negate()), tip = to.normalize().y.clamp(0, 0.95), back = vec3(flat.x.negate(), 0, flat.y.negate()), up = vec3(0, 1, 0).add(back.mul(tip.mul(0.75))).normalize();
    const p = positionGeometry, card = A.x.mul(1.7).add(A.y.mul(0.42)), wp = R.xyz.add(side.mul(p.x.mul(card))).add(up.mul(p.y.mul(A.y))), cv = cameraViewMatrix.mul(vec4(wp, 1)); m.vertexNode = cameraProjectionMatrix.mul(cv);
    const r = varying(R), a = varying(A), z = varying(cv.z), X0 = varying(p.x.mul(card)), PX = varying(p.x);
    m.fragmentNode = Fn(() => {
      const y = uv().y.toVar(), sd = r.w, my = y.mul(a.y).toVar(), hs = my.div(0.30);                 // metres from here on: big and small tongues move alike
      // the sheet waves more the higher it is; the wave itself climbs with the gas, faster in the fine detail
      const w1 = texture(t, vec2(sd.mul(3.7), my.mul(0.85).sub(T.mul(0.95)).add(sd))).level(1).r.sub(0.5), w2 = texture(t, vec2(sd.mul(7.1), my.mul(2.7).sub(T.mul(3.6)).add(sd.mul(2)))).level(1).a.sub(0.5);
      const mx = X0.add(w1.mul(pow(hs, 1.2)).mul(0.21)).add(w2.mul(hs.min(1)).mul(0.045)).toVar(), x = mx.div(a.x);
      const age = a.z, grow = smoothstep(0, 0.45, age), hgt = mix(float(0.42), 0.97, grow), tear = smoothstep(0.60, 1.0, age).mul(0.80), k = y.div(hgt);
      const wd = pow(float(1).sub(k).max(0), 0.62).mul(mix(float(1.0), 0.80, grow)).mul(smoothstep(-0.05, 0.12, y.sub(tear).add(tear.lessThan(0.01).select(float(0.12), float(0)))));
      // forks and holes bitten out of it from above
      const bite = texture(t, vec2(mx.mul(6.5).add(sd.mul(5.3)), my.mul(1.7).sub(T.mul(2.5)))).level(0.5).r.sub(0.5), silk = texture(t, vec2(mx.mul(9).add(bite.mul(0.9)).add(sd), my.mul(1.2).sub(T.mul(2.1)))).level(1.5).r;
      const d = wd.sub(abs(x).mul(0.92)).add(bite.mul(y.mul(3.6).add(0.55))).sub(y.mul(0.12)).mul(smoothstep(0.0, 0.05, wd)).toVar();
      const body = smoothstep(-0.04, mix(float(0.20), 0.36, y), d).mul(smoothstep(-0.04, 0.10, d).mul(0.55).add(0.45))   /* soft gas edge, not a cut-out sheet */, skin = smoothstep(0.55, 0.08, d), die = smoothstep(1.0, 0.74, age).mul(smoothstep(0, 0.12, age)), rag = my.add(bite.mul(0.045)), foot = smoothstep(0.004, 0.042, rag.max(tear.mul(0.2)));
      // blue and nearly clear where the gas leaves the wood, then a bright rim round a clearer inside, red where it thins out
      const heat = d.mul(0.85).add(0.66).sub(k.mul(0.66)).add(silk.sub(0.5).mul(0.5)).clamp(0, 1);
      const hot = mix(vec3(0.42, 0.030, 0.001).mul(smoothstep(1.0, 0.6, k).mul(0.6).add(0.4)), mix(vec3(1.05, 0.250, 0.010), vec3(1.65, 0.66, 0.070), smoothstep(0.60, 1.0, heat)), smoothstep(0.10, 0.55, heat));
      const col = mix(vec3(0.016, 0.030, 0.090).add(hot.mul(0.12)), hot.mul(skin.mul(0.85).add(0.15)).mul(smoothstep(0.25, 0.75, silk).mul(0.70).add(0.40)), foot);   /* bright rim, clearer inside, dark gaps where the sheet thins */
      const soft = smoothstep(0.0, 0.012, z.sub(sceneViewZ)).mul(smoothstep(0.002, 0.026, rag)), e = body.mul(die).mul(soft).mul(a.w.mul(2.2).clamp(0, 1)).mul(smoothstep(0.5, 0.34, abs(PX))).mul(smoothstep(1.0, 0.82, y));   /* never a straight card edge */
      return vec4(col.mul(e).mul(0.78), body.mul(e).mul(smoothstep(0.55, 1, k).mul(0.05).add(smoothstep(0.85, 0.15, k).mul(skin.oneMinus()).mul(0.16))));   // the dense lower body hides what is behind it a little; tips stay clear
    })();
    m.transparent = true; m.depthWrite = false; m.depthTest = false; m.side = THREE.DoubleSide; m.fog = false; m.blending = THREE.CustomBlending; m.blendEquation = THREE.AddEquation; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; void sin; void fract;
    return m;
  }
  /** Shares the tongues out among whatever burns, in proportion to its strength. */
  update(dt: number, wind: THREE.Vector3, H: readonly Hearth[]): void {
    const A = this.root.array as Float32Array, B = this.par.array as Float32Array; let i = 0;
    const total = H.reduce((s, h) => s + (h.level > 0.03 ? 0.35 + h.level * h.size : 0), 0), each = Math.min(6, total ? this.cap / total : 0);
    for (let h = 0; h < H.length; h++) {
      const q = H[h]!, n = q.level > 0.03 ? Math.max(1, Math.floor(each * (0.35 + q.level * q.size))) : 0, c = Math.cos(q.yaw), s = Math.sin(q.yaw);
      for (let j = 0; j < n && i < this.cap; j++, i++) {
        const y = this.cyc[i]!, r = (k: number) => hash3(i * 7 + h, y.k, k, 31); y.t += dt * (0.95 + 1.1 * hash3(i, 2, 9)) / (0.7 + 0.6 * q.size); if (y.t >= 1) { y.t -= Math.floor(y.t); y.k++; }
        const u = (r(1) * 2 - 1) * q.half, e = 1 - 0.6 * Math.pow(Math.abs(u) / q.half, 2), v = (r(2) - 0.5) * 0.045 * q.size, tall = (0.35 + 0.95 * r(3) * r(3) + 0.35 * r(4)) * e * (0.35 + 0.80 * q.level) * q.size, o = i * 4;
        A[o] = q.x + u * c + v * s + wind.x * 0.10 * y.t; A[o + 1] = q.y - 0.008 + 0.014 * r(5); A[o + 2] = q.z - u * s + v * c + wind.z * 0.10 * y.t; A[o + 3] = hash3(i, y.k, 6, 31);
        B[o] = (0.026 + 0.050 * r(7) * r(7)) * (0.7 + 0.5 * q.level) * Math.sqrt(q.size); /* broad sheets that overlap into one body, not ribbons */ B[o + 1] = Math.max(0.05, 0.34 * tall); B[o + 2] = y.t; B[o + 3] = q.level;
      }
    }
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = i; this.mesh.visible = i > 0; this.root.needsUpdate = this.par.needsUpdate = true;
  }
}
