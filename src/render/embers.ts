import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import { charcoal, v3 } from './geo';
import type { Materials } from './materials';
import { EMBER_STRIDE } from '../shared/protocol';
import { FIREBOX } from '../config/layout';
import { hash3 } from '../shared/rng';
const { attribute, texture3D, vec3, float, mix, smoothstep, positionGeometry, normalWorld, normalLocal, positionWorld, exp, pow, uniform, normalGeometry, cameraPosition, dot, varying } = tsl;

const VARIANTS = 8, CAP = 1800;

/** Incandescence of a surface at `t` (temperature / 1000 °C), Planck-like: luminance and hue both climb steeply. */
// Glow of hot wood and coal from a normalised temperature. Capped near 1000 °C, so fresh coals glow yellow-orange and never bloom into white haze.
export const blackbody = (t: N): N => { const x = float(t).sub(0.78).clamp(-0.6, 0.22); return vec3(exp(x.mul(12.5)).mul(1.55), exp(x.mul(17.5)).mul(0.235), exp(x.mul(24)).mul(0.016)); };

/** Instanced coals. Transforms and thermal state come straight from the sim's ember entities. */
export class EmberBed {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private attrs: THREE.InstancedBufferAttribute[] = [];
  private tops: THREE.InstancedBufferAttribute[] = [];
  private seenY = new Float32Array(CAP); private seenX = new Float32Array(CAP); private seenZ = new Float32Array(CAP);
  private rot: THREE.Quaternion[] = [];
  private top = new Float32Array(68 * 30); private skin = new Float32Array(68 * 30);
  readonly time: N;
  constructor(mats: Materials, time: N, detail = 3) {
    this.time = time;
    const per = Math.ceil(CAP / VARIANTS), mat = this.material(mats);
    for (let i = 0; i < VARIANTS; i++) {
      const g = charcoal(i + 1, detail, i === 6 ? 1.9 : i === 7 ? 1.4 : 1), a = new THREE.InstancedBufferAttribute(new Float32Array(per * 4), 4); a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('iState', a); const tp = new THREE.InstancedBufferAttribute(new Float32Array(per), 1); tp.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iTop', tp); this.tops.push(tp);
      const m = new THREE.InstancedMesh(g, mat, per); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.count = 0;
      this.meshes.push(m); this.attrs.push(a); this.group.add(m);
    }
    for (let i = 0; i < CAP; i++) {
      const h = (k: number) => hash3(i, k, 5), q = new THREE.Quaternion().setFromEuler(new THREE.Euler((h(1) - 0.5) * 1.1, h(2) * 6.283, (h(3) - 0.5) * 1.1)); this.rot.push(q); this.seenX[i] = NaN;
    }
  }
  private material(mats: Materials): THREE.Material {
    const vol = mats.noise.vol, st = attribute('iState', 'vec4'), T = st.x.sub(0.55).mul(1.35).add(0.655), air = st.z, buried = st.w.fract(), id = st.w.floor(), seed = id.div(97), r1 = tsl.hash(id.add(7)), r2 = tsl.hash(id.add(31));
    const p = positionGeometry.mul(0.17).add(vec3(seed.mul(3.1), seed.mul(7.7), seed.mul(1.3)));
    const a = texture3D(vol, p), b = texture3D(vol, p.mul(vec3(1.3, 3.4, 3.4)).add(0.37)), c = texture3D(vol, p.mul(4.1)), d = texture3D(vol, p.mul(vec3(5, 11, 11)).add(0.71));
    // cracks: borders of worley cells, mostly along the grain, on some faces only
    const up = normalWorld.y, cq = b.b.add(c.r.sub(0.5).mul(0.10)), fw = cq.fwidth(), crack = mix(float(0.10), smoothstep(float(0.11).add(fw), float(0.014), cq), smoothstep(0.12, 0.035, fw)).mul(smoothstep(0.30, 0.52, a.a)).mul(mix(float(1), 0.3, smoothstep(0.35, 0.9, up))).toVar();   // the ash skin on top hides most cracks; they open on the flanks. Cracks finer than a pixel fade to their average glow, so the bed does not sparkle
    const flick = texture3D(vol, vec3(seed.mul(5), this.time.mul(0.10), seed)).r.sub(0.5).mul(0.22).add(texture3D(vol, vec3(positionWorld.x.mul(1.7), this.time.mul(0.23), positionWorld.z.mul(1.7))).a.sub(0.5).mul(0.24));
    // A coal glows where it faces other coals: down in the gaps, underneath and inside its cracks. What looks at the sky loses heat, greys over and goes dark.
    const depth = attribute('iTop', 'float').sub(positionWorld.y).div(0.024).clamp(0, 1.2), cavity = smoothstep(0.12, 0.90, depth.mul(0.62).add(up.negate().mul(0.5).add(0.5).pow(1.5).mul(0.50)).add(c.r.sub(0.5).mul(0.28))).toVar();
    const powder = a.a.sub(0.5).mul(1.1).add(c.r.sub(0.5).mul(0.7)).add(d.r.sub(0.5).mul(0.35)), cover = smoothstep(0.34, 0.60, st.y.mul(0.62).add(r1.sub(0.5).mul(0.70)).add(up.mul(0.34)).add(0.01).add(powder).sub(cavity.mul(0.42)).sub(crack.mul(0.60)).sub(air.mul(0.20))).toVar();
    const local = T.sub(0.045).add(cavity.sub(0.62).mul(0.38)).add(crack.mul(mix(float(0.30), 0.10, cavity))).add(a.r.sub(0.5).mul(0.16)).add(r2.sub(0.5).mul(0.10)).add(flick.mul(0.5)).add(air.mul(0.14)).sub(cover.mul(0.05)); void buried;
    const glow = blackbody(local).mul(cover.mul(mix(float(0.86), 0.50, cavity)).oneMinus());
    const coal = mix(vec3(0.0055, 0.0052, 0.0052), vec3(0.026, 0.0245, 0.0240), d.r).mul(mix(float(0.7), 1.3, r2)), ashC = mix(vec3(0.115, 0.111, 0.107), vec3(0.33, 0.322, 0.31), smoothstep(0.28, 0.72, c.a.mul(0.6).add(d.a.mul(0.4)))).mul(mix(float(0.72), 1.08, r1)).mul(mix(float(1), 0.5, smoothstep(0.2, 1.0, depth)));
    const h = (q: N) => { const s = texture3D(vol, q.mul(vec3(1.3, 3.4, 3.4)).add(0.37)), f = texture3D(vol, q.mul(vec3(5, 11, 11)).add(0.71)); return f.r.mul(0.13).add(s.r.mul(0.22)).sub(smoothstep(0.085, 0.0, s.b).mul(0.26)); };
    const e = 0.007, h0 = h(p), g = vec3(h(p.add(vec3(e, 0, 0))).sub(h0), h(p.add(vec3(0, e, 0))).sub(h0), h(p.add(vec3(0, 0, e))).sub(h0)).div(e);
    const nW = normalWorld.sub(g.sub(normalGeometry.mul(dot(g, normalGeometry))).mul(0.085)).normalize();
    return mats.make({ color: mix(coal, ashC, cover), rough: mix(float(0.38), 0.97, cover), normalW: nW, emissive: glow, spec: false });
  }
  update(e: Float32Array, count: number): void {
    const cs = 0.024, W = 68, H = 30, top = this.top; top.fill(0);
    for (let i = 0; i < count; i++) { const o = i * EMBER_STRIDE, k = Math.max(0, Math.min(W - 1, ((e[o]! - FIREBOX.x0) / cs) | 0)) + W * Math.max(0, Math.min(H - 1, ((e[o + 2]! - FIREBOX.z0) / cs) | 0)); top[k] = Math.max(top[k]!, e[o + 1]! + e[o + 3]! * 0.7); }
    // height of the bed's skin around each cell, a little beyond the coal itself
    const skin = this.skin; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let m = 0, w = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const v = top[Math.max(0, Math.min(W - 1, i + a)) + W * Math.max(0, Math.min(H - 1, j + b))]!, q = a || b ? 1 : 1.5; if (v > 0) { m += v * q; w += q; } } skin[i + j * W] = w ? m / w : 0; }
    const n = new Array(VARIANTS).fill(0) as number[], M = _m, q = _q, P = _p, S = _s;
    for (let i = 0; i < count; i++) {
      const o = i * EMBER_STRIDE, r = e[o + 3]!; if (r <= 0.0005) continue;
      const v = i % VARIANTS, k = n[v]!++, x = e[o]!, y = e[o + 1]!, z = e[o + 2]!, R = this.rot[i]!;
      if (!Number.isNaN(this.seenX[i]!)) {                                   // roll coals that get pushed
        const dx = x - this.seenX[i]!, dz = z - this.seenZ[i]!, d = Math.hypot(dx, dz);
        if (d > 0.0004 && d < 0.2) { _ax.set(dz / d, 0, -dx / d); q.setFromAxisAngle(_ax, Math.min(1.2, (d / r) * 0.8)); R.premultiply(q); }
      }
      this.seenX[i] = x; this.seenY[i] = y; this.seenZ[i] = z;
      const s = r * (1.08 + 0.22 * hash3(i, 9, 2));
      M.compose(P.set(x, y, z), R, S.set(s, s, s)); this.meshes[v]!.setMatrixAt(k, M);
      const c = Math.max(0, Math.min(W - 1, ((x - FIREBOX.x0) / cs) | 0)) + W * Math.max(0, Math.min(H - 1, ((z - FIREBOX.z0) / cs) | 0));
      const bur = Math.min(0.98, Math.max(0, (top[c]! - (y + r * 0.7)) / 0.028));
      (this.tops[v]!.array as Float32Array)[k] = skin[c]!; const a = this.attrs[v]!.array as Float32Array; a[k * 4] = e[o + 4]! / 1000; a[k * 4 + 1] = e[o + 5]!; a[k * 4 + 2] = e[o + 6]!; a[k * 4 + 3] = Math.floor(hash3(i, 3, 3) * 96) + bur;
    }
    for (let v = 0; v < VARIANTS; v++) { const m = this.meshes[v]!; m.count = n[v]!; m.instanceMatrix.needsUpdate = true; this.attrs[v]!.needsUpdate = this.tops[v]!.needsUpdate = true; }
  }
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = v3(0, 0, 0), _s = v3(1, 1, 1), _ax = v3(0, 1, 0);
void pow; void uniform; void varying;
