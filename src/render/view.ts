import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import { makeNoise, type NoiseSet } from './noise';
import { EmberLight, SUN_DIR, leafGobo } from './lighting';
import { Materials } from './materials';
import { Backyard, skyColor } from './scene';
import { EmberBed } from './embers';
import { MeatView } from './meat';
import { Post, type Quality } from './post';
import { Vfx } from '../vfx/vfx';
import type { Snapshot } from '../shared/protocol';
import type { Piece } from '../shared/cuts';
import { VACIO } from '../shared/vacio';
const { uniform, positionWorldDirection, vec3 } = tsl;

export interface ViewOpts { pieces?: Piece[]; onLost?: () => void; quality: Quality; forceWebGL?: boolean; onProgress?: (p: number) => void | Promise<void>; }
const nap = () => new Promise<void>((r) => setTimeout(r, 0));

/** Owns the renderer and everything visible. Knows nothing about gameplay rules. */
export class View {
  readonly camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 60);
  readonly scene = new THREE.Scene();
  readonly time: N = uniform(0);
  noise!: NoiseSet; light!: EmberLight; mats!: Materials; yard!: Backyard; embers!: EmberBed; readonly meats = new Map<number, MeatView>(); post!: Post; vfx!: Vfx; sun!: THREE.DirectionalLight;
  private constructor(readonly renderer: THREE.WebGPURenderer, readonly quality: Quality) {}

  static async create(canvas: HTMLCanvasElement, o: ViewOpts): Promise<View> {
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL: o.forceWebGL ?? false, powerPreference: 'high-performance' });
    await renderer.init(); const dev = (renderer.backend as unknown as { device?: GPUDevice }).device; void dev?.lost.then((i) => { console.error('GPU device lost', i.reason, i.message); if (i.reason !== 'destroyed') o.onLost?.(); }); canvas.addEventListener('webglcontextlost', () => o.onLost?.()); dev?.addEventListener('uncapturederror', (e) => console.error('GPU error', (e as GPUUncapturedErrorEvent).error.message.slice(0, 900)));
    renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    const v = new View(renderer, o.quality), p = async (x: number) => { await o.onProgress?.(x); await nap(); };
    await p(0.05); v.noise = makeNoise(); await p(0.2);
    v.light = new EmberLight(); v.mats = new Materials(renderer, v.noise, v.light); await p(0.35);
    v.environment(); await p(0.42);
    v.yard = new Backyard(v.mats, v.time, o.quality === 'alta' ? 1 : o.quality === 'media' ? 0.7 : 0.45); v.scene.add(v.yard.root); await p(0.55);
    v.embers = new EmberBed(v.mats, v.time, o.quality === 'alta' ? 3 : 2); v.scene.add(v.embers.group);
    v.setPieces(o.pieces ?? [{ id: 0, spec: VACIO }]); await p(0.7);
    v.post = new Post(renderer, v.scene, v.camera, o.quality); v.vfx = new Vfx(v.mats, v.time, v.post.sceneViewZ, o.quality === 'alta' ? 34 : 22);
    v.post.build(v.vfx.scene, v.camera, v.noise, v.time);
    return v;
  }
  /** First piece of the run; most debug tools only care about one. */
  get meat(): MeatView { return this.meats.values().next().value!; }
  /** Replaces the meat of the run. All cuts share their shaders, so this costs baking, not compiling. */
  setPieces(pieces: Piece[]): void {
    for (const m of this.meats.values()) m.dispose(); this.meats.clear();
    for (const p of pieces) { const m = new MeatView(this.renderer, this.mats, this.time, p.spec); this.meats.set(p.id, m); this.scene.add(m.group); }
  }
  private environment(): void {
    const envScene = new THREE.Scene(), dome = new THREE.SphereGeometry(20, 48, 32), em = new THREE.MeshBasicNodeMaterial(); em.side = THREE.BackSide; (em as N).colorNode = skyColor(positionWorldDirection, this.noise.tile, true); envScene.add(new THREE.Mesh(dome, em));
    const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromScene(envScene, 0, 0.1, 50).texture; this.scene.environmentIntensity = 0.85;
    this.scene.backgroundNode = skyColor(positionWorldDirection, this.noise.tile, false);
    const s = new THREE.DirectionalLight(new THREE.Color(1, 0.66, 0.36), 1); s.intensity = 7.2; s.position.copy(SUN_DIR).multiplyScalar(9).add(new THREE.Vector3(0.6, 0.9, -0.2)); s.target.position.set(0.6, 0.9, -0.2); s.castShadow = true;
    const c = s.shadow.camera; c.left = -1.9; c.right = 1.9; c.top = 1.7; c.bottom = -1.7; c.near = 1; c.far = 16; s.shadow.mapSize.setScalar(this.quality === 'baja' ? 1024 : this.quality === 'media' ? 2048 : 4096); s.shadow.radius = this.quality === 'alta' ? 5 : 3; s.shadow.bias = -0.0004; s.shadow.normalBias = 0.0025;
    (s as N).colorNode = vec3(1, 0.80, 0.585).mul(7.6).mul(leafGobo(this.noise.tile, this.time)); this.sun = s; this.scene.add(s, s.target);
  }
  /** Resolves when the GPU has really finished; captures need it so frames do not pile up. */
  async finish(): Promise<void> {
    const b = this.renderer.backend as unknown as { device?: GPUDevice; gl?: WebGL2RenderingContext };
    if (b.device) await b.device.queue.onSubmittedWorkDone(); else if (b.gl) { const gl = b.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
  }
  resize(w: number, h: number, ratio: number): void { this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  /** Pushes a fresh sim snapshot to the GPU-side state. */
  apply(s: Snapshot): void { this.yard.setFire(s.fire); this.embers.update(s.embers, s.emberCount); const heat = s.flares.reduce((a, f) => a + f.s, 0); for (const m of s.meats) this.meats.get(m.id)?.update(m, heat); }
  render(dt: number, t: number, s: Snapshot): void { this.time.value = t; this.light.update(s.heat, Math.max(s.bed.flame, s.fire.small * 0.5), s.flares, t); this.vfx.update(dt, t, s); this.camera.updateMatrixWorld(); this.post.render(); }
}
