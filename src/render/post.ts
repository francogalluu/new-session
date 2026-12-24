import * as THREE from 'three/webgpu';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { tsl, type N } from './tsl';
import type { NoiseSet } from './noise';
import { FIREBOX, GRILL } from '../config/layout';
const { pass, mrt, normalView, velocity, builtinAOContext, screenUV, uniform, vec2, vec3, vec4, float, mix, smoothstep, texture3D, getViewPosition, max, min, renderOutput, luminance, uv, rand, fract, dot, convertToTexture, packNormalToRGB, unpackRGBToNormal, sample } = tsl;

export type Quality = 'alta' | 'media' | 'baja';
export interface PostOpts { quality: Quality; }

export class Post {
  readonly pipeline: THREE.RenderPipeline;
  readonly focus: N = uniform(1.15); readonly focusRange: N = uniform(1.1); readonly bokeh: N = uniform(2.4);
  readonly exposure: N = uniform(1.6); readonly haze: N = uniform(1); readonly fade: N = uniform(1); readonly sting: N = uniform(0); readonly sharp: N = uniform(1.1);
  readonly sceneViewZ: N; readonly prePass: N;
  private scenePass: N; private vfxPass: N; private aoNode: N;
  constructor(private renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, private q: Quality) {
    this.pipeline = new THREE.RenderPipeline(renderer);
    this.prePass = pass(scene, camera); this.prePass.transparent = false;
    this.prePass.setMRT(mrt({ output: packNormalToRGB(normalView), velocity }));
    this.sceneViewZ = tsl.perspectiveDepthToViewZ(this.prePass.getTextureNode('depth').sample(screenUV).r, uniform(camera.near), uniform(camera.far));
    this.scenePass = pass(scene, camera);
  }
  /** Second stage: the VFX scene needs sceneViewZ to exist first. */
  build(vfx: THREE.Scene, camera: THREE.PerspectiveCamera, noise: NoiseSet, time: N): void {
    const depth = this.prePass.getTextureNode('depth'), nTex = this.prePass.getTextureNode('output'), vel = this.prePass.getTextureNode('velocity'), nrm = sample((u: N) => unpackRGBToNormal(nTex.sample(u)));
    this.aoNode = ao(depth, nrm, camera); this.aoNode.resolutionScale = this.q === 'alta' ? 1 : 0.5; this.aoNode.radius.value = 0.14; this.aoNode.thickness.value = 0.10; this.aoNode.samples.value = this.q === 'alta' ? 12 : 8; this.aoNode.useTemporalFiltering = true; this.aoNode.scale.value = 1.5;
    this.scenePass.contextNode = builtinAOContext(this.aoNode.getTextureNode().sample(screenUV).r);
    const beauty = this.scenePass.getTextureNode('output'), aa = traa(beauty, depth, vel, camera), aaTex = convertToTexture(aa);
    this.vfxPass = pass(vfx, camera, { depthBuffer: false }); this.vfxPass.setResolutionScale(this.q === 'alta' ? 0.75 : this.q === 'media' ? 0.66 : 0.5); const fx = this.vfxPass.getTextureNode('output');
    // heat haze: refraction proportional to the optical path through the hot column over the bed
    const cw = uniform(camera.matrixWorld), pi = uniform(camera.projectionMatrixInverse), cp = uniform(camera.position), U = uv();
    const vp = getViewPosition(U, depth.sample(U).r, pi), wp = cw.mul(vec4(vp, 1)).xyz, ray = wp.sub(cp), dist = ray.length(), rd = ray.div(dist), inv = vec3(1).div(rd.add(1e-5));
    const a = vec3(FIREBOX.x0, FIREBOX.floorY + 0.03, FIREBOX.z0).sub(cp).mul(inv), b = vec3(GRILL.x1, 1.75, FIREBOX.z1).sub(cp).mul(inv), lo = min(a, b), hi = max(a, b), t0 = max(max(lo.x, lo.y), max(lo.z, 0)), t1 = min(min(hi.x, hi.y), min(hi.z, dist)), path = t1.sub(t0).max(0), mid = cp.add(rd.mul(t0.add(t1).mul(0.5)));
    const h1 = texture3D(noise.vol, vec3(mid.x.mul(2.6), mid.y.mul(1.5).sub(time.mul(0.62)), mid.z.mul(2.6))), h2 = texture3D(noise.vol, vec3(mid.x.mul(7), mid.y.mul(3.6).sub(time.mul(1.35)), mid.z.mul(7)));
    const off = vec2(h1.r.sub(0.5).add(h2.r.sub(0.5).mul(0.5)), h1.a.sub(0.5).add(h2.a.sub(0.5).mul(0.5))).mul(smoothstep(0.02, 0.45, path)).mul(this.haze).mul(0.0075).mul(this.q === 'baja' ? 0.7 : 1), hu = U.add(off);
    // 3x3 box on the reduced-size effects buffer: interleaved gradient noise averages out over exactly that block
    const fu = U.add(off.mul(0.6)), px = vec2(1).div(vec2(fx.size(0))), fxs = [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [i, j])).reduce((acc: N, [i, j]) => acc.add(fx.sample(fu.add(px.mul(vec2(i!, j!)))).mul(1 / 9)), vec4(0)); const ap = vec2(1).div(vec2(aaTex.size(0))), tap = (x: number, y: number) => aaTex.sample(hu.add(ap.mul(vec2(x, y)))).rgb.max(0), s0 = tap(0, 0), sN = [tap(1, 0), tap(-1, 0), tap(0, 1), tap(0, -1)] as [N, N, N, N];
    const lo4 = min(min(sN[0], sN[1]), min(sN[2], sN[3])), hi4 = max(max(sN[0], sN[1]), max(sN[2], sN[3])), av4 = sN[0].add(sN[1]).add(sN[2]).add(sN[3]).mul(0.25), crisp = s0.add(s0.sub(av4).mul(this.sharp)).clamp(min(lo4, s0).mul(0.86), max(hi4, s0).mul(1.14));
    let col: N = vec4(crisp.mul(fxs.a.oneMinus()).add(fxs.rgb), 1);
    // tools in the hand stay readable: blur toward the lens grows at a third of the rate
    if (this.q !== 'baja') { const vz = this.prePass.getViewZNode() as N, near = this.focus.add(vz).max(0); col = dof(col, vz.sub(near.mul(0.66)), this.focus, this.focusRange, this.bokeh); }
    const ct = convertToTexture(col), bl = bloom(ct, 0.16, 0.55, 1.1); bl.smoothWidth.value = 1.2;
    let out: N = ct.rgb.add(bl.rgb).mul(this.exposure);
    // lens: gentle vignette, then AgX, then a restrained print grade
    const c = U.sub(0.5).mul(vec2(1.0, 0.82)), vg = smoothstep(0.22, 0.80, c.length()); out = out.mul(mix(float(1), 0.58, vg.mul(vg.mul(0.4).add(0.6))));
    out = out.mul(mix(vec3(1), vec3(1.6, 0.55, 0.35), this.sting));
    let ldr: N = renderOutput(vec4(out, 1), THREE.AgXToneMapping, THREE.SRGBColorSpace).rgb;
    const l = luminance(ldr); ldr = mix(vec3(l), ldr, 1.04); ldr = mix(ldr, ldr.mul(ldr).mul(float(3).sub(ldr.mul(2))), 0.36); ldr = ldr.mul(mix(vec3(0.985, 0.995, 1.015), vec3(1.006, 1.0, 0.988), smoothstep(0.05, 0.7, l)));
    const g = rand(U.add(fract(time.mul(0.731)))).add(rand(U.mul(1.37).add(fract(time.mul(0.377))))).sub(1); ldr = ldr.add(g.mul(mix(float(0.017), 0.007, l))).mul(this.fade);
    this.pipeline.outputNode = vec4(ldr.clamp(0, 1), 1); this.pipeline.outputColorTransform = false; void dot; void denoise;
  }
  /** Compiles every pipeline before the first visible frame. */
  async compile(): Promise<void> { await this.prePass.compileAsync(this.renderer); await this.scenePass.compileAsync(this.renderer); await this.vfxPass.compileAsync(this.renderer); }
  render(): void { this.pipeline.render(); }
}
