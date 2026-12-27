import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import { FIREBOX } from '../config/layout';
import { HEAT_H, HEAT_W } from '../shared/protocol';
const { uniform, uniformArray, vec3, vec4, float, Fn, Loop, positionWorld, normalWorld, cameraPosition, max, dot, reflect, smoothstep, mix, pow, texture, vec2 } = tsl;

export const PX = 6, PZ = 2, PATCHES = PX * PZ, EMITTERS = PATCHES + 2;
/** Direction TOWARD the sun: low, from the right and slightly behind the back wall, so smoke and wet meat are rim lit. */
export const SUN_DIR = new THREE.Vector3(0.80, 0.43, -0.23).normalize();

/**
 * The ember bed as an area light. The sim's radiosity grid is reduced to PX*PZ emitting patches plus two volumetric emitters
 * (brasero flame, flare-up). Every material evaluates their form factors, so what lights the bricks is the real bed.
 */
export class EmberLight {
  /** xyz = centre, w = radiant scalar (already scaled to render units). */
  readonly data = Array.from({ length: EMITTERS }, () => new THREE.Vector4());
  readonly u: N = uniformArray(this.data, 'vec4');
  readonly tint: N = uniform(new THREE.Color(1.0, 0.36, 0.10));
  readonly flameTint: N = uniform(new THREE.Color(1.0, 0.50, 0.19));
  readonly gain: N = uniform(0.68);
  private base = new Float32Array(EMITTERS);
  readonly total = { value: 0 };

  update(heat: Float32Array, flame: number, flares: { x: number; z: number; s: number }[], time: number): void {
    const sx = (FIREBOX.x1 - FIREBOX.x0) / PX, sz = (FIREBOX.z1 - FIREBOX.z0) / PZ;
    let tot = 0;
    for (let j = 0; j < PZ; j++) for (let i = 0; i < PX; i++) {
      let s = 0, c = 0, mx = 0, mz = 0;
      const a0 = Math.floor((i * HEAT_W) / PX), a1 = Math.floor(((i + 1) * HEAT_W) / PX), b0 = (j * HEAT_H) / PZ, b1 = ((j + 1) * HEAT_H) / PZ;
      for (let b = b0; b < b1; b++) for (let a = a0; a < a1; a++) { const v = heat[a + b * HEAT_W]!; s += v; mx += v * a; mz += v * b; c++; }
      const k = i + j * PX, cx = s > 1 ? mx / s : (a0 + a1 - 1) / 2, cz = s > 1 ? mz / s : (b0 + b1 - 1) / 2;
      this.base[k] = s / c;
      const f = 1 + 0.07 * Math.sin(time * 3.1 + k * 2.1) + 0.05 * Math.sin(time * 7.7 + k * 5.3) + 0.03 * Math.sin(time * 13.9 + k);
      const L = (s / c) / 40000 * f;                                // 40 kW/m² -> 1
      tot += L;
      this.data[k]!.set(FIREBOX.x0 + ((cx + 0.5) / HEAT_W) * (FIREBOX.x1 - FIREBOX.x0), FIREBOX.floorY + 0.035, FIREBOX.z0 + ((cz + 0.5) / HEAT_H) * (FIREBOX.z1 - FIREBOX.z0), L);
      void sx; void sz;
    }
    const fl = 3.0 * flame * (0.74 + 0.16 * Math.sin(time * 9.1) + 0.1 * Math.sin(time * 15.7 + 1) + 0.07 * Math.sin(time * 27.3));
    this.data[PATCHES]!.set(-0.78 + 0.02 * Math.sin(time * 5), 1.17 + 0.03 * Math.sin(time * 8), -0.02, fl);
    let fx = 0, fz = 0, fs = 0;
    for (const f of flares) { fx += f.x * f.s; fz += f.z * f.s; fs += f.s; }
    this.data[PATCHES + 1]!.set(fs ? fx / fs : 0, 0.93 + 0.20 * Math.min(1, fs), fs ? fz / fs : 0, 1.7 * Math.min(fs, 1.6) * (0.75 + 0.25 * Math.sin(time * 21.3) + 0.15 * Math.sin(time * 34.1)));
    this.total.value = tot;
  }

  /** Diffuse irradiance (rgb) reaching point p with normal n. */
  irradiance(p: N = positionWorld, n: N = normalWorld, wrap: N = 0.12): N {
    const A = ((FIREBOX.x1 - FIREBOX.x0) / PX) * ((FIREBOX.z1 - FIREBOX.z0) / PZ);
    return Fn(() => {
      const e = float(0).toVar(), f = float(0).toVar();
      Loop(EMITTERS, ({ i }: { i: N }) => {
        const c = this.u.element(i), d = c.xyz.sub(p).toVar(), r2 = dot(d, d).toVar(), dir = d.div(r2.sqrt().add(1e-4));
        const cs = dot(n, dir).add(wrap).div(float(wrap).add(1)).max(0);
        const isBed = i.lessThan(PATCHES);
        const cl = dir.y.negate().max(0.18);
        e.addAssign(isBed.select(c.w.mul(cs).mul(cl).mul(A).div(r2.add(A / 3)), 0));
        f.addAssign(isBed.select(0, c.w.mul(cs).mul(0.012).div(r2.add(0.01))));
      });
      return this.tint.mul(e.mul(7.5)).add(this.flameTint.mul(f.mul(4))).mul(this.gain);
    })();
  }
  /** Rough specular reflection of the bed. */
  specular(rough: N, f0: N, p: N = positionWorld, n: N = normalWorld): N {
    const A = ((FIREBOX.x1 - FIREBOX.x0) / PX) * ((FIREBOX.z1 - FIREBOX.z0) / PZ);
    return Fn(() => {
      const v = cameraPosition.sub(p).normalize(), r = reflect(v.negate(), n).toVar();
      const a = float(rough).max(0.12), pw = float(2).div(a.mul(a).mul(a).mul(a).add(0.004)).min(220).toVar();
      const e = vec3(0).toVar();
      Loop(EMITTERS, ({ i }: { i: N }) => {
        const c = this.u.element(i), d = c.xyz.sub(p).toVar(), r2 = dot(d, d).toVar(), dir = d.div(r2.sqrt().add(1e-4));
        // widen the lobe by the patch's angular radius
        const w = float(A / 3.14).div(r2.add(0.004)), q = pw.div(pw.mul(w).mul(0.5).add(1));
        const lobe = pow(max(dot(r, dir), 0), q).mul(q.add(2)).mul(0.159);
        const isBed = i.lessThan(PATCHES);
        const cl = isBed.select(dir.y.negate().max(0.12).mul(A), 0.004);
        e.addAssign(mix(this.flameTint, this.tint, isBed.select(float(1), float(0))).mul(c.w.mul(lobe).mul(cl).div(r2.add(0.02))));
      });
      const fr = vec3(f0).add(vec3(1).sub(f0).mul(pow(float(1).sub(dot(n, v).clamp(0, 1)), 5)).mul(float(1).sub(a)));
      return e.mul(fr).mul(2.2).mul(this.gain);
    })();
  }
}

/** Cheap analytic sky visibility: the firebox is a cave open to the front and right; below the grill it is darker still. */
export const skyVis: N = Fn(([p]: N[]) => {
  const inX = smoothstep(0.75, 0.45, p.x).mul(smoothstep(-1.35, -1.0, p.x));
  const inZ = smoothstep(0.55, -0.3, p.z);
  const cave = inX.mul(inZ);
  const below = smoothstep(1.02, 0.82, p.y).mul(inX).mul(smoothstep(0.42, 0.2, p.z));
  const under = smoothstep(1.7, 2.1, p.y).mul(smoothstep(0.8, 0.5, p.z)).mul(smoothstep(0.95, 0.75, p.x));
  return mix(float(1), 0.62, cave).mul(mix(float(1), 0.45, below)).mul(mix(float(1), 0.5, under));
});

/** Leaf shadows from the tree that stands between the sun and the grill: an animated gobo on the sun colour. */
export function leafGobo(tile: THREE.Texture, time: N): N {
  const s = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);
  const p = positionWorld, a = vec3(0, 1, 0).cross(s).normalize(), b = s.cross(a);
  const q = vec2(dot(p, a), dot(p, b)), sway = vec2(time.mul(0.31).sin().mul(0.012), time.mul(0.47).cos().mul(0.009));
  const n1 = texture(tile, q.mul(0.21).add(sway.mul(0.4)).add(vec2(0.13, 0.41))).level(3).r;
  const n2 = texture(tile, q.mul(0.62).add(sway)).level(2.6).g;
  const m = smoothstep(0.31, 0.50, n1.mul(0.75).add(n2.mul(0.35)));
  // the neighbour's wall (x = 9.42, 2.2 m high) keeps the sun off the far end of the garden
  const wall = smoothstep(-0.16, 0.16, float(9.42).sub(p.x).sub(float(2.2).sub(p.y).max(0).mul(SUN_DIR.x / SUN_DIR.y))).max(smoothstep(2.12, 2.24, p.y));
  return mix(float(0.16), 1, m).mul(wall);
}
void vec4;
