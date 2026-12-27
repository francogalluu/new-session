import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
const { uv, vec2, vec3, vec4, texture, float, uniform } = tsl;

/** A baked PBR tile. `a` = sqrt(albedo) + roughness, `n` = tangent normal xy + height + metalness. */
export interface Baked { a: THREE.Texture; n: THREE.Texture; dispose(): void; }
export interface Recipe { albedo: N; rough: N; height: N; metal?: N; }

/** Side of every tile baked from here on, against what its recipe asks: things only seen from across a counter do not need the texels of what lies under your nose. */
export const baking = { size: 1 };
/** Bakes everything `f` builds at another size. */
export function bakedAt<T>(size: number, f: () => T): T { const was = baking.size; baking.size = size; try { return f(); } finally { baking.size = was; } }
const sized = (x: number): number => Math.max(16, Math.round((x * baking.size) / 16) * 16);
function rt(w: number, h: number, type: THREE.TextureDataType, mips: boolean): THREE.RenderTarget {
  const t = new THREE.RenderTarget(w, h, { type, depthBuffer: false, format: THREE.RGBAFormat, generateMipmaps: mips,
    minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
  t.texture.anisotropy = mips ? 8 : 1;
  return t;
}
function quad(renderer: THREE.WebGPURenderer, target: THREE.RenderTarget, node: N): void {
  const m = new THREE.NodeMaterial(); m.fragmentNode = node;
  const q = new THREE.QuadMesh(m), prev = renderer.getRenderTarget(), tm = renderer.toneMapping, cs = renderer.outputColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setRenderTarget(target); q.render(renderer); renderer.setRenderTarget(prev);
  renderer.toneMapping = tm; renderer.outputColorSpace = cs; m.dispose();
}
/** Bakes a recipe into two mipmapped textures. `metres` is the size covered by the tile, `depth` the height range in metres. */
export function bake(renderer: THREE.WebGPURenderer, w: number, h: number, metres: [number, number], depth: number, recipe: (p: N) => Recipe): Baked {
  w = sized(w); h = sized(h); const r = recipe(uv());
  const H = rt(w, h, THREE.HalfFloatType, false), A = rt(w, h, THREE.UnsignedByteType, true), Nn = rt(w, h, THREE.HalfFloatType, true);
  quad(renderer, H, vec4(float(r.height), r.metal === undefined ? float(0) : float(r.metal), 0, 1));
  quad(renderer, A, vec4(vec3(r.albedo).max(0).sqrt(), float(r.rough).clamp(0.02, 1)));
  const px = vec2(1 / w, 1 / h), s = (x: number, y: number) => texture(H.texture, uv().add(px.mul(vec2(x, y)))).r;
  const dx = s(1, 0).sub(s(-1, 0)).mul((depth * w) / (2 * metres[0])), dy = s(0, 1).sub(s(0, -1)).mul((depth * h) / (2 * metres[1]));
  const nn = vec3(dx.negate(), dy.negate(), 1).normalize(), c = texture(H.texture, uv());
  quad(renderer, Nn, vec4(nn.xy, c.r, c.g));
  H.dispose();
  return { a: A.texture, n: Nn.texture, dispose: () => { A.dispose(); Nn.dispose(); } };
}

/**
 * A recipe baked many times with other numbers: one set of shaders for a whole family of tiles. The recipe reads what changes from uniforms and texture nodes
 * that the caller sets before each run(). A tray of meat baked with bake() costs nine programs a piece, and compiling them is most of a loading screen.
 */
export class Baker {
  private hTex: N; private px: N = uniform(new THREE.Vector2()); private k: N = uniform(new THREE.Vector2()); private quads: THREE.QuadMesh[];
  constructor(recipe: (p: N) => Recipe, blank: THREE.Texture) {
    const r = recipe(uv()); this.hTex = texture(blank); this.hTex.mergeable = false; const s = (x: number, y: number) => this.hTex.sample(uv().add(this.px.mul(vec2(x, y)))).r;
    const nn = vec3(s(1, 0).sub(s(-1, 0)).mul(this.k.x).negate(), s(0, 1).sub(s(0, -1)).mul(this.k.y).negate(), 1).normalize(), c = this.hTex.sample(uv());
    this.quads = [vec4(float(r.height), r.metal === undefined ? float(0) : float(r.metal), 0, 1), vec4(vec3(r.albedo).max(0).sqrt(), float(r.rough).clamp(0.02, 1)), vec4(nn.xy, c.r, c.g)].map((node) => { const m = new THREE.NodeMaterial(); m.fragmentNode = node; return new THREE.QuadMesh(m); });
  }
  run(renderer: THREE.WebGPURenderer, w: number, h: number, metres: [number, number], depth: number): Baked {
    w = sized(w); h = sized(h); const H = rt(w, h, THREE.HalfFloatType, false), A = rt(w, h, THREE.UnsignedByteType, true), Nn = rt(w, h, THREE.HalfFloatType, true), prev = renderer.getRenderTarget(), tm = renderer.toneMapping, cs = renderer.outputColorSpace;
    this.hTex.value = H.texture; this.px.value.set(1 / w, 1 / h); this.k.value.set((depth * w) / (2 * metres[0]), (depth * h) / (2 * metres[1])); renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    [H, A, Nn].forEach((t, i) => { renderer.setRenderTarget(t); this.quads[i]!.render(renderer); });
    renderer.setRenderTarget(prev); renderer.toneMapping = tm; renderer.outputColorSpace = cs; H.dispose(); return { a: A.texture, n: Nn.texture, dispose: () => { A.dispose(); Nn.dispose(); } };
  }
}
