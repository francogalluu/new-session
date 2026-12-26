import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import { bake, type Baked } from './bake';
import { billet, type Billet } from './geo';
import { blackbody } from './embers';
import type { Materials } from './materials';
import { Rng } from '../shared/rng';
const { attribute, texture, texture3D, uv, vec2, vec3, float, mix, smoothstep, normalWorld, positionWorld, positionGeometry, hash, instanceIndex, abs, fract, max, uniform } = tsl;

/** Quebracho colorado: red heart under a finger of pale sapwood, bark in thick cracked plates. Three small baked tiles shared by the pile and the basket. */
export class Firewood {
  private bark: Baked; private torn: Baked; private char: Baked;
  constructor(renderer: THREE.WebGPURenderer, private m: Materials) {
    const t = m.noise.tile, fine = m.noise.fine, n = (p: N, u: number, v: number, o = 0) => texture(t, p.mul(vec2(u, v)).add(vec2(o, o * 1.7)));
    // a = tone, depth of the furrow, lichen. 0.40 m along the trunk by 0.25 m round it
    this.bark = bake(renderer, 512, 320, [0.40, 0.25], 0.0085, (p) => {
      const w = n(p, 2, 2, 0.2).ra.sub(0.5).mul(0.10), q = p.add(w), c1 = texture(t, q.mul(vec2(0.25, 0.75))).b, c2 = texture(t, q.mul(vec2(0.75, 1.5)).add(0.4)).b, f1 = smoothstep(0.26, 0.02, c1.add(n(p, 9, 5).r.sub(0.5).mul(0.16))), f2 = smoothstep(0.16, 0.02, c2.add(n(p, 13, 9, 0.6).r.sub(0.5).mul(0.12))).mul(0.6), fur = max(f1, f2);
      const flake = n(p, 5, 9, 0.7).r, gr = n(p, 11, 19, 0.3).r.mul(0.6).add(texture(fine, p.mul(2)).r.mul(0.4)), lich = smoothstep(0.60, 0.72, n(p, 3, 2, 0.8).r.mul(0.65).add(gr.mul(0.35)));
      return { albedo: vec3(gr.mul(0.65).add(flake.mul(0.35)), fur, lich), rough: float(0.95), height: float(0.78).sub(fur.mul(0.62)).add(flake.sub(0.5).mul(0.42)).add(gr.sub(0.5).mul(0.22)) };
    });
    // torn face: a = tone of the fibre, dark checks, splinters. 0.40 m along the grain by 0.13 m
    this.torn = bake(renderer, 512, 256, [0.40, 0.13], 0.0040, (p) => {
      const w = n(p, 1, 1, 0.15).r.sub(0.5).mul(0.10).add(n(p, 3, 2, 0.5).r.sub(0.5).mul(0.025)), v = p.y.add(w), F = (u: number, k: number, l: number, o = 0) => texture(t, vec2(p.x.mul(u).add(o), v.mul(k).add(o * 1.7))).level(l).r;
      const a = F(1, 5, 0.5, 0.1), b = F(1, 13, 1.2, 0.4), c = F(2, 29, 2, 0.7), d = F(3, 51, 2.6, 0.2), fib = a.mul(0.30).add(b.mul(0.28)).add(c.mul(0.24)).add(d.mul(0.18)), chk = smoothstep(0.030, 0.004, texture(t, vec2(p.x.mul(0.35), v.mul(2)).add(0.31)).b).mul(smoothstep(0.46, 0.56, a)), spl = smoothstep(0.60, 0.66, b.mul(0.6).add(F(4, 13, 0.5, 0.9).mul(0.4)));
      return { albedo: vec3(fib.sub(0.5).mul(1.9).add(0.5).clamp(0, 1), chk, spl), rough: float(0.8), height: fib.mul(0.85).add(spl.mul(0.16)).sub(chk.mul(0.5)).add(0.1) };
    });
    // alligatored charcoal: a = tone, crack, how much of an edge. 0.24 m along by 0.12 m
    this.char = bake(renderer, 512, 256, [0.24, 0.12], 0.0060, (p) => {
      const q = p.add(n(p, 2, 1, 0.3).ra.sub(0.5).mul(vec2(0.05, 0.08))), c1 = texture(t, q.mul(vec2(0.6875, 0.5)).add(0.17)).b, c2 = texture(t, q.mul(vec2(1.5, 1.25)).add(0.61)).b, j = n(p, 11, 6).r.sub(0.5), wide = smoothstep(0.13, 0.02, c1.add(j.mul(0.07))), thin = smoothstep(0.075, 0.01, c2.add(j.mul(0.05))).mul(0.65), crack = max(wide, thin), dome = smoothstep(0.0, 0.42, c1).mul(0.6).add(smoothstep(0, 0.36, c2).mul(0.4));
      const rim = smoothstep(0.10, 0.17, c1.add(j.mul(0.07))).mul(smoothstep(0.34, 0.18, c1)), g = texture(t, vec2(p.x.mul(3), p.y.mul(27))).level(1.5).r;
      return { albedo: vec3(g.mul(0.5).add(n(p, 13, 9, 0.4).r.mul(0.5)), crack, rim), rough: float(0.6), height: dome.mul(0.45).add(0.40).sub(crack.mul(0.40)).add(g.sub(0.5).mul(0.20)) };
    });
  }
  /** Raw wood: colour, roughness and slope in the surface's own frame. */
  private raw(id: N): { color: N; nxy: N; q: N; tone: N } {
    const kind = attribute('kind', 'float'), P = attribute('pith', 'vec3'), q = uv().toVar(), o = vec2(hash(id.add(11)), hash(id.add(29))), isB = kind.lessThan(0.5), isE = kind.greaterThan(1.5), t = this.m.noise.tile;
    const B = this.m.sample(this.bark, q.div(vec2(0.40, 0.25)).add(o)), S = this.m.sample(this.torn, q.div(vec2(0.40, 0.13)).add(o));
    const h1 = hash(id.add(3)), sapN = texture(t, q.mul(vec2(3, 14)).add(o)).r.sub(0.5), sap = smoothstep(0.84, 0.90, P.z.add(sapN.mul(0.10))), fresh = mix(float(0.72), 1.12, h1);
    const heart = mix(vec3(0.095, 0.027, 0.015), vec3(0.300, 0.114, 0.060), S.color.r), sapC = mix(vec3(0.27, 0.165, 0.080), vec3(0.56, 0.405, 0.235), S.color.r), torn = mix(heart, sapC, sap).mul(fresh).mul(S.color.g.mul(0.85).oneMinus()).mul(S.color.b.mul(0.35).add(1));
    const barkC = mix(mix(vec3(0.040, 0.029, 0.022), vec3(0.205, 0.160, 0.122), B.color.r), vec3(0.24, 0.25, 0.19), B.color.b.mul(0.55)).mul(mix(float(1), 0.16, B.color.g)).mul(mix(float(0.75), 1.2, h1));
    // sawn end: rings round the heart, rays and drying cracks running out of it, greyed by weather
    const rr = P.xy.length(), wob = texture(t, P.xy.mul(7).add(o)).r.sub(0.5), ang = tsl.atan(P.y, P.x.add(1e-5)), ring = texture(t, vec2(rr.add(wob.mul(0.012)).mul(7), o.x)).r, ray = texture(t, vec2(ang.mul(5.1), rr.mul(1.6).add(o.y))).r, ck = smoothstep(0.045, 0.008, texture(t, vec2(ang.mul(1.27).add(wob.mul(0.05)), rr.mul(1.1).add(o.x))).b).mul(smoothstep(0.35, 0.6, texture(t, vec2(ang.mul(0.9), o.x)).r)), gr = texture(this.m.noise.fine, P.xy.mul(7)).r;
    const endT = ring.sub(0.5).mul(1.5).add(ray.sub(0.5).mul(0.6)).add(gr.sub(0.5).mul(0.9)).add(0.5).clamp(0, 1), endC = mix(mix(vec3(0.085, 0.032, 0.020), vec3(0.275, 0.130, 0.078), endT), mix(vec3(0.21, 0.140, 0.080), vec3(0.43, 0.325, 0.205), endT), sap).mul(mix(vec3(0.74, 0.76, 0.80), vec3(1.05, 1, 0.96), h1)).mul(ck.mul(0.88).oneMinus());
    const e = 0.0016, bump = vec2(gr.sub(texture(this.m.noise.fine, P.xy.add(vec2(e, 0)).mul(7)).r), gr.sub(texture(this.m.noise.fine, P.xy.add(vec2(0, e)).mul(7)).r)).mul(0.9);
    return { color: isB.select(barkC, isE.select(endC, torn)), nxy: isB.select(B.nxy, isE.select(bump, S.nxy)), q, tone: isB.select(B.color.r, S.color.r) };
  }
  /** Stacked logs, instanced. */
  pile(): THREE.Material {
    const id = float(instanceIndex), r = this.raw(id), F = this.m.frame(r.q);
    return this.m.make({ color: r.color, rough: float(0.92), normalW: this.m.perturb(normalWorld, F.T, F.B, r.nxy, 1.25), embers: false });
  }
  /** Logs in the basket: `userData.burnt` 0..1 takes them from raw to glowing charcoal, from the middle outward. */
  burning(time: N): THREE.Material {
    const m = this.m, t = m.noise.tile, vol = m.noise.vol, own = (k: string, d: number): N => uniform(d).onObjectUpdate(({ object }: { object: THREE.Object3D | null }) => (object?.userData[k] as number | undefined) ?? d) as N, id = own('id', 0), k = own('burnt', 1), r = this.raw(id), F = m.frame(r.q), C = m.sample(this.char, r.q.div(vec2(0.24, 0.12)).add(hash(id.add(5)))), end = attribute('kind', 'float').greaterThan(1.5);
    const big = texture3D(vol, positionGeometry.mul(vec3(4, 2.4, 4)).add(id.mul(0.37))), burn = attribute('burn', 'float').mul(k), b = burn.add(big.r.sub(0.5).mul(0.55)).toVar(), scorch = smoothstep(0.04, 0.24, b), ch = smoothstep(0.16, 0.34, b.add(r.tone.sub(0.5).mul(0.10))).toVar();
    const up = normalWorld.y, old = smoothstep(0.55, 1.0, b), ashN = texture(t, r.q.mul(vec2(9, 12))).r.mul(0.6).add(texture(m.noise.fine, r.q.mul(3)).r.mul(0.4)), ash = smoothstep(0.62, 0.34, ashN.sub(C.color.b.mul(0.26)).sub(up.mul(0.10)).add(C.color.g.mul(0.35)).add(old.mul(-0.24)).add(0.30)).mul(ch).toVar();
    // the fire breathes inside the cracks and licks the underside; the skin of the plates stays black
    const flick = texture3D(vol, vec3(positionWorld.x.mul(2.3), time.mul(0.33), positionWorld.z.mul(2.3))).r.sub(0.5), live = texture3D(vol, vec3(positionWorld.x.mul(7), positionWorld.y.mul(7).sub(time.mul(0.12)), positionWorld.z.mul(7))).a.sub(0.5), T = b.mul(0.30).add(0.455).add(C.color.g.mul(0.22)).add(up.negate().max(0).mul(0.10)).add(flick.mul(0.20)).add(live.mul(0.34)).sub(ash.mul(0.10)), patch = smoothstep(0.36, 0.60, big.a.add(live.mul(0.35)).add(up.negate().max(0).mul(0.10))), glow = blackbody(T.min(0.98).add(patch.sub(0.8).mul(0.16))).mul(smoothstep(0.25, 0.95, C.color.g).mul(0.95).add(smoothstep(0.70, 1.0, b).mul(patch).mul(0.07))).mul(smoothstep(0.25, 0.55, b)).mul(ch);
    const coal = mix(vec3(0.006, 0.0056, 0.0056), vec3(0.030, 0.028, 0.028), C.color.r).mul(C.color.g.mul(0.7).oneMinus()), col = mix(mix(r.color.mul(mix(vec3(1, 1, 1), vec3(0.20, 0.13, 0.10), scorch)), coal, ch), mix(vec3(0.30, 0.29, 0.28), vec3(0.62, 0.605, 0.585), ashN), ash.mul(0.92)); void end; void abs; void fract;
    return m.make({ color: col, rough: mix(mix(float(0.9), 0.72, ch), 0.96, ash), normalW: m.perturb(normalWorld, F.T, F.B, mix(r.nxy, C.nxy.mul(0.65), ch), 1.2), emissive: glow, spec: false });
  }
  /** `n` different billets, from thick quarters to thin sticks and a round branch. */
  static shapes(n: number, seed: number, len: number, size: number, rows = 14): THREE.BufferGeometry[] {
    const r = new Rng(seed), out: Billet[] = []; for (let i = 0; i < n; i++) { const arc = i % 5 === 4 ? 6.2832 : [1.45, 1.05, 2.0, 0.78][i % 5]! * r.range(0.9, 1.1), area = size * size * 3.14 * (i % 5 === 4 ? 0.55 : r.range(0.8, 1.15)); out.push({ R: Math.sqrt((2 * area) / arc), len: len * r.range(0.92, 1.04), arc, seed: seed * 17 + i * 5 + 1, rows, bark: r.range(0.55, 0.95) }); }
    return out.map(billet);
  }
}
