import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import { bake, type Baked } from './bake';
import type { NoiseSet } from './noise';
import { EmberLight, skyVis } from './lighting';
const { texture, texture3D, vec2, vec3, vec4, float, uv, Fn, mix, smoothstep, positionWorld, normalWorld, positionGeometry, cameraViewMatrix, max, abs, sin, step, fract, floor, instanceIndex, hash, select } = tsl;

export interface MatOpts {
  color: N; rough: N; metal?: N; normalW?: N; emissive?: N; f0?: N; coat?: N; coatRough?: N; coatNormalW?: N; ao?: N; embers?: boolean;
  specTint?: N; spec?: boolean; side?: THREE.Side; opacity?: N; wrap?: N;   // wrap: how far light of the bed creeps round into a translucent body
}
const toView = (n: N): N => n.transformDirection(cameraViewMatrix);

export class Materials {
  readonly tex: Record<'clay' | 'iron' | 'wood' | 'plaster' | 'stone' | 'grass', Baked>;
  constructor(renderer: THREE.WebGPURenderer, readonly noise: NoiseSet, readonly embers: EmberLight, hi = false) {
    const t = noise.tile;
    const s = (p: N, k: number | [number, number], o: [number, number] = [0, 0]) => texture(t, p.mul(Array.isArray(k) ? vec2(k[0], k[1]) : k).add(vec2(o[0], o[1])));
    // Same tile turned by an integer matrix: still tiles, but the lattice of the noise no longer lines up between octaves, which is what reads as "computer texture".
    const g = (p: N, a: number, b: number, o = 0) => texture(t, vec2(p.x.mul(a).add(p.y.mul(b)), p.y.mul(a).sub(p.x.mul(b))).add(vec2(o, o * 2.7))), big = hi ? 2048 : 1024;
    this.tex = {
      // fired clay, 0.5 m tile: sand-struck face, pits where grog fell out, lime blows, drag marks
      clay: bake(renderer, big, big, [0.5, 0.5], 0.0042, (p) => {
        const w1 = g(p, 2, 1, 0.3).r.sub(0.5), w2 = g(p, 3, 2, 0.7).r.sub(0.5), q = p.add(vec2(w1, w2).mul(0.012));
        const lowF = g(p, 1, 1).r, mid = g(q, 3, 4, 0.31).r, fine = g(q, 8, 7, 0.12).r, sand = g(p, 21, 20, 0.41), sand2 = g(p, 34, 29, 0.77), dust = g(p, 5, 3, 0.55).r;
        const grain = smoothstep(0.42, 0.05, sand.g).mul(0.6).add(smoothstep(0.45, 0.08, sand2.g).mul(0.4)), rnd = sand.r.mul(0.5).add(sand2.r.mul(0.5)), hf = texture(this.noise.fine, p.mul(1).add(0.4));
        const pitF = g(q, 4, 5, 0.2), pit = smoothstep(0.02, 0.14, g(p, 3, 2, 0.9).r.sub(0.50).mul(1.4).min(0.30).sub(pitF.g).add(fine.sub(0.5).mul(0.30))), pore = smoothstep(0.10, 0.03, g(q, 13, 9, 0.5).g).mul(smoothstep(0.42, 0.60, mid));
        const blow = smoothstep(0.0, 0.06, g(p, 2, 3, 0.15).r.sub(0.60).mul(1.8).min(0.20).sub(g(q, 6, 5, 0.6).g).add(sand.r.sub(0.5).mul(0.16))), scar = smoothstep(0.62, 0.70, texture(t, vec2(q.x.mul(2), q.y.mul(17).add(w1))).r);
        const base = mix(vec3(0.190, 0.082, 0.050), vec3(0.345, 0.172, 0.108), smoothstep(0.30, 0.70, lowF.mul(0.6).add(mid.mul(0.4))));
        let c = base.mul(mix(float(0.34), 1.66, hf.r.mul(0.72).add(rnd.mul(0.28)))).mul(mix(float(0.80), 1.12, grain)); c = mix(c, base.mul(vec3(0.36, 0.33, 0.33)), pit.mul(0.75).max(pore.mul(0.8)));
        c = mix(c, vec3(0.50, 0.375, 0.275), blow.mul(0.55)); c = mix(c, vec3(0.36, 0.265, 0.195), smoothstep(0.52, 0.74, dust).mul(0.38).mul(pit.oneMinus()));
        return { albedo: c, rough: float(0.93).add(rnd.sub(0.5).mul(0.12)), height: lowF.mul(0.22).add(mid.mul(0.20)).add(fine.mul(0.15)).add(grain.mul(0.085)).add(rnd.mul(0.09)).sub(pit.mul(0.42)).sub(pore.mul(0.22)).sub(scar.mul(0.07)).add(0.25) };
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
      plaster: bake(renderer, 1024, 1024, [2, 2], 0.0075, (p) => {
        // limewash over render: brushed clouds, blisters that burst and left the grey render bare with a ragged, slightly lifted rim, grime washed down from the top
        const hf = texture(this.noise.fine, p.mul(2)), w = g(p, 3, 2, 0.4).ra.sub(0.5).mul(0.05), q = p.add(w), a = g(p, 1, 1).r, b = g(q, 3, 2, 0.2).r, c = g(q, 9, 5, 0.6).r, d = g(p, 21, 17, 0.3).r, fl = a.mul(0.52).add(b.mul(0.22)).add(c.mul(0.16)).add(d.mul(0.10)), flake = smoothstep(0.585, 0.600, fl), rim = smoothstep(0.560, 0.583, fl).mul(flake.oneMinus());
        const brush = texture(t, vec2(p.x.mul(5), p.y.mul(2).add(b))).r, run = smoothstep(0.52, 0.74, texture(t, vec2(p.x.mul(7), p.y.mul(0.5).add(a.mul(0.2)))).level(1).r), damp = smoothstep(0.46, 0.70, g(p, 1, 1, 0.37).r), hair = smoothstep(0.012, 0.002, texture(t, q.mul(0.5).add(vec2(0.31, 0.77))).b).mul(smoothstep(0.48, 0.58, b));
        const wash = vec3(0.58, 0.485, 0.355).mul(mix(float(0.84), 1.10, brush.mul(0.6).add(b.mul(0.4)))).mul(mix(float(0.90), 1.06, hf.r)), under = vec3(0.385, 0.325, 0.255).mul(mix(float(0.66), 1.30, hf.r.mul(0.6).add(d.mul(0.4))));
        return { albedo: mix(mix(wash, under, flake.mul(0.82)), vec3(0.20, 0.185, 0.145), damp.mul(0.24).add(run.mul(0.20)).add(hair.mul(0.6)).clamp(0, 0.8)).mul(rim.mul(0.08).add(1)), rough: float(0.92), height: b.mul(0.22).add(brush.mul(0.10)).add(d.mul(0.10)).add(rim.mul(0.12)).sub(flake.mul(0.30)).add(flake.mul(hf.r.sub(0.5)).mul(0.18)).sub(hair.mul(0.2)).add(0.45) };
      }),
      // cement counter, trowelled by hand and worn: cream skin, exposed sand where it wore through, oil that soaked in, hair cracks. 0.8 m tile
      stone: bake(renderer, big, big, [0.8, 0.8], 0.0024, (p) => {
        const w = vec2(g(p, 2, 1, 0.3).r, g(p, 1, 2, 0.8).r).sub(0.5), q = p.add(w.mul(0.03)), cloud = g(p, 1, 1).r, mid = g(q, 3, 2, 0.4).r, fine = g(q, 9, 7, 0.21).r, sand = g(p, 27, 23, 0.13), sand2 = g(p, 41, 38, 0.63), rnd = sand.r.mul(0.5).add(sand2.r.mul(0.5)), hf = texture(this.noise.fine, p.mul(2).add(0.13));
        const wear = smoothstep(0.44, 0.66, g(q, 2, 2, 0.66).r.mul(0.6).add(fine.mul(0.4))), grain = smoothstep(0.40, 0.06, sand.g).mul(0.6).add(smoothstep(0.42, 0.08, sand2.g).mul(0.4)).mul(wear.mul(0.85).add(0.15));
        const bub = smoothstep(0.085, 0.03, g(q, 7, 6, 0.47).g.add(rnd.sub(0.5).mul(0.05))).mul(smoothstep(0.50, 0.66, mid)), oil = smoothstep(0.52, 0.70, g(q, 2, 1, 0.9).r.mul(0.75).add(fine.mul(0.25))), trowel = texture(t, vec2(q.x.mul(3).add(q.y), q.y.mul(8).sub(q.x))).r.sub(0.5);
        const crack = smoothstep(0.014, 0.002, texture(t, p.add(w.mul(0.10)).add(vec2(fine, mid).sub(0.5).mul(0.012)).mul(0.5).add(vec2(0.31, 0.77))).b).mul(smoothstep(0.50, 0.60, cloud));
        let c = mix(vec3(0.272, 0.255, 0.230), vec3(0.332, 0.313, 0.285), smoothstep(0.32, 0.68, cloud.mul(0.55).add(mid.mul(0.45)))).mul(mix(float(0.62), 1.38, hf.r)).mul(mix(float(0.90), 1.10, fine)); c = mix(c, mix(vec3(0.20, 0.18, 0.155), vec3(0.40, 0.36, 0.305), sand.r.add(sand2.r.sub(0.5).mul(1.4)).clamp(0, 1)), wear.mul(0.55)).mul(mix(float(0.88), 1.08, rnd));
        c = mix(c, c.mul(vec3(0.44, 0.37, 0.30)), oil.mul(0.72)); c = mix(c, vec3(0.055, 0.045, 0.038), bub.mul(0.8).max(crack.mul(0.8)));
        return { albedo: c, rough: mix(mix(float(0.62), 0.88, wear), 0.42, oil.mul(0.8)).add(rnd.sub(0.5).mul(0.14)), height: cloud.mul(0.20).add(mid.mul(0.16)).add(trowel.mul(0.14)).add(fine.mul(0.06)).add(grain.mul(0.10)).add(rnd.mul(0.05)).sub(wear.mul(0.10)).sub(bub.mul(0.45)).sub(crack.mul(0.35)).add(0.35) };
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
  /** World tangents of any uv set, from screen derivatives. For shapes that turn freely, where no fixed axis serves. */
  frame(q: N): { T: N; B: N } {
    const px = positionWorld.dFdx(), py = positionWorld.dFdy(), qx = q.dFdx(), qy = q.dFdy(), s = qx.x.mul(qy.y).sub(qy.x.mul(qx.y)).sign(), unit = (v: N) => v.div(v.length().max(1e-9));
    return { T: unit(px.mul(qy.y).sub(py.mul(qx.y)).mul(s)), B: unit(py.mul(qx.x).sub(px.mul(qy.x)).mul(s)) };
  }
  /** Millimetre-scale grain for close views: slope (xy) and tone (z), q in metres. */
  micro(q: N): N { const t = this.noise.fine, k = 2.6, e = 0.0011, a = texture(t, q.mul(k)), b = texture(t, q.mul(k).add(vec2(e, 0))), c = texture(t, q.mul(k).add(vec2(0, e))); return vec3(a.r.sub(b.r).mul(2.6), a.r.sub(c.r).mul(2.6), a.r.sub(0.5).mul(2)); }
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
      em = em.add(this.embers.irradiance(positionWorld, nW, o.wrap ?? 0.12).mul(col).mul(met.oneMinus()).mul(0.318).mul(o.ao ?? 1));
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
    c = mix(vec3(c.dot(vec3(0.3, 0.6, 0.1))), c, 0.80); c = mix(c, vec3(0.40, 0.29, 0.20).mul(s.color.dot(vec3(1.6))).add(0.03), smoothstep(0.80, 0.95, r3).mul(0.55)); c = mix(c, c.mul(vec3(0.42, 0.40, 0.44)), smoothstep(0.16, 0.05, r3).mul(0.7));     // a few underfired and a few overburnt ones
    // edges worn back to raw clay, faces dusted with the mortar that was wiped off them
    const e3 = abs(positionGeometry).div(vec3(0.1175, 0.026, 0.055)), near = max(e3.x.sub(1).mul(0.1175), e3.y.sub(1).mul(0.026)).add(0.006), rub = smoothstep(0.0005, 0.0055, near.add(texture(t, f.q.mul(5).add(r1)).r.sub(0.5).mul(0.010))); c = mix(c, vec3(0.44, 0.385, 0.32).mul(mi.z.mul(0.3).add(1)), rub.mul(0.42).mul(smoothstep(0.35, 0.65, texture(t, f.q.mul(2.2).add(r2)).r)));
    // spalled skin: on some bricks the fired face let go in shallow scales, showing softer, brighter, sandy clay with a dark lip along the upper edge
    const scale = (o: N) => texture(t, f.q.add(o).mul(3.7).add(vec2(r2.mul(5), r1.mul(3)))).r, sp0 = scale(vec2(0, 0)), rag = texture(t, f.q.mul(23).add(r2)).r.sub(0.5).mul(0.10).add(mi.z.mul(0.035)), thr = mix(float(0.86), 0.555, smoothstep(0.55, 1.0, hash(id.add(1009)))), spall = smoothstep(0.0, 0.030, sp0.add(rag).sub(thr)).toVar(), lipS = smoothstep(0.0, 0.012, sp0.add(rag).sub(thr)).mul(smoothstep(0.045, 0.012, sp0.add(rag).sub(thr)));
    c = mix(c, vec3(0.345, 0.150, 0.082).mul(mi.z.mul(0.55).add(1)).mul(mix(float(0.75), 1.2, r1)), spall.mul(0.62)).mul(lipS.mul(smoothstep(-0.02, 0.05, sp0.sub(scale(vec2(0, 0.006))))).mul(0.55).oneMinus());
    const lime = smoothstep(0.55, 0.74, texture(t, f.q.mul(1.3).add(r2)).r.mul(0.6).add(texture(t, f.q.mul(6).add(r1)).r.mul(0.4))).mul(smoothstep(0.35, 0.95, r3)); c = mix(c, vec3(0.46, 0.41, 0.35).mul(mi.z.mul(0.2).add(1)), lime.mul(0.42));
    const lick = texture(t, vec2(p.x.mul(0.55), p.y.mul(0.22))).r, fine = texture(t, f.q.mul(1.7)).r;
    const zone = smoothstep(-0.08, 0.12, p.y.sub(0.90)).mul(smoothstep(1.05, 0.2, abs(p.x.add(0.25)).min(abs(p.x.add(0.78)).mul(0.55)))).mul(smoothstep(0.42, 0.0, p.z));   // over the grill, and heaviest over the brasero, where the wood fire smokes all afternoon
    const so = smoothstep(0.34, 0.80, lick.sub(0.5).mul(2.1).add(fine.sub(0.5).mul(0.9)).add(zone.mul(1.1)).add(0.05)).mul(soot);
    const burnt = smoothstep(0.12, 0.0, p.y.sub(0.80)).mul(zone.add(0.4)).mul(0.6);       // near the coals soot burns off, clay goes pale/orange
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
