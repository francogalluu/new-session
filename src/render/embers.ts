import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import { charcoal, v3 } from './geo';
import { CHAR_TILE, fireMaps } from './logscans';
import type { Materials } from './materials';
import { EMBER_STRIDE } from '../shared/protocol';
import { FIREBOX } from '../config/layout';
import { hash3 } from '../shared/rng';
const { attribute, texture, texture3D, uv, vec2, vec3, float, mix, smoothstep, positionWorld, exp } = tsl;

const VARIANTS = 8, CAP = 1800, FW = 68, FH = 30, CS = 0.024, half = THREE.DataUtils.toHalfFloat;

/** Glow of hot charcoal from temperature / 1000 °C: a dull blood red at 600, orange at 900. A soft knee keeps the hottest gaps orange and still modelled, never flat yellow lava or white haze. */
export const ember = (t: N): N => { const x0 = float(t).sub(0.80).max(-0.6), x = x0.div(x0.add(0.08).max(0).mul(5.5).add(1)).min(0.09); return vec3(exp(x.mul(10.5)).mul(1.30), exp(x.mul(13.5)).mul(0.158), exp(x.mul(18)).mul(0.005)); };

/** Instanced coals. Transforms and thermal state come straight from the sim's ember entities. */
export class EmberBed {
  readonly group = new THREE.Group();
  private meshes: THREE.InstancedMesh[] = [];
  private attrs: THREE.InstancedBufferAttribute[] = [];
  private seenX = new Float32Array(CAP); private seenZ = new Float32Array(CAP);
  private rot: THREE.Quaternion[] = [];
  private top = new Float32Array(FW * FH); private hot = new Float32Array(FW * FH); private wgt = new Float32Array(FW * FH);
  /** The bed as a height field: R height of its skin over the floor (m), G temperature of the coals there (/1000). Every coal reads from it which of its faces look at other coals. */
  private field = new THREE.DataTexture(new Uint16Array(FW * FH * 4), FW, FH, THREE.RGBAFormat, THREE.HalfFloatType);
  readonly time: N;
  constructor(mats: Materials, time: N, detail = 3) {
    this.time = time; this.field.minFilter = this.field.magFilter = THREE.LinearFilter; this.field.needsUpdate = true;
    const per = Math.ceil(CAP / VARIANTS), mat = this.material(mats);
    for (let i = 0; i < VARIANTS; i++) {
      const g = charcoal(i + 1, detail, i === 6 ? 1.9 : i === 7 ? 1.45 : 1), a = new THREE.InstancedBufferAttribute(new Float32Array(per * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute('iState', a);
      const m = new THREE.InstancedMesh(g, mat, per); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.castShadow = false; m.receiveShadow = true; m.count = 0;
      this.meshes.push(m); this.attrs.push(a); this.group.add(m);
    }
    for (let i = 0; i < CAP; i++) {
      const h = (k: number) => hash3(i, k, 5), q = new THREE.Quaternion().setFromEuler(new THREE.Euler((h(1) - 0.5) * 1.1, h(2) * 6.283, (h(3) - 0.5) * 0.9)); this.rot.push(q); this.seenX[i] = NaN;
    }
  }
  private material(mats: Materials): THREE.Material {
    const M = fireMaps(), st = attribute('iState', 'vec4'), T = st.x, air = st.z, id = st.w, r1 = tsl.hash(id.add(7)), r2 = tsl.hash(id.add(31)), r3 = tsl.hash(id.add(77)), end = attribute('end', 'float'), n = tsl.normalWorldGeometry, p = positionWorld;
    // scanned char, grain along the coal; a coal shows two to five of its cross cracks
    const q0 = uv(), q = q0.mul(0.0165 / CHAR_TILE).add(vec2(r1, r2)), C = texture(M.char, q), Cn = texture(M.charN, q).xy.mul(2).sub(1), fine = texture(mats.noise.fine, q0.mul(vec2(0.055, 0.075)).add(vec2(r3, r1))).r, puff = texture(mats.noise.tile, q0.mul(0.085).add(vec2(r2, r3))).ra, F = mats.frame(q0);
    // what this bit of surface looks at: the bed's skin a little way along its normal, against its own height
    const at = (o: N): N => texture(this.field, p.xz.add(o).sub(vec2(FIREBOX.x0, FIREBOX.z0)).div(vec2(FW * CS, FH * CS))).rg, here = at(vec2(0, 0)), there = at(n.xz.mul(0.021)), y = p.y.sub(FIREBOX.floorY), reach = 0.019;
    const deep = smoothstep(-0.004, 0.026, here.r.sub(y)), blocked = smoothstep(-0.006, 0.020, there.r.sub(y.add(n.y.mul(reach)))), shut = deep.mul(0.45).add(blocked.mul(0.55)).toVar();   // 1 = closed in by other coals, 0 = open sky
    // heat: the core's, less what the open faces lose to the sky; the whole bed breathes slowly, nothing twinkles
    const breath = texture3D(mats.noise.vol, vec3(p.x.mul(1.6), this.time.mul(0.045), p.z.mul(1.6))).r.sub(0.5), crack = C.g.mul(end.mul(0.5).oneMinus()), face = T.mul(0.90).add(0.165).add(air.mul(0.05)).add(breath.mul(0.10)).add(r2.sub(0.5).mul(0.08)).add(puff.y.sub(0.5).mul(0.24)).add(C.r.sub(0.5).mul(0.13)).add(fine.sub(0.5).mul(0.08));
    // ash: a soft pale coat, thick where the air is still and the coal is old, worn off corners, never in the cracks
    const cover = smoothstep(0.30, 0.78, st.y.mul(0.62).add(n.y.mul(0.17)).add(r1.sub(0.5).mul(0.44)).add(puff.x.sub(0.5).mul(1.25)).add(C.r.sub(0.5).mul(0.55)).add(fine.sub(0.5).mul(0.45)).sub(crack.mul(0.55)).sub(C.b.mul(0.20)).sub(air.mul(0.15)).add(0.15)).toVar();
    const skin = ember(face.sub(shut.oneMinus().mul(mix(float(0.33), 0.24, smoothstep(0.66, 0.82, T))))).mul(mix(float(0.20), 1, shut.pow(0.8))).mul(cover.mul(0.72).oneMinus()).mul(mix(float(0.40), 1.25, smoothstep(0.25, 0.75, C.r.add(fine.sub(0.5).mul(0.6))))), slit = ember(face.sub(shut.oneMinus().mul(0.10))).mul(crack).mul(mix(float(0.12), 0.45, shut));
    const coal = mix(vec3(0.0050, 0.0050, 0.0053), vec3(0.040, 0.038, 0.0385), smoothstep(0.20, 0.85, C.r.add(fine.sub(0.5).mul(0.35)))).mul(crack.mul(0.8).oneMinus()).mul(mix(float(0.7), 1.25, r3)), ashC = mix(vec3(0.155, 0.150, 0.145), vec3(0.44, 0.425, 0.405), smoothstep(0.30, 0.72, fine.mul(0.55).add(C.r.mul(0.45)))).mul(mix(float(0.72), 1.08, r2)), col = mix(coal, ashC, cover.mul(0.88)).mul(mix(float(1), 0.55, shut));
    // light the neighbours throw on it: this is what turns pale ash orange down in the gaps
    const lit = ember(there.g.mul(0.90).add(0.18)).mul(blocked).mul(shut).mul(col.mul(0.8).add(0.015)).mul(0.9).add(vec3(1.0, 0.36, 0.13).mul(col).mul(smoothstep(0.42, 0.70, here.g)).mul(n.y.mul(-0.16).add(0.20)));
    return mats.make({ color: col, rough: mix(float(0.72), 0.97, cover), normalW: mats.perturb(n, F.T, F.B, Cn.mul(mix(float(0.9), 0.5, cover)).mul(mix(float(1), 0.6, end)), 0.85), emissive: skin.add(slit).add(lit), embers: false, ao: shut.mul(0.75).oneMinus() });
  }
  update(e: Float32Array, count: number): void {
    const top = this.top, hot = this.hot, wgt = this.wgt, cell = (v: number, o: number, n: number) => Math.max(0, Math.min(n - 1, ((v - o) / CS) | 0)); top.fill(0); hot.fill(0); wgt.fill(0);
    for (let i = 0; i < count; i++) { const o = i * EMBER_STRIDE, r = e[o + 3]!, k = cell(e[o]!, FIREBOX.x0, FW) + FW * cell(e[o + 2]!, FIREBOX.z0, FH); if (r <= 0.0005) continue; top[k] = Math.max(top[k]!, e[o + 1]! + r * 0.7 - FIREBOX.floorY); hot[k]! += e[o + 4]! * r * r; wgt[k]! += r * r; }
    // smoothed a cell each way, so the picture of the bed does not jump when a coal crosses a border
    const D = this.field.image.data as unknown as Uint16Array; for (let j = 0; j < FH; j++) for (let i = 0; i < FW; i++) { let m = 0, w = 0, t = 0, u = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const x = i + a, z = j + b; if (x < 0 || z < 0 || x >= FW || z >= FH) continue; const k = x + FW * z, q = (a ? 0.5 : 1) * (b ? 0.5 : 1), v = top[k]!; m += v * q; w += v > 0 ? q : q * 0.35; t += hot[k]! * q; u += wgt[k]! * q; } const o = (i + j * FW) * 4; D[o] = half(w ? m / w : 0); D[o + 1] = half(u ? t / u / 1000 : 0); D[o + 3] = 15360; }
    this.field.needsUpdate = true;
    const n = new Array(VARIANTS).fill(0) as number[], M = _m, q = _q, P = _p, S = _s;
    for (let i = 0; i < count; i++) {
      const o = i * EMBER_STRIDE, r = e[o + 3]!; if (r <= 0.0005) continue;
      const v = i % VARIANTS, k = n[v]!++, x = e[o]!, y = e[o + 1]!, z = e[o + 2]!, R = this.rot[i]!;
      if (!Number.isNaN(this.seenX[i]!)) {                                   // roll coals that get pushed
        const dx = x - this.seenX[i]!, dz = z - this.seenZ[i]!, d = Math.hypot(dx, dz);
        if (d > 0.0004 && d < 0.2) { _ax.set(dz / d, 0, -dx / d); q.setFromAxisAngle(_ax, Math.min(1.2, (d / r) * 0.8)); R.premultiply(q); }
      }
      this.seenX[i] = x; this.seenZ[i] = z;
      const s = r * (1.10 + 0.22 * hash3(i, 9, 2)); M.compose(P.set(x, y, z), R, S.set(s, s, s)); this.meshes[v]!.setMatrixAt(k, M);
      const a = this.attrs[v]!.array as Float32Array; a[k * 4] = e[o + 4]! / 1000; a[k * 4 + 1] = e[o + 5]!; a[k * 4 + 2] = e[o + 6]!; a[k * 4 + 3] = Math.floor(hash3(i, 3, 3) * 997);
    }
    for (let v = 0; v < VARIANTS; v++) { const m = this.meshes[v]!; m.count = n[v]!; m.instanceMatrix.needsUpdate = true; this.attrs[v]!.needsUpdate = true; }
  }
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = v3(0, 0, 0), _s = v3(1, 1, 1), _ax = v3(0, 1, 0);
