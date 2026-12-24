import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import { bake, type Baked } from './bake';
import type { NoiseSet } from './noise';
import { EmberLight, skyVis } from './lighting';
const { texture, texture3D, vec2, vec3, vec4, float, uv, Fn, mix, smoothstep, positionWorld, normalWorld, positionGeometry, cameraViewMatrix, max, abs, sin, step, fract, floor, instanceIndex, hash, select } = tsl;

export interface MatOpts {
  color: N; rough: N; metal?: N; normalW?: N; emissive?: N; f0?: N; coat?: N; coatRough?: N; coatNormalW?: N; ao?: N; embers?: boolean;
  specTint?: N; spec?: boolean; side?: THREE.Side; opacity?: N;
}
const toView = (n: N): N => n.transformDirection(cameraViewMatrix);

export class Materials {
  readonly tex: Record<'clay' | 'iron' | 'wood' | 'plaster' | 'stone' | 'grass', Baked>;
  constructor(renderer: THREE.WebGPURenderer, readonly noise: NoiseSet, readonly embers: EmberLight) {
    const t = noise.tile;
    const s = (p: N, k: number | [number, number], o: [number, number] = [0, 0]) => texture(t, p.mul(Array.isArray(k) ? vec2(k[0], k[1]) : k).add(vec2(o[0], o[1])));
    this.tex = {
      // fired clay, 0.5 m tile: sandy, pitted, with grog specks
      clay: bake(renderer, 1024, 1024, [0.5, 0.5], 0.004, (p) => {
        const big = s(p, 1).r, mid = s(p, 3, [0.3, 0.7]).r, fine = s(p, 9, [0.1, 0.2]).r, pit = smoothstep(0.0, 0.10, s(p, 5, [0.15, 0.55]).r.sub(0.54).mul(1.7).min(0.30).sub(s(p, 3, [0.5, 0.1]).g).add(s(p, 11, [0.5, 0.2]).r.sub(0.5).mul(0.22)));
        const speck = smoothstep(0.0, 0.07, s(p, 6, [0.71, 0.33]).r.sub(0.56).mul(1.6).min(0.26).sub(s(p, 5, [0.2, 0.9]).g).add(s(p, 17, [0.1, 0.8]).r.sub(0.5).mul(0.20))), grit = s(p, 23, [0.4, 0.1]).r, g2 = s(p, 47, [0.2, 0.6]).r, drag = s(p, [2, 21], [0.6, 0.3]).r, chip = smoothstep(0.60, 0.67, s(p, 5, [0.8, 0.2]).r.mul(0.6).add(mid.mul(0.4)));
        const base = mix(vec3(0.215, 0.093, 0.055), vec3(0.37, 0.185, 0.115), smoothstep(0.3, 0.7, big)).mul(mix(float(0.75), 1.18, mid));
        return { albedo: mix(mix(base, vec3(0.13, 0.06, 0.04), pit.mul(0.8)), vec3(0.62, 0.45, 0.32), speck.mul(0.45)).mul(mix(float(0.62), 1.34, fine.mul(0.45).add(grit.mul(0.35)).add(g2.mul(0.2)))).mul(chip.mul(0.22).oneMinus()),
          rough: float(0.86).add(fine.sub(0.5).mul(0.2)), height: big.mul(0.32).add(mid.mul(0.24)).add(fine.mul(0.20)).add(grit.mul(0.14)).add(g2.mul(0.07)).add(drag.mul(0.12)).sub(pit.mul(0.40)).sub(chip.mul(0.10)) };
      }),
      // wrought iron: scale, rust blooms, baked-on grease. 0.4 m tile
      iron: bake(renderer, 1024, 1024, [0.4, 0.4], 0.0012, (p) => {
        const a = s(p, 2).r, b = s(p, 5, [0.2, 0.6]).r, c = s(p, 13).r, w = s(p, 4, [0.7, 0.3]).g;
        const rust = smoothstep(0.50, 0.68, a.mul(0.6).add(b.mul(0.4))), grease = smoothstep(0.46, 0.62, s(p, 3, [0.45, 0.9]).r).mul(rust.oneMinus());
        const metal = vec3(0.13, 0.12, 0.115).mul(mix(float(0.7), 1.3, c)), ru = mix(vec3(0.17, 0.058, 0.022), vec3(0.33, 0.125, 0.045), c.mul(0.6).add(w.mul(0.5)));
        return { albedo: mix(mix(metal, ru, rust), vec3(0.018, 0.014, 0.011), grease.mul(0.85)), rough: mix(mix(float(0.42), 0.86, rust), 0.26, grease).add(c.sub(0.5).mul(0.18)),
          metal: rust.oneMinus().mul(grease.mul(0.7).oneMinus()), height: rust.mul(0.45).add(c.mul(0.35)).add(b.mul(0.3)) };
      }),
      // quebracho/algarrobo board: grain along u, knife scars, dark oil stains. 0.5 x 0.35 m
      wood: bake(renderer, 1536, 1024, [0.5, 0.35], 0.0022, (p) => {
        const warp = s(p, [1, 1]).r.sub(0.5).mul(0.10), ring = fract(p.y.mul(9).add(warp.mul(5)).add(s(p, [1, 2], [0.4, 0.2]).r.mul(1.1)));
        const late = smoothstep(0.25, 0.95, ring).mul(smoothstep(1.0, 0.96, ring)), fib = texture(t, vec2(p.x, p.y.mul(9).add(warp.mul(3)))).level(1.5).r.mul(0.6).add(texture(t, vec2(p.x.mul(2), p.y.mul(23).add(warp.mul(6)))).level(3).r.mul(0.4)), pore = smoothstep(0.56, 0.66, texture(t, vec2(p.x.mul(6), p.y.mul(31).add(warp.mul(8)))).level(2.6).r);
        const cut = (k: N, o: N, wd: number) => { const d = abs(p.y.sub(p.x.mul(k)).sub(o)); return smoothstep(wd, wd * 0.25, d); };
        const len = s(p, 2, [0.9, 0.5]).r;
        const scars = [0.32, -0.5, 0.95, -0.12, 0.7, -0.85, 0.15, 1.4, 0.48, -0.3, 0.22, 0.85, -0.65, 0.05, 1.1, -0.2, 0.6, 0.38].reduce((acc: N, k, i) => max(acc, cut(float(k).add(warp.mul(0.15)), float(((i * 0.377 + 0.12) % 1) - k * 0.5), 0.0007 + (i % 3) * 0.0005).mul(smoothstep(0.50, 0.58, s(p, 2, [0.9 + i * 0.13, 0.5 + i * 0.29]).r))), float(0));
        const stain = smoothstep(0.52, 0.70, s(p, 1, [0.62, 0.17]).r);
        const col = mix(vec3(0.36, 0.175, 0.075), vec3(0.155, 0.06, 0.025), late.mul(0.75).add(fib.sub(0.5).mul(0.6))).mul(mix(float(1), 0.35, pore.mul(0.6)));
        return { albedo: mix(mix(col, col.mul(vec3(0.38, 0.30, 0.26)), stain.mul(0.75)), vec3(0.42, 0.25, 0.13), scars.mul(0.30)), rough: mix(float(0.56), 0.36, stain).add(fib.sub(0.5).mul(0.25)).add(scars.mul(0.2)),
          height: fib.mul(0.30).sub(pore.mul(0.14)).sub(scars.mul(0.9)).sub(late.mul(0.12)).add(0.6) };
      }),
      // limewashed plaster with damp and flaking, 2 m tile
      plaster: bake(renderer, 1024, 1024, [2, 2], 0.012, (p) => {
        const a = s(p, 1).r, b = s(p, 4).r, c = s(p, 11).r, flake = smoothstep(0.60, 0.64, a.mul(0.7).add(b.mul(0.3))), damp = smoothstep(0.42, 0.65, s(p, 1, [0.3, 0.6]).r);
        const wash = vec3(0.68, 0.56, 0.40).mul(mix(float(0.82), 1.08, b)), under = vec3(0.40, 0.34, 0.28).mul(mix(float(0.8), 1.2, c));
        return { albedo: mix(mix(wash, under, flake), vec3(0.24, 0.22, 0.16), damp.mul(0.35)), rough: float(0.9), height: b.mul(0.35).add(c.mul(0.2)).sub(flake.mul(0.5)).add(0.5) };
      }),
      // cement counter, trowelled, greasy. 0.8 m tile
      stone: bake(renderer, 1024, 1024, [0.8, 0.8], 0.003, (p) => {
        const a = s(p, 1).r, b = s(p, 5).r, c = s(p, 15).r, hole = smoothstep(0.10, 0.03, s(p, 3, [0.2, 0.8]).g.add(b.sub(0.5).mul(0.55)).add(c.sub(0.5).mul(0.25))).mul(smoothstep(0.56, 0.68, s(p, 2, [0.4, 0.4]).r)), st = smoothstep(0.55, 0.72, s(p, 2, [0.8, 0.3]).r);
        const crack = smoothstep(0.03, 0.0, s(p.add(b.sub(0.5).mul(0.02)), [0.5, 0.5], [0.31, 0.77]).b).mul(smoothstep(0.50, 0.62, a)).mul(0.6);
        return { albedo: mix(vec3(0.27, 0.25, 0.225).mul(mix(float(0.75), 1.25, a)).mul(mix(float(0.88), 1.12, c)), vec3(0.09, 0.07, 0.055), st.mul(0.5).add(hole.mul(0.6)).add(crack.mul(0.7)).clamp(0, 1)), rough: mix(float(0.8), 0.45, st).add(b.sub(0.5).mul(0.2)), height: a.mul(0.3).add(b.mul(0.25)).add(c.mul(0.12)).sub(hole.mul(0.5)).sub(crack.mul(0.5)).add(0.4) };
      }),
      grass: bake(renderer, 1024, 1024, [1.2, 1.2], 0.05, (p) => {
        const a = s(p, 1).r, b = texture(t, vec2(p.x.mul(26).add(s(p, 6).r.mul(2)), p.y.mul(7))).r, c = texture(t, vec2(p.x.mul(7), p.y.mul(24).add(s(p, 5).r.mul(2)))).r, bl = max(b, c), dry = smoothstep(0.5, 0.75, s(p, 3, [0.6, 0.2]).r);
        return { albedo: mix(mix(vec3(0.026, 0.040, 0.012), vec3(0.105, 0.125, 0.036), smoothstep(0.42, 0.72, bl)), vec3(0.30, 0.24, 0.09), dry.mul(0.35).mul(bl)).mul(mix(float(0.7), 1.25, a)), rough: float(0.75), height: bl };
      }),
    };
  }

  /** Dominant-axis world projection. Returns uv in metres and a world tangent frame. */
  box(p: N, n: N): { q: N; T: N; B: N } {
    const a = abs(n), isY = a.y.greaterThan(max(a.x, a.z)), isX = a.x.greaterThan(a.z);
    return { q: select(isY, p.xz, select(isX, p.zy, p.xy)), T: select(isY, vec3(1, 0, 0), select(isX, vec3(0, 0, 1), vec3(1, 0, 0))), B: select(isY, vec3(0, 0, 1), vec3(0, 1, 0)) };
  }
  /** Millimetre-scale grain for close views: slope (xy) and tone (z), q in metres. */
  micro(q: N): N { const a = texture(this.noise.tile, q.mul(13)), b = texture(this.noise.tile, q.mul(vec2(13, 13)).add(vec2(0.0045, 0))), c = texture(this.noise.tile, q.mul(vec2(13, 13)).add(vec2(0, 0.0045))); return vec3(a.r.sub(b.r).mul(2.6), a.r.sub(c.r).mul(2.6), a.r.sub(0.5).mul(2)); }
  sample(b: Baked, q: N): { color: N; rough: N; nxy: N; height: N; metal: N } {
    const A = texture(b.a, q), M = texture(b.n, q); return { color: A.rgb.mul(A.rgb), rough: A.a, nxy: M.xy, height: M.b, metal: M.a };
  }
  perturb(n: N, T: N, B: N, nxy: N, k: number | N = 1): N { return n.add(T.mul(nxy.x.mul(k))).add(B.mul(nxy.y.mul(k))).normalize(); }

  make(o: MatOpts): THREE.MeshPhysicalNodeMaterial {
    const m = o.coat !== undefined || o.specTint ? new THREE.MeshPhysicalNodeMaterial() : (new THREE.MeshStandardNodeMaterial() as unknown as THREE.MeshPhysicalNodeMaterial);
    const nW = o.normalW ?? normalWorld, col = vec3(o.color), M = m as N;
    M.colorNode = o.opacity !== undefined ? vec4(col, o.opacity) : col; M.roughnessNode = float(o.rough).clamp(0.05, 1); M.metalnessNode = float(o.metal ?? 0);
    if (o.normalW) M.normalNode = toView(o.normalW);
    if (o.coat !== undefined) { M.clearcoatNode = float(o.coat); M.clearcoatRoughnessNode = float(o.coatRough ?? 0.15); if (o.coatNormalW) M.clearcoatNormalNode = toView(o.coatNormalW); }
    if (o.specTint) { const st = vec3(o.specTint).toVar(), mx = tsl.max(st.r, tsl.max(st.g, st.b)).max(0.001); M.specularColorNode = st.div(mx); M.specularIntensityNode = mx; }
    M.aoNode = o.ao !== undefined ? skyVis(positionWorld).mul(o.ao) : skyVis(positionWorld);
    let em: N = o.emissive ?? vec3(0);
    if (o.embers !== false) {
      const met = float(o.metal ?? 0), f0 = mix(vec3(0.04), col, met);
      // diffuse term goes through emissive so sky occlusion does not dim it; the bed is an emitter, not sky
      em = em.add(this.embers.irradiance(positionWorld, nW).mul(col).mul(met.oneMinus()).mul(0.318).mul(o.ao ?? 1));
      if (o.spec !== false) em = em.add(this.embers.specular(o.coat !== undefined ? mix(float(o.rough), float(o.coatRough ?? 0.15), float(o.coat).mul(0.7)) : o.rough, f0, positionWorld, o.coatNormalW ?? nW));
    }
    M.emissiveNode = em;
    if (o.side !== undefined) m.side = o.side;
    return m;
  }

  /** World-projected baked material. */
  world(b: Baked, metres: number, extra: (s: { color: N; rough: N; height: N; metal: N; p: N }) => Partial<MatOpts> = () => ({}), k = 1): THREE.MeshPhysicalNodeMaterial {
    const f = this.box(positionWorld, normalWorld), s = this.sample(b, f.q.div(metres));
    const mi = this.micro(f.q).toVar(), n = this.perturb(normalWorld, f.T, f.B, s.nxy.add(mi.xy.mul(0.55)), k); s.color = s.color.mul(mi.z.mul(0.16).add(1)); s.rough = s.rough.add(mi.z.mul(0.07)); const e = extra({ ...s, p: positionWorld });
    return this.make({ color: s.color, rough: s.rough, metal: s.metal, normalW: n, ...e });
  }

  /** Bricks: baked clay with per-brick tint/offset, soot licking up the back wall, pale ash dust below. */
  brick(soot = 1): THREE.MeshPhysicalNodeMaterial {
    const id = float(instanceIndex), r1 = hash(id), r2 = hash(id.add(91)), r3 = hash(id.add(377)), t = this.noise.tile;
    const f = this.box(positionWorld, normalWorld), s = this.sample(this.tex.clay, f.q.div(0.5).add(vec2(r1, r2)));
    const mi = this.micro(f.q).toVar(), n = this.perturb(normalWorld, f.T, f.B, s.nxy.add(mi.xy.mul(0.8)), 1.35), p = positionWorld;
    let c = s.color.mul(mix(float(0.55), 1.30, r1)).mul(mix(vec3(1.0, 1.02, 1.06), vec3(1.06, 0.84, 0.72), r2)).mul(mi.z.mul(0.24).add(1));
    c = mix(vec3(c.dot(vec3(0.3, 0.6, 0.1))), c, 0.74); c = mix(c, vec3(0.42, 0.30, 0.20), smoothstep(0.82, 0.95, r3).mul(0.5));
    const lime = smoothstep(0.55, 0.74, texture(t, f.q.mul(1.3).add(r2)).r.mul(0.6).add(texture(t, f.q.mul(6).add(r1)).r.mul(0.4))).mul(smoothstep(0.35, 0.95, r3)); c = mix(c, vec3(0.46, 0.41, 0.35).mul(mi.z.mul(0.2).add(1)), lime.mul(0.42));
    const lick = texture(t, vec2(p.x.mul(0.55), p.y.mul(0.22))).r, fine = texture(t, f.q.mul(1.7)).r;
    const zone = smoothstep(-0.30, 0.10, p.y.sub(0.96)).mul(smoothstep(1.05, 0.2, abs(p.x.add(0.25)))).mul(smoothstep(0.42, 0.0, p.z));
    const so = smoothstep(0.34, 0.80, lick.sub(0.5).mul(2.1).add(fine.sub(0.5).mul(0.9)).add(zone.mul(1.0)).sub(0.12)).mul(soot);
    const burnt = smoothstep(0.35, 0.0, p.y.sub(0.80)).mul(zone.add(0.4)).mul(0.6);       // near the coals soot burns off, clay goes pale/orange
    const col = mix(mix(c, vec3(0.017, 0.0135, 0.0115), so.mul(burnt.oneMinus()).mul(0.93)), vec3(0.44, 0.36, 0.30).mul(fine.add(0.4)), burnt.mul(0.45));
    return this.make({ color: col, rough: mix(s.rough, 0.95, so), normalW: n, spec: false });
  }
  iron(rustiness = 1, grease = 0): THREE.MeshPhysicalNodeMaterial {
    const f = this.box(positionWorld, normalWorld), s = this.sample(this.tex.iron, f.q.div(0.4)), n = this.perturb(normalWorld, f.T, f.B, s.nxy, 0.8);
    return this.make({ color: s.color.mul(rustiness), rough: mix(s.rough, 0.28, float(grease)), metal: s.metal, normalW: n });
  }
  plain(color: [number, number, number], rough: number, metal = 0): THREE.MeshPhysicalNodeMaterial { return this.make({ color: vec3(...color), rough, metal }); }
}
void texture3D; void Fn; void uv; void positionGeometry; void sin; void floor;
