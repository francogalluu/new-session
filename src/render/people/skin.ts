/**
 * What the guests are made of: skin, wet eyes, combed hair and woven cloth for the Rocketbox avatars (docs/ASSETS.md).
 *
 *   avatarMaterials(meshes, { quality })   replaces the glTF materials of one avatar and adds two vertex attributes
 *
 * Three programs serve everybody: 'cabeza' (skin, eyeballs and painted hair share one texture), 'cuerpo' (skin and cloth,
 * told apart by a mask) and 'pelo' (hair cards and lashes). The node graphs are built once per quality and read their maps
 * through the material being drawn, so seven people compile no more than one.
 * Texture reads of ours per pixel: 3 / 3 / 1 (colour, packed normal + gloss + mask, tiling detail / the same / colour);
 * without the detail map at 'baja' 2 / 2 / 1. The lights, shadow and environment are read as for any other material.
 * No screen-space pass: the light that travels under the skin is folded into the diffuse ramp, one width per colour,
 * wider where the surface is strongly curved (nose, ears, fingers), and into the edge of the cast shadows.
 */
import * as THREE from 'three/webgpu';
import { tsl, type N } from '../tsl';
import { SUN_DIR } from '../lighting';
const { attribute, uv, vec2, vec3, vec4, float, property, mix, smoothstep, step, dot, max, min, pow, normalize, sqrt, positionView, positionWorld, positionViewDirection, normalView, normalViewGeometry, normalWorldGeometry, faceDirection, varying, materialReference, interleavedGradientNoise, screenCoordinate, uniform, diffuseColor, reflect, cameraViewMatrix } = tsl;

export type SkinQuality = 'alta' | 'media' | 'baja';
/** The preset new avatars are built for; the view sets it once, before anybody is loaded. */
export const skinQuality: { value: SkinQuality } = { value: 'alta' };
export interface SkinOpts {
  quality?: SkinQuality;
  /** Linear iris colour; dark brown unless told otherwise. 'textura' keeps the photographed one. */
  iris?: readonly [number, number, number] | 'textura';
  /** 0..2: how much blood shows in nose, cheeks, ears and knuckles (1 = a healthy face on a hot day). */
  rubor?: number;
  /** Multiplies the hair cards' and painted hair's colour. */
  pelo?: readonly [number, number, number];
}
/** Direction toward the light that casts the shadow, world axes. Only used to let that light seep a little way into flesh. */
export const skinSun: N = uniform(SUN_DIR.clone());

type Kind = 'cabeza' | 'cuerpo' | 'pelo';
interface Maps { color: THREE.Texture; data: THREE.Texture; tint: THREE.Color; iris: THREE.Color; pelo: THREE.Color; /** detail tiles per UV unit: skin, cloth */ skinK: number; clothK: number; rubor: number; /** typical luminance of the hair, so black hair shows its strands as clearly as white */ hairL: number; detail: THREE.Texture; }

// ------------------------------------------------------------------------------------------------ shader

/** Values every part of the lighting needs, computed once per pixel. */
const S = {
  piel: property('float', 'pPiel') as N, ojo: property('float', 'pOjo') as N, iris: property('float', 'pIris') as N, pupil: property('float', 'pPupila') as N,
  gloss: property('float', 'pBrillo') as N, data: property('vec4', 'pDatos') as N, det: property('vec4', 'pDetalle') as N, eyeUv: property('vec2', 'pOjoUv') as N,
  blood: property('float', 'pSangre') as N, ao: property('float', 'pHueco') as N, thin: property('float', 'pFino') as N, curv: property('float', 'pCurva') as N, lid: property('float', 'pParpado') as N, strand: property('float', 'pHebra') as N,
};
const ref = (n: string, t: string): N => materialReference(`_maps.${n}`, t);
/** Reads one of the drawn material's own textures at `at`. */
const read = (n: string, at: N): N => ref(n, 'texture').context({ getUV: () => at });
/** The scans are photographed bright: real skin gives back about a third of the light, not half. */
const TONE = vec3(0.70, 0.775, 0.86) as N;
/** Where the iris sits in every Rocketbox head map, and its radius. */
const IRIS = { u: 0.2637, v: 0.9326, r: 0.0173 };
const lum = (c: N): N => dot(c, vec3(0.2126, 0.7152, 0.0722));
/** max(x, 0) with a soft foot `e` wide: a lit edge that fades instead of ending. */
const soft = (x: N, e: N): N => x.add(sqrt(x.mul(x).add(e.mul(e)))).mul(0.5);

/** Cotangent frame from screen derivatives; the tangent attribute is taken by the combing direction of the hair. */
function frame(n: N): { T: N; B: N } {
  const q0 = positionView.dFdx(), q1 = positionView.dFdy(), a = uv().dFdx(), b = uv().dFdy(), p1 = q1.cross(n), p0 = n.cross(q0), T = p1.mul(a.x).add(p0.mul(b.x)), B = p1.mul(a.y).add(p0.mul(b.y)), k = max(dot(T, T), dot(B, B)).max(1e-20).inverseSqrt();
  return { T: T.mul(k), B: B.mul(k) };
}
/** Combing direction as interpolated: it shrinks where neighbours disagree (a whorl), and the highlight fades there with it. */
const combed = varying(tsl.modelViewMatrix.mul(vec4(tsl.tangentLocal, 0)).xyz, 'vPeine') as N;
function ggx(nh: N, nl: N, nv: N, vh: N, r: N, f0: N): N {
  const a = r.mul(r), a2 = a.mul(a), d = nh.mul(nh).mul(a2.sub(1)).add(1), D = a2.div(d.mul(d).mul(Math.PI)), k = a2.oneMinus(), V = float(0.5).div(nl.mul(sqrt(nv.mul(nv).mul(k).add(a2))).add(nv.mul(sqrt(nl.mul(nl).mul(k).add(a2)))).max(1e-4));
  return D.mul(V).mul(f0.add(f0.oneMinus().mul(pow(vh.oneMinus(), 5))));
}

class PersonLight extends THREE.PhysicalLightingModel {
  constructor(private kind: Kind) { super(); }
  override direct({ lightDirection: L, lightColor: C, reflectedLight: R }: N): void {
    const V = positionViewDirection, n = normalView, g = property('vec3', 'pNormal'), H = L.add(V).normalize().toVar(), nl = dot(n, L).toVar(), nv = dot(n, V).clamp(0.02, 1).toVar(), nh = dot(n, H).clamp(0, 1), vh = dot(V, H).clamp(0, 1), gl = dot(g, L).toVar(), alb = diffuseColor.rgb.div(Math.PI);
    const strands = (k: N): N => {   // two highlights that slide along the fibres: the mirror one off the cuticle, a coloured one through the hair
      const T = normalize(combed), agree = smoothstep(0.80, 0.97, combed.length()), sh = S.strand.sub(0.5).mul(0.55), lobe = (s: N, e: number): N => { const t = dot(normalize(T.add(g.mul(s))), H); return smoothstep(-1, 0, t).mul(pow(t.mul(t).oneMinus().max(1e-3), e * 0.5)); };
      return vec3(1, 0.93, 0.84).mul(lobe(sh.add(0.08), 90)).mul(0.036).add(diffuseColor.rgb.mul(lobe(sh.sub(0.14), 16)).mul(0.30)).mul(smoothstep(-0.10, 0.60, gl)).mul(S.strand.mul(1.3).add(0.15)).mul(agree).mul(k);
    };
    if (this.kind === 'pelo') {
      R.directDiffuse.addAssign(alb.mul(C).mul(soft(gl.mul(0.8).add(0.06), float(0.3))));
      R.directSpecular.addAssign(strands(S.piel.oneMinus().mul(S.ao)).mul(C)); return;
    }
    // skin: red light has walked a few millimetres under the surface, so it forgets the pores and leaks round the shadow's edge
    const x = vec3(mix(nl, gl, 0.72), mix(nl, gl, 0.38), mix(nl, gl, 0.16)), e = vec3(0.26, 0.115, 0.07).mul(S.curv.mul(0.85).add(0.45)), ramp = soft(x, e).sub(e.mul(e).mul(0.20)).max(0);
    const through = vec3(1.0, 0.26, 0.11).mul(S.thin).mul(smoothstep(0.25, -0.75, gl)).mul(0.85), dSkin = ramp.add(through);
    const nlc = nl.clamp(0, 1).max(1e-4);
    if (this.kind === 'cabeza') {
      // eye: the white scatters, the iris is a bowl lit from the far side through the cornea
      const bowl = dot(normalize(g.sub(n.sub(g).mul(1.6))), L).clamp(0, 1), dEye = mix(soft(gl, float(0.35)), bowl.mul(1.5).add(0.12), S.iris).mul(S.lid), hairD = soft(gl.mul(0.85).add(0.03), float(0.22));
      R.directDiffuse.addAssign(alb.mul(C).mul(mix(mix(vec3(hairD), dSkin, S.piel), vec3(dEye), S.ojo)));
      const r1 = S.gloss.mul(-0.75).add(0.54).sub(S.det.w.sub(0.5).mul(0.22)).sub(S.det.z.sub(0.5).mul(0.22)).clamp(0.27, 0.6).toVar(), wet = S.ojo.oneMinus();
      const lobe = mix(ggx(nh, nlc, nv, vh, r1, float(0.028)), ggx(nh, nlc, nv, vh, r1.mul(1.55).min(0.9), float(0.028)), 0.36).mul(1.30).mul(smoothstep(0.015, 0.09, lum(diffuseColor.rgb))).mul(S.piel).mul(S.ao).mul(wet), cornea = ggx(nh, nlc, nv, vh, float(0.11), float(0.030)).min(14).mul(S.lid).mul(S.ojo);
      R.directSpecular.addAssign(C.mul(nlc).mul(lobe.add(cornea)).add(strands(S.piel.oneMinus().mul(wet).mul(S.ao).mul(0.6)).mul(C)));
    } else {
      // cloth: threads catch light a little past the edge, fuzz glows at grazing angles, nothing mirrors
      const dCloth = nl.mul(0.90).add(0.10).clamp(0, 1), fuzz = pow(nv.oneMinus(), 3.5).mul(0.9).add(pow(dot(L.negate(), V).clamp(0, 1), 3).mul(0.5)), tint = sqrt(diffuseColor.rgb.max(0)).mul(0.055);
      R.directDiffuse.addAssign(C.mul(mix(alb.mul(dCloth).add(tint.mul(fuzz).mul(nl.mul(0.75).add(0.25).clamp(0, 1)).mul(S.ao)), alb.mul(dSkin), S.piel)));
      const r1 = mix(mix(float(0.88), 0.42, smoothstep(0.13, 0.40, S.gloss)), S.gloss.mul(-0.9).add(0.55).clamp(0.30, 0.6), S.piel).toVar();
      R.directSpecular.addAssign(C.mul(nlc).mul(mix(ggx(nh, nlc, nv, vh, r1, float(0.028)), ggx(nh, nlc, nv, vh, r1.mul(1.5).min(0.95), float(0.028)), 0.36)).mul(S.ao).mul(mix(float(0.55), 1, S.piel)));
    }
  }
  override indirect(b: N): void {
    super.indirect(b); const R = b.context.reflectedLight, E = b.context.irradiance, ao = b.context.ambientOcclusion;
    if (this.kind === 'cuerpo') { const nv = dot(normalView, positionViewDirection).clamp(0, 1); R.indirectDiffuse.addAssign(E.mul(ao).mul(sqrt(diffuseColor.rgb.max(0))).mul(pow(nv.oneMinus(), 3).mul(0.10)).mul(S.piel.oneMinus())); }
    if (this.kind === 'cabeza') {
      // a wet eye always holds a small bright window of sky, high up; it grows with distance so it is still a point of light across a table
      const rv = reflect(positionViewDirection.negate(), normalView), up = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz, key = normalize(positionViewDirection.add(up.mul(0.62)).add(vec3(0.22, 0, 0))), far = positionView.z.negate().sub(0.7).max(0);
      const w = pow(dot(rv, key).clamp(0, 1), float(130).div(far.mul(far).mul(0.9).add(1)).max(36)); R.indirectSpecular.addAssign(E.mul(w).mul(S.ojo).mul(S.lid).mul(0.85));
    }
  }
}

interface Graph { color: N; normal: N; rough: N; ao: N; assign: () => void; cut: N; }
const graphs = new Map<string, Graph>();
function graph(kind: Kind, q: SkinQuality): Graph {
  const id = kind + q; const old = graphs.get(id); if (old) return old;
  const dat = varying(attribute('dat', 'vec4')) as N, g = property('vec3', 'pNormal') as N, flip = faceDirection as N, back = normalViewGeometry.mul(kind === 'pelo' ? 1 : flip);
  let G: Graph;
  if (kind === 'pelo') {
    const m = read('color', uv()), px = uv().mul(1024), lod = max(dot(px.dFdx(), px.dFdx()), dot(px.dFdy(), px.dFdy())).max(1).log2().mul(0.5), a = m.a.mul(lod.mul(0.22).add(1)), lash = step(0.5, dat.z);
    // strands stay strands when small: the edge is sharpened to one pixel and the threshold moves every frame for the temporal filter
    const turn = uniform(0).onFrameUpdate(({ frameId }: { frameId: number }) => frameId % 64) as N, dither = interleavedGradientNoise(screenCoordinate.xy.add(turn.mul(5.588238))) as N, cut = a.sub(mix(float(0.42), 0.52, lash)).div(a.fwidth().max(mix(float(0.10), 0.45, lash))).add(0.5);
    const c = m.rgb.mul(vec3(0.80, 0.82, 0.85)).mul(ref('tint', 'color')).mul(ref('pelo', 'color')).mul(mix(float(0.34), 1.08, dat.x)).mul(mix(float(0.55), 1, dat.y));
    G = { color: vec4(mix(c, vec3(0.012, 0.008, 0.006), lash), 1), normal: g, rough: float(0.52), ao: dat.y, cut: cut.greaterThan(dither.mul(0.7).add(0.15)), assign: () => { g.assign(back); S.piel.assign(lash); S.ojo.assign(0); S.ao.assign(dat.y.mul(dat.x.mul(0.5).add(0.5))); S.strand.assign(lum(m.rgb).div(ref('hairL', 'float')).mul(0.5).clamp(0, 1)); } };
    graphs.set(id, G); return G;
  }
  const head = kind === 'cabeza', eye = head ? step(1.5, dat.w) : float(0), F = frame(back), D = read('data', uv());
  // the iris lies about 2.5 mm behind the cornea
  const tv = vec3(dot(F.T, positionViewDirection), dot(F.B, positionViewDirection), dot(back, positionViewDirection)), q0 = uv().sub(vec2(IRIS.u, IRIS.v)).div(IRIS.r), dome = q0.length().oneMinus().max(0).sqrt(), q1 = q0.sub(tv.xy.div(tv.z.max(0.4)).mul(dome).mul(0.42).mul(eye)).toVar();
  const M = read('color', head ? uv().add(q1.sub(q0).mul(IRIS.r)) : uv()), detail = q === 'baja' ? vec4(0.5, 0.5, 0.5, 0.5) : read('detail', uv().mul(mix(ref('clothK', 'float'), ref('skinK', 'float'), head ? float(1) : step(0.5, S.data.w))));
  const skin = head ? S.data.w.mul(eye.oneMinus()) : S.data.w;
  const assign = (): void => {
    S.data.assign(D); S.det.assign(detail); S.ojo.assign(eye); S.piel.assign(skin); S.gloss.assign(D.z); g.assign(back.normalize());
    S.blood.assign(dat.x.mul(eye.oneMinus())); S.ao.assign(mix(dat.y, 1, eye)); S.thin.assign(dat.z.mul(eye.oneMinus())); S.curv.assign(mix(dat.w, 0, eye).clamp(0, 1));
    if (head) { const r = q1.length(); S.eyeUv.assign(q0); S.iris.assign(smoothstep(1.06, 0.94, r).mul(eye)); S.pupil.assign(smoothstep(0.40, 0.30, r).mul(S.iris)); const y = dat.y, x = dat.x.abs();
      // lids and lashes shade the ball: most under the upper one, some in the corners
      S.lid.assign(mix(float(1), smoothstep(0.36, 0.0, y).mul(0.80).add(0.20).mul(smoothstep(-0.52, -0.16, y).mul(0.45).add(0.55)).mul(smoothstep(0.80, 0.34, x).mul(0.6).add(0.4)), eye)); S.strand.assign(lum(M.rgb).div(ref('hairL', 'float')).mul(0.5).clamp(0, 1)); }
  };
  const mottle = S.det.w.sub(0.5), pore = S.det.z.sub(0.5);
  let c: N = M.rgb.mul(ref('tint', 'color')); if (head) c = c.mul(mix(vec3(1), TONE, max(S.piel, smoothstep(0.10, 0.26, lum(M.rgb)))));
  // blood close to the surface takes green and blue; the skin over bone and in the hollows of the neck is paler and yellower
  const b = S.blood.mul(ref('rubor', 'float')).add(mottle.mul(0.55)), skinC = c.mul(head ? vec3(1) : TONE).mul(mix(vec3(1.02, 1.0, 0.965), vec3(1.05, 0.79, 0.77), b.clamp(0, 1))).mul(pore.mul(0.14).add(1)).mul(mottle.mul(0.12).add(1)), skinS = mix(vec3(lum(skinC)), skinC, 0.90);
  if (head) {
    // the photographed iris keeps its fibres and takes this person's colour; the studio lamps caught in it are held down
    const r = q1.length(), l = lum(M.rgb), fib = min(l.div(0.075), float(1.9)).add(max(l.sub(0.16), 0).mul(1.2)), I = ref('iris', 'color'), irisC = mix(I.mul(1.25).add(vec3(0.006, 0.003, 0)), I.mul(0.9), smoothstep(0.35, 0.75, r)).mul(fib).mul(mix(float(1), 0.30, smoothstep(0.80, 1.02, r))).mul(mix(float(1), 0.10, S.pupil));
    const white = M.rgb.mul(vec3(1.02, 0.95, 0.90)).min(0.62).mul(mix(vec3(0.66, 0.47, 0.41), vec3(1), S.lid)), eyeC = mix(white, irisC, S.iris);
    c = mix(mix(c.mul(ref('pelo', 'color')).mul(mix(float(0.62), 1, S.ao)), skinS, S.piel), eyeC, S.ojo);
  } else c = mix(c.mul(mottle.mul(0.10).add(pore.mul(0.24)).add(1)), skinS, S.piel);
  // normals: the scan's relief plus pores or threads; both melt away with distance through the detail map's own mip levels
  const map = S.data.xy.mul(2).sub(1), dn = S.det.xy.mul(2).sub(1), amp = mix(float(0.55), 0.46, S.piel), xy = map.mul(head ? 1.12 : mix(float(1.35), 1.5, S.piel)).add(dn.mul(amp)), nMap = normalize(F.T.mul(xy.x).add(F.B.mul(xy.y)).add(back.mul(map.dot(map).oneMinus().max(0.05).sqrt())));
  const bulge = S.eyeUv, cornea = normalize(back.add(F.T.mul(bulge.x).add(F.B.mul(bulge.y)).mul(smoothstep(1.35, 0.7, bulge.length()).mul(0.30))));
  const normal = head ? mix(nMap, cornea, S.ojo).normalize() : nMap;
  const rough = head ? mix(mix(float(0.60), S.gloss.mul(-0.6).add(0.60).clamp(0.32, 0.65), S.piel), 0.07, S.ojo) : mix(mix(float(0.92), 0.45, smoothstep(0.13, 0.40, S.gloss)), S.gloss.mul(-0.8).add(0.70).clamp(0.50, 0.72), S.piel);
  G = { color: vec4(c, 1), normal, rough, ao: S.ao.mul(head ? S.lid : 1), cut: null, assign }; graphs.set(id, G); return G;
}

export class PersonMaterial extends THREE.MeshStandardNodeMaterial {
  /** Read by the graphs through the material; the underscore keeps it out of three's program key. */
  _maps: Maps; readonly kind: Kind; readonly level: SkinQuality; lit = '';
  constructor(kind: Kind, level: SkinQuality, maps: Maps) {
    super(); this.kind = kind; this.level = level; this._maps = maps; const G = graph(kind, level), me = this as N;
    me.colorNode = G.color; me.normalNode = G.normal; me.roughnessNode = G.rough; me.metalnessNode = float(0); me.aoNode = G.ao; this.side = THREE.DoubleSide;
    if (kind === 'pelo') { me.maskNode = G.cut; me.maskShadowNode = tsl.texture(maps.color, uv()).a.greaterThan(0.45); }   // the shadow pass swaps the material, so there the map is named outright
    // light seeps in: a point just past the shadow line looks for the sun from a little way through the flesh, and the shadow's edge turns red
    const back = dot(normalWorldGeometry, skinSun).negate().max(0);
    me.receivedShadowPositionNode = positionWorld.add(skinSun.mul(kind === 'pelo' ? float(0.012) : back.mul(0.20).min(0.055).mul(S.piel).add(0.0015)));
    if (kind !== 'pelo' && level !== 'baja') me.receivedShadowNode = (s: N) => mix(vec3(s), pow(vec3(s).max(1e-4), vec3(0.80, 1.03, 1.10)), S.piel.mul(0.9));
  }
  override setupDiffuseColor(b: N): void { graph(this.kind, this.level).assign(); (THREE.MeshStandardNodeMaterial.prototype as N).setupDiffuseColor.call(this, b); }
  /** The post chain's contact shadows are hard and black: right for cloth and wood, wrong inside flesh and between strands. */
  override setupLighting(b: N): N { const o = (THREE.MeshStandardNodeMaterial.prototype as N).setupLighting.call(this, b); return this.kind === 'cuerpo' ? o : tsl.vec3(o).context({ shadow: null, shadowLight: null }); }
  override setupSpecular(): void { const f = (this.kind === 'cabeza' ? mix(mix(float(0.012), 0.028, S.piel), 0.030, S.ojo) : this.kind === 'cuerpo' ? mix(float(0.016), 0.028, S.piel) : float(0.012)); (tsl.specularColor as N).assign(vec3(f)); (tsl.specularColorBlended as N).assign(vec3(f)); (tsl.specularF90 as N).assign(this.kind === 'cabeza' ? mix(mix(float(0.12), 0.7, S.piel), 1, S.ojo) : this.kind === 'cuerpo' ? mix(float(0.2), 0.7, S.piel) : float(0.12)); }
  override setupLightingModel(): THREE.PhysicalLightingModel { return new PersonLight(this.kind); }
  override customProgramCacheKey(): string { return `${super.customProgramCacheKey()}${this.kind}${this.level}${this.lit}`; }
}

// ------------------------------------------------------------------------------------------------ textures

let detailTex: THREE.DataTexture | null = null;
/** One small tile for everybody. rg: slope of the relief, b: hollows, a: slow blotches. Left half of the energy is pores and fine lines; cloth reads the same tile finer, where the lines pass for threads. */
function detail(): THREE.DataTexture {
  if (detailTex) return detailTex;
  const n = 256, h = new Float32Array(n * n), bl = new Float32Array(n * n); let s = 7; const rnd = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const put = (cx: number, cy: number, r: number, k: number, st: number, an: number): void => { const R = Math.ceil(r * 2.4 * st), c = Math.cos(an), si = Math.sin(an); for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { const u = (x * c + y * si) / st, v = -x * si + y * c, d = (u * u + v * v) / (r * r); if (d < 5) h[((Math.floor(cy) + y + n * 4) % n) * n + ((Math.floor(cx) + x + n * 4) % n)]! += k * Math.exp(-d); } };
  const cells = 26; for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) put(((i + 0.15 + 0.7 * rnd()) * n) / cells, ((j + 0.15 + 0.7 * rnd()) * n) / cells, 1.5 + 1.4 * rnd(), -(0.5 + 0.7 * rnd()), 1 + rnd() * 0.35, rnd() * 3.14);
  for (let i = 0; i < 520; i++) put(rnd() * n, rnd() * n, 0.9, -0.22 - 0.25 * rnd(), 5 + 7 * rnd(), (rnd() < 0.5 ? 0.6 : -0.7) + (rnd() - 0.5) * 0.7);   // the criss-cross of fine lines
  for (let i = 0; i < 130; i++) { const cx = rnd() * n, cy = rnd() * n, r = 9 + 16 * rnd(), k = rnd() < 0.5 ? -1 : 1; for (let y = -40; y <= 40; y++) for (let x = -40; x <= 40; x++) { const d = (x * x + y * y) / (r * r); if (d < 4) bl[((Math.floor(cy) + y + n) % n) * n + ((Math.floor(cx) + x + n) % n)]! += k * Math.exp(-d); } }
  let v = 0; for (const x of bl) v += x * x; v = Math.sqrt(v / bl.length); const d = new Uint8Array(n * n * 4), at = (x: number, y: number): number => h[((y + n) % n) * n + ((x + n) % n)]!; let mean = 0; for (const x of h) mean += x; mean /= h.length;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = y * n + x, q = (k: number): number => Math.max(0, Math.min(255, Math.round(k * 255))); d[i * 4] = q(0.5 - (at(x + 1, y) - at(x - 1, y)) * 0.42); d[i * 4 + 1] = q(0.5 - (at(x, y + 1) - at(x, y - 1)) * 0.42); d[i * 4 + 2] = q(0.5 + (h[i]! - mean) * 0.55); d[i * 4 + 3] = q(0.5 + (bl[i]! / v) * 0.17); }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return (detailTex = t);
}
interface Px { d: Uint8ClampedArray; w: number; h: number; }
/** Pixels of a loaded image at the size asked for. */
function pixels(t: THREE.Texture | null, w?: number, h?: number): Px | null {
  const im = t?.image as (CanvasImageSource & { width: number; height: number }) | undefined; if (!im || !im.width) return null; const W = w ?? im.width, H = h ?? im.height;
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H }), x = c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D; x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, W, H); return { d: x.getImageData(0, 0, W, H).data, w: W, h: H };
}
const LIN = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
function blur(a: Float32Array, n: number, r: number): Float32Array {
  const b = new Float32Array(a.length), o = new Float32Array(a.length), k = 1 / (2 * r + 1);
  for (let y = 0; y < n; y++) { let s = 0; for (let i = -r; i <= r; i++) s += a[y * n + Math.max(0, Math.min(n - 1, i))]!; for (let x = 0; x < n; x++) { b[y * n + x] = s * k; s += a[y * n + Math.min(n - 1, x + r + 1)]! - a[y * n + Math.max(0, x - r)]!; } }
  for (let x = 0; x < n; x++) { let s = 0; for (let i = -r; i <= r; i++) s += b[Math.max(0, Math.min(n - 1, i)) * n + x]!; for (let y = 0; y < n; y++) { o[y * n + x] = s * k; s += b[Math.min(n - 1, y + r + 1) * n + x]! - b[Math.max(0, y - r) * n + x]!; } }
  return o;
}
const median = (a: number[]): number => { a.sort((x, y) => x - y); return a[a.length >> 1] ?? 0; };
/**
 * Which texels are skin (1) and which are hair or cloth (0). The colour of this person's own skin is read where it is surely
 * skin (`seeds`: UVs on the cheeks and nose, or on the hands), then everything is compared with it.
 */
function skinMask(col: Px, seeds: number[], head: boolean, area: { face: Float32Array; ear: Float32Array } | null, body: THREE.SkinnedMesh | null): Float32Array {
  const n = col.w, N2 = n * n, cr = new Float32Array(N2), cb = new Float32Array(N2), L = new Float32Array(N2);
  for (let i = 0; i < N2; i++) { const r = LIN[col.d[i * 4]!]!, g = LIN[col.d[i * 4 + 1]!]!, b = LIN[col.d[i * 4 + 2]!]!, s = r + g + b + 0.006; cr[i] = r / s; cb[i] = b / s; L[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b; }
  const R: number[] = [], B: number[] = [], l: number[] = []; for (let i = 0; i < seeds.length; i += 2) { const x = Math.min(n - 1, Math.max(0, Math.floor(seeds[i]! * n))), y = Math.min(n - 1, Math.max(0, Math.floor(seeds[i + 1]! * n))), k = y * n + x; R.push(cr[k]!); B.push(cb[k]!); l.push(L[k]!); }
  const r0 = median(R), b0 = median(B), l0 = median(l) || 0.2, m = new Float32Array(N2), sm = blur(L, n, 2), va = new Float32Array(N2); if (head) for (let i = 0; i < N2; i++) va[i] = Math.abs(L[i]! - sm[i]!) / (sm[i]! + 0.01); const rough = head ? blur(va, n, 4) : va;
  const ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < N2; i++) {
    const dc = Math.hypot(cr[i]! - r0, (cb[i]! - b0) * 1.15), dl = L[i]! / l0;
    m[i] = head ? (1 - ss(0.045, 0.13, rough[i]!)) * ss(0.20, 0.42, sm[i]! / l0) * (1 - ss(0.13, 0.22, dc)) : (1 - ss(0.085, 0.14, dc)) * ss(0.10, 0.24, dl) * (1 - ss(2.4, 3.4, dl));
  }
  if (body) { const near = (i: number): [number, number, number] => [cr[i]!, cb[i]!, L[i]!], g = reached(body, n, near, [r0, b0, l0]); for (let i = 0; i < N2; i++) m[i]! *= g[i]!; }
  if (area) for (let i = 0; i < N2; i++) { const e = area.ear[i]!; if (e > 0.02) m[i] = Math.max(m[i]!, e * ss(0.07, 0.17, sm[i]! / l0) * (1 - ss(0.20, 0.30, Math.hypot(cr[i]! - r0, (cb[i]! - b0) * 1.15))) * (1 - ss(0.24, 0.34, rough[i]!))); m[i] = Math.max(m[i]!, area.face[i]!); }
  return blur(m, n, head ? 3 : 1);
}
/**
 * Where bare skin can be on a body: grown over the mesh from the hands and the open collar, from vertex to vertex while the
 * colour changes little, so it stops at a sleeve's edge even when the shirt is pink.
 */
function reached(m: THREE.SkinnedMesh, n: number, at: (i: number) => [number, number, number], ref0: [number, number, number]): Float32Array {
  const g = m.geometry, p = g.attributes.position!, t = g.attributes.uv!, ix = g.index!, c = p.count, si = g.attributes.skinIndex!, names = m.skeleton.bones.map((b) => plain(b.name)), col = Array.from({ length: c }, (_, i) => at(Math.min(n - 1, Math.max(0, Math.floor(t.getY(i) * n))) * n + Math.min(n - 1, Math.max(0, Math.floor(t.getX(i) * n)))));
  const key = new Map<string, number[]>(), nb: number[][] = Array.from({ length: c }, () => []); for (let i = 0; i < c; i++) { const s = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`, k = key.get(s); if (k) k.push(i); else key.set(s, [i]); }
  for (const k of key.values()) for (const i of k) for (const j of k) if (i !== j) nb[i]!.push(j); for (let f = 0; f < ix.count; f += 3) for (let e = 0; e < 3; e++) { const i = ix.getX(f + e), j = ix.getX(f + ((e + 1) % 3)); nb[i]!.push(j); nb[j]!.push(i); }
  const far = (a: [number, number, number], b: [number, number, number]): number => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 1.15), on = new Uint8Array(c), q: number[] = []; for (let i = 0; i < c; i++) { const b = names[si.getX(i)] ?? '', d = far(col[i]!, ref0), l = col[i]![2] / ref0[2]; if ((/Hand$|Finger/.test(b) && d < 0.07) || (/Neck|Spine2|Clavicle|Calf/.test(b) && d < 0.03 && l > 0.7 && l < 1.4)) { on[i] = 1; q.push(i); } }
  for (let h = 0; h < q.length; h++) { const i = q[h]!; for (const j of nb[i]!) if (!on[j] && far(col[i]!, col[j]!) < 0.045 && far(col[j]!, ref0) < 0.12 && col[j]![2] / col[i]![2] < 1.8 && col[j]![2] / col[i]![2] > 0.45) { on[j] = 1; q.push(j); } }
  const cv = document.createElement('canvas'); cv.width = cv.height = n; const x = cv.getContext('2d', { willReadFrequently: true })!; x.fillStyle = '#000'; x.fillRect(0, 0, n, n); x.fillStyle = x.strokeStyle = '#fff'; x.lineWidth = 1.5;
  for (let f = 0; f < ix.count; f += 3) { const a = ix.getX(f), b = ix.getX(f + 1), e = ix.getX(f + 2); if (on[a]! + on[b]! + on[e]! < 1) continue; x.beginPath(); x.moveTo(t.getX(a) * n, t.getY(a) * n); x.lineTo(t.getX(b) * n, t.getY(b) * n); x.lineTo(t.getX(e) * n, t.getY(e) * n); x.closePath(); x.fill(); x.stroke(); }
  const d = x.getImageData(0, 0, n, n).data, o = new Float32Array(n * n); for (let i = 0; i < o.length; i++) o[i] = d[i * 4]! / 255; return o;
}
/** The part of the head map that is skin whatever its colour: everything the face's own bones move (lids, lips, nostrils, brows), and the ears where they are not under hair. */
function faceArea(m: THREE.SkinnedMesh, n: number): { face: Float32Array; ear: Float32Array } {
  const g = m.geometry, t = g.attributes.uv!, ix = g.index!, d = g.attributes.dat!, si = g.attributes.skinIndex!, sw = g.attributes.skinWeight!, ok = m.skeleton.bones.map((b) => !/Head|Neck|Spine|Clavicle|Tongue|Eye$/.test(b.name)), w = new Float32Array(t.count);
  const p = g.attributes.position!, ear = new Float32Array(t.count); let ex = 0, ey = 0, ez = 0, ne = 0; for (let i = 0; i < t.count; i++) if (d.getW(i) > 1.5) { ex += p.getX(i); ey += p.getY(i); ez += p.getZ(i); ne++; } ex /= ne || 1; ey /= ne || 1; ez /= ne || 1;
  for (let i = 0; i < t.count; i++) {
    if (d.getW(i) > 1.5) continue; let s = 0; for (let j = 0; j < 4; j++) if (ok[si.getComponent(i, j)]) s += sw.getComponent(i, j); const x = Math.abs(p.getX(i) - ex), y = p.getY(i) - ey, z = p.getZ(i) - ez;
    w[i] = Math.max(Math.min(1, s * 1.6), smooth(0.062, 0.052, x) * smooth(0.034, 0.020, y) * smooth(-0.045, -0.03, z)); ear[i] = smooth(0.056, 0.064, x) * smooth(-0.065, -0.05, y) * smooth(0.045, 0.03, y) * smooth(-0.02, -0.04, z) * smooth(0.05, 0.22, Math.max(d.getZ(i), d.getW(i)));
  }
  const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true })!; x.fillStyle = '#000'; x.fillRect(0, 0, n, n);
  for (let f = 0; f < ix.count; f += 3) { const a = ix.getX(f), b = ix.getX(f + 1), e = ix.getX(f + 2), k = Math.round((255 * (w[a]! + w[b]! + w[e]!)) / 3), l = Math.round((255 * (ear[a]! + ear[b]! + ear[e]!)) / 3); if (k + l < 8) continue; x.fillStyle = x.strokeStyle = `rgb(${k},${l},0)`; x.beginPath(); x.moveTo(t.getX(a) * n, t.getY(a) * n); x.lineTo(t.getX(b) * n, t.getY(b) * n); x.lineTo(t.getX(e) * n, t.getY(e) * n); x.closePath(); x.fill(); x.stroke(); }
  const q = x.getImageData(0, 0, n, n).data, o = [0, 1].map((k) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = q[i * 4 + k]! / 255; return blur(a, n, 2); }) as [Float32Array, Float32Array]; return { face: o[0], ear: o[1] };
}
/** Median luminance of what is hair in a picture: outside the skin mask, or where the cards are opaque. */
function hairTone(t: THREE.Texture | null, mask: Float32Array | null): number {
  const p = pixels(t, 256, 256), l: number[] = []; if (!p) return 0.1; for (let i = 0; i < 65536; i += 5) if (mask ? mask[i]! < 0.1 && i < 65536 * 0.55 : p.d[i * 4 + 3]! > 200) { const v = 0.2126 * LIN[p.d[i * 4]!]! + 0.7152 * LIN[p.d[i * 4 + 1]!]! + 0.0722 * LIN[p.d[i * 4 + 2]!]!; if (v > 0.001) l.push(v); } return Math.max(0.004, median(l));
}
/** Normal x, y, gloss and skin mask in one texture. */
function pack(nor: THREE.Texture | null, gloss: THREE.Texture | null, mask: Float32Array | null, mn: number, flat: number): THREE.DataTexture {
  const a = pixels(nor), w = a?.w ?? 4, h = a?.h ?? 4, g = pixels(gloss, w, h), d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; d[i] = a ? a.d[i]! : 128; d[i + 1] = a ? a.d[i + 1]! : 128; d[i + 2] = g ? g.d[i + 1]! : flat; if (mask) { const u = Math.max(0, Math.min(mn - 1.001, ((x + 0.5) / w) * mn - 0.5)), v = Math.max(0, Math.min(mn - 1.001, ((y + 0.5) / h) * mn - 0.5)), x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, k = y0 * mn + x0; d[i + 3] = 255 * ((mask[k]! * (1 - fx) + mask[k + 1]! * fx) * (1 - fy) + (mask[k + mn]! * (1 - fx) + mask[k + mn + 1]! * fx) * fy); } }
  return finish(new THREE.DataTexture(d, w, h), nor);
}
function finish(t: THREE.DataTexture, like: THREE.Texture | null): THREE.DataTexture { t.wrapS = like?.wrapS ?? THREE.RepeatWrapping; t.wrapT = like?.wrapT ?? THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; }
/** Hair cards: the colour of the strands is spread outward under the transparent texels, so no dark rim is ever filtered in. */
function bleed(src: THREE.Texture): THREE.Texture {
  const p = pixels(src); if (!p) return src; const { d, w, h } = p; let W = w >> 1, H = h >> 1, c = new Float32Array(W * H * 4); const lv: { c: Float32Array; W: number; H: number }[] = [{ c, W: w, H: h }];
  for (let y = 0; y < H * 2; y++) for (let x = 0; x < W * 2; x++) { const i = (y * w + x) * 4, a = d[i + 3]!; if (a <= 90) continue; const k = a / 1020, j = ((y >> 1) * W + (x >> 1)) * 4; c[j]! += LIN[d[i]!]! * k; c[j + 1]! += LIN[d[i + 1]!]! * k; c[j + 2]! += LIN[d[i + 2]!]! * k; c[j + 3]! += k; }
  while (W > 1 && H > 1) { lv.push({ c, W, H }); const w2 = W >> 1, h2 = H >> 1, e = new Float32Array(w2 * h2 * 4); for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) for (let k = 0; k < 4; k++) e[(y * w2 + x) * 4 + k] = (c[(2 * y * W + 2 * x) * 4 + k]! + c[(2 * y * W + 2 * x + 1) * 4 + k]! + c[((2 * y + 1) * W + 2 * x) * 4 + k]! + c[((2 * y + 1) * W + 2 * x + 1) * 4 + k]!) * 0.25; c = e; W = w2; H = h2; }
  const o = new Uint8Array(w * h * 4), enc = (x: number): number => Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; o[i + 3] = d[i + 3]!; if (d[i + 3]! > 200) { o[i] = d[i]!; o[i + 1] = d[i + 1]!; o[i + 2] = d[i + 2]!; continue; } for (let k = 1; k < lv.length; k++) { const l = lv[k]!, j = (Math.min(l.H - 1, y >> k) * l.W + Math.min(l.W - 1, x >> k)) * 4, a = l.c[j + 3]!; if (a > 0.02) { o[i] = enc(l.c[j]! / a); o[i + 1] = enc(l.c[j + 1]! / a); o[i + 2] = enc(l.c[j + 2]! / a); break; } } }
  const t = finish(new THREE.DataTexture(o, w, h), src); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ------------------------------------------------------------------------------------------------ geometry

/** Occupancy of a box of space, sampled from the triangles: enough to ask how open a point is and how thick the flesh behind it. */
class Voxels {
  private n: [number, number, number]; private v: Uint8Array;
  constructor(tri: Float32Array, private lo: THREE.Vector3, hi: THREE.Vector3, private c: number) {
    this.n = [Math.ceil((hi.x - lo.x) / c) + 1, Math.ceil((hi.y - lo.y) / c) + 1, Math.ceil((hi.z - lo.z) / c) + 1]; this.v = new Uint8Array(this.n[0] * this.n[1] * this.n[2]);
    for (let t = 0; t < tri.length; t += 9) { const [a, b, d, e, f, g, h, i, j] = tri.subarray(t, t + 9) as unknown as number[], m = Math.max(Math.hypot(e! - a!, f! - b!, g! - d!), Math.hypot(h! - a!, i! - b!, j! - d!), Math.hypot(h! - e!, i! - f!, j! - g!)), k = Math.max(1, Math.min(24, Math.ceil(m / (c * 0.7)))); for (let p = 0; p <= k; p++) for (let q = 0; q <= k - p; q++) { const u = p / k, w = q / k, i0 = this.at(a! + (e! - a!) * u + (h! - a!) * w, b! + (f! - b!) * u + (i! - b!) * w, d! + (g! - d!) * u + (j! - d!) * w); if (i0 >= 0) this.v[i0] = 1; } }
  }
  private at(x: number, y: number, z: number): number { const i = Math.floor((x - this.lo.x) / this.c), j = Math.floor((y - this.lo.y) / this.c), k = Math.floor((z - this.lo.z) / this.c), n = this.n; return i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2] ? -1 : i + n[0] * (j + n[1] * k); }
  hit(x: number, y: number, z: number): boolean { const i = this.at(x, y, z); return i >= 0 && this.v[i] === 1; }
  /** 0 = buried, 1 = open, looking up to `far` metres. */
  open(x: number, y: number, z: number, nx: number, ny: number, nz: number, far: number): number {
    let o = 0, w = 0; for (const d of DIRS) { const c = d[0] * nx + d[1] * ny + d[2] * nz; if (c < 0.12) continue; w += c; let k = 1; for (let s = this.c * 1.9; s < far; s += this.c) if (this.hit(x + nx * this.c * 0.4 + d[0] * s, y + ny * this.c * 0.4 + d[1] * s, z + nz * this.c * 0.4 + d[2] * s)) { k = (s / far) * 0.8; break; } o += c * k; } return w ? o / w : 1;
  }
  /** Metres of flesh behind the surface, up to `far`. */
  depth(x: number, y: number, z: number, nx: number, ny: number, nz: number, far: number): number { let out = false; for (let s = this.c; s < far; s += this.c * 0.5) { const h = this.hit(x - nx * s, y - ny * s, z - nz * s); if (!h && s > this.c * 1.2) out = true; if (h && (out || s > this.c * 2.6)) return s; } return far; }
}
const DIRS = Array.from({ length: 32 }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / 32, a = i * 2.39996, r = Math.sqrt(1 - y * y); return [Math.cos(a) * r, y, Math.sin(a) * r] as const; });
const plain = (n: string): string => n.replace(/_/g, ' ').replace(/^Bip0\d /, '');

/**
 * Per-vertex knowledge the maps do not have, from the resting body: how much blood shows, how open to the sky, how thin,
 * how curved; for the eyeballs, the place on the ball; and which way the hair is combed (the tangent attribute).
 */
function attributes(meshes: THREE.SkinnedMesh[]): { headSeeds: number[]; handSeeds: number[]; perUv: Map<THREE.SkinnedMesh, number>; crown: THREE.Vector3 } {
  const sk = meshes[0]!.skeleton, names = sk.bones.map((b) => plain(b.name)), at = (n: string): THREE.Vector3 | null => { const i = names.indexOf(n); return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[i]!.clone().invert()); };
  const P = meshes.map((m) => m.geometry.attributes.position as THREE.BufferAttribute), total = meshes.reduce((a, m) => a + (m.geometry.index?.count ?? 0), 0), tri = new Float32Array(total * 3); let o = 0;
  const cards = meshes.map((m) => /opacity/.test((m.material as THREE.Material).name)); let solid = 0;
  meshes.forEach((m, k) => { if (cards[k]) return; const ix = m.geometry.index!; for (let i = 0; i < ix.count; i++) { const v = ix.getX(i); tri[o++] = P[k]!.getX(v); tri[o++] = P[k]!.getY(v); tri[o++] = P[k]!.getZ(v); } solid = o; }); const T = tri.subarray(0, solid);
  const lo = new THREE.Vector3(1e9, 1e9, 1e9), hi = lo.clone().negate(), v = new THREE.Vector3(); for (const p of P) for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); lo.min(v); hi.max(v); } const wide = new Voxels(T, lo.clone().subScalar(0.02), hi.clone().addScalar(0.02), 0.014);
  const box = (c: THREE.Vector3 | null, r: number, cell: number): Voxels | null => (c ? new Voxels(T, c.clone().subScalar(r), c.clone().addScalar(r), cell) : null), head = at('Head') ?? new THREE.Vector3(0, 1.6, 0), hc = head.clone().add(new THREE.Vector3(0, 0.07, 0.03)), fine = box(hc, 0.16, 0.0035)!, hands = ['L', 'R'].map((s) => ({ c: at(`${s} Finger2`), g: box(at(`${s} Finger2`), 0.13, 0.0035) }));
  const spots: [THREE.Vector3, number, number][] = [], add = (n: string, r: number, k: number, dx = 0, dy = 0, dz = 0): void => { const p = at(n); if (p) spots.push([p.add(new THREE.Vector3(dx, dy, dz)), r, k]); };
  add('MNose', 0.017, 0.75, 0, -0.004, 0.012); for (const s of ['L', 'R']) { const q = s === 'L' ? 1 : -1; add(`${s}Cheek`, 0.024, 0.30, q * 0.004, 0, 0); add(`${s} Forearm`, 0.035, 0.35); for (let f = 0; f < 5; f++) for (const j of ['', '1', '2']) add(`${s} Finger${f}${j}`, j ? 0.010 : 0.013, j === '2' ? 0.95 : 0.80); } add('MBottomLip', 0.015, 0.15); add('MJaw', 0.02, 0.15, 0, -0.03, 0.05);
  const eyes = (['LEye', 'REye'] as const).map((n) => ({ i: names.indexOf(n), c: at(n) ?? new THREE.Vector3(), r: 0.017 }));
  const headSeeds: number[] = [], handSeeds: number[] = [], perUv = new Map<THREE.SkinnedMesh, number>(), face = new Set(['LCheek', 'RCheek', 'MNose', 'LMasseter', 'RMasseter', 'MUpperLip'].map((n) => names.indexOf(n))), palm = new Set(names.map((n, i) => (/Finger|Hand$/.test(n) ? i : -1)));
  const nose = names.indexOf('MNose');
  const noise = (x: number, y: number, z: number): number => Math.sin(x * 61 + Math.sin(y * 47) * 1.7) * Math.sin(y * 53 + Math.sin(z * 59) * 1.4) * Math.sin(z * 67 + x * 23);
  const scalp: number[] = []; meshes.forEach((m, k) => { if (/head/.test((m.material as THREE.Material).name)) for (let i = 0; i < P[k]!.count; i += 2) scalp.push(P[k]!.getX(i), P[k]!.getY(i), P[k]!.getZ(i)); });
  meshes.forEach((m, k) => {
    const g = m.geometry, p = P[k]!, n = g.attributes.normal as THREE.BufferAttribute, t = g.attributes.uv as THREE.BufferAttribute, ix = g.index!, c = p.count, si = g.attributes.skinIndex as THREE.BufferAttribute, sw = g.attributes.skinWeight as THREE.BufferAttribute, isHead = /head/.test((m.material as THREE.Material).name), card = cards[k]!;
    const main = (i: number): number => { let b = 0, w = -1; for (let j = 0; j < 4; j++) { const x = sw.getComponent(i, j); if (x > w) { w = x; b = si.getComponent(i, j); } } return b; };
    // copies of a vertex along texture seams share their curvature and openness
    const key = new Map<string, number>(), one = new Int32Array(c); for (let i = 0; i < c; i++) { const s = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`; const j = key.get(s); one[i] = j ?? i; if (j === undefined) key.set(s, i); }
    const cu = new Float32Array(c), cn = new Float32Array(c); let mv = 0, uvA = 0;
    for (let f = 0; f < ix.count; f += 3) { const a = [ix.getX(f), ix.getX(f + 1), ix.getX(f + 2)] as [number, number, number]; for (let e = 0; e < 3; e++) { const i = a[e]!, j = a[(e + 1) % 3]!, dx = p.getX(j) - p.getX(i), dy = p.getY(j) - p.getY(i), dz = p.getZ(j) - p.getZ(i), l2 = dx * dx + dy * dy + dz * dz + 1e-9, q = ((n.getX(j) - n.getX(i)) * dx + (n.getY(j) - n.getY(i)) * dy + (n.getZ(j) - n.getZ(i)) * dz) / l2; for (const z of [one[i]!, one[j]!]) { cu[z]! += q; cn[z]! += 1; } }
      const [a0, b0, c0] = a, ux = p.getX(b0) - p.getX(a0), uy = p.getY(b0) - p.getY(a0), uz = p.getZ(b0) - p.getZ(a0), wx = p.getX(c0) - p.getX(a0), wy = p.getY(c0) - p.getY(a0), wz = p.getZ(c0) - p.getZ(a0), ar = Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx), ua = Math.abs((t.getX(b0) - t.getX(a0)) * (t.getY(c0) - t.getY(a0)) - (t.getX(c0) - t.getX(a0)) * (t.getY(b0) - t.getY(a0))); mv += ar; uvA += ua; }
    perUv.set(m, Math.sqrt(mv / Math.max(1e-9, uvA)));   // metres of surface per unit of texture
    if (isHead) for (const e of eyes) { let R = 0; for (let i = 0; i < c; i++) if (main(i) === e.i) { v.fromBufferAttribute(p, i).sub(e.c); R = Math.max(R, v.length()); } if (R > 0) e.r = R; }
    const dat = new Float32Array(c * 4);
    for (let i = 0; i < c; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i); let nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i); const b = main(i), eye = isHead ? eyes.find((e) => e.i === b) : undefined;
      if (eye) { dat.set([(x - eye.c.x) / eye.r, (y - eye.c.y) / eye.r, (z - eye.c.z) / eye.r, 2], i * 4); continue; }
      if (card) {
        let d = 1; for (let j = 0; j < scalp.length; j += 3) { const q = (scalp[j]! - x) ** 2 + (scalp[j + 1]! - y) ** 2 + (scalp[j + 2]! - z) ** 2; if (q < d) d = q; } const near = eyes.some((e) => Math.hypot(x - e.c.x, y - e.c.y, z - e.c.z) < e.r * 1.75 && z > e.c.z);
        // cards are flat; a head of hair is round: shade them as the round thing they stand for
        let rx = x - hc.x, ry = y - hc.y - 0.01, rz = z - (hc.z - 0.03); const l = Math.hypot(rx, ry, rz) || 1; rx /= l; ry /= l; rz /= l; if (nx * rx + ny * ry + nz * rz < 0) { nx = -nx; ny = -ny; nz = -nz; } nx = nx * 0.45 + rx * 0.75; ny = ny * 0.45 + ry * 0.75; nz = nz * 0.45 + rz * 0.75; const q = Math.hypot(nx, ny, nz) || 1; n.setXYZ(i, nx / q, ny / q, nz / q);
        dat.set([Math.min(1, 0.12 + Math.sqrt(d) / 0.022), near ? 1 : 0.35 + 0.65 * wide.open(x, y, z, nx / q, ny / q, nz / q, 0.09), near ? 1 : 0, 0], i * 4); continue;
      }
      let blood = 0; for (const [q, r, w] of spots) { const d = ((x - q.x) ** 2 + (y - q.y) ** 2 + (z - q.z) ** 2) / (r * r); if (d < 6) blood = Math.max(blood, w * Math.exp(-d)); }
      const inHead = hc.distanceTo(v.set(x, y, z)) < 0.15, h = hands.find((q) => q.c && q.c.distanceTo(v) < 0.12), vox = inHead ? fine : h?.g; let thick = 0.03; if (h || (inHead && (Math.abs(x - hc.x) > 0.06 || b === nose))) thick = Math.min(vox!.depth(x, y, z, nx, ny, nz, 0.022), 0.03); const thin = Math.exp(-Math.max(0, thick - 0.003) / 0.0085);
      if (inHead && Math.abs(x - hc.x) > 0.066 && y < hc.y + 0.05) blood = Math.max(blood, 0.6 * smooth(0.066, 0.078, Math.abs(x - hc.x)));   // ears
      let open = wide.open(x, y, z, nx, ny, nz, 0.13); if (vox) open = Math.min(1, open * 1.02) * (0.25 + 0.75 * vox.open(x, y, z, nx, ny, nz, 0.022)); const w = one[i]!, kv = cn[w] ? cu[w]! / cn[w]! : 0;
      dat.set([Math.max(0, blood + 0.10 + 0.13 * noise(x, y, z)), Math.min(1, 0.12 + 1.02 * open), thin > 0.04 ? thin : 0, Math.min(1, Math.max(0, kv / 70))], i * 4);
      if (isHead && face.has(b) && nz > 0.35) headSeeds.push(t.getX(i), t.getY(i)); if (!isHead && palm.has(b)) handSeeds.push(t.getX(i), t.getY(i));
    }
    g.setAttribute('dat', new THREE.BufferAttribute(dat, 4)); g.deleteAttribute('color'); g.deleteAttribute('color_1');
  });
  return { headSeeds, handSeeds, perUv, crown: hc.clone().add(new THREE.Vector3(0.012, 0.125, -0.075)) };
}
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Combing direction: strands run across the fastest change of the picture, so a structure tensor of the colour map finds them; carried onto the surface as the tangent attribute. */
function comb(m: THREE.SkinnedMesh, col: Px | null, crown: THREE.Vector3, card: boolean): void {
  const g = m.geometry, p = g.attributes.position!, n = g.attributes.normal!, t = g.attributes.uv!, ix = g.index!, c = p.count, out = new Float32Array(c * 4), du = new Float32Array(c * 3), dv = new Float32Array(c * 3), N1 = col?.w ?? 1, C = 64;
  const J = new Float32Array(C * C * 3); if (col) { const L = (x: number, y: number): number => { const i = (Math.min(N1 - 1, Math.max(0, y)) * N1 + Math.min(N1 - 1, Math.max(0, x))) * 4; return (col.d[i]! * 0.3 + col.d[i + 1]! * 0.6 + col.d[i + 2]! * 0.1) * (0.3 + 0.7 * col.d[i + 3]! / 255); }, s = N1 / C; for (let y = 1; y < N1 - 1; y++) for (let x = 1; x < N1 - 1; x++) { const gx = L(x + 1, y) - L(x - 1, y), gy = L(x, y + 1) - L(x, y - 1), k = (((y / s) | 0) * C + ((x / s) | 0)) * 3, w = Math.min(1, 40 / (Math.abs(gx) + Math.abs(gy) + 1)); J[k]! += gx * gx * w; J[k + 1]! += gx * gy * w; J[k + 2]! += gy * gy * w; } }
  for (let f = 0; f < ix.count; f += 3) { const a = ix.getX(f), b = ix.getX(f + 1), d = ix.getX(f + 2), u1 = t.getX(b) - t.getX(a), v1 = t.getY(b) - t.getY(a), u2 = t.getX(d) - t.getX(a), v2 = t.getY(d) - t.getY(a), r = 1 / ((u1 * v2 - u2 * v1) || 1e-9), sg = Math.abs(r) > 1e8 ? 0 : r; for (let k = 0; k < 3; k++) { const e1 = p.getComponent(b, k) - p.getComponent(a, k), e2 = p.getComponent(d, k) - p.getComponent(a, k), U = (e1 * v2 - e2 * v1) * sg, V = (e2 * u1 - e1 * u2) * sg; for (const q of [a, b, d]) { du[q * 3 + k]! += U; dv[q * 3 + k]! += V; } } }
  for (let i = 0; i < c; i++) {
    const cx = Math.min(C - 1, Math.max(0, Math.floor(t.getX(i) * C))), cy = Math.min(C - 1, Math.max(0, Math.floor(t.getY(i) * C))); let a = 0, b = 0, d = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const k = (Math.min(C - 1, Math.max(0, cy + y)) * C + Math.min(C - 1, Math.max(0, cx + x))) * 3; a += J[k]!; b += J[k + 1]!; d += J[k + 2]!; }
    const an = 0.5 * Math.atan2(2 * b, a - d) + Math.PI / 2; let s = Math.cos(an), q = Math.sin(an); if (a + d === 0) { s = 0; q = 1; }
    let x = du[i * 3]! * s + dv[i * 3]! * q, y = du[i * 3 + 1]! * s + dv[i * 3 + 1]! * q, z = du[i * 3 + 2]! * s + dv[i * 3 + 2]! * q; if (y > 0) { x = -x; y = -y; z = -z; } const k = x * n.getX(i) + y * n.getY(i) + z * n.getZ(i); x -= k * n.getX(i); y -= k * n.getY(i); z -= k * n.getZ(i); const l = Math.hypot(x, y, z); if (l < 1e-9) { x = 0; y = -1; z = 0; } else { x /= l; y /= l; z /= l; } out.set([x, y, z, 1], i * 4);
  }
  // hair falls away from the crown: that gives every strand its sense and steadies the picture's own direction, then neighbours are averaged
  const key = new Map<string, number>(), one = new Int32Array(c), cur = new Float32Array(c * 3); for (let i = 0; i < c; i++) { const s = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`, j = key.get(s); one[i] = j ?? i; if (j === undefined) key.set(s, i); }
  for (let i = 0; i < c; i++) {
    let x = p.getX(i) - crown.x, y = p.getY(i) - crown.y, z = p.getZ(i) - crown.z; const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i), k = x * nx + y * ny + z * nz; x -= k * nx; y -= k * ny; z -= k * nz; const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    const j = one[i]! * 3, q = out[i * 4]! * x + out[i * 4 + 1]! * y + out[i * 4 + 2]! * z, w = Math.sign(q || 1) * (card ? 1.6 : 0.9 * Math.min(1, Math.abs(q) * 1.6)); cur[j]! += x * 0.7 + out[i * 4]! * w; cur[j + 1]! += y * 0.7 + out[i * 4 + 1]! * w; cur[j + 2]! += z * 0.7 + out[i * 4 + 2]! * w;
  }
  const unit = (v: Float32Array): void => { for (let i = 0; i < c; i++) { if (one[i] !== i) continue; const l = Math.hypot(v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!) || 1; for (let k = 0; k < 3; k++) v[i * 3 + k]! /= l; } }; unit(cur);
  let v = cur; for (let r = 0; r < 4; r++) { const nx = v.slice(); for (let f = 0; f < ix.count; f += 3) for (let e = 0; e < 3; e++) { const i = one[ix.getX(f + e)]! * 3, j = one[ix.getX(f + ((e + 1) % 3))]! * 3; for (let k = 0; k < 3; k++) { nx[i + k]! += v[j + k]!; nx[j + k]! += v[i + k]!; } } unit(nx); v = nx; }
  for (let i = 0; i < c; i++) for (let k = 0; k < 3; k++) out[i * 4 + k] = v[one[i]! * 3 + k]!;
  g.setAttribute('tangent', new THREE.BufferAttribute(out, 4));
}

// ------------------------------------------------------------------------------------------------ entry

const kindOf = (n: string): Kind | 'lentes' => (/head/.test(n) ? 'cabeza' : /opacity/.test(n) ? 'pelo' : /lentes/.test(n) ? 'lentes' : 'cuerpo');
/** Gives one avatar's meshes (resting pose, metres, y up, facing +z, bound to one skeleton) their materials. Returns what it made. */
export function avatarMaterials(meshes: THREE.SkinnedMesh[], o: SkinOpts = {}): THREE.Material[] {
  const q = o.quality ?? skinQuality.value, A = attributes(meshes), done = new Map<THREE.Material, THREE.Material>(), out: THREE.Material[] = [], white = (): THREE.DataTexture => { const t = new THREE.DataTexture(new Uint8Array(16).fill(255), 2, 2); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  for (const m of meshes) {
    const s = m.material as THREE.MeshStandardMaterial, k = kindOf(s.name); let made = done.get(s);
    if (k === 'cabeza' || k === 'pelo') comb(m, pixels(s.map, 512, 512), A.crown, k === 'pelo');
    if (!made) {
      if (k === 'lentes') { const n = new THREE.MeshStandardNodeMaterial(); n.setValues({ map: s.map, color: s.color, roughness: Math.min(s.roughness, 0.25), metalness: s.metalness, transparent: s.transparent, opacity: s.opacity, side: THREE.DoubleSide, depthWrite: !s.transparent }); made = n; }
      else {
        const seeds = k === 'cabeza' ? A.headSeeds : A.handSeeds, small = s.map && k !== 'pelo' && seeds.length ? pixels(s.map, 256, 256) : null, mask = small && !/boina|gorro|delantal/.test(s.name) ? skinMask(small, seeds, k === 'cabeza', k === 'cabeza' ? faceArea(m, 256) : null, k === 'cuerpo' ? m : null) : null, per = A.perUv.get(m) ?? 1;
        const maps = { color: k === 'pelo' && s.map ? bleed(s.map) : s.map ?? white(), data: k === 'pelo' ? white() : pack(s.normalMap, s.roughnessMap, mask, 256, 20), detail: detail(), tint: s.color.clone(), iris: new THREE.Color(...(Array.isArray(o.iris) ? o.iris : [0.021, 0.0088, 0.0042]) as [number, number, number]), pelo: new THREE.Color(...((o.pelo ?? [1, 1, 1]) as [number, number, number])), skinK: per / 0.025, clothK: per / 0.022, rubor: o.rubor ?? 1, hairL: k === 'cuerpo' ? 0.1 : hairTone(s.map, mask) };
        maps.color.anisotropy = 4; made = new PersonMaterial(k, q, maps);
      }
      made.name = s.name; done.set(s, made); out.push(made);
    }
    m.material = made;
  }
  return out;
}
/** Another place's light (the shop's): `wrap` changes how the material is lit; `gain` scales its colour. */
export function relightPerson(m: THREE.Material, wrap: (m: THREE.Material) => THREE.Material, gain = 1): THREE.Material {
  if (!(m instanceof PersonMaterial)) return wrap(m); m._maps.tint.multiplyScalar(gain); m.lit = 'local'; m.needsUpdate = true; return wrap(m);
}
void min;
