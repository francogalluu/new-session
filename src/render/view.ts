import * as THREE from 'three/webgpu';
import { loadMeatScans } from './meatscans';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { tsl, type N } from './tsl';
import { makeNoise, type NoiseSet } from './noise';
import { EmberLight, SUN_DIR, leafGobo } from './lighting';
import { Materials } from './materials';
import { Backyard, skyColor } from './scene';
import { TABLE } from '../config/layout';
import { sunPenumbra, sunSoft } from './sunshadow';
import { Hands } from './hands';
import { People, type PeopleState } from './people/people';
import { EmberBed } from './embers';
import { MeatView, type MeatKit } from './meat';
import { Post, type Quality } from './post';
import { Vfx } from '../vfx/vfx';
import type { Snapshot } from '../shared/protocol';
import type { Piece } from '../shared/cuts';
import { VACIO } from '../shared/vacio';
import { asset, light } from './ligero';
const { uniform, positionWorldDirection, vec3 } = tsl;
/** Azimuth (atan2(x, z)) of the sun in qwantani_patio_1k.hdr, measured from its brightest pixel. */
const PHOTO_SUN_AZ = 1.052;

export interface ViewOpts { pieces?: Piece[]; onLost?: () => void; quality: Quality; forceWebGL?: boolean; onProgress?: (p: number) => void | Promise<void>; }
const nap = () => new Promise<void>((r) => setTimeout(r, 0));

/** Owns the renderer and everything visible. Knows nothing about gameplay rules. */
export class View {
  readonly camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 60);
  readonly scene = new THREE.Scene();
  readonly time: N = uniform(0);
  /** 0..1: a cloud over the sun while it drizzles. */
  readonly overcast: N = uniform(0);
  noise!: NoiseSet; light!: EmberLight; mats!: Materials; yard!: Backyard; hands!: Hands; embers!: EmberBed; readonly meats = new Map<number, MeatView>(); post!: Post; vfx!: Vfx; sun!: THREE.DirectionalLight; /** The family at the table; null if it could not be built. The game fills `family` with who talks, what is on the plates and where to look. */ people: People | null = null; readonly family: PeopleState = { speaking: null, plates: {}, look: new THREE.Vector3(0.2, 1.1, 0.1) };
  private constructor(readonly renderer: THREE.WebGPURenderer, readonly quality: Quality) {}

  static async create(canvas: HTMLCanvasElement, o: ViewOpts): Promise<View> {
    const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, forceWebGL: o.forceWebGL ?? false, powerPreference: 'high-performance' });
    await renderer.init(); const dev = (renderer.backend as unknown as { device?: GPUDevice }).device; void dev?.lost.then((i) => { console.error('GPU device lost', i.reason, i.message); if (i.reason !== 'destroyed') o.onLost?.(); }); canvas.addEventListener('webglcontextlost', () => o.onLost?.()); dev?.addEventListener('uncapturederror', (e) => console.error('GPU error', (e as GPUUncapturedErrorEvent).error.message.slice(0, 900)));
    renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
    const v = new View(renderer, o.quality), p = async (x: number) => { await o.onProgress?.(x); await nap(); };
    await p(0.05); v.noise = makeNoise(); await p(0.2);
    v.light = new EmberLight(); v.mats = new Materials(renderer, v.noise, v.light, o.quality === 'alta'); await p(0.35);
    v.environment(); await p(0.42);
    v.yard = new Backyard(v.mats, v.time, o.quality === 'alta' ? 1 : o.quality === 'media' ? 0.7 : light.on ? 0.2 : 0.45, renderer); v.scene.add(v.yard.root); await v.yard.dress(); v.hands = new Hands(v.mats); await v.hands.load(import.meta.env.BASE_URL); v.scene.add(v.hands.root); await p(0.55);
    v.embers = new EmberBed(v.mats, v.time, o.quality === 'alta' ? 3 : 2); v.scene.add(v.embers.group);
    v.people = await People.create(v.mats, o.quality, (k) => p(0.55 + 0.13 * k), light.on ? [...light.cast, 'pancho'] : undefined).catch((e) => { console.error('people', e); return null; }); if (v.people) { v.scene.add(v.people.root); if (v.people.pancho) v.scene.add(v.people.pancho.root); await wearAvatars(v.people); }
    v.surroundings(); if (!new URLSearchParams(location.search).has('sinhdri')) await v.photoLight().catch((e) => console.warn('hdri', e));
    await loadMeatScans(); v.setPieces(o.pieces ?? [{ id: 0, spec: VACIO }]); await p(0.7);
    v.post = new Post(renderer, v.scene, v.camera, o.quality); v.vfx = new Vfx(v.mats, v.time, v.post.sceneViewZ, o.quality === 'alta' ? 34 : 22);
    v.vfx.wood = v.yard.hearths; v.scene.add(v.vfx.fire.mesh, v.vfx.rainMesh); v.post.build(v.vfx.scene, v.camera, v.noise, v.time, v.sun);
    return v;
  }
  /** First piece of the run; most debug tools only care about one. */
  private meatKit?: MeatKit;
  get meat(): MeatView { return this.meats.values().next().value!; }
  /** Replaces the meat of the run. All cuts share their shaders, so this costs baking, not compiling. */
  setPieces(pieces: Piece[]): void {
    for (const m of this.meats.values()) m.dispose(); this.meats.clear();
    for (const p of pieces) { const m = new MeatView(this.renderer, this.mats, this.time, p.spec, this.meatKit); this.meatKit = m.kit; this.meats.set(p.id, m); this.scene.add(m.group); }
  }
  /** What the counter really has around it: the finished yard photographed in all directions, so reflections and fill light show this wall, this lawn and this sky. */
  private surroundings(): void {
    const pm = new THREE.PMREMGenerator(this.renderer), old = this.scene.environment; this.sun.shadow.needsUpdate = true;
    this.scene.environment = pm.fromScene(this.scene, 0, 0.05, 60, { size: 256, position: new THREE.Vector3(0.62, 1.32, 0.42) } as N).texture; old?.dispose();
  }
  /**
   * Fill light and reflections from a photographed sky (Poly Haven qwantani_patio, CC0, see docs/ASSETS.md), turned so its
   * sun sits where ours does, blended with the yard's own surroundings so walls and lawn still show in the iron and glass.
   */
  private async photoLight(): Promise<void> {
    const hdr = await new HDRLoader().loadAsync(asset('env/qwantani_patio_1k.hdr')); hdr.mapping = THREE.EquirectangularReflectionMapping;
    // the photo is a clear midday sky; ours is late afternoon, so its light is warmed and its brightest sky held down before it is filtered
    const turn = Math.atan2(SUN_DIR.x, SUN_DIR.z) - PHOTO_SUN_AZ, d = positionWorldDirection, c = Math.cos(turn), sn = Math.sin(turn);
    const rd = vec3(d.x.mul(c).sub(d.z.mul(sn)), d.y, d.x.mul(sn).add(d.z.mul(c))), m = new THREE.MeshBasicNodeMaterial(); m.side = THREE.BackSide;
    (m as N).colorNode = tsl.texture(hdr, tsl.equirectUV(rd)).rgb.min(vec3(8, 8, 8)).mul(vec3(1.10, 0.98, 0.84));
    const es = new THREE.Scene(), dome = new THREE.Mesh(new THREE.SphereGeometry(30, 48, 24), m); es.add(dome);
    const pm = new THREE.PMREMGenerator(this.renderer), old = this.scene.environment; this.scene.environment = pm.fromScene(es, 0, 0.1, 60).texture; old?.dispose(); pm.dispose(); hdr.dispose(); dome.geometry.dispose(); m.dispose();
    this.scene.environmentRotation.set(0, 0, 0); this.scene.environmentIntensity = 0.42;
  }
  private environment(): void {
    const envScene = new THREE.Scene(), dome = new THREE.SphereGeometry(20, 48, 32), em = new THREE.MeshBasicNodeMaterial(); em.side = THREE.BackSide; (em as N).colorNode = skyColor(positionWorldDirection, this.noise.tile, true); envScene.add(new THREE.Mesh(dome, em));
    const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromScene(envScene, 0, 0.1, 50).texture; this.scene.environmentIntensity = 0.85;
    this.scene.backgroundNode = skyColor(positionWorldDirection, this.noise.tile, false);
    const s = new THREE.DirectionalLight(new THREE.Color(1, 0.66, 0.36), 1); s.intensity = 7.2; s.position.copy(SUN_DIR).multiplyScalar(9).add(new THREE.Vector3(0.6, 0.9, -0.2)); s.target.position.set(0.6, 0.9, -0.2); s.castShadow = true;
    const c = s.shadow.camera; c.left = -1.9; c.right = 1.9; c.top = 1.7; c.bottom = -1.7; c.near = 1; c.far = 16; s.shadow.mapSize.setScalar(this.quality === 'baja' ? 1024 : this.quality === 'media' ? 2048 : 4096); s.shadow.radius = this.quality === 'alta' ? 5 : 3; s.shadow.bias = -0.0004; s.shadow.normalBias = 0.0025;
    (s.shadow as N).filterNode = this.quality === 'baja' ? sunSoft(1 / s.shadow.mapSize.x) : sunPenumbra(3.6, 15, 1.1 / s.shadow.mapSize.x, this.quality === 'alta');
    (s as N).colorNode = vec3(1, 0.80, 0.585).mul(7.6).mul(leafGobo(this.noise.tile, this.time)).mul(this.overcast.mul(-0.7).add(1)); this.sun = s; this.scene.add(s, s.target);
  }
  /** The shadow map covers one place at a time: the grill, or the table during the meal. */
  sunOn(table: boolean): void { const x = table ? TABLE.x - 0.1 : 0.6, z = table ? TABLE.z : -0.2, y = table ? 0.6 : 0.9; if (this.sun.target.position.x === x) return; this.sun.target.position.set(x, y, z); this.sun.position.copy(SUN_DIR).multiplyScalar(9).add(this.sun.target.position); this.sun.target.updateMatrixWorld(); }
  /** Resolves when the GPU has really finished; captures need it so frames do not pile up. */
  async finish(): Promise<void> {
    const b = this.renderer.backend as unknown as { device?: GPUDevice; gl?: WebGL2RenderingContext };
    if (b.device) await b.device.queue.onSubmittedWorkDone(); else if (b.gl) { const gl = b.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
  }
  /** Phones that cannot keep up: thinner smoke and a sun shadow that is redrawn every few frames (nothing big moves). */
  private lean = 0; private tick = 0;
  spare(lean: 0 | 1): void { this.lean = lean; this.post.smoke(lean ? 0.33 : 0.5); }
  resize(w: number, h: number, ratio: number): void { this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  /** Pushes a fresh sim snapshot to the GPU-side state. */
  apply(s: Snapshot): void { this.post.haze.value = Math.min(1, (s.bed.massUnderGrill + 0.35 * s.bed.massTotal) / 3 + 0.5 * s.bed.flame); this.yard.setFire(s.fire); this.embers.update(s.embers, s.emberCount); const heat = s.flares.reduce((a, f) => a + f.s, 0); for (const m of s.meats) this.meats.get(m.id)?.update(m, heat); }
  private cast: readonly string[] | null = null;
  /** Who is at the table for this run. */
  only(cast: readonly string[]): void { this.cast = cast; this.people?.only(cast); }
  render(dt: number, t: number, s: Snapshot): void { this.time.value = t; if (light.on) { const sh = this.sun.shadow; sh.autoUpdate = false; if (this.tick++ % (this.lean ? 4 : 2) === 0) sh.needsUpdate = true; } this.yard.pile?.update(dt); this.light.update(s.heat, Math.max(s.bed.flame, s.fire.small * 0.5, Math.min(1, this.yard.hearths.reduce((m, h) => m + h.level * h.size, 0) * 0.5)), s.flares, t); /* burning logs light the corner too */ this.vfx.rainAround(this.camera.position); this.vfx.update(dt, t, s); this.people?.update(dt, t, this.family); this.camera.updateMatrixWorld(); this.post.render(); }
}

/** Scanned avatars over the sculpted guests (docs/ASSETS.md); a guest whose file fails keeps the sculpted body. */
export async function wearAvatars(pe: People): Promise<void> { await Promise.all(AVATARS.filter((id) => !light.on || light.cast.includes(id)).map((id) => pe.wear(id, asset(`models/people/${id}.glb`)).catch((e) => console.error('avatar', id, e)))); }
const AVATARS = ['vieja', 'viejo', 'ruben', 'abuela', 'tincho', 'caro', 'primo', 'suegro'] as const;
