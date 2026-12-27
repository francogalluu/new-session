/** Indoor light and the materials of the shop. Built on the shared Materials/bake; only what a butcher's shop needs is added. */
import * as THREE from 'three/webgpu';
import { tsl, type N } from '../render/tsl';
import { bake, type Baked } from '../render/bake';
import type { MatOpts, Materials } from '../render/materials';
import type { GiGrid } from './gi';
import { AT, CASE, DOOR, LIGHT, ROOM, SUN, TRANSOM, WINDOW } from './plan';
const { texture, texture3D, pmremTexture, lights, vec2, vec3, vec4, float, uv, Fn, mix, smoothstep, positionWorld, normalWorld, positionGeometry, normalGeometry, modelWorldMatrix, cameraPosition, cameraWorldMatrix, positionViewDirection, normalView, clearcoatNormalView, roughness, clearcoatRoughness, max, min, abs, sin, step, fract, floor, dot, attribute, uniform, pow4, mod, length, select } = tsl;

/** Surface classes of the shared prop material (attribute `surf`: rough, metal, class, strength). */
export const K = { liso: 0, tela: 1, piel: 2, madera: 3, papel: 4, verdura: 5, rotulo: 6, tripa: 7, res: 8, vidrio: 9 } as const;
/** Corrections for a downloaded model: colour gain (its photo was taken in another light), one roughness for the whole thing instead of its map. */
export interface ScanLook { gain?: [number, number, number]; rough?: number; inCase?: boolean; }

/** Probe volume for diffuse, box-projected room reflection for specular. Replaces the material's own environment. */
class RoomLight extends (THREE as N).LightingNode {
  constructor(private E: N, private R: (dir: N, rough: N) => N, private lum: N) { super(); }
  setup(b: N): void {
    const refl = (n: N, r: N): N => { const v = positionViewDirection.negate().reflect(n); return pow4(r).mix(v, n).normalize().transformDirection(cameraWorldMatrix); };
    const cx = b.context, so = this.lum.toVar(); cx.irradiance.addAssign(this.E); cx.radiance.addAssign(this.R(refl(normalView, roughness), roughness).mul(so));
    const cc = cx.lightingModel.clearcoatRadiance; if (cc) cc.addAssign(this.R(refl(clearcoatNormalView, clearcoatRoughness), clearcoatRoughness).mul(so));
  }
}

export class ShopMats {
  readonly tex: Record<'tile' | 'floor' | 'steel', Baked>;
  readonly hlLo: N = uniform(new THREE.Vector3(9, 9, 9)); readonly hlHi: N = uniform(new THREE.Vector3(9, 9, 9)); readonly hlK: N = uniform(0);
  /** Cold tube inside the counter: only the counter's own materials pay for it. */
  readonly tubes: THREE.PointLight[] = []; private caseLights: N = null; private roomLights: N = null; env: THREE.Texture | null = null; private sh: THREE.Data3DTexture; private lit: N; private room: N;
  private made: THREE.Material[] = [];

  constructor(renderer: THREE.WebGPURenderer, readonly m: Materials, readonly g: GiGrid, env: THREE.Texture, readonly atlas: THREE.Texture) {
    this.env = env; const h = THREE.DataUtils.toHalfFloat;
    // red, green and blue probes stacked along z in one texture: the meat already uses most of the 16 units a shader may have
    { const L = g.data[0].length, a = new Uint16Array(L * 3); g.data.forEach((d, c) => { for (let i = 0; i < L; i++) a[c * L + i] = h(d[i]!); }); const t = this.sh = new THREE.Data3DTexture(a as unknown as Uint16Array<ArrayBuffer>, g.n[0], g.n[1], g.n[2] * 3); t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; }
    const E = this.irradiance(positionWorld, normalWorld).toVar(); this.lit = E;
    // a mirror in a dark corner must not show the bright middle of the room
    this.room = new RoomLight(E, (d, r) => this.reflection(d, r), dot(E, vec3(0.3, 0.5, 0.2)).div(1.0).clamp(0.12, 1.15));
    for (const x of [-1.25, -0.72, -0.12, 0.55]) { const p = new THREE.PointLight(new THREE.Color(1.04, 0.95, 0.97), 0.27, 1.5, 2); p.position.set(AT + x, CASE.top - 0.055, CASE.zt - 0.05); p.updateMatrixWorld(); this.tubes.push(p); }
    const t = m.noise.tile, s = (p: N, k: number | [number, number], o: [number, number] = [0, 0]) => texture(t, p.mul(Array.isArray(k) ? vec2(k[0], k[1]) : k).add(vec2(o[0], o[1])));
    const h2 = (c: N, k: number): N => fract(sin(dot(c, vec2(127.1 + k * 7.7, 311.7 - k * 3.3))).mul(43758.5453));
    /** Voronoi with period N: x = F1, y = distance to the cell border, z = random per cell. */
    const vor = (p: N, n: number): N => Fn(() => { const c = p.mul(n), id = floor(c), f = fract(c), a = float(9).toVar(), b = float(9).toVar(), r = float(0).toVar(); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const q = mod(id.add(vec2(i, j)).add(n), n), d = length(vec2(i, j).add(vec2(h2(q, 1), h2(q, 2)).mul(0.86).add(0.07)).sub(f)).toVar(), lt = d.lessThan(a).toVar(); b.assign(select(lt, a, min(b, d))); r.assign(select(lt, h2(q, 5), r)); a.assign(select(lt, d, a)); } return vec3(a, b.sub(a), r); })();
    this.tex = {
      // glazed white wall tile, 15 cm, 8x8 in 1.2 m. Pillowed edges, every tile set a hair out of plane, old grout, chips and hairline crazing
      tile: bake(renderer, 2048, 2048, [1.2, 1.2], 0.0030, (p) => {
        const c = p.mul(8), id = floor(c), f = fract(c).sub(0.5), r1 = h2(id, 1), r2 = h2(id, 2), r3 = h2(id, 3), w = s(p, 13).r.sub(0.5).mul(0.0010).add(s(p, 41).r.sub(0.5).mul(0.0010));
        const e = float(0.5).sub(max(abs(f.x.add(r1.sub(0.5).mul(0.006))), abs(f.y.add(r2.sub(0.5).mul(0.006))))).mul(0.15).add(w), body = smoothstep(0.0010, 0.0017, e), pillow = smoothstep(0.0011, 0.0052, e);
        const chip = smoothstep(0.62, 0.66, s(p, 7, [0.3, 0.1]).r.mul(0.65).add(s(p, 29).r.mul(0.35))).mul(smoothstep(0.016, 0.004, e)).mul(step(0.70, r3)).mul(body), craze = smoothstep(0.020, 0.0, s(p.add(s(p, 9).ra.sub(0.5).mul(0.006)), 3, [r1 as unknown as number, 0.3]).b).mul(step(0.62, r2)).mul(body);
        const glaze = mix(vec3(0.735, 0.735, 0.70), vec3(0.79, 0.785, 0.76), r1).mul(mix(float(0.985), 1.015, s(p, 2).r)).mul(select(r3.greaterThan(0.955), vec3(0.95, 0.92, 0.84), vec3(1, 1, 1)));
        const gr = s(p, 53).r.mul(0.6).add(s(p, 97, [0.2, 0.4]).r.mul(0.4)), grout = mix(vec3(0.20, 0.185, 0.16), vec3(0.47, 0.455, 0.42), smoothstep(0.30, 0.66, s(p, 3, [0.7, 0.2]).r.mul(0.7).add(gr.mul(0.4))));
        const col = mix(mix(grout, glaze, body), vec3(0.50, 0.36, 0.26).mul(gr.add(0.5)), chip);
        return { albedo: col.mul(craze.mul(0.16).oneMinus()), rough: mix(float(0.93), float(0.085).add(smoothstep(0.52, 0.75, s(p, 4, [0.1, 0.8]).r).mul(0.10)).add(s(p, 37).r.sub(0.5).mul(0.05)), body.mul(chip.oneMinus())),
          height: mix(float(0.10).add(gr.mul(0.14)), pillow.mul(0.44).add(0.20).add(f.x.mul(r1.sub(0.5)).add(f.y.mul(r3.sub(0.5))).mul(0.55)).add(s(p, 6).r.sub(0.5).mul(0.05)), body).sub(chip.mul(0.25)) };
      }),
      // mosaico granitico: 30 cm terrazzo tiles, marble chips in cream cement, ground flat, dull where people stand
      floor: bake(renderer, 2048, 2048, [1.2, 1.2], 0.0012, (p) => {
        const wp = p.add(s(p, 9).ra.sub(0.5).mul(0.004)), a = vor(wp, 74), b = vor(wp.add(0.013), 190), c = p.mul(4), id = floor(c), f = fract(c).sub(0.5), e = float(0.5).sub(max(abs(f.x), abs(f.y))).mul(0.3), joint = smoothstep(0.0013, 0.0004, e.add(s(p, 41).r.sub(0.5).mul(0.0006)));
        const chipA = smoothstep(0.05, 0.12, a.y).mul(step(0.34, a.z)), chipB = smoothstep(0.08, 0.2, b.y).mul(step(0.45, b.z)), pick = (k: N): N => { const q = fract(k.mul(17.3)); return select(q.lessThan(0.40), vec3(0.62, 0.60, 0.55), select(q.lessThan(0.62), vec3(0.075, 0.070, 0.068), select(q.lessThan(0.82), vec3(0.33, 0.20, 0.145), vec3(0.42, 0.385, 0.32)))); };
        const base = vec3(0.42, 0.395, 0.345).mul(mix(float(0.88), 1.1, h2(id, 1))).mul(mix(float(0.86), 1.12, s(p, 31).r)); let col = mix(base, pick(b.z).mul(mix(float(0.85), 1.1, s(p, 23).r)), chipB.mul(0.92)); col = mix(col, pick(a.z).mul(mix(float(0.8), 1.15, s(p, 17).r)), chipA.mul(0.96));
        return { albedo: mix(col, vec3(0.085, 0.078, 0.068), joint.mul(0.85)), rough: mix(float(0.24).add(s(p, 3).r.sub(0.5).mul(0.35)).add(chipA.mul(-0.05)), 0.9, joint), height: float(0.6).sub(joint.mul(0.5)).add(s(p, 47).r.sub(0.5).mul(0.07)).sub(chipA.oneMinus().mul(0.03)) };
      }),
      // stainless sheet brushed along u, with wipe marks, scratches, dried drops. 0.6 x 0.3 m
      steel: bake(renderer, 2048, 1024, [0.6, 0.3], 0.00035, (p) => {
        const b1 = s(p, [1, 67]).r, b2 = s(p, [2, 131], [0.3, 0.1]).r, b3 = s(p, [3, 251], [0.7, 0.5]).r, br = b1.mul(0.35).add(b2.mul(0.35)).add(b3.mul(0.30)), sm = s(p, [2, 3], [0.2, 0.6]).r, wipe = s(p, [3, 1], [0.8, 0.3]).r;
        const cut = (k: number, o: number, wd: number, m: number) => smoothstep(wd, wd * 0.2, abs(p.y.sub(p.x.mul(k)).sub(o))).mul(smoothstep(0.50, 0.60, s(p, 1, [m, o]).r)), scr = [[0.7, -0.1, 0.0011], [-0.4, 0.6, 0.0009], [1.3, -0.3, 0.0008], [0.15, 0.4, 0.0010], [-0.9, 1.1, 0.0008], [0.3, 0.2, 0.0007], [-0.2, 0.9, 0.0012], [2.1, -0.8, 0.0009]].reduce((q: N, [k, o, w], i) => max(q, cut(k!, o!, w!, i * 0.13)), float(0));
        const drop = smoothstep(0.20, 0.17, s(p, [18, 9], [0.4, 0.2]).g).mul(smoothstep(0.12, 0.16, s(p, [18, 9], [0.4, 0.2]).g)).mul(smoothstep(0.5, 0.65, sm));
        return { albedo: vec3(0.57, 0.575, 0.57).mul(mix(float(0.86), 1.08, br)).mul(mix(float(0.985), 1.01, wipe)).mul(drop.mul(0.10).oneMinus()), rough: float(0.27).add(br.sub(0.5).mul(0.16)).add(smoothstep(0.30, 0.80, sm).mul(0.03)).add(drop.mul(0.08)).add(scr.mul(0.15)), metal: float(1), height: br.mul(0.35).sub(scr.mul(0.55)).add(0.5) };
      }),
    };
  }
  local(p: N): N { return p.sub(vec3(AT, 0, 0)); }
  irradiance(p: N, n: N): N {
    const q = this.local(p).add(vec3(n).mul(0.13)), c = q.sub(vec3(...this.g.lo)).div(vec3(this.g.hi[0] - this.g.lo[0], this.g.hi[1] - this.g.lo[1], this.g.hi[2] - this.g.lo[2])), hz = 0.5 / this.g.n[2], cz = c.z.clamp(hz, 1 - hz).toVar(), e = (k: number): N => { const v = texture3D(this.sh, vec3(c.x, c.y, cz.add(k).div(3))).toVar(); return max(v.w.mul(0.25).add(dot(v.xyz, vec3(n)).mul(0.5)), v.w.mul(0.05)); };
    return vec3(e(0), e(1), e(2));
  }
  /** Room reflection corrected for the room's box, so tubes and door sit where they really are. */
  reflection(dir: N, rough: N): N {
    const p = this.local(positionWorld), inv = vec3(1).div(vec3(dir).add(1e-5)), a = vec3(ROOM.x0, 0, ROOM.z0).sub(p).mul(inv), b = vec3(ROOM.x1, ROOM.y1, ROOM.z1).sub(p).mul(inv), f = max(a, b), t = min(f.x, min(f.y, f.z)).max(0.01);
    return pmremTexture(this.env!, p.add(vec3(dir).mul(t)).sub(vec3(0, 1.5, 0.1)).normalize(), rough);
  }
  /** Afternoon sun: the holes of the left wall are applied analytically, with a penumbra that grows with the distance. */
  sunColor(): N {
    const p = this.local(positionWorld), t = float(ROOM.x0).sub(p.x).div(SUN[0]), h = p.add(vec3(...SUN).mul(t)), w = t.mul(0.008).add(0.002), rect = (z0: number, z1: number, y0: number, y1: number): N => smoothstep(w.negate(), w, h.z.sub(z0)).mul(smoothstep(w.negate(), w, float(z1).sub(h.z))).mul(smoothstep(w.negate(), w, h.y.sub(y0))).mul(smoothstep(w.negate(), w, float(y1).sub(h.y)));
    // through the plastic strips light comes milky, with a bright seam wherever two do not overlap
    const u = h.z.sub(DOOR.z0).div((DOOR.z1 - DOOR.z0) / 8), k = fract(u.add(sin(floor(u).mul(7.1)).mul(0.08))), strip = mix(float(0.30), 0.62, smoothstep(0.08, 0.25, k)).add(smoothstep(0.045, 0.0, k).mul(0.6));
    return vec3(...LIGHT.sun).mul(rect(DOOR.z0, DOOR.z1, 0, DOOR.y1).mul(strip).add(rect(TRANSOM.z0, TRANSOM.z1, TRANSOM.y0, TRANSOM.y1).mul(0.9)).add(rect(WINDOW.z0, WINDOW.z1, WINDOW.y0, WINDOW.y1).mul(smoothstep(0.012, 0.02, abs(h.z.sub(1.47)))).mul(0.85)));
  }
  /** Indoor light for a material that already exists (the shared meat). `inCase` adds the counter's tube. */
  indoor<T extends THREE.Material>(mat: T, inCase = false, sceneLights: THREE.Light[] = []): T {
    (mat as N).setupEnvironment = () => this.room; const L = sceneLights.length ? sceneLights : this.sceneLights; (mat as N).lightsNode = inCase ? (this.caseLights ??= lights([...L, ...this.tubes])) : (this.roomLights ??= lights([...L])); this.made.push(mat); return mat;
  }
  sceneLights: THREE.Light[] = [];
  /** A downloaded model's material under the shop's own light; it also takes the pointer's glow. */
  scan(o: THREE.MeshStandardMaterial, look: ScanLook = {}): THREE.Material {
    const k = new THREE.MeshStandardNodeMaterial() as N, g = look.gain ?? [1, 1, 1], flat = look.rough !== undefined, pane = (o as THREE.MeshPhysicalMaterial).transmission > 0 || (o.transparent && !o.map);
    k.setValues({ map: o.map, normalMap: o.normalMap, roughnessMap: flat ? null : o.roughnessMap, metalnessMap: flat ? null : o.metalnessMap, color: o.color.clone().multiply(new THREE.Color(...g)), roughness: flat ? look.rough : pane ? 0.05 : o.roughness, metalness: flat ? 0 : o.metalness, side: o.side, alphaTest: o.map && (o.transparent || o.alphaTest > 0) ? 0.42 : 0 }); if (o.normalMap) k.normalScale.copy(o.normalScale);
    if (pane) { k.transparent = true; k.opacity = 0.10; k.depthWrite = false; } k.name = o.name; const c = o.map ? texture(o.map).rgb.mul(vec3(k.color.r, k.color.g, k.color.b)) : vec3(k.color.r, k.color.g, k.color.b); k.emissiveNode = this.glowOf(c); return this.indoor(k, look.inCase, this.sceneLights);
  }
  make(o: MatOpts, inCase = false): THREE.MeshPhysicalNodeMaterial { return this.indoor(this.m.make({ ...o, embers: false }), inCase, this.sceneLights); }
  private glowOf(col: N): N { const p = positionWorld, i = step(this.hlLo.x, p.x).mul(step(p.x, this.hlHi.x)).mul(step(this.hlLo.y, p.y)).mul(step(p.y, this.hlHi.y)).mul(step(this.hlLo.z, p.z)).mul(step(p.z, this.hlHi.z)).mul(this.hlK), fr = dot(cameraPosition.sub(p).normalize(), normalWorld).clamp(0, 1).oneMinus(); return vec3(col).mul(0.45).add(vec3(1.0, 0.80, 0.45).mul(fr.mul(fr).mul(0.55).add(0.035))).mul(i); }

  tile(): THREE.Material {
    const t = this.m.noise.tile, f = this.m.box(positionWorld, normalWorld), s = this.m.sample(this.tex.tile, f.q.sub(vec2(0.02, 0.0)).div(1.2)), p = this.local(positionWorld), n1 = texture(t, f.q.mul(0.37)).r, n2 = texture(t, f.q.mul(3.1)).r, run = texture(t, f.q.mul(vec2(5.3, 0.22))).r;
    const strip = step(2.10, p.y).mul(step(p.y, 2.25)), green = vec3(0.030, 0.115, 0.075), glazed = step(s.rough, 0.5), low = smoothstep(0.9, 0.0, p.y), grime = smoothstep(0.50, 0.78, run.mul(0.6).add(n2.mul(0.4)).add(low.mul(0.18))).mul(0.42).mul(low.mul(0.85).add(0.10)).mul(strip.oneMinus());
    const spat = smoothstep(0.17, 0.08, texture(t, f.q.mul(1.9).add(0.3)).g.add(texture(t, f.q.mul(23)).r.sub(0.5).mul(0.10))).mul(smoothstep(0.55, 0.66, texture(t, f.q.mul(0.8).add(0.6)).r)).mul(smoothstep(1.9, 1.0, p.y)).mul(smoothstep(-2.3, -2.6, p.z));
    let c = mix(s.color, mix(s.color, green, glazed), strip); c = c.mul(mix(vec3(1), vec3(0.72, 0.66, 0.54), grime)); c = mix(c, vec3(0.16, 0.035, 0.022), spat.mul(0.55));
    return this.make({ color: c.mul(mix(float(0.97), 1.02, n1)), rough: s.rough.add(grime.mul(0.35)).add(smoothstep(0.55, 0.72, texture(t, f.q.mul(1.3).add(0.1)).r).mul(0.10).mul(glazed)), normalW: this.m.perturb(normalWorld, f.T, f.B, s.nxy, 1) });
  }
  floor(): THREE.Material {
    const t = this.m.noise.tile, w = positionWorld, p = this.local(w), s = this.m.sample(this.tex.floor, w.xz.div(1.2)), n1 = texture(t, w.xz.mul(0.7)).r, n2 = texture(t, w.xz.mul(4.3)).r, n3 = texture(t, w.xz.mul(37)), n4 = texture(t, w.xz.mul(11)).r;
    // sawdust: heavy behind the counter, trodden into drifts in front of it
    const zone = smoothstep(-0.9, -1.3, p.z).mul(0.42).add(smoothstep(0.6, -0.3, p.z).mul(0.16)).sub(0.16), saw = smoothstep(0.50, 0.66, n1.mul(0.45).add(n2.mul(0.30)).add(n3.r.mul(0.25)).add(zone)).mul(smoothstep(0.25, 0.55, n3.r.add(n4.sub(0.5).mul(0.6)).add(zone.mul(0.6)))).toVar(), wear = smoothstep(0.35, 0.7, n1);
    const c = mix(s.color.mul(mix(float(0.80), 1.02, wear)), mix(vec3(0.36, 0.235, 0.12), vec3(0.62, 0.46, 0.28), n3.g), saw), b = vec2(n3.r.sub(texture(t, w.xz.mul(37).add(vec2(0.01, 0))).r), n3.r.sub(texture(t, w.xz.mul(37).add(vec2(0, 0.01))).r)).mul(saw.mul(1.8));
    return this.make({ color: c, rough: mix(s.rough.add(wear.mul(0.12)), 0.96, saw), normalW: normalWorld.add(vec3(s.nxy.x.add(b.x), 0, s.nxy.y.add(b.y))).normalize() });
  }
  plaster(): THREE.Material { const t = this.m.noise.tile, f = this.m.box(positionWorld, normalWorld), a = texture(t, f.q.mul(0.6)).r, b = texture(t, f.q.mul(9)), c = texture(t, f.q.mul(41)).r, crack = smoothstep(0.016, 0.0, texture(t, f.q.mul(0.42).add(b.ra.sub(0.5).mul(0.02))).b).mul(smoothstep(0.52, 0.66, a)); return this.make({ color: vec3(0.70, 0.675, 0.60).mul(mix(float(0.90), 1.05, a)).mul(mix(float(0.95), 1.04, c)).mul(crack.mul(0.45).oneMinus()), rough: float(0.86), normalW: this.m.perturb(normalWorld, f.T, f.B, vec2(b.r.sub(texture(t, f.q.mul(9).add(vec2(0.01, 0))).r), b.r.sub(texture(t, f.q.mul(9).add(vec2(0, 0.01))).r)).mul(0.8)) }); }
  steel(inCase = false, dirt = 0): THREE.Material {
    const f = this.m.box(positionWorld, normalWorld), s = this.m.sample(this.tex.steel, f.q.div(vec2(0.6, 0.3))), t = this.m.noise.tile, fine = texture(t, vec2(f.q.x.mul(0.9), f.q.y.mul(61))).r, wipe = smoothstep(0.45, 0.80, texture(t, vec2(f.q.x.mul(0.35), f.q.y.mul(9.1))).r), spots = smoothstep(0.13, 0.10, texture(t, f.q.mul(17)).g).mul(smoothstep(0.55, 0.7, texture(t, f.q.mul(2.3)).r)), n = wipe.mul(0.35).add(spots.mul(0.5)).toVar(); // brushed sheet: everything runs along the grain, or it reads as marble
    return this.make({ color: s.color.mul(mix(float(0.88), 1.08, fine)).mul(n.mul(0.10 + dirt * 0.18).oneMinus()), rough: s.rough.add(n.mul(0.10 + dirt * 0.16)).sub(0.03), metal: float(1), normalW: this.m.perturb(normalWorld, f.T, f.B, s.nxy, 0.8) }, inCase);
  }
  /** Trays of the counter: deep-drawn stainless, or white enamel with a dark rim (`rim` > 0 in the uv's x). Meat leaves a thin pink film that runs to the low side. */
  tray(enamel = false): THREE.Material {
    const t = this.m.noise.tile, f = this.m.box(positionWorld, normalWorld), p = this.local(positionWorld), u = uv(), a = texture(t, f.q.mul(3.1).add(0.17)).r, b = texture(t, f.q.mul(13)).r, c = texture(t, f.q.mul(41)).r, up = smoothstep(0.75, 0.95, normalWorld.y), floorOnly = up.mul(smoothstep(0.5, 0.2, u.x));
    const run = texture(t, vec2(p.x.mul(9.0), p.z.mul(1.3))).r, film = smoothstep(0.47, 0.62, a.mul(0.5).add(run.mul(0.28)).add(b.mul(0.22)).add(smoothstep(-0.75, -0.46, p.z).mul(0.07))).mul(floorOnly).toVar(), rim = smoothstep(0.5, 0.7, u.x);
    const s = this.m.sample(this.tex.steel, f.q.yx.div(vec2(0.6, 0.3))), swirl = texture(t, vec2(f.q.x.mul(1.3).add(b.mul(0.02)), f.q.y.mul(33))).r;
    if (enamel) { const chip = smoothstep(0.70, 0.71, b.mul(0.6).add(c.mul(0.4)).add(rim.mul(0.05))).mul(rim); let col = mix(vec3(0.74, 0.735, 0.71).mul(mix(float(0.95), 1.02, a)), vec3(0.018, 0.028, 0.065), rim); col = mix(col, vec3(0.46, 0.13, 0.10), film.mul(0.30)); col = mix(col, vec3(0.05, 0.035, 0.03), chip); return this.make({ color: col, rough: float(0.13).add(b.sub(0.5).mul(0.08)).add(chip.mul(0.5)) }, true); }
    return this.make({ color: mix(s.color.mul(mix(float(0.92), 1.10, swirl)).mul(1.08), vec3(0.34, 0.085, 0.065), film.mul(0.55)), rough: mix(float(0.27).add(swirl.sub(0.5).mul(0.14)).add(c.sub(0.5).mul(0.06)), 0.10, film), metal: film.mul(0.45).oneMinus(), normalW: this.m.perturb(normalWorld, f.T, f.B, s.nxy, film.mul(0.8).oneMinus().mul(0.5)) }, true);
  }
  /** Sprayed enamel on sheet metal. `chips` 0..1 sets how much of the paint is gone, `where` weighs it (edges, kicked bottoms). `juice`: thin pink wetness left under meat. */
  enamel(color: [number, number, number], chips = 0.5, inCase = false, where: N = float(1), juice = 0): THREE.Material {
    const t = this.m.noise.tile, f = this.m.box(positionWorld, normalWorld), a = texture(t, f.q.mul(3.7)).r, b = texture(t, f.q.mul(17)).r, c = texture(t, f.q.mul(47)).r, h = a.mul(0.50).add(b.mul(0.34)).add(c.mul(0.16)).add(where.sub(1).mul(0.14)), th = 0.735 - 0.085 * chips, k = smoothstep(th, th + 0.006, h).toVar(), ring = smoothstep(th - 0.018, th, h).mul(k.oneMinus());
    const scr = smoothstep(0.70, 0.74, texture(t, vec2(f.q.x.mul(0.7).add(f.q.y.mul(0.35)), f.q.y.mul(38))).r).mul(smoothstep(0.52, 0.62, texture(t, f.q.mul(1.3).add(0.4)).r)), wet = juice ? smoothstep(0.50, 0.60, texture(t, f.q.mul(2.9).add(0.17)).r.mul(0.7).add(b.mul(0.3))).mul(juice).mul(smoothstep(0.6, 0.95, normalWorld.y)) : float(0);
    let col = mix(vec3(...color).mul(mix(float(0.965), 1.015, b)), vec3(0.34, 0.19, 0.085), ring.mul(0.6)); col = mix(col, col.mul(0.72), scr.mul(0.5)); col = mix(col, vec3(0.52, 0.16, 0.13), wet.mul(0.34));
    return this.make({ color: mix(col, mix(vec3(0.045, 0.030, 0.024), vec3(0.17, 0.065, 0.028), c), k), rough: mix(float(0.20).add(b.sub(0.5).mul(0.10)).add(scr.mul(0.25)).sub(wet.mul(0.10)), 0.85, k), normalW: this.m.perturb(normalWorld, f.T, f.B, vec2(b.sub(texture(t, f.q.mul(17).add(vec2(0.006, 0))).r), b.sub(texture(t, f.q.mul(17).add(vec2(0, 0.006))).r)).mul(k.mul(3).add(0.05))) }, inCase);
  }
  wood(tint: [number, number, number] = [1, 1, 1], worn = 0): THREE.Material { return this.indoor(this.m.world(this.m.tex.wood, 0.5, (s) => ({ color: mix(s.color, vec3(dot(s.color, vec3(0.33))), 0.25 * worn).mul(vec3(...tint)), rough: s.rough.add(0.14 * worn + 0.05), embers: false })), false); }
  /** End-grain block: glued square posts, thousands of blade marks, scraped pale in the middle and stained at the rim. */
  block(): THREE.Material {
    const t = this.m.noise.tile, p = positionGeometry, w = p.xz, c = w.div(0.068).add(vec2(floor(w.y.div(0.068)).mul(0.37), 0)), id = floor(c), f = fract(c).sub(0.5), r = fract(sin(dot(id, vec2(12.9, 78.2))).mul(43758.5)), ring = sin(length(f.add(vec2(r.mul(2.4), 0.9))).mul(62).add(texture(t, w.mul(3).add(r)).r.mul(9))).mul(0.5).add(0.5), joint = smoothstep(0.47, 0.495, max(abs(f.x), abs(f.y)));
    const cut = (a: number, k: number): N => { const q = vec2(w.x.mul(Math.cos(a)).add(w.y.mul(Math.sin(a))), w.y.mul(Math.cos(a)).sub(w.x.mul(Math.sin(a)))); return smoothstep(0.64, 0.70, texture(t, vec2(q.x.mul(1.1 + k), q.y.mul(46 + k * 9)).add(k * 0.3)).level(1).r); }, cuts = max(max(cut(0.12, 0.1), cut(-0.25, 0.4)), max(cut(1.45, 0.7), cut(0.5, 1.1)).mul(0.7)).toVar();
    const top = smoothstep(0.7, 0.95, normalWorld.y), rim = smoothstep(0.55, 1.0, length(w.div(vec2(0.43, 0.33)))), blood = smoothstep(0.52, 0.68, texture(t, w.mul(1.9).add(0.2)).r.mul(0.7).add(texture(t, w.mul(9)).r.mul(0.3))).mul(rim.mul(0.6).add(0.3));
    const base = mix(vec3(0.42, 0.265, 0.145), vec3(0.62, 0.45, 0.28), r).mul(mix(float(0.82), 1.08, ring)), g2 = this.m.box(positionWorld, normalWorld), side = this.m.sample(this.m.tex.wood, vec2(g2.q.y, g2.q.x).div(0.5)); let col = mix(base, vec3(0.13, 0.075, 0.04), joint.mul(0.8)); col = mix(col, vec3(0.70, 0.56, 0.40), cuts.mul(0.35)); col = mix(col, vec3(0.17, 0.045, 0.028), blood.mul(0.62));
    return this.make({ color: mix(side.color.mul(0.9), col, top), rough: mix(float(0.7), float(0.62).sub(blood.mul(0.22)).add(cuts.mul(0.15)), top), normalW: normalWorld.add(vec3(cuts.sub(0.3).mul(0.16), 0, cuts.sub(0.3).mul(0.20)).mul(top)).normalize() });
  }
  /** Everything small shares this one: colour and finish live in the vertices, labels in the atlas. */
  props(): THREE.Material {
    const t = this.m.noise.tile, S = attribute('surf', 'vec4'), base = attribute('tint', 'vec3'), k = S.z, is = (c: number): N => step(abs(k.sub(c)), 0.4), p = positionGeometry, f = this.m.box(p, normalGeometry), q = f.q, n0 = texture(t, q.mul(2.7)).r, n1 = texture(t, q.mul(7.3)), n2 = texture(t, q.mul(29)).r, n3 = texture(t, q.mul(83)), a = S.w;
    const wd = texture(t, vec2(q.x.mul(2.1), q.y.mul(37))).r.max(texture(t, vec2(q.x.mul(37), q.y.mul(2.1))).r.mul(0.0)), lab = texture(this.atlas, uv()), weave = sin(q.x.mul(5200)).mul(sin(q.y.mul(5200)));
    let c = base.mul(mix(float(1), float(0.90).add(n0.mul(0.14)).add(n2.sub(0.5).mul(0.10)), float(1)));
    c = mix(c, lab.rgb.mul(mix(float(0.94), 1.02, n1.r)), is(K.rotulo).mul(lab.a));
    c = mix(c, base.mul(mix(vec3(1.06, 0.90, 0.86), vec3(0.98, 1.02, 1.02), smoothstep(0.35, 0.65, n1.r))).mul(mix(float(0.88), 1.08, n3.r)), is(K.piel));
    c = mix(c, base.mul(mix(float(0.72), 1.20, wd)).mul(mix(float(0.85), 1.1, n1.r)), is(K.madera)); c = mix(c, base.mul(float(0.93).add(n1.r.sub(0.5).mul(0.22)).add(weave.mul(0.02))), is(K.tela));
    // sausage: mince and fat specks through the skin; carcass: thin fat and silver skin over red
    const speck = smoothstep(0.56, 0.68, texture(t, q.mul(21)).r); c = mix(c, mix(base, vec3(0.72, 0.52, 0.40), speck.mul(a)).mul(mix(float(0.8), 1.1, n1.r)), is(K.tripa));
    const fat = smoothstep(0.42, 0.58, n0.mul(0.55).add(n1.r.mul(0.35)).add(n2.mul(0.10)).add(a.sub(0.5))); c = mix(c, mix(vec3(0.255, 0.026, 0.026).mul(mix(float(0.6), 1.2, wd)), vec3(0.70, 0.545, 0.42).mul(mix(float(0.85), 1.05, n1.a)), fat), is(K.res));
    // glass with something in it: what passes through comes from behind, tinted, and dies toward the rim where the wall is thick
    const back = this.irradiance(positionWorld, normalWorld.negate()), facing = abs(dot(cameraPosition.sub(positionWorld).normalize(), normalWorld)), thru = base.mul(back).mul(facing.mul(0.75).add(0.25)).mul(a.mul(0.32)).mul(is(K.vidrio));
    const amp = is(K.piel).mul(0.55).add(is(K.papel).mul(0.7)).add(is(K.madera).mul(1.1)).add(is(K.tela).mul(0.5)).add(is(K.res).mul(0.8)).add(is(K.verdura).mul(0.25)).add(is(K.tripa).mul(0.35)).add(0.06), d = (s: number, e: number): N => vec2(texture(t, q.mul(s)).r.sub(texture(t, q.mul(s).add(vec2(e, 0))).r), texture(t, q.mul(s)).r.sub(texture(t, q.mul(s).add(vec2(0, e))).r));
    const nn = normalGeometry.add(f.T.mul(d(83, 0.02).x.mul(amp).add(d(11, 0.006).x.mul(amp)))).add(f.B.mul(d(83, 0.02).y.mul(amp).add(d(11, 0.006).y.mul(amp)))), nW = modelWorldMatrix.mul(vec4(nn, 0)).xyz.normalize();
    return this.make({ color: c, rough: S.x.add(n2.sub(0.5).mul(0.14).add(n1.r.sub(0.5).mul(0.10)).mul(is(K.vidrio).mul(0.8).oneMinus())).clamp(0.05, 1), metal: S.y, normalW: nW, emissive: this.glowOf(c).add(thru) });
  }
  /** Reflections and dirt over nothing: pre-multiplied, so the reflection stays bright on clear glass. */
  glass(fog = 1, tint = 0.02): THREE.Material {
    const t = this.m.noise.tile, q = uv(), w = positionWorld, v = cameraPosition.sub(w).normalize(), n = normalWorld, c = abs(dot(n, v)).clamp(0, 1), F = float(0.045).add(c.oneMinus().pow(5).mul(0.95)), nn = select(dot(n, v).greaterThan(0), n, n.negate()), R = this.reflection(v.negate().reflect(nn), float(0.03)), f = this.m.box(w, n);
    const e = min(min(q.x, q.x.oneMinus()).mul(5), min(q.y, q.y.oneMinus()).mul(1.4)), n1 = texture(t, f.q.mul(2.1)).r, n2 = texture(t, f.q.mul(11)).r, drops = smoothstep(0.17, 0.09, texture(t, f.q.mul(9)).g), haze = smoothstep(0.42, 0.0, e.add(n1.sub(0.5).mul(0.55))).mul(fog).mul(mix(float(0.75), 1, n2)).mul(drops.mul(0.6).oneMinus()), smear = smoothstep(0.60, 0.78, texture(t, vec2(f.q.x.mul(1.1).add(f.q.y.mul(0.5)), f.q.y.mul(4.2))).r).mul(0.05), al = haze.mul(0.50).add(smear).add(tint);
    const m = new THREE.MeshBasicNodeMaterial() as N; m.colorNode = vec4(R.mul(F).mul(haze.mul(0.7).oneMinus()).add(this.irradiance(w, vec3(0, 1, 0)).mul(0.26).mul(al)), al.add(F).clamp(0, 1)); m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide; m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor; m.blendEquation = THREE.AddEquation; this.made.push(m); return m as THREE.Material;
  }
  /** Milky PVC strips with the street burning behind them. */
  strips(): THREE.Material {
    const q = uv(), t = this.m.noise.tile, r = attribute('tint', 'vec3').x, n = texture(t, vec2(q.x.mul(0.6).add(r), q.y.mul(0.35).add(r.mul(3)))).r, sc = texture(t, vec2(q.x.mul(4).add(r), q.y.mul(0.9))).r, edge = smoothstep(0.10, 0.0, min(q.x, q.x.oneMinus()));
    const up = q.y, col = mix(vec3(0.95, 0.80, 0.60), vec3(1.55, 1.50, 1.38), smoothstep(0.15, 0.75, up.add(n.sub(0.5).mul(0.5)))).mul(mix(float(0.72), 1.12, n)).mul(edge.mul(0.45).oneMinus()).mul(mix(float(0.86), 1.05, sc)).mul(r.mul(0.25).add(0.80));
    return this.make({ color: vec3(0.45, 0.45, 0.42), rough: float(0.22).add(sc.mul(0.2)), emissive: col.mul(0.78), side: THREE.DoubleSide });
  }
  /** The street, far out of focus: facade in the sun, tree, pavement, sky. */
  street(): THREE.Material {
    const p = this.local(positionWorld), t = this.m.noise.tile, y = p.y, z = p.z, leaf = smoothstep(0.42, 0.60, texture(t, vec2(z.mul(0.31), y.mul(0.31))).r.add(smoothstep(1.6, 3.4, y).mul(0.22)).sub(abs(z.add(0.9)).mul(0.10))), win = step(abs(fract(z.mul(0.42)).sub(0.5)), 0.20).mul(step(0.9, y)).mul(step(y, 2.4));
    let c = mix(vec3(2.1, 1.70, 1.22), vec3(0.32, 0.27, 0.22), win); c = mix(c, vec3(1.8, 2.05, 2.5), smoothstep(3.3, 3.5, y)); c = mix(c, vec3(0.30, 0.42, 0.10).mul(texture(t, vec2(z, y).mul(1.7)).r.mul(3)), leaf); c = mix(vec3(1.5, 1.28, 1.0), c, smoothstep(0.10, 0.16, y));
    const m = new THREE.MeshBasicNodeMaterial() as N; m.colorNode = c; this.made.push(m); return m as THREE.Material;
  }
  glow(r: number, g: number, b: number): THREE.Material { const m = new THREE.MeshBasicNodeMaterial() as N; m.colorNode = vec3(r, g, b); this.made.push(m); return m as THREE.Material; }
  dispose(): void { for (const m of new Set(this.made)) m.dispose(); for (const b of Object.values(this.tex)) b.dispose(); this.sh.dispose(); this.env?.dispose(); this.atlas.dispose(); for (const l of this.tubes) l.dispose(); }
}

