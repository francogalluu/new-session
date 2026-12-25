import * as TSL from 'three/tsl';
import type * as THREE from 'three/webgpu';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const { Fn, texture, float, interleavedGradientNoise, screenCoordinate, vogelDiskSample, uniform } = TSL as N;

/** The disc of taps turns every frame, so the temporal filter sees new places and averages them. Turning it only per pixel leaves a fixed weave printed on everything in half shadow. */
const turn = (): N => { const f = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => frameId % 64); return interleavedGradientNoise(screenCoordinate.xy.add(f.mul(5.588238))).mul(6.2831853); };

/** One soft layer, for the low preset. */
export function sunSoft(texel: number, taps = 6): N {
  return Fn(({ depthTexture, shadowCoord }: { depthTexture: THREE.DepthTexture; shadowCoord: N }) => {
    const phi = turn(); let s: N = float(0); for (let i = 0; i < taps; i++) s = s.add(texture(depthTexture, shadowCoord.xy.add(vogelDiskSample(i, taps, phi).mul(texel * 2.3))).compare(shadowCoord.z)); return s.div(taps);
  });
}
/**
 * Sun shadow with a real penumbra: the sun is a disc, so an edge blurs by about 1.5 % of the distance between what casts the shadow and what receives it.
 * The map is split by that distance into layers. Every texel belongs to exactly one layer, so each layer can be blurred by its own radius and the layers simply add up.
 * Only depth comparisons are used, which works the same in WebGPU and in WebGL2.
 * `span` = side of the light's view in metres, `range` = its depth in metres.
 */
export function sunPenumbra(span: number, range: number, texel: number, rich: boolean): N {
  // [nearest blocker distance of the layer, blur radius in metres, taps]
  const L: [number, number, number][] = rich ? [[0, 0.0012, 5], [0.07, 0.0022, 5], [0.30, 0.0065, 6], [1.1, 0.024, 8]] : [[0, 0.0022, 4], [0.30, 0.012, 6]];
  return Fn(({ depthTexture, shadowCoord }: { depthTexture: THREE.DepthTexture; shadowCoord: N }) => {
    const phi = turn(), lit = (uv: N, d: number) => texture(depthTexture, uv).compare(shadowCoord.z.sub(d / range)); let dark: N = float(0);
    L.forEach(([d, r, n], k) => { let s: N = float(0); for (let i = 0; i < n; i++) { const uv = shadowCoord.xy.add(vogelDiskSample(i, n, phi.add(k * 1.7)).mul(Math.max(r / span, texel))); s = s.add(float(1).sub(lit(uv, d))); if (k + 1 < L.length) s = s.sub(float(1).sub(lit(uv, L[k + 1]![0]))); } dark = dark.add(s.div(n)); });
    return dark.oneMinus().clamp(0, 1);
  });
}
