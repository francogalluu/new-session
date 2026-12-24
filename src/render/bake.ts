import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
const { uv, vec2, vec3, vec4, texture, float } = tsl;

/** A baked PBR tile. `a` = sqrt(albedo) + roughness, `n` = tangent normal xy + height + metalness. */
export interface Baked { a: THREE.Texture; n: THREE.Texture; dispose(): void; }
export interface Recipe { albedo: N; rough: N; height: N; metal?: N; }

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
  const r = recipe(uv());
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
