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
const { pass, mrt, normalView, velocity, builtinAOContext, screenUV, uniform, vec2, vec3, vec4, float, mix, smoothstep, texture3D, getViewPosition, max, min, renderOutput, luminance, uv, rand, fract, dot, convertToTexture, packNormalToRGB, unpackRGBToNormal, sample } = tsl;

export type Quality = 'alta' | 'media' | 'baja';
export interface PostOpts { quality: Quality; }

export class Post {
  readonly pipeline: THREE.RenderPipeline;
  readonly focus: N = uniform(1.15); readonly focusRange: N = uniform(1.1); readonly bokeh: N = uniform(2.4);
  readonly exposure: N = uniform(1.52); readonly haze: N = uniform(0); readonly fade: N = uniform(1); readonly sting: N = uniform(0); /** 0..1 grey drizzle light: a little darker, cooler and flatter. */ readonly gloom: N = uniform(0); readonly sharp: N = uniform(1.1); /** Motion-blur shutter (1 = the whole frame's motion). */ readonly blur: N = uniform(0.35);
  readonly sceneViewZ: N; readonly prePass: N;
  private scenePass: N; private vfxPass: N = null; private aoNode: N; private fxScale = 1; /** Bounce light strength, high preset only. */ readonly gi: N = uniform(1);
  /** Costly steps that can be skipped from one frame to the next without compiling anything: each one leaves behind what "nothing" looks like. */
  private cheap: { from: number; on(): void; off(): void }[] = [];
  /** 0 = everything the preset has. Each step up drops something, the least noticeable first; `lighter.length` steps exist. */
  static readonly LIGHTER = ['humo a menor tamaño y sin estela de movimiento', 'sin sombras de contacto', 'rebotes de luz a media resolución', 'sin desenfoque de lente'] as const;
  /** Steps that own pictures the size of the screen. */
  private owners: N[] = [];
  /** Gives back the memory of every screen-sized picture while another place is on screen (yard and shop each have their own set). The next frame drawn here makes them again. */
  rest(): void {
    const one = (v: N, deep: number): void => { if (!v || typeof v !== 'object') return; if (v.isRenderTarget) v.setSize(1, 1); else if (Array.isArray(v)) { for (const x of v) if (x?.isRenderTarget) x.setSize(1, 1); } else if (deep && (v.isTempNode || v._previousDepthTexture || v.previousDepthNode)) for (const x of Object.values(v)) one(x, 0); };
    for (const o of this.owners) for (const [k, v] of Object.entries(o)) if (k !== 'scene' && k !== 'camera') one(v, 1);
    for (const o of this.owners) o._previousSize?.set(0, 0); for (const f of this.wiped) f();
  }
  private wiped: (() => void)[] = [];
  private _level = 0; get level(): number { return this._level; }
  set level(n: number) { for (const c of this.cheap) { if (n >= c.from && this._level < c.from) c.off(); else if (n < c.from && this._level >= c.from) c.on(); } this._level = n; }
  /** A pass that only feeds the shading: skipped, its picture is wiped to white (no shadow) once and left alone. */
  private skippable(node: N, target: THREE.RenderTarget, from: number): void {
    const run = node.updateBefore.bind(node); let skip = 0;
    node.updateBefore = (f: N) => { if (!skip) return run(f); if (skip === 1) { skip = 2; const R = this.renderer, t = R.getRenderTarget(), c = R.getClearColor(new THREE.Color() as N) as unknown as THREE.Color, a = R.getClearAlpha(); R.setRenderTarget(target); R.setClearColor(0xffffff, 1); R.clear(); R.setRenderTarget(t); R.setClearColor(c, a); } return undefined; };
    this.cheap.push({ from, on: () => { skip = 0; }, off: () => { skip = 1; } }); this.wiped.push(() => { if (skip) skip = 1; });
  }
  /** A pass that turns one picture into another: skipped, its result simply is what came in. `maker` paints what comes in; it only runs when asked, so the skip has to ask. */
  private bypass(node: N, out: N, maker: N, input: N, own: THREE.Texture, from: number): void {
    const run = node.updateBefore.bind(node); let skip = false, ran = false; node.updateBefore = (f: N) => { if (skip && ran) { f.updateBeforeNode(maker); out.value = input.value; return undefined; } out.value = own; ran = true; return run(f); };
    this.cheap.push({ from, on: () => { skip = false; }, off: () => { skip = true; } });
  }
  constructor(private renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, private q: Quality) {
    this.pipeline = new THREE.RenderPipeline(renderer);
    this.prePass = pass(scene, camera, { type: THREE.UnsignedByteType }); this.prePass.transparent = false;   /* normals fit in eight bits a channel: half the traffic of the widest pass */
    this.prePass.setMRT(mrt({ output: packNormalToRGB(normalView), velocity: vec3(velocity, tsl.velocityViewZ) })); this.prePass.getTexture('velocity').type = THREE.HalfFloatType;
    this.sceneViewZ = tsl.perspectiveDepthToViewZ(this.prePass.getTextureNode('depth').sample(screenUV).r, uniform(camera.near), uniform(camera.far));
    this.scenePass = pass(scene, camera);
  }
  /** Second stage: the VFX scene needs sceneViewZ to exist first. */
  build(vfx: THREE.Scene, camera: THREE.PerspectiveCamera, noise: NoiseSet, time: N, sun?: THREE.DirectionalLight): void {
    const depth = this.prePass.getTextureNode('depth'), nTex = this.prePass.getTextureNode('output'), vel = this.prePass.getTextureNode('velocity'), nrm = sample((u: N) => unpackRGBToNormal(nTex.sample(u)));
    if (this.q === 'alta') {
      // Light that bounces between things on screen (fire on brick, brick on iron, meat on board), traced in last frame's picture.
      // Highlights are clipped first: single glowing embers would otherwise sparkle all over the wall.
      const back = reprojectedBeauty(this.scenePass, this.prePass) as N, last = (tsl.rtt as N)(vec4(back.rgb.clamp(0, 2.2), 1), null, null, { resolutionScale: 0.5 }), g = ssgi(last, depth, nrm, camera) as N;
      g.sliceCount.value = 2; g.stepCount.value = 8; g.giIntensity.value = 5; g.radius.value = 8; g.thickness.value = 0.10; g.aoIntensity.value = 1.15; g.expFactor.value = 2; g.useTemporalFiltering = true; this.owners.push(back, last, g); this.cheap.push({ from: 3, on: () => { g.resolutionScale = 1; }, off: () => { g.resolutionScale = 0.5; } });
      let ctx: N = tsl.builtinIndirectDiffuseContext(vec4(g.getGINode().sample(screenUV).rgb.mul(Math.PI).mul(this.gi), g.getAONode().sample(screenUV).r.oneMinus()));
      // the last centimetre of shadow, too fine for the shadow map: meat on bars, tongs on wood, a brick on its joint
      if (sun) { const c = sss(depth, camera, sun) as N; c.maxDistance.value = 0.05; c.thickness.value = 0.008; c.quality.value = 0.5; c.resolutionScale = 0.5; c.useTemporalFiltering = true; this.owners.push(c); this.skippable(c, c._sssRenderTarget, 2); ctx = tsl.builtinShadowContext(c.getTextureNode().sample(screenUV).r, sun, ctx); }
      this.scenePass.contextNode = ctx;
    } else {
    this.aoNode = ao(depth, nrm, camera); this.aoNode.resolutionScale = 0.5; this.aoNode.radius.value = 0.14; this.aoNode.thickness.value = 0.10; this.aoNode.samples.value = 8; this.aoNode.useTemporalFiltering = true; this.aoNode.scale.value = 1.5; this.owners.push(this.aoNode); this.cheap.push({ from: 3, on: () => { this.aoNode.resolutionScale = 0.5; }, off: () => { this.aoNode.resolutionScale = 0.35; } });
    let ctx: N = builtinAOContext(this.aoNode.getTextureNode().sample(screenUV).r);
    // medium keeps the contact shadow too, cheaper: the meat sits on the bars instead of floating over them
    if (sun && this.q === 'media') { const c = sss(depth, camera, sun) as N; c.maxDistance.value = 0.05; c.thickness.value = 0.008; c.quality.value = 0.3; c.resolutionScale = 0.5; c.useTemporalFiltering = true; this.owners.push(c); this.skippable(c, c._sssRenderTarget, 2); ctx = tsl.builtinShadowContext(c.getTextureNode().sample(screenUV).r, sun, ctx); }
    this.scenePass.contextNode = ctx;
    }
    const beauty = this.scenePass.getTextureNode('output');
    const aa = traa(beauty, depth, vel, camera);
    // a touch of blur along each pixel's motion: a quick swing of the tongs or a turn of the head smears a little, like a 1/60 s shutter
    const mv = vel.sample(uv()).xy, mvl = mv.length(), mvc = mv.mul(mvl.min(0.012).div(mvl.max(1e-5))).mul(this.blur);
    const aaT = (aa as N).getTextureNode() as N, smear = this.q === 'baja' ? null : (convertToTexture(motionBlur(aaT, mvc, tsl.int(this.q === 'alta' ? 10 : 6))) as N), aaTex: N = smear ? tsl.passTexture(smear, smear.renderTarget.texture) : aaT; if (smear) this.bypass(smear, aaTex, aa, aaT, smear.renderTarget.texture, 1);
    const smoky = vfx.children.length > 0;   /* the shop has neither smoke nor hot air */ this.fxScale = this.q === 'alta' ? 0.75 : this.q === 'media' ? 0.66 : 0.5; if (smoky) { this.vfxPass = pass(vfx, camera, { depthBuffer: false }); this.vfxPass.setResolutionScale(this.fxScale); this.cheap.push({ from: 1, on: () => { this.vfxPass.setResolutionScale(this.fxScale); }, off: () => { this.vfxPass.setResolutionScale(this.fxScale * 0.7); } }); } const fx = smoky ? this.vfxPass.getTextureNode('output') : null;
    // heat haze: refraction proportional to the optical path through the hot column over the bed
    const cw = uniform(camera.matrixWorld), pi = uniform(camera.projectionMatrixInverse), cp = uniform(camera.position), U = uv();
    const vp = getViewPosition(U, depth.sample(U).r, pi), wp = cw.mul(vec4(vp, 1)).xyz, ray = wp.sub(cp), dist = ray.length(), rd = ray.div(dist), inv = vec3(1).div(rd.add(1e-5));
    const a = vec3(FIREBOX.x0, FIREBOX.floorY + 0.03, FIREBOX.z0).sub(cp).mul(inv), b = vec3(GRILL.x1, 1.75, FIREBOX.z1).sub(cp).mul(inv), lo = min(a, b), hi = max(a, b), t0 = max(max(lo.x, lo.y), max(lo.z, 0)), t1 = min(min(hi.x, hi.y), min(hi.z, dist)), path = t1.sub(t0).max(0), mid = cp.add(rd.mul(t0.add(t1).mul(0.5)));
    const h1 = texture3D(noise.vol, vec3(mid.x.mul(2.6), mid.y.mul(1.5).sub(time.mul(0.62)), mid.z.mul(2.6))), h2 = texture3D(noise.vol, vec3(mid.x.mul(7), mid.y.mul(3.6).sub(time.mul(1.35)), mid.z.mul(7)));
    const off = vec2(h1.r.sub(0.5).add(h2.r.sub(0.5).mul(0.5)), h1.a.sub(0.5).add(h2.a.sub(0.5).mul(0.5))).mul(smoothstep(0.02, 0.45, path)).mul(this.haze).mul(0.0075).mul(this.q === 'baja' ? 0.7 : 1), hu = smoky ? U.add(off) : U;
    // 3x3 box on the reduced-size effects buffer: interleaved gradient noise averages out over exactly that block
    const fu = U.add(off.mul(0.6)), px = smoky && vec2(1).div(vec2(fx.size(0))), fxs = !smoky ? vec4(0) : [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => [i, j])).reduce((acc: N, [i, j]) => acc.add(fx.sample(fu.add(px.mul(vec2(i!, j!)))).mul(1 / 9)), vec4(0)); const ap = vec2(1).div(vec2(aaTex.size(0))), tap = (x: number, y: number) => aaTex.sample(hu.add(ap.mul(vec2(x, y)))).rgb.max(0), s0 = tap(0, 0), sN = [tap(1, 0), tap(-1, 0), tap(0, 1), tap(0, -1)] as [N, N, N, N];
    const lo4 = min(min(sN[0], sN[1]), min(sN[2], sN[3])), hi4 = max(max(sN[0], sN[1]), max(sN[2], sN[3])), av4 = sN[0].add(sN[1]).add(sN[2]).add(sN[3]).mul(0.25), crisp = s0.add(s0.sub(av4).mul(this.sharp)).clamp(min(lo4, s0).mul(0.86), max(hi4, s0).mul(1.14));
    let col: N = vec4(smoky ? crisp.mul(fxs.a.oneMinus()).add(fxs.rgb) : crisp, 1);
    // tools in the hand stay readable: blur toward the lens grows at a third of the rate
    let D: N = null; if (this.q !== 'baja') { const vz = this.prePass.getViewZNode() as N, near = this.focus.add(vz).max(0); const sharp = convertToTexture(col) as N; this.owners.push(sharp); D = dof(sharp, vz.sub(near.mul(0.66)), this.focus, this.focusRange, this.bokeh) as N; col = D.getTextureNode(); this.bypass(D, col, sharp, sharp, D._compositeRT.texture, 4); }
    const ct = convertToTexture(col), bl = bloom(ct, 0.13, 0.6, 1.9); bl.smoothWidth.value = 1.2; this.owners.push(this.prePass, this.scenePass, aa, smear, D, ct, bl, this.vfxPass); this.owners = this.owners.filter(Boolean);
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
  /** Compiles every pipeline before the first visible frame. */
  async compile(): Promise<void> { await this.prePass.compileAsync(this.renderer); await this.scenePass.compileAsync(this.renderer); await this.vfxPass?.compileAsync(this.renderer); }
  render(): void { this.pipeline.render(); }
}
