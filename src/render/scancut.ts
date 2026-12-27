import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import { loadBaked, type Baked } from './baked';
import type { CutKind, CutSpec } from '../shared/cuts';
import type { MatOpts } from './materials';
import { meatScans, type Scan } from './meatscans';

const { texture, uv, vec2, vec3, float, mix, modelNormalMatrix, smoothstep, uniform } = tsl;

/**
 * The raw pieces in the display case, where nothing cooks: models baked offline in place of the simulated slabs.
 * Vacío and matambre are real photo-scans (CC BY 4.0, docs/ASSETS.md) cut, flattened and baked by tools/blender/scan_cut.py;
 * sausages, sweetbreads and provoleta are modelled in detail by tools/blender/vitrina.py. Each is baked at a typical size
 * (`size`, metres, game frame: x length, y thickness, z width) and stretched to the piece it stands in for.
 */
interface Look { grade: number; rough: [number, number]; coat: [number, number]; coatRough: number; /** photo-scan grain laid over a modelled piece's lean and fat, 0..1 */ detail?: number }
const SCAN: Look = { grade: 1, rough: [0.40, 0.52], coat: [0.32, 0.18], coatRough: 0.2 };   // photographed beef: graded deeper, a thin wet film
const CASING: Look = { grade: 0, rough: [0.30, 0.30], coat: [0.85, 0.85], coatRough: 0.10 };  // taut glossy casing over the mince
const LOOKS: Partial<Record<Kind, Look>> = {
  vacio: SCAN, colgado: SCAN, tira: { grade: 0, rough: [0.40, 0.50], coat: [0.30, 0.18], coatRough: 0.2, detail: 1 }, matambre: SCAN, chorizo: CASING,
  morcilla: { grade: 0, rough: [0.42, 0.42], coat: [0.45, 0.45], coatRough: 0.22 },
  molleja: { grade: 0, rough: [0.28, 0.32], coat: [0.75, 0.75], coatRough: 0.12 },        // the membrane shines
  provoleta: { grade: 0, rough: [0.55, 0.62], coat: [0.20, 0.20], coatRough: 0.35 },
};
type Kind = CutKind | 'colgado';
const MODELS: Partial<Record<Kind, { name: string; size: [number, number, number] }[]>> = {
  vacio: [{ name: 'vitrina_vacio', size: [0.34, 0.045, 0.24] }, { name: 'vitrina_vacio_b', size: [0.34, 0.045, 0.23] }],
  tira: [{ name: 'vitrina_tira_a', size: [0.3412, 0.0385, 0.1182] }],
  matambre: [{ name: 'vitrina_matambre', size: [0.38, 0.018, 0.26] }],
  chorizo: [{ name: 'vitrina_chorizo_a', size: [0.151, 0.0351, 0.0378] }, { name: 'vitrina_chorizo_b', size: [0.151, 0.0351, 0.0385] }],
  morcilla: [{ name: 'vitrina_morcilla_a', size: [0.146, 0.0365, 0.0406] }, { name: 'vitrina_morcilla_b', size: [0.146, 0.0366, 0.0407] }],
  molleja: [{ name: 'vitrina_molleja_a', size: [0.1184, 0.0173, 0.081] }, { name: 'vitrina_molleja_b', size: [0.1169, 0.0196, 0.0871] }],
  /** the whole flank on the rail: the same scan, stretched along its grain */
  colgado: [{ name: 'vitrina_colgado', size: [0.80, 0.05, 0.359] }],
  provoleta: [{ name: 'vitrina_provoleta_a', size: [0.13, 0.021, 0.1307] }, { name: 'vitrina_provoleta_b', size: [0.13, 0.021, 0.13] }],
};
export interface ScanCut { b: Baked; size: [number, number, number]; look: Look }
export type ScanCuts = Partial<Record<Kind, ScanCut[]>>;

/** Fetches every model; a kind whose files fail keeps its procedural piece. */
export async function loadScanCuts(): Promise<ScanCuts> {
  const out: ScanCuts = {};
  await Promise.all(Object.entries(MODELS).map(async ([k, l]) => { const got = await Promise.all(l!.map((x) => loadBaked(x.name, 'jpg').then((b) => ({ b, size: x.size, look: LOOKS[k as Kind]! }) as ScanCut).catch((e) => { console.warn(x.name, e); return null; }))); const ok = got.filter((x): x is ScanCut => !!x); if (ok.length) out[k as Kind] = ok; }));
  return out;
}

const own = (o: THREE.Object3D | null): ScanCut | undefined => o?.userData.cut as ScanCut | undefined;
/**
 * One material for every piece in the case: maps and finish are looked up, when each is drawn, from the ScanCut in `object.userData.cut`.
 * Colour is the bake's (the scans' photographed light partly divided out there), the scans graded deeper and redder in the lean;
 * lean is glossier than fat, and a film of moisture or the casing's shine lies over all.
 */
export function scanCutInputs(first: ScanCut): MatOpts {
  const map = (get: (c: ScanCut) => THREE.Texture): N => { const base = texture(get(first)); base.mergeable = false; return base.sample(uv()).onObjectUpdate(({ object }: { object: THREE.Object3D | null }) => { const c = own(object); return c && get(c); }); };
  const val = (get: (c: ScanCut) => number): N => uniform(get(first)).onObjectUpdate(({ object }: { object: THREE.Object3D | null }) => { const c = own(object); return c ? get(c) : undefined; });
  const c0 = map((c) => c.b.color).rgb, t = map((c) => c.b.normal).xyz.mul(2).sub(1), n0 = vec3(t.x, t.z, t.y.negate()), ao = map((c) => c.b.ao).r;
  const lum = c0.dot(vec3(0.2126, 0.7152, 0.0722)), fat = smoothstep(0.16, 0.34, c0.g.div(c0.r.max(0.02))).mul(smoothstep(0.06, 0.18, lum)), nW = modelNormalMatrix.mul(n0).normalize();
  // the scans were shot in soft daylight and read pink under the case's lamps: lean pulled toward the deep red of fresh beef, fat left ivory
  const g = val((c) => c.look.grade), graded = c0.mul(mix(vec3(0.92, 0.62, 0.70), vec3(0.97, 0.93, 0.90), fat));
  // a modelled piece (the tira) is painted clean: the scans' marbling, grain and wet flecks go over it, at the piece's own scale
  const S = meatScans(), dk = val((c) => c.look.detail ?? 0), q = uv().mul(vec2(2.6, 1.3)), lumW = vec3(0.2126, 0.7152, 0.0722);
  const rat = (s: Scan, k: number): N => { const a = texture(s.c, q.mul(k).div(s.tile.x * 4)), b = texture(s.c, q.mul(k * 0.73).add(vec2(0.41, 0.23)).div(s.tile.x * 4)), r = mix(a, b, 0.5).rgb.div(vec3(s.mean.x, s.mean.y, s.mean.z)), l = r.dot(lumW); return mix(vec3(l, l, l), r, 0.55).clamp(0.35, 2.4); };
  const det = mix(mix(rat(S.marmol, 1), rat(S.fibra, 1.6), 0.45), rat(S.grasa, 1.2), fat), blot = smoothstep(0.30, 0.75, texture(S.membrana.c, q.mul(0.6)).r).mul(0.18);
  const col = mix(c0, graded, g).mul(mix(vec3(1, 1, 1), det.mul(float(1).sub(blot)), dk.mul(0.75))).mul(mix(float(0.72), 1, ao));
  const r0 = val((c) => c.look.rough[0]), r1 = val((c) => c.look.rough[1]), k0 = val((c) => c.look.coat[0]), k1 = val((c) => c.look.coat[1]);
  return { color: col, rough: mix(r0, r1, fat), normalW: nW, ao, coat: mix(k0, k1, fat), coatRough: val((c) => c.look.coatRough), coatNormalW: nW };
}

/** Lays the model on a shop piece in place of what the simulation draws: same frame, same footprint, so pointing at it still hits the piece. */
export function dressWithScan(group: THREE.Group, spec: CutSpec, cuts: ScanCuts, id: number, material: (c: ScanCut) => THREE.Material): THREE.Mesh | null {
  const l = cuts[spec.kind]; if (!l?.length) return null;
  const h = (k: number) => { const x = Math.sin(id * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); }, s = l[Math.floor(h(3) * l.length) % l.length]!, o = new THREE.Mesh(s.b.geo, material(s));
  o.scale.set(spec.length / s.size[0] * (h(1) < 0.5 ? -1 : 1), spec.thickness / s.size[1], spec.width / s.size[2]);   // mirrored half the time: two pieces from one model never match
  o.rotation.y = h(2) < 0.5 ? 0 : Math.PI; o.castShadow = o.receiveShadow = true; o.userData.cut = s; o.userData.scan = true;
  for (const c of group.children) c.visible = false;          // the simulated slab, its knots, puddle and the provoleta's dish
  group.add(o); return o;
}

/** Hanging frame: what lay along x now hangs down y, its top faces the room (+z), centred. Object-space normals follow the turn through the normal matrix. */
const HANG = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
/** A model turned to hang from a hook: returns a group whose origin is the model's centre. `len` stretches it lengthwise. */
export function hanging(c: ScanCut, material: THREE.Material, len = c.size[0]): THREE.Group {
  const g = new THREE.Group(), o = new THREE.Mesh(c.b.geo, material); o.userData.cut = c; o.userData.scan = true; o.castShadow = o.receiveShadow = true;
  o.scale.set(len / c.size[0], 1, 1); o.position.y = -c.size[1] / 2; const turn = new THREE.Group(); turn.quaternion.copy(HANG); turn.add(o); g.add(turn); return g;
}
/** A sausage link on a string: lies along x, centred on its axis, so a string of them can be tilted link by link. */
export function link(c: ScanCut, material: THREE.Material, len: number): THREE.Group {
  const g = new THREE.Group(), o = new THREE.Mesh(c.b.geo, material); o.userData.cut = c; o.userData.scan = true; o.castShadow = o.receiveShadow = true;
  const k = len / c.size[0]; o.scale.setScalar(k); o.position.y = -c.size[1] / 2 * k; g.add(o); return g;
}
