import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import { CHAR_TILE, fireMaps, scannedLog, LOG_KINDS } from './logscans';
import { ember } from './embers';
import type { Materials } from './materials';
import { Rng } from '../shared/rng';
const { attribute, texture, texture3D, uv, vec2, vec3, float, mix, smoothstep, normalWorld, positionWorld, positionGeometry, hash, instanceIndex, uniform } = tsl;

/** Firewood from photo-scans (logscans.ts), shared by the pile and the basket: raw logs are the photo, burning ones cross into scanned alligatored char. */
export class Firewood {
  constructor(_renderer: THREE.WebGPURenderer, private m: Materials) { fireMaps(); }
  /** Raw wood: colour, slope and hollows from the scan, plus the fine grain a 1k photo cannot hold. */
  private raw(id: N): { color: N; nxy: N; hollow: N; tone: N } {
    const M = fireMaps(), q = uv(), g = attribute('grain', 'vec3'), c = texture(M.logs, q).rgb, n = texture(M.logsN, q), o = vec2(hash(id.add(11)), hash(id.add(29)));
    const f = texture(this.m.noise.fine, g.xy.mul(vec2(2.2, 9)).add(o)).r.sub(0.5), h1 = hash(id.add(3));
    const e = g.z, gr = texture(this.m.noise.tile, g.xy.mul(23).add(o)).r;   /* sawn ends: greyer, dirtier, rough from the saw */
    return { color: mix(c, vec3(c.dot(vec3(0.35, 0.45, 0.2))).mul(vec3(1.05, 0.95, 0.84)), e.mul(0.35)).mul(mix(float(1), smoothstep(0.15, 0.85, gr).mul(0.75).add(0.30), e)).mul(f.mul(0.55).add(1)).mul(mix(float(0.78), 1.12, h1)).mul(n.b.mul(0.35).add(0.65)), nxy: n.xy.mul(2).sub(1), hollow: n.b.oneMinus(), tone: c.g.add(f.mul(0.12)) };
  }
  /** Stacked logs, instanced. */
  pile(): THREE.Material {
    const r = this.raw(float(instanceIndex)), F = this.m.frame(attribute('grain', 'vec3').xy);
    return this.m.make({ color: r.color, rough: float(0.92), normalW: this.m.perturb(normalWorld, F.T, F.B, r.nxy, 1.15), embers: false });
  }
  /** Logs in the basket: `userData.burnt` 0..1 takes them from raw to char, from below and from the middle outward. */
  burning(time: N): THREE.Material {
    const m = this.m, M = fireMaps(), vol = m.noise.vol, own = (k: string, d: number): N => uniform(d).onObjectUpdate(({ object }: { object: THREE.Object3D | null }) => (object?.userData[k] as number | undefined) ?? d) as N, id = own('id', 0), k = own('burnt', 1), r = this.raw(id), g = attribute('grain', 'vec3'), F = m.frame(g.xy), end = g.z;
    const q = g.xy.div(CHAR_TILE).add(vec2(hash(id.add(5)), hash(id.add(8)))), C = texture(M.char, q), Cn = texture(M.charN, q).xy.mul(2).sub(1), up = tsl.normalWorldGeometry.y, big = texture3D(vol, positionGeometry.mul(vec3(3.1, 3.1, 3.1)).add(id.mul(0.37))), fine = texture(m.noise.fine, g.xy.mul(3.1)).r;
    // how far the fire has got here: the underside first, a ragged front, ends last
    const b = attribute('burn', 'float').mul(k).add(big.r.sub(0.5).mul(0.62)).add(up.mul(-0.13)).add(r.hollow.mul(0.08)).toVar(), scorch = smoothstep(0.02, 0.26, b), ch = smoothstep(0.19, 0.31, b.add(r.tone.sub(0.2).mul(-0.10)).add(fine.sub(0.5).mul(0.05))).toVar(), old = smoothstep(0.45, 0.95, b);
    // plates of char: blue-black with a dull sheen, cracks pure black; ash feathers in along edges and wherever the wood burnt longest
    const crack = C.g.mul(end.mul(0.6).oneMinus()), feather = texture(m.noise.tile, g.xy.mul(vec2(7, 19)).add(id.mul(0.13))).r, ash = smoothstep(0.50, 0.86, feather.mul(0.50).add(fine.mul(0.26)).add(old.mul(0.34)).add(C.r.sub(0.5).mul(0.55)).add(big.a.sub(0.5).mul(0.75)).add(up.mul(0.05)).sub(crack.mul(0.5)).sub(0.02)).mul(ch).mul(smoothstep(-1.2, 0.1, up)).toVar();
    const coal = mix(vec3(0.0065, 0.0064, 0.0068), vec3(0.052, 0.050, 0.051), smoothstep(0.22, 0.85, C.r.add(fine.sub(0.5).mul(0.25)))).mul(crack.mul(0.86).oneMinus()), brown = r.color.mul(mix(vec3(1, 1, 1), vec3(0.17, 0.105, 0.075), scorch)), ashC = mix(vec3(0.20, 0.195, 0.19), vec3(0.50, 0.485, 0.465), smoothstep(0.35, 0.7, fine.mul(0.5).add(C.r.mul(0.5))));
    // glow: broad and soft on the side that faces the bed, a little stronger in the open cracks; nothing on top
    const slow = texture3D(vol, vec3(positionWorld.x.mul(2.1), time.mul(0.055), positionWorld.z.mul(2.1))).r.sub(0.5), under = smoothstep(0.35, -1.05, up.add(big.g.sub(0.45).mul(0.9)).add(feather.sub(0.5).mul(0.9))), T = old.mul(0.13).add(0.655).add(under.mul(0.13)).add(big.a.sub(0.5).mul(0.42)).add(slow.mul(0.09)).add(C.b.mul(0.05)).add(C.r.sub(0.5).mul(0.16)).add(fine.sub(0.5).mul(0.10));
    const glow = ember(T.min(0.88)).mul(under.mul(0.32).add(crack.mul(mix(float(0.10), 0.85, under)))).mul(smoothstep(0.42, 0.80, b)).mul(ch).mul(ash.mul(0.7).oneMinus());
    return m.make({ color: mix(mix(brown, coal, ch), ashC, ash.mul(0.80)), rough: mix(mix(float(0.92), 0.70, ch), 0.97, ash), normalW: m.perturb(normalWorld, F.T, F.B, mix(r.nxy, Cn.mul(mix(float(0.95), 0.35, end)), ch), 1.1), emissive: glow, spec: false, ao: mix(float(1), crack.mul(0.6).oneMinus(), ch) });
  }
  /** `n` different logs out of the scans, thick and thin, the repeats mirrored. `size` = radius of a round log of the same section. */
  static shapes(n: number, seed: number, len: number, size: number, _rows = 0): THREE.BufferGeometry[] {
    const r = new Rng(seed); return Array.from({ length: n }, (_, i) => scannedLog(i, size * r.range(0.90, 1.10) * (i % 6 === 1 ? 0.92 : 1), len * r.range(0.93, 1.04), seed * 17 + i * 5 + 1, i >= LOG_KINDS));
  }
}
