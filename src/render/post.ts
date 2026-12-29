import * as THREE from 'three/webgpu';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { sss } from 'three/addons/tsl/display/SSSNode.js';
import { ssgi } from 'three/addons/tsl/display/SSGINode.js';
import { reprojectedBeauty } from 'three/addons/tsl/display/ReprojectedBeautyNode.js';
import { motionBlur } from 'three/addons/tsl/display/MotionBlur.js';
import { tsl, type N } from './tsl';
import type { NoiseSet } from './noise';
import { FIREBOX, GRILL } from '../config/layout';
import { light } from './ligero';
const { pass, mrt, normalView, velocity, builtinAOContext, screenUV, uniform, vec2, vec3, vec4, float, mix, smoothstep, texture3D, getViewPosition, max, min, renderOutput, luminance, uv, rand, fract, dot, convertToTexture, packNormalToRGB, unpackRGBToNormal, sample } = tsl;

export type Quality = 'alta' | 'media' | 'baja';
export interface PostOpts { quality: Quality; }

export class Post {
  readonly pipeline: THREE.RenderPipeline;
  readonly focus: N = uniform(1.15); readonly focusRange: N = uniform(1.1); readonly bokeh: N = uniform(2.4);
  readonly exposure: N = uniform(1.52); readonly haze: N = uniform(0); readonly fade: N = uniform(1); readonly sting: N = uniform(0); /** 0..1 grey drizzle light: a little darker, cooler and flatter. */ readonly gloom: N = uniform(0); readonly sharp: N = uniform(1.1); /** Motion-blur shutter (1 = the whole frame's motion). */ readonly blur: N = uniform(0.35);
  readonly sceneViewZ: N; readonly prePass: N;
  private scenePass: N; private vfxPass: N; private aoNode: N; /** Bounce light strength, high preset only. */ readonly gi: N = uniform(1);
  constructor(private renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, private q: Quality) {
    this.pipeline = new THREE.RenderPipeline(renderer);
    // phones: the scene is drawn once, with its edges smoothed by the chip (4 samples), instead of twice plus a history of past frames
    if (light.on) { this.prePass = this.scenePass = pass(scene, camera, { samples: 4 }); this.sceneViewZ = tsl.perspectiveDepthToViewZ(this.scenePass.getTextureNode('depth').sample(screenUV).r, uniform(camera.near), uniform(camera.far)); return; }
    this.prePass = pass(scene, camera); this.prePass.transparent = false;
    this.prePass.setMRT(mrt({ output: packNormalToRGB(normalView), velocity: vec3(velocity, tsl.velocityViewZ) }));
    this.sceneViewZ = tsl.perspectiveDepthToViewZ(this.prePass.getTextureNode('depth').sample(screenUV).r, uniform(camera.near), uniform(camera.far));
    this.scenePass = pass(scene, camera);
  }
  /** Second stage: the VFX scene needs sceneViewZ to exist first. */
  build(vfx: THREE.Scene, camera: THREE.PerspectiveCamera, noise: NoiseSet, time: N, sun?: THREE.DirectionalLight): void {
    if (light.on) return this.finish(vfx, camera, noise, time, this.scenePass.getTextureNode('depth'), this.scenePass.getTextureNode('output'));
    const depth = this.prePass.getTextureNode('depth'), nTex = this.prePass.getTextureNode('output'), vel = this.prePass.getTextureNode('velocity'), nrm = sample((u: N) => unpackRGBToNormal(nTex.sample(u)));
    if (this.q === 'alta') {
      // Light that bounces between things on screen (fire on brick, brick on iron, meat on board), traced in last frame's picture.
      // Highlights are clipped first: single glowing embers would otherwise sparkle all over the wall.
      const last = (tsl.rtt as N)(vec4((reprojectedBeauty(this.scenePass, this.prePass) as N).rgb.clamp(0, 2.2), 1)), g = ssgi(last, depth, nrm, camera) as N;
      g.sliceCount.value = 2; g.stepCount.value = 8; g.giIntensity.value = 5; g.radius.value = 8; g.thickness.value = 0.10; g.aoIntensity.value = 1.15; g.expFactor.value = 2; g.useTemporalFiltering = true;
      let ctx: N = tsl.builtinIndirectDiffuseContext(vec4(g.getGINode().sample(screenUV).rgb.mul(Math.PI).mul(this.gi), g.getAONode().sample(screenUV).r.oneMinus()));
      // the last centimetre of shadow, too fine for the shadow map: meat on bars, tongs on wood, a brick on its joint
      if (sun) { const c = sss(depth, camera, sun) as N; c.maxDistance.value = 0.05; c.thickness.value = 0.008; c.quality.value = 0.5; c.resolutionScale = 0.5; c.useTemporalFiltering = true; ctx = tsl.builtinShadowContext(c.getTextureNode().sample(screenUV).r, sun, ctx); }
      this.scenePass.contextNode = ctx;
    } else {
    this.aoNode = ao(depth, nrm, camera); this.aoNode.resolutionScale = 0.5; this.aoNode.radius.value = 0.14; this.aoNode.thickness.value = 0.10; this.aoNode.samples.value = 8; this.aoNode.useTemporalFiltering = true; this.aoNode.scale.value = 1.5;
    let ctx: N = builtinAOContext(this.aoNode.getTextureNode().sample(screenUV).r);
    // medium keeps the contact shadow too, cheaper: the meat sits on the bars instead of floating over them
    if (sun && this.q === 'media') { const c = sss(depth, camera, sun) as N; c.maxDistance.value = 0.05; c.thickness.value = 0.008; c.quality.value = 0.3; c.resolutionScale = 0.5; c.useTemporalFiltering = true; ctx = tsl.builtinShadowContext(c.getTextureNode().sample(screenUV).r, sun, ctx); }
    this.scenePass.contextNode = ctx;
    }
    const beauty = this.scenePass.getTextureNode('output');
    const aa = traa(beauty, depth, vel, camera);
    // a touch of blur along each pixel's motion: a quick swing of the tongs or a turn of the head smears a little, like a 1/60 s shutter
    const mv = vel.sample(uv()).xy, mvl = mv.length(), mvc = mv.mul(mvl.min(0.012).div(mvl.max(1e-5))).mul(this.blur);
    const aaTex = this.q === 'baja' ? convertToTexture(aa) : convertToTexture(motionBlur(convertToTexture(aa), mvc, tsl.int(this.q === 'alta' ? 10 : 6)));
    this.finish(vfx, camera, noise, time, depth, aaTex);
  }
  /** Smoke and flames over the picture, heat haze, lens and grade. */
  private finish(vfx: THREE.Scene, camera: THREE.PerspectiveCamera, noise: NoiseSet, time: N, depth: N, aaTex: N): void {
    this.vfxPass = pass(vfx, camera, { depthBuffer: false }); this.vfxPass.setResolutionScale(this.q === 'alta' ? 0.75 : this.q === 'media' ? 0.66 : 0.5); const fx = this.vfxPass.getTextureNode('output');
    // heat haze: refraction proportional to the optical path through the hot column over the bed
    const cw = uniform(camera.matrixWorld), pi = uniform(camera.projectionMatrixInverse), cp = uniform(camera.position), U = uv();
    const vp = getViewPosition(U, depth.sample(U).r, pi), wp = cw.mul(vec4(vp, 1)).xyz, ray = wp.sub(cp), dist = ray.length(), rd = ray.div(dist), inv = vec3(1).div(rd.add(1e-5));
    const a = vec3(FIREBOX.x0, FIREBOX.floorY + 0.03, FIREBOX.z0).sub(cp).mul(inv), b = vec3(GRILL.x1, 1.75, FIREBOX.z1).sub(cp).mul(inv), lo = min(a, b), hi = max(a, b), t0 = max(max(lo.x, lo.y), max(lo.z, 0)), t1 = min(min(hi.x, hi.y), min(hi.z, dist)), path = t1.sub(t0).max(0), mid = cp.add(rd.mul(t0.add(t1).mul(0.5)));
    const h1 = texture3D(noise.vol, vec3(mid.x.mul(2.6), mid.y.mul(1.5).sub(time.mul(0.62)), mid.z.mul(2.6))), h2 = texture3D(noise.vol, vec3(mid.x.mul(7), mid.y.mul(3.6).sub(time.mul(1.35)), mid.z.mul(7)));
    const off = vec2(h1.r.sub(0.5).add(h2.r.sub(0.5).mul(0.5)), h1.a.sub(0.5).add(h2.a.sub(0.5).mul(0.5))).mul(smoothstep(0.02, 0.45, path)).mul(this.haze).mul(0.0075).mul(this.q === 'baja' ? 0.7 : 1), hu = U.add(off);
    // the smoke is filmed, not dithered, so the reduced effects buffer needs no box filter: one soft tap keeps sparks as points
    const fxs = fx.sample(U.add(off.mul(0.6))) as N; const ap = vec2(1).div(vec2(aaTex.size(0))), tap = (x: number, y: number) => aaTex.sample(hu.add(ap.mul(vec2(x, y)))).rgb.max(0), s0 = tap(0, 0), sN = [tap(1, 0), tap(-1, 0), tap(0, 1), tap(0, -1)] as [N, N, N, N];
    const lo4 = min(min(sN[0], sN[1]), min(sN[2], sN[3])), hi4 = max(max(sN[0], sN[1]), max(sN[2], sN[3])), av4 = sN[0].add(sN[1]).add(sN[2]).add(sN[3]).mul(0.25), crisp = s0.add(s0.sub(av4).mul(this.sharp)).clamp(min(lo4, s0).mul(0.86), max(hi4, s0).mul(1.14));
    let col: N = vec4(crisp.mul(fxs.a.oneMinus()).add(fxs.rgb), 1);
    // tools in the hand stay readable: blur toward the lens grows at a third of the rate
    if (this.q !== 'baja') { const vz = this.prePass.getViewZNode() as N, near = this.focus.add(vz).max(0); col = dof(col, vz.sub(near.mul(0.66)), this.focus, this.focusRange, this.bokeh); }
    const ct = convertToTexture(col), bl = bloom(ct, 0.13, 0.6, 1.9); bl.smoothWidth.value = 1.2;
    let out: N = ct.rgb.add(bl.rgb).mul(this.exposure);
    // lens: gentle vignette, then AgX, then a restrained print grade
    const c = U.sub(0.5).mul(vec2(1.0, 0.82)), vg = smoothstep(0.22, 0.80, c.length()); out = out.mul(mix(float(1), 0.80, vg.mul(vg.mul(0.4).add(0.6))));
    out = out.mul(mix(vec3(1), vec3(1.6, 0.55, 0.35), this.sting));
    { const y = out.dot(vec3(0.2126, 0.7152, 0.0722)); out = mix(out, vec3(y).mul(vec3(0.92, 0.98, 1.08)), this.gloom.mul(0.38).mul(smoothstep(2.2, 0.5, y))).mul(this.gloom.mul(-0.22).add(1)); }
    // AgX bleaches saturated fire to salmon. Whatever is strongly orange in linear light keeps its hue instead, one channel at a time, like film overexposing a flame
    const fire = smoothstep(0.55, 2.6, out.r.sub(out.b.mul(1.6))), film = tsl.sRGBTransferOETF(vec3(1).sub(tsl.exp(out.max(0).mul(-0.95)))) as N;
    let ldr: N = mix(renderOutput(vec4(out, 1), THREE.AgXToneMapping, THREE.SRGBColorSpace).rgb, film, fire);
    // AgX alone is a flat log look: the grade restores the black of iron and the red of meat (gamma, saturation, S-curve in display space)
    ldr = ldr.clamp(0, 1).pow(vec3(1.12)); const l = luminance(ldr); ldr = mix(vec3(l), ldr, 1.17).clamp(0, 1); ldr = mix(ldr, ldr.mul(ldr).mul(float(3).sub(ldr.mul(2))), 0.46); ldr = ldr.mul(mix(vec3(0.985, 0.995, 1.015), vec3(1.006, 1.0, 0.988), smoothstep(0.05, 0.7, l)));
    const g = rand(U.add(fract(time.mul(0.731)))).add(rand(U.mul(1.37).add(fract(time.mul(0.377))))).sub(1); ldr = ldr.add(g.mul(mix(float(0.017), 0.007, l))).mul(this.fade);
    this.pipeline.outputNode = vec4(ldr.clamp(0, 1), 1); this.pipeline.outputColorTransform = false; void dot; void denoise;
  }
  /** Size of the smoke and flames buffer against the picture. */
  smoke(k: number): void { this.vfxPass.setResolutionScale(k); }
  /** Compiles every pipeline before the first visible frame. */
  async compile(): Promise<void> { if (this.prePass !== this.scenePass) await this.prePass.compileAsync(this.renderer); await this.scenePass.compileAsync(this.renderer); await this.vfxPass.compileAsync(this.renderer); }
  render(): void { this.pipeline.render(); }
}
