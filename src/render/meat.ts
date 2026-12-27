import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import type { Materials } from './materials';
import { Baker, type Baked } from './bake';
import { bifeBoneGeometry, meatFieldTexture, meatGeometry, sectionGeometry, sideFieldTexture } from './geo';
import { VACIO } from '../shared/vacio';
import { boneAt, fatAt, outline, type CutSpec } from '../shared/cuts';
import { LOOKS } from './looks';
import { meatScans, type Scan } from './meatscans';
import type { MeatSnap, VoxAnswer } from '../shared/protocol';
const { attribute, texture: rawTexture, texture3D: rawTexture3D, uv, vec2, vec3, vec4, float, mix, smoothstep, positionGeometry, positionLocal, normalLocal, normalGeometry, uniform, modelWorldMatrix, Fn, max, abs, step, length, positionWorld, sin, fract, floor, cross } = tsl;

/** A texture that changes from piece to piece: one binding, looked up in the piece that is being drawn. */
interface Slot { base: N; get: (v: MeatView) => THREE.Texture; }
/** One baker per family of cut and face, shared by the yard and the shop. */
interface FaceBaker { b: Baker; field: N; a: N; o: N; }
const bakers = new WeakMap<Materials, Map<string, FaceBaker>>();
const baker = (m: Materials, key: string, blank: THREE.Texture, recipe: (p: N, field: N, a: N, o: N) => ReturnType<ConstructorParameters<typeof Baker>[0]>): FaceBaker => {
  let l = bakers.get(m); if (!l) bakers.set(m, l = new Map()); let f = l.get(key); if (f) return f;
  const field = rawTexture(blank); field.mergeable = false; const a = uniform(new THREE.Vector2(1, 1)), o = uniform(new THREE.Vector2()); f = { b: new Baker((p) => recipe(p, field, a, o), blank), field, a, o }; l.set(key, f); return f;
};
const isSlot = (t: unknown): t is Slot => !!t && !(t as THREE.Texture).isTexture && 'base' in (t as object);
const owner = (o: THREE.Object3D | null): MeatView | undefined => o?.userData.meat as MeatView | undefined;
const sampler = (raw: (t: N, uv?: N) => N) => (t: THREE.Texture | Slot, q?: N): N => (isSlot(t) ? t.base.sample(q).onObjectUpdate(({ object }: { object: THREE.Object3D | null }) => { const v = owner(object); return v && t.get(v); }) : raw(t, q));
const texture = sampler(rawTexture), texture3D = sampler(rawTexture3D);
/** Per-piece number or vector. */
interface Val<T = number> { value: T; }
const val = <T>(value: T): N => ({ value } satisfies Val<T>);

/**
 * The materials of every piece in a scene. Built once: each graph takes seconds to turn into a shader, and a table full of meat used to do it for every piece and every pass.
 * What differs between pieces is read, when each one is drawn, from the MeatView in `object.userData.meat`.
 */
export interface MeatKit { skin: THREE.Material; section: THREE.Material; puddle: THREE.Material; knot: THREE.Material; string: THREE.Material; dish: THREE.Material; bone: THREE.Material; all: THREE.Material[]; }

/** Everything visible here is a function of solver output (skinA/skinB/voxels) and of the cut's own fat fields. */
export class MeatView {
  readonly group = new THREE.Group();           // world pose
  readonly body = new THREE.Group();            // flip + thickness offset
  private skinA: THREE.DataTexture; private skinB: THREE.DataTexture; private vox: THREE.Data3DTexture;
  private U: Record<string, N>;
  private shrink = val(1); private plump = val(1); private curl = val(0); private flipSign = val(1); private rug = val(0.4); private glow = val(0); private spillK = val(0); private spillX = val(0);
  /** Soft body, first mode only: droop away from the grip, along world down seen from the turning body, and the squash of a landing. */
  private hang = val(0); private gripX = val(0); private down = val(new THREE.Vector2(1, 0)); private squash = val(0);
  private cutX = val(10); private melt = val(0); private burst = val(0); private toast = val(0); private time!: N;
  readonly mesh: THREE.Mesh; private half: THREE.Mesh; private caps: THREE.Mesh[] = []; private rib: THREE.Mesh | null = null;
  private detail: [Baked, Baked]; private flank: Baked; readonly thickness: number;
  cutAmount = 0; private cutAt: number | null = null; readonly kit: MeatKit; private cutSide!: N; private sliceLo!: N; private sliceHi!: N; private slices: THREE.Group[] = [];

  constructor(renderer: THREE.WebGPURenderer, private mats: Materials, time: N, readonly spec: CutSpec = VACIO, kit?: MeatKit) {
    this.time = time; const { sw, sh, vx, vy, vz } = spec.res, look = LOOKS[spec.kind], yellow = spec.kind === 'vacio' || spec.kind === 'tira' || spec.kind === 'matambre' || spec.kind === 'bife' ? spec.fatHue : 0.35;
    const v2 = (x: number, y: number) => val(new THREE.Vector2(x, y)), v3 = (c: readonly number[]) => val(new THREE.Vector3(c[0], c[1], c[2])), hue = (c: readonly number[]) => v3([c[0]!, c[1]! * (1.05 - 0.14 * yellow), c[2]! * (1.22 - 0.63 * yellow)]);
    this.U = { size: v2(spec.length, spec.width), scale: v2(spec.length / 0.44, spec.width / 0.25), off: v2((spec.seed * 0.137) % 1 * (spec === VACIO ? 0 : 1), (spec.seed * 0.0731) % 1 * (spec === VACIO ? 0 : 1)), cell: v2(1 / sw, 1 / sh), casing: val(look.casing), bone: val(spec.bones ? look.bone : 0), relief: val(look.relief), cheese: val(spec.kind === 'provoleta' ? 1 : 0),
      rawM0: v3(look.rawM0), rawM1: v3(look.rawM1), rawF0: hue(look.rawF0), rawF1: hue(look.rawF1), sil: v3(look.sil), greyM0: v3(look.greyM0), greyM1: v3(look.greyM1), greyF0: v3(look.greyF0), greyF1: v3(look.greyF1), b1M: v3(look.b1M), b2M: v3(look.b2M), b1F: v3(look.b1F), b2F: v3(look.b2F),
      in0: v3(look.inside[0]), in1: v3(look.inside[1]), in2: v3(look.inside[2]), in3: v3(look.inside[3]), in4: v3(look.inside[4]), inF: v3(look.insideFat),
      scan: val(look.casing || spec.kind === 'provoleta' ? 0 : spec.kind === 'molleja' ? 0.45 : 1), fibre: val(spec.kind === 'vacio' || spec.kind === 'matambre' ? 1 : 0), gland: val(spec.kind === 'molleja' ? 1 : 0) };
    const mk = () => { const t = new THREE.DataTexture(new Uint8Array(sw * sh * 2 * 4), sw, sh * 2); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    this.skinA = mk(); this.skinB = mk();
    this.vox = new THREE.Data3DTexture(new Uint8Array(vx * vy * vz * 4), vx, vy, vz);
    this.vox.format = THREE.RGBAFormat; this.vox.minFilter = this.vox.magFilter = THREE.LinearFilter; this.vox.unpackAlignment = 1; this.vox.needsUpdate = true;
    const field = meatFieldTexture(spec); this.detail = [this.bakeFace(renderer, field, 0), this.bakeFace(renderer, field, 1)]; for (const d of this.detail) for (const x of [d.a, d.n]) x.wrapS = x.wrapT = THREE.MirroredRepeatWrapping; field.dispose(); this.flank = this.bakeSide(renderer);
    const small = spec.length < 0.25, { geo, maxT } = meatGeometry(spec, small ? 28 : 64, small ? 112 : 240); this.thickness = maxT; this.U.th = val(maxT);
    this.kit = kit ?? this.makeKit();
    this.mesh = this.part(geo, this.kit.skin); this.half = this.part(geo, this.kit.skin); this.half.userData.half = -1;
    for (const m of [this.mesh, this.half]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.body.add(m); }
    if (spec.kind === 'bife') { const r = this.rib = this.part(bifeBoneGeometry(spec), this.kit.bone); r.castShadow = r.receiveShadow = true; r.frustumCulled = false; this.body.add(r); }   // the rib is a part of its own: bone never browns like meat
    this.half.visible = false; this.group.add(this.body, this.puddle()); if (this.U.casing.value && spec.kind !== 'provoleta') this.knots(); if (spec.kind === 'provoleta') this.makeDish();
  }

  private part(g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh { const o = new THREE.Mesh(g, m); o.userData.meat = this; return o; }
  /** The shared graphs, written against a stand-in whose fields are nodes that look the real piece up at draw time. */
  private makeKit(): MeatKit {
    const live = (first: unknown, get: (v: MeatView) => unknown): N => (uniform(first as number) as N).onObjectUpdate(({ object }: { object: THREE.Object3D | null }) => { const v = owner(object); return v && get(v); });
    const T = Object.create(MeatView.prototype) as MeatView, W = T as unknown as Record<string, unknown>, self = this as unknown as Record<string, Val>;
    for (const k of ['shrink', 'plump', 'curl', 'flipSign', 'rug', 'glow', 'spillK', 'spillX', 'hang', 'gripX', 'down', 'squash', 'cutX', 'melt', 'burst', 'toast']) W[k] = live(self[k]!.value, (v) => (v as unknown as Record<string, Val>)[k]!.value);
    const U: Record<string, N> = {}; for (const k of Object.keys(this.U)) U[k] = live(this.U[k].value, (v) => v.U[k].value);
    const slot = (raw: (t: N) => N, get: Slot['get']): Slot => { const base = raw(get(this)); base.mergeable = false; return { base, get }; }, face = (i: 0 | 1) => ({ a: slot(rawTexture, (v) => v.detail[i].a), n: slot(rawTexture, (v) => v.detail[i].n) });
    Object.assign(W, { U, mats: this.mats, time: this.time, spec: this.spec, detail: [face(0), face(1)], flank: { a: slot(rawTexture, (v) => v.flank.a), n: slot(rawTexture, (v) => v.flank.n) }, skinA: slot(rawTexture, (v) => v.skinA), skinB: slot(rawTexture, (v) => v.skinB), vox: slot(rawTexture3D, (v) => v.vox), cutSide: (uniform(1) as N).onObjectUpdate(({ object }: { object: THREE.Object3D | null }) => (object?.userData.half as number | undefined) ?? 1), sliceLo: (uniform(-10) as N).onObjectUpdate(({ object }: { object: THREE.Object3D | null }) => (object?.userData.lo as number | undefined) ?? -10), sliceHi: (uniform(10) as N).onObjectUpdate(({ object }: { object: THREE.Object3D | null }) => (object?.userData.hi as number | undefined) ?? 10) });
    const [knot, string] = T.knotMats(), k = { skin: T.material(), section: T.section(), puddle: T.puddleMat(), knot, string, dish: T.dishMat(), bone: T.boneMat() }; return { ...k, all: Object.values(k) };
  }

  /** Per-face detail: muscle fibre bundles, silver skin, fat lobules. r=fat, g=fibre tone, b=membrane; normal from height. */
  private bakeFace(renderer: THREE.WebGPURenderer, field: THREE.DataTexture, face: 0 | 1): Baked {
    const t = this.mats.noise.tile, c = this.spec, up2 = (m: number) => Math.min(2048, Math.max(64, Math.round(m * 4650 / 64) * 64)), W = up2(c.length), H = up2(c.width);
    const kind = c.kind, family = kind === 'chorizo' || kind === 'morcilla' ? 'tripa' : kind === 'molleja' || kind === 'provoleta' || kind === 'bife' ? kind : 'fibra', bife = kind === 'bife';
    const B = baker(this.mats, family + face, field, (p0, fieldTex, S, O) => {
      const p = p0.mul(S).add(O), tx = (sx: number, sy: number, o = 0) => texture(t, vec2(p.x.mul(sx).add(o), p.y.mul(sy).add(o * 1.7)));
      if (kind === 'chorizo' || kind === 'morcilla') {
        // mince seen through a taut casing: soft fat specks, a fine web of wrinkles along the tube
        const f = fieldTex.sample(vec2(p0.x.add(tx(9, 6).r.sub(0.5).mul(0.03)), p0.y.add(tx(7, 9, 0.4).r.sub(0.5).mul(0.05)).add(face).mul(0.5))), sp = tx(26, 15, 0.2).r, meat = tx(17, 9, 0.6).r.mul(0.6).add(tx(48, 27, 0.1).r.mul(0.4)), fat = smoothstep(0.36, 0.70, f.g.add(sp.sub(0.5).mul(0.55))).mul(0.92);
        const wr = texture(t, vec2(p.x.mul(3.2), p.y.mul(34))).level(1.5).r, vein = smoothstep(0.050, 0.0, texture(t, vec2(p.x.mul(2.6).add(wr.mul(0.06)), p.y.mul(2.4))).b);
        return { albedo: vec3(fat, meat.sub(0.5).mul(1.7).add(0.5).clamp(0, 1), vein.mul(0.6)), rough: tx(12, 8).r, height: float(0.45).add(fat.mul(0.10)).add(wr.sub(0.5).mul(0.55)).add(meat.sub(0.5).mul(0.16)).add(vein.mul(0.10)) };
      }
      if (kind === 'molleja') {
        // lobules a few millimetres wide wrapped in a thin membrane
        const w = tx(3, 2, 0.3).ra.sub(0.5).mul(0.05), l1 = texture(t, vec2(p.x.mul(4.2).add(w.x), p.y.mul(2.6).add(w.y))).b, l2 = texture(t, vec2(p.x.mul(9.5).add(w.y), p.y.mul(5.8).add(w.x))).b, dome = smoothstep(0.0, 0.34, l1).mul(0.62).add(smoothstep(0.0, 0.30, l2).mul(0.30)), gr = smoothstep(0.10, 0.015, l1).max(smoothstep(0.07, 0.01, l2).mul(0.6));
        const f = fieldTex.sample(vec2(p0.x, p0.y.add(face).mul(0.5))), tone = tx(5, 3.4, 0.7).r, fine = tx(30, 18).r;
        return { albedo: vec3(smoothstep(0.35, 0.75, f.g.add(tone.sub(0.5).mul(0.5))).mul(0.8), dome.mul(0.55).add(tone.mul(0.4)).add(fine.sub(0.5).mul(0.2)).clamp(0, 1).mul(gr.mul(0.55).oneMinus()), smoothstep(0.52, 0.72, tx(2.4, 1.6, 0.45).r).mul(0.5)), rough: tone, height: dome.mul(0.95).add(fine.sub(0.5).mul(0.08)) };
      }
      if (kind === 'provoleta') {
        const fl = tx(13, 7.4, 0.3), big = tx(4, 2.3).r, herb = smoothstep(0.66, 0.72, fl.r).mul(smoothstep(0.50, 0.62, tx(5, 3, 0.8).r));
        return { albedo: vec3(big, tx(9, 5).r, herb), rough: big, height: float(0.5).add(big.sub(0.5).mul(0.30)).add(tx(28, 16).r.sub(0.5).mul(0.08)).add(herb.mul(0.10)) };
      }
      const n = (sx: number, sy: number, o = 0) => texture(t, vec2(p.x.mul(sx).add(o), p.y.mul(sy).add(o * 1.7)));
      const warp = n(1, 1).r.sub(0.5).mul(0.10).add(n(3, 2, 0.3).r.sub(0.5).mul(0.03));
      const q = vec2(p.x, p.y.add(warp)), nf = (sx: number, sy: number, o = 0) => texture(t, vec2(q.x.mul(sx).add(o), q.y.mul(sy).add(o * 1.7)));
      // coarse bundles (flank grain runs lengthwise, slightly oblique), then fibres, then fibrils
      const ob = q.y.add(q.x.mul(0.10));
      // a bife is sawn across the grain: the bundles show end-on, as a mosaic of small rounded cells, not as strands
      const K = bife ? [[6.5, 3.6], [15, 8.4], [30, 17], [56, 32]] : [[0.9, 7], [1.7, 17], [2.2, 36], [4, 62]];
      const b1 = texture(t, vec2(q.x.mul(K[0]![0]!), ob.mul(K[0]![1]!))).r, b2 = texture(t, vec2(q.x.mul(K[1]![0]!).add(0.3), ob.mul(K[1]![1]!))).r, b3 = texture(t, vec2(q.x.mul(K[2]![0]!).add(0.7), ob.mul(K[2]![1]!))).level(2.5).r, b4 = texture(t, vec2(q.x.mul(K[3]![0]!), ob.mul(K[3]![1]!))).level(3.2).r;
      const fibre = b1.mul(0.34).add(b2.mul(0.30)).add(b3.mul(0.22)).add(b4.mul(0.14)), groove = smoothstep(0.47, 0.36, b2.mul(0.6).add(b1.mul(0.4)));
      const f = fieldTex.sample(vec2(p0.x.add(n(6, 4).r.sub(0.5).mul(float(0.012).div(S.x))), p0.y.add(n(5, 6, 0.4).r.sub(0.5).mul(float(0.02).div(S.y))).add(face).mul(0.5)));
      const lob = n(3.2, 2.0, 0.2), lobF = n(8, 5, 0.1);
      // fat cap: torn, lobulated edges; thin fat lets the muscle show through
      const capD = f.r.mul(1.275).add(lob.r.sub(0.5).mul(0.75)).add(lobF.r.sub(0.5).mul(0.45)).add(b2.sub(0.5).mul(0.30));
      const ribF = fieldTex.sample(vec2(p0.x, p0.y.clamp(0.06, 0.94).add(face).mul(0.5))).a, cap = smoothstep(0.74, 1.02, capD.add(n(19, 13, 0.3).r.sub(0.5).mul(0.22)).add(smoothstep(0.35, 0.85, ribF).mul(0.28).sub(ribF.greaterThan(0.001).select(float(0.16), float(0))))).mul(bife ? 1 : face)   /* over a rack the fat follows the ribs in bands */   /* the cap lies in islands with the muscle between them */, marb = smoothstep(0.40, 0.72, f.g.add(b3.sub(0.5).mul(0.7))).mul(bife ? 0.75 : face ? 0.50 : 0.70);
      const fat = max(cap, marb), sil = f.b.mul(smoothstep(0.38, 0.62, n(1.6, 1.3, 0.55).r.add(b1.sub(0.5).mul(0.5)))).mul(1 - face);
      const web = texture(t, vec2(q.x.mul(5).add(lob.r.mul(0.35)), ob.mul(11).add(lob.r.mul(0.5)))).a, cells = texture(t, vec2(p.x.mul(4.4).add(lob.r.mul(0.10)), p.y.mul(2.7).add(lobF.r.mul(0.08)))).b, cells2 = texture(t, vec2(p.x.mul(9.5).add(lobF.r.mul(0.10)), p.y.mul(5.9))).b, grains = smoothstep(-0.05, 0.55, cells.add(n(13, 8, 0.8).r.sub(0.5).mul(0.25))).mul(0.62).add(smoothstep(-0.05, 0.60, cells2.add(n(21, 13, 0.3).r.sub(0.5).mul(0.25))).mul(0.38)), lobe = n(4.5, 3.4, 0.6).r.mul(0.24).add(n(11, 8, 0.2).r.mul(0.14)).add(web.mul(0.08)).add(b3.mul(0.05)).add(grains.mul(0.44)).add(n(38, 23, 0.5).r.mul(0.05));   /* the cap is a mass of lobules a centimetre or two across, each a little dome in its web of membrane */
      const vein = smoothstep(0.022, 0.004, texture(t, vec2(p.x.mul(1.35).add(lob.r.mul(0.16)), p.y.mul(0.9).add(lobF.r.mul(0.05)).add(0.37))).b).mul(smoothstep(0.50, 0.60, n(1.4, 1.1, 0.8).r)).mul(cap), rib = fieldTex.sample(vec2(p0.x, p0.y.clamp(0.06, 0.94).add(face).mul(0.5))).a.mul(1 - face), ridge = smoothstep(0.42, 0.85, rib);
      const hM = fibre.mul(0.75).sub(groove.mul(0.30)).add(n(24, 14).r.mul(0.10)).add(n(46, 27).r.mul(0.08)).add(ridge.mul(0.55)), hF = float(0.22).add(lobe.mul(0.95)).add(cap.mul(0.24)).sub(vein.mul(0.05));
      return { albedo: vec3(fat.mul(vein.mul(0.55).oneMinus()), fibre.sub(0.5).mul(1.9).add(0.5).clamp(0, 1).mul(groove.mul(0.45).oneMinus()), sil.max(ridge.mul(0.75))), rough: smoothstep(0.30, 0.72, lobe), metal: rib, height: mix(mix(hM, float(0.5).add(fibre.sub(0.5).mul(0.25)), sil.mul(0.7)), hF, fat) };
    });
    B.field.value = field; B.a.value.set(c.length / 0.44, c.width / 0.25); B.o.value.copy(this.U.off.value as THREE.Vector2).multiplyScalar(face + 1); return B.b.run(renderer, W, H, [c.length, c.width], 0.0020);
  }

  /** The flank unrolled: what a side view shows of a cut, which the two faces cannot. a = fat, fibre tone, bone; alpha = running juice, on bone the marrow (0 = shell, 0.3 to 1 = its sponge); n.a = silver skin. */
  private bakeSide(renderer: THREE.WebGPURenderer): Baked {
    const c = this.spec, t = this.mats.noise.tile, fine = this.mats.noise.fine, per = 2 * (c.length + c.width) * (c.bones ? 0.95 : 0.86), T = c.thickness, plain = !(c.bones || c.kind === 'vacio' || c.kind === 'matambre' || c.kind === 'bife'), field = plain ? null : sideFieldTexture(c);
    const blank = field ?? t, B = baker(this.mats, plain ? 'liso' : c.bones ? 'costillar' : 'costado', blank, (p, fieldTex, A) => {
      if (plain) return { albedo: vec3(0), rough: float(0.5), height: float(0.5) };
      const M = p.mul(A), n = (k: number, kx = 1, o = 0) => texture(t, M.mul(vec2(k * kx, k)).add(vec2(o, o * 1.7))), w = n(26, 1, 0.3).ra.sub(0.5), F = fieldTex.sample(p.add(w.mul(vec2(0.0035, 0.0030).div(A)))), F0 = fieldTex.sample(p);
      // grain: long strands where the muscle runs along the flank, a mosaic of cut bundles where the saw went across it
      const y = M.y.add(n(9).r.sub(0.5).mul(0.006)), st = texture(t, vec2(M.x.mul(5), y.mul(95))).level(1).r.mul(0.55).add(texture(t, vec2(M.x.mul(9), y.mul(230))).level(1.5).r.mul(0.45)), ob = M.x.mul(0.8).add(M.y.mul(0.6)), rib = texture(t, vec2(ob.mul(150), M.y.mul(0.8).sub(M.x.mul(0.6)).mul(14))).level(1).r;
      const cells = n(17, 0.8, 0.13), cells2 = n(34, 0.8, 0.41), mosaic = smoothstep(0.0, 0.16, cells.b.add(n(60).r.sub(0.5).mul(0.10))).mul(0.16).add(smoothstep(0.0, 0.30, cells2.b).mul(0.10)).add(n(34, 0.55, 0.41).r.mul(0.40)).add(n(95, 0.5, 0.2).r.mul(0.34)), fib = c.bones ? mix(mosaic, rib, F.a.mul(1.8).clamp(0, 1)) : mix(mosaic, st, F.a);
      const lob = n(48, 0.8, 0.6), fat = smoothstep(0.36, 0.60, F.r.add(n(60, 0.6, 0.2).r.sub(0.5).mul(0.55)).add(fib.sub(0.5).mul(0.25))).max(smoothstep(0.60, 0.74, texture(t, vec2(M.x.mul(13), M.y.mul(30)).add(0.77)).r.add(n(70, 0.5, 0.9).r.sub(0.5).mul(0.25))).mul(0.55)), be = F0.g.mul(2).add(n(70).r.sub(0.5).mul(0.10)), bone = smoothstep(1.06, 0.94, be.add(n(30, 1, 0.2).r.sub(0.5).mul(0.16))), marrow = smoothstep(0.90, 0.74, be.add(n(24, 1, 0.7).r.sub(0.5).mul(0.30)).add(n(75, 1, 0.3).r.sub(0.5).mul(0.24)));
      const spong = smoothstep(0.12, 0.40, n(62, 1, 0.11).g.add(texture(fine, M.mul(7)).r.sub(0.5).mul(0.75)).add(n(20, 1, 0.9).r.sub(0.5).mul(0.4))), saw = texture(t, vec2(M.x.mul(4).add(M.y.mul(1.5)), M.y.mul(60))).level(2).r.sub(0.5), run = smoothstep(0.52, 0.70, texture(t, vec2(M.x.mul(11), M.y.mul(1.1))).r.add(n(30).r.sub(0.5).mul(0.25)));
      const hM = float(0.40).add(fib.sub(0.5).mul(0.42)), hF = float(0.56).add(lob.r.sub(0.5).mul(0.40)).add(n(110, 0.7).r.sub(0.5).mul(0.10)), hB = float(0.62).sub(marrow.mul(0.10)).add(marrow.mul(spong.sub(0.5)).mul(0.22)).add(n(90, 1, 0.5).r.sub(0.5).mul(0.08));
      return { albedo: vec3(fat.mul(bone.oneMinus()), fib.sub(0.5).mul(1.7).add(0.5).clamp(0, 1), bone), rough: mix(run, marrow.mul(spong.mul(0.7).add(0.3)), bone), metal: F.b.mul(bone.oneMinus()), height: mix(mix(hM, hF, fat), hB, bone).add(saw.mul(c.bones ? 0.16 : 0)).add(run.mul(0.06)) };
    });
    B.field.value = blank; B.a.value.set(per, T); const b = B.b.run(renderer, plain ? 16 : 2048, plain ? 16 : 128, [per, T], 0.0016);
    b.n.wrapT = b.a.wrapT = THREE.ClampToEdgeWrapping; field?.dispose(); return b;
  }
  /** Twisted ends tied with cotton string. */
  private ends: THREE.Group[] = []; private dish: THREE.Group | null = null;
  private knotMats(): [THREE.Material, THREE.Material] { const m = this.mats; return [m.make({ color: mix(this.U.rawM1, this.U.b2M, this.toast), rough: float(0.45), coat: float(0.5), coatRough: float(0.22) }), m.make({ color: mix(vec3(0.62, 0.57, 0.47), vec3(0.10, 0.060, 0.032), this.toast.mul(texture(m.noise.tile, positionGeometry.xy.mul(40)).r.add(0.4)).clamp(0, 1)), rough: float(0.95) })]; }
  private knots(): void {
    const { knot: skin, string: str } = this.kit;
    const R = this.spec.thickness * 0.5, pinch = new THREE.LatheGeometry([[0.55, -0.010], [0.36, -0.004], [0.17, 0.0005], [0.10, 0.003], [0.13, 0.006], [0.19, 0.0105], [0.15, 0.0135], [0.0, 0.0125]].map(([r, y]) => new THREE.Vector2(r! * R, y!)), 14); { const P = pinch.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const a = Math.atan2(P.getZ(i), P.getX(i)), y = P.getY(i), k = 1 + (y > 0 ? 0.35 : 0.14) * Math.sin(a * 5 + y * 260); P.setXYZ(i, P.getX(i) * k, y, P.getZ(i) * k * (y > 0.004 ? 0.55 : 1)); } pinch.computeVertexNormals(); }
    for (const s of [-1, 1]) {
      const g = new THREE.Group(), a = this.part(pinch, skin); g.add(a); for (const y of [0.0022, 0.0040]) { const r = this.part(new THREE.TorusGeometry(R * 0.15, 0.00085, 6, 18).rotateX(Math.PI / 2), str); r.position.y = y; r.rotation.z = (y - 0.003) * 90; g.add(r); }
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(R * 0.15, 0.003, 0), new THREE.Vector3(R * 0.32, 0.008, 0.003), new THREE.Vector3(R * 0.5, 0.014, -0.002 * s), new THREE.Vector3(R * 0.42, 0.022, 0.002)]); g.add(this.part(new THREE.TubeGeometry(c, 14, 0.0007, 5), str));
      g.rotation.z = -s * Math.PI / 2; g.traverse((o) => { o.castShadow = o.receiveShadow = true; }); this.ends.push(g); this.body.add(g);
    }
  }
  /** The rib of a bife con hueso: ivory compact bone round a red, spongy core on its sawn faces, a pinkish skin with dark blood marks on its rounded outside. Heat only darkens its edges a little. */
  private boneMat(): THREE.Material {
    const U = this.U, m = this.mats, t = m.noise.tile, bq = attribute('bq', 'vec3'), p = positionGeometry, L = U.size.x, part = bq.z, sawn = smoothstep(0.5, 0.9, part), end = smoothstep(1.5, 1.9, part);
    // distance in metres to the rim of a sawn face: across it from the attribute, along it to the two sawn ends
    const toEnd = L.mul(0.4625).sub(abs(p.x.sub(L.mul(0.0225)))), rimM = mix(bq.y.mul(0.0085).min(toEnd), bq.y.mul(0.0075), end).toVar();
    const n1 = texture(t, p.xz.mul(vec2(9, 21)).add(p.y.mul(3))).r, n2 = texture(t, p.xz.mul(vec2(37, 61)).add(p.y.mul(9))), n3 = texture(t, vec2(p.x.mul(140), p.y.mul(180).add(p.z.mul(140))));
    const core = sawn.mul(smoothstep(0.0016, 0.0036, rimM.add(n1.sub(0.5).mul(0.0012)))).toVar(), spong = smoothstep(0.30, 0.62, n3.g.add(n2.r.sub(0.5).mul(0.5))).toVar();   // trabecular lattice: pale struts round red marrow
    const toast = this.toast, ivory = mix(vec3(0.60, 0.51, 0.385), vec3(0.70, 0.62, 0.50), n2.g.mul(0.8).add(n1.mul(0.2))), skin = mix(vec3(0.56, 0.42, 0.34), vec3(0.64, 0.53, 0.43), n1);
    const blood = smoothstep(0.58, 0.70, texture(t, p.xz.mul(vec2(3.1, 7.3)).add(0.37)).r.add(n2.r.sub(0.5).mul(0.3))).mul(sawn.oneMinus());
    // the membrane and scraps of meat on the outside of the rib sear with the steak: brown, darkest at the top edge; the sawn faces stay ivory
    const seared = mix(vec3(0.20, 0.095, 0.045), vec3(0.085, 0.038, 0.020), smoothstep(0.35, 0.95, p.y.mul(28).add(n1.sub(0.5).mul(0.3)))).mul(mix(float(0.8), 1.2, n2.r));
    // the face that lay against the muscle carries meat torn off with it: red raw, browned once cooked, like the rim of each sawn face
    const torn = sawn.mul(smoothstep(0.16, 0.02, bq.y.add(n1.sub(0.5).mul(0.06)))).mul(end.oneMinus()), scrap = mix(vec3(0.30, 0.05, 0.045), seared.mul(1.3), toast);
    const shell = mix(mix(mix(skin.mul(mix(vec3(1, 1, 1), vec3(0.30, 0.09, 0.11), blood.mul(0.75))), seared, toast.mul(0.92)), ivory, sawn), scrap, torn.mul(0.9));
    const marrow = mix(mix(vec3(0.36, 0.085, 0.065), vec3(0.20, 0.105, 0.060), toast), mix(vec3(0.60, 0.46, 0.34), vec3(0.50, 0.38, 0.26), toast), spong);
    // only the very edges and the corners darken over the coals; the bone stays bone
    const edge = sawn.mul(smoothstep(0.0040, 0.0, rimM)).max(sawn.oneMinus().mul(smoothstep(0.35, 0.85, abs(normalGeometry.y)))).mul(n1.mul(0.6).add(0.6)).clamp(0, 1);
    const col = mix(shell, marrow, core).mul(mix(vec3(1, 1, 1), vec3(0.62, 0.47, 0.33), toast.mul(edge).mul(0.75))).mul(mix(float(1), 0.88, toast.mul(0.4)));
    const f = m.box(positionWorld, tsl.normalWorld), bump = vec2(spong.sub(0.5).mul(core).mul(1.1).add(n2.r.sub(0.5).mul(0.25)), n3.r.sub(0.5).mul(core).mul(0.9).add(n1.sub(0.5).mul(0.2))), nW = m.perturb(tsl.normalWorld, f.T, f.B, bump);
    const mat = m.make({ color: col, rough: mix(float(0.42), 0.62, core.mul(spong.oneMinus())).add(toast.mul(0.12)), normalW: nW, coat: mix(float(0.40), 0.10, toast).mul(core.mul(0.4).oneMinus()), coatRough: float(0.25), wrap: float(0.18), ao: mix(float(0.75), 1, spong.max(core.oneMinus())) }) as N;
    // follows the meat: the same plumping, curl and droop; as the muscle shrinks it pulls in toward the rib, which keeps its own size
    const r = p.xz.div(U.size.mul(0.5)), r2 = r.x.mul(r.x).mul(0.8).add(r.y.mul(r.y).mul(0.55));
    mat.positionNode = this.soft(vec3(p.x, p.y.mul(this.plump).add(r2.mul(r2).mul(this.curl).mul(this.flipSign)), p.z.add(this.shrink.oneMinus().mul(U.size.y).mul(0.5))));
    return mat as THREE.Material;
  }
  /** Cast-iron provoletera with two lugs. The cheese turns over inside it; the dish stays put. */
  private dishMat(): THREE.Material {
    const m = this.mats, R = this.U.size.x.mul(0.5).add(0.006);
    const p = positionGeometry, t = m.noise.tile, gr = texture(t, p.xz.mul(26)).r, big = texture(t, p.xz.mul(4).add(p.y.mul(3))).r, inside = smoothstep(R.add(0.0045), R.add(0.002), length(p.xz)).mul(smoothstep(0.003, 0.0045, p.y)), oil = inside.mul(smoothstep(0.35, 0.6, big)), f = m.box(positionWorld, tsl.normalWorld);
    return m.make({ color: mix(vec3(0.030, 0.027, 0.025), vec3(0.075, 0.062, 0.052), gr.mul(big).mul(1.8).clamp(0, 1)).mul(oil.mul(0.45).oneMinus()), rough: mix(float(0.62), 0.24, oil).add(gr.sub(0.5).mul(0.25)), metal: float(0.35), normalW: m.perturb(tsl.normalWorld, f.T, f.B, vec2(gr.sub(texture(t, p.xz.mul(26).add(vec2(0.006, 0))).r), gr.sub(texture(t, p.xz.mul(26).add(vec2(0, 0.006))).r)).mul(2.2)) });
  }
  private makeDish(): void {
    const iron = this.kit.dish, R = this.spec.length * 0.5 + 0.006, g = new THREE.Group(), pts = [[0, 0.0045], [R - 0.004, 0.0045], [R + 0.001, 0.007], [R + 0.004, 0.022], [R + 0.0055, 0.0235], [R + 0.008, 0.022], [R + 0.005, 0.004], [R - 0.001, 0], [0, 0]].map(([r, y]) => new THREE.Vector2(r!, y!));
    const add = (o: THREE.BufferGeometry, x = 0, y = 0) => { const q = this.part(o, iron); q.position.set(x, y, 0); q.castShadow = q.receiveShadow = true; g.add(q); };
    add(new THREE.LatheGeometry(pts, 72)); for (const s of [-1, 1]) add(new THREE.TorusGeometry(0.013, 0.0038, 10, 24, Math.PI).rotateX(Math.PI / 2).rotateY(s > 0 ? -Math.PI / 2 : Math.PI / 2).scale(1.1, 0.8, 1.35), s * (R + 0.005), 0.019);
    this.dish = g; this.group.add(g);
  }
  dispose(): void { this.group.removeFromParent(); this.setCut(null); this.group.traverse((o) => { const q = o as THREE.Mesh; if (q.isMesh && !q.userData.scan) q.geometry.dispose(); }); for (const d of [...this.detail, this.flank]) d.dispose(); this.skinA.dispose(); this.skinB.dispose(); this.vox.dispose(); }

  /** Juice left on the board: seeps while resting, runs when cut. Spreads by raising the level of a noise field. */
  private puddleMat(): THREE.Material {
    const t = this.mats.noise.tile, p = positionGeometry, d = vec2(p.x.sub(this.spillX).div(0.150), p.z.sub(0.012).div(0.125)).length();
    const f = this.spillK.mul(1.15).sub(d).add(texture(t, vec2(p.x.mul(1.7), p.z.mul(1.7))).level(3).r.sub(0.5).mul(0.95)).add(texture(t, vec2(p.x.mul(5), p.z.mul(9))).level(3).r.sub(0.5).mul(0.35)).toVar();
    const film = smoothstep(0.0, 0.06, f), rimJ = smoothstep(0.09, 0.02, f), deep = smoothstep(0.05, 0.45, f).max(rimJ.mul(0.45)).toVar(), m = this.mats.make({ color: mix(vec3(0.150, 0.034, 0.015), vec3(0.060, 0.007, 0.004), deep), rough: float(0.20), opacity: film.mul(mix(float(0.50), 0.88, deep)).mul(step(0.01, this.spillK)), coat: film, coatRough: float(0.04), normalW: tsl.normalWorld.add(vec3(texture(t, p.xz.mul(6)).level(2).r.sub(0.5).mul(0.25), 0, texture(t, p.zx.mul(6)).level(2).r.sub(0.5).mul(0.25)).mul(rimJ.mul(3).add(0.4))).normalize() }) as THREE.Material;
    m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; return m;
  }
  private puddle(): THREE.Mesh {
    const g = new THREE.PlaneGeometry(0.44, 0.30).rotateX(-Math.PI / 2), o = this.part(g, this.kit.puddle); o.position.y = 0.0004; o.receiveShadow = true; o.renderOrder = 1; return o;
  }
  /** 0 = clean board, 1 = the juice that should have stayed inside. */
  spill(k: number): void { this.spillK.value = k; this.spillX.value = (this.cutAt ?? 0.03) * (this.shrink.value as number); }
  /** Bulge of a face in metres at local (x,z): slack muscle when raw, tight lumps and cross-grain puckers once it has contracted. Looks only; the solver keeps its own thickness. */
  private bulge(x: N, z: N, face: N): N {
    const t = this.mats.noise.tile, o = face.mul(0.41).add(0.13), n = (sx: number, sz: number, k: number, l: number) => texture(t, vec2(x.mul(sx).add(o.mul(k)), z.mul(sz).add(o.mul(k + 1)))).level(l).r.sub(0.5);
    const pucker = n(5.2, 1.9, 2, 3.4), lump = n(1.9, 2.6, 1, 3.0), cord = n(0.9, 6.5, 3, 3.2);
    return lump.mul(0.020).add(cord.mul(0.006)).add(pucker.mul(0.011).mul(this.rug.mul(this.rug).min(1.4))).mul(this.rug.mul(0.65).add(0.35)).mul(this.U.relief);
  }
  /** Same offset for skin and cut face, so the section always meets the rim. */
  private lumpy(p: N): N {
    const t = this.mats.noise.tile, w = p.y.div(this.U.th).clamp(0, 1), r = p.xz.div(this.U.size.mul(0.5)), e = smoothstep(0.35, 1.0, r.x.mul(r.x).add(r.y.mul(r.y)).sqrt());
    const j = texture(t, vec2(p.x.mul(1.1).add(0.61), p.z.mul(1.1).add(0.17))).level(4).ra.sub(0.5).add(texture(t, vec2(p.x.mul(3.1), p.z.mul(3.1))).level(4).ra.sub(0.5).mul(0.28)).mul(e).mul(0.022).mul(this.rug.mul(0.5).add(0.5)).mul(this.U.relief).mul(this.U.bone.mul(0.93).oneMinus());
    return vec3(p.x.add(j.x), p.y.add(this.bulge(p.x, p.z, float(1)).mul(w)).sub(this.bulge(p.x, p.z, float(0)).mul(w.oneMinus())), p.z.add(j.y));
  }
  private deform(): N {
    const p = this.lumpy(positionGeometry).toVar(), r = p.xz.div(this.U.size.mul(0.5)), r2 = r.x.mul(r.x).mul(0.8).add(r.y.mul(r.y).mul(0.55));
    const U = this.U, up = p.y.div(U.th).clamp(0, 1), sink = this.crack(positionGeometry.x, positionGeometry.z, float(0)).mul(smoothstep(0.55, 0.9, up)).mul(0.0050), m = this.melt.mul(U.cheese), slump = m.mul(up.mul(up)).mul(0.42), run = this.shrink.mul(m.mul(up.oneMinus()).mul(0.09).add(1));
    return this.soft(vec3(p.x.mul(run), p.y.mul(this.plump).mul(slump.oneMinus()).sub(sink).add(r2.mul(r2).mul(this.curl).mul(this.flipSign)), p.z.mul(run)));
  }
  private soft(p: N): N {
    const d = abs(p.x.sub(this.gripX)), drop = d.mul(d).div(d.add(0.08)).mul(this.hang), wide = this.squash.mul(0.45).add(1);
    return vec3(p.x.mul(wide), p.y.mul(this.squash.oneMinus()).sub(drop.mul(this.down.x)), p.z.mul(wide).sub(drop.mul(this.down.y)));
  }
  /** `hang` = how far it droops per metre from the tongs, `grip` = where they hold it, `squash` 0..0.3. */
  flex(hang: number, grip: number, squash: number): void {
    this.hang.value = hang; this.gripX.value = grip; this.squash.value = squash; const a = -this.body.rotation.x; (this.down.value as THREE.Vector2).set(Math.cos(a), Math.sin(a));
    this.ends.forEach((g, i) => { const d = Math.abs(g.position.x - grip), k = (d * d) / (d + 0.08) * hang; g.position.y = this.spec.thickness * 0.46 - k * Math.cos(a); g.position.z = -k * Math.sin(a); void i; });
  }
  /** 0..1 inside the split of a burst sausage. */
  private crack(x: N, z: N, rag: N): N {
    const t = this.mats.noise.tile, k = x.div(this.U.size.x), w = texture(t, vec2(x.mul(5).add(this.U.off.x), 0.31)).level(2).r.sub(0.5), half = this.burst.mul(0.0062).mul(float(1).sub(k.mul(2.9).pow(2))).max(0).mul(w.add(1)), d = abs(z.add(w.mul(0.010)).add(this.U.size.y.mul(0.06)));
    return smoothstep(half.add(0.0003), half.mul(0.45), d.add(rag.mul(half))).mul(step(0.0005, half)).mul(this.U.casing);
  }

  private material(): THREE.Material {
    const U = this.U, face = attribute('face', 'float'), rim = attribute('rim', 'float'), q0 = uv(), t = this.mats.noise.tile, vol = this.mats.noise.vol;
    // The sides are steep in the uv plane, so detail unrolls outward by the height lost (mirrored past the bake's edge): no stretched streaks on the rim.
    const isF = face.greaterThan(0.5), drop = isF.select(U.th.sub(positionGeometry.y), positionGeometry.y).max(0), q = q0.add(normalGeometry.xz.mul(drop).mul(0.9).div(U.size)).toVar(), Q = q.mul(U.scale).add(U.off).toVar(), D = this.detail, pick = (k: 'a' | 'n') => mix(texture(D[0][k], q), texture(D[1][k], q), isF.select(float(1), float(0)));
    const sd = attribute('side', 'vec3'), wall = sd.z.toVar(), hSide = sd.y, sq = vec2(sd.x, sd.y.clamp(0.02, 0.98)), sa = texture(this.flank.a, sq).toVar(), sn = texture(this.flank.n, sq).toVar();
    const boneMask = smoothstep(0.35, 0.65, sa.b.mul(sa.b)).mul(wall);
    const da = pick('a'), dn = pick('n'), fat = mix(da.r.mul(da.r).mul(isF.select(smoothstep(0.62, 0.40, rim.add(texture(t, Q.mul(vec2(9, 5))).r.sub(0.5).mul(0.35))), float(1))), sa.r.mul(sa.r), wall).toVar(), fib = mix(da.g.mul(da.g), mix(float(0.30), sa.g.mul(sa.g), 0.45), wall).toVar(), sil = mix(da.b.mul(da.b), sn.a, wall), lobe = mix(da.a, sn.b.mul(1.2).sub(0.1).clamp(0, 1), wall), hgt = mix(dn.b, sn.b, wall), lowF = isF.select(float(1), float(0));
    // solver fields, with a hair of domain warp so the 2 mm cells never read as a grid
    const wq = q0.add(texture(t, Q.mul(5)).ra.sub(0.5).mul(vec2(0.0026, 0.0025)).div(U.size)), at = vec2(wq.x, wq.y.clamp(0.004, 0.996).add(lowF).mul(0.5)), mq = vec2(q0.x.add(texture(t, Q.mul(9)).r.sub(0.5).mul(U.size.x.reciprocal().mul(0.001))), q0.y.clamp(0.004, 0.996).add(lowF).mul(0.5));
    const sm = (tx: N, c: N) => { const o = U.cell.mul(vec2(0.6, 0.3)); return texture(tx, c.add(o)).add(texture(tx, c.sub(o))).add(texture(tx, c.add(vec2(o.x, o.y.negate())))).add(texture(tx, c.add(vec2(o.x.negate(), o.y)))).mul(0.25); };
    // the flank belongs half to each face: what the solver knows about both is blended by height
    const other = at.add(vec2(0, isF.select(float(-0.5), float(0.5)))), share = isF.select(smoothstep(0.80, 0.20, hSide), smoothstep(0.20, 0.80, hSide)).mul(wall), A = mix(sm(this.skinA, at), texture(this.skinA, other), share).toVar(), B = mix(sm(this.skinB, at), texture(this.skinB, other), share).toVar(), low = mix(hSide.oneMinus(), hSide, this.flipSign.mul(0.5).add(0.5)), runs = sa.a.mul(wall).mul(U.bone.mul(boneMask).oneMinus()).toVar(), mark = texture(this.skinB, mq.add(vec2(U.cell.x.mul(1.6), 0))).b.add(texture(this.skinB, mq.sub(vec2(U.cell.x.mul(1.6), 0))).b).add(texture(this.skinB, mq).b).div(3).toVar(), cA = texture(this.skinA, mq);
    const tMax = A.r.mul(510), n1 = texture(t, Q.mul(vec2(3.1, 1.9))).r, n2 = texture(t, Q.mul(vec2(13, 8))), n3 = texture(t, Q.mul(vec2(41, 25)));
    // -------- photo-scan detail (meatscans.ts): each patch read twice at two scales, blended by a slow noise so its repeat never lines up --------
    const Pm = q.mul(U.size).add(U.off.mul(0.31)).toVar(), sMix = smoothstep(0.38, 0.62, texture(t, Pm.mul(vec2(5.3, 6.1)).add(0.21)).level(2).r).toVar(), SC = meatScans();
    const two = (s: Scan, k: 'c' | 'n'): N => mix(texture(s[k], Pm.div(s.tile)), texture(s[k], Pm.div(s.tile).mul(vec2(0.79, 0.83)).add(vec2(0.43, 0.71))), sMix);
    const ratio = (s: Scan, chroma: number): N => { const r = two(s, 'c').rgb.div(vec3(s.mean.x, s.mean.y, s.mean.z)), l = r.dot(vec3(0.2126, 0.7152, 0.0722)); return mix(vec3(l, l, l), r, chroma).clamp(0.2, 3.0).pow(vec3(0.8, 0.8, 0.8)); };
    const nrm = (s: Scan): N => two(s, 'n').xy.mul(2).sub(1);
    const kS = U.scan, leanR = mix(mix(ratio(SC.marmol, 0.55), ratio(SC.fibra, 0.55), U.fibre), ratio(SC.membrana, 0.7), smoothstep(0.05, 0.55, sil)).toVar(), fatR = ratio(SC.grasa, 0.45).toVar(); leanR.assign(mix(leanR, fatR.dot(vec3(0.2126, 0.7152, 0.0722)).mul(vec3(1, 1, 1)), U.gland));   /* sweetbread: lobules and membrane, no muscle grain */
    const crustR = ratio(SC.costra, 0.6).toVar();
    const scanN = mix(mix(nrm(SC.marmol), nrm(SC.fibra), U.fibre), nrm(SC.grasa), fat).mul(kS).toVar(), crustN = nrm(SC.costra).mul(kS).toVar(), one3 = vec3(1, 1, 1);
    const wet = A.g.max(smoothstep(0.25, 0.0, A.b).mul(0.40)).toVar(), brown = mix(A.b, cA.b, 0.5).max(sm(this.skinA, mix(at, vec2(0.5, lowF.add(0.5).mul(0.5)), 0.16)).b.mul(0.85).mul(smoothstep(0.05, 0.45, rim))).max(texture(this.skinA, other).b.max(A.b).mul(mix(float(0.62), 0.92, smoothstep(0.75, 0.0, low.add(n1.sub(0.5).mul(0.35))))).mul(wall)).max(texture(this.skinA, at).b.max(texture(this.skinA, other).b).mul(0.88).mul(wall)).toVar(), char = mix(A.a, cA.a, 0.6).toVar(), oil = B.r, bub = B.g, salt = B.a;
    // -------- colour ladder --------
    const rawM = mix(U.rawM0, U.rawM1, fib.sub(0.3).mul(0.45).add(n1.sub(0.5).mul(0.30)).add(0.42).clamp(0, 1)), rawF = mix(U.rawF0, U.rawF1, lobe.mul(0.9).add(n1.mul(0.4))).mul(mix(vec3(1, 1, 1), vec3(0.80, 0.47, 0.38), U.casing)).mul(mix(mix(vec3(0.80, 0.36, 0.30), vec3(1, 1, 1), U.casing.max(U.cheese)), vec3(1, 1, 1), smoothstep(0.40, 1.05, fat.mul(0.72).add(n2.r.mul(0.30)).add(lobe.mul(0.18)))));
    const silC = U.sil;
    const rawMs = rawM.mul(mix(one3, leanR, kS)), rawFs = rawF.mul(mix(one3, fatR, kS.mul(0.85))), lum = vec3(0.2126, 0.7152, 0.0722), lL = leanR.dot(lum), fL = fatR.dot(lum);
    // the photo decides the fine edge of the fat: flecks where the scanned lean is marbled, lean veins where the scanned fat is streaked; thin fat lets the red through
    const fatV = fat.mul(wall.mul(0.35).oneMinus()).add(smoothstep(1.55, 2.4, lL).mul(kS).mul(0.55).mul(fat.oneMinus())).sub(smoothstep(0.85, 0.45, fL).mul(kS).mul(0.45).mul(fat)).clamp(0, 1).toVar();
    const rawFt = mix(rawFs, rawMs.mul(2.0).add(rawFs.mul(0.3)), smoothstep(0.75, 0.15, fatV).mul(kS).mul(0.5));
    const raw = mix(mix(rawMs, mix(rawMs.mul(1.9), silC.mul(mix(one3, leanR, kS)), 0.45), sil.mul(0.55)), rawFt, smoothstep(0.22, 0.62, fatV));   /* the cap's edge is torn, not a pink wash: lean, then fat */   /* silver skin is a thin translucent film: the red shows through it */
    const den = smoothstep(48, 74, tMax.add(n1.sub(0.5).mul(16)).add(fib.sub(0.5).mul(8))).toVar();
    const greyM = mix(U.greyM0, U.greyM1, fib), greyF = mix(U.greyF0, U.greyF1, lobe);
    const cooked = mix(mix(greyM, mix(vec3(0.37, 0.25, 0.17), U.sil, U.cheese), sil.mul(U.cheese.mul(0.4).add(0.6)).mul(U.casing.mul(0.8).oneMinus())), greyF, fat);
    // browning is patchy: ridges, dry spots and thin fat colour first
    const bq = smoothstep(0.03, 0.66, brown), bn = bq.add(bq.mul(float(1.12).sub(bq)).mul(n1.sub(0.5).mul(0.7).add(n2.r.sub(0.5).mul(0.85)).add(n3.r.sub(0.5).mul(1.0)).add(hgt.sub(0.5).mul(mix(float(1.0), 0.15, wall))).add(fib.sub(0.4).mul(0.12)).add(lobe.sub(0.5).mul(fat).mul(0.9)).add(0.10))).clamp(0, 1).toVar();
    const { b1M, b2M, b1F, b2F } = U;
    const lad = (c0: N, c1: N, c2: N) => mix(mix(c0, c1, smoothstep(0.02, 0.48, bn)), c2, smoothstep(0.36, 0.96, bn));
    const dryS = smoothstep(0.45, 0.95, brown);
    const crustK = mix(one3, crustR.mul(crustR).mul(0.8).add(0.2), kS.mul(smoothstep(0.05, 0.6, bn))), brM = lad(cooked.mul(mix(one3, leanR.dot(vec3(0.2126, 0.7152, 0.0722)).mul(0.5).add(0.5).mul(one3), kS.mul(0.6))), mix(b1M, b1F, fat), mix(b2M, b2F, fat)).mul(crustK);
    const mk = smoothstep(0.49, 0.60, mark.add(n3.r.sub(0.5).mul(0.16)).add(n2.r.sub(0.5).mul(0.18)).add(n1.sub(0.5).mul(0.28)).add(hgt.sub(0.5).mul(0.25))).mul(smoothstep(0.10, 0.45, brown.add(mark.mul(0.35)))).mul(wall.oneMinus()).mul(mix(float(0.12), 1, smoothstep(0.38, 0.70, n1.add(n2.r.sub(0.5).mul(0.6)).add(hgt.sub(0.5).mul(0.5)).add(texture(t, Q.mul(vec2(0.9, 0.7)).add(0.37)).level(2).r.sub(0.5).mul(0.9))))).mul(smoothstep(0.25, 0.75, rim).oneMinus().mul(0.6).add(0.4)).toVar();   /* the bars only bite where the piece bore on them: thick parts in patches, thin flaps and edges hardly */   // bars touch unevenly: high spots sear, hollows barely mark
    // the crust blisters: 3-5 mm bubbles, dark in the creases between them
    const bpB = Q.mul(vec2(0.44, 0.25)), bl0 = this.bubbles(bpB.mul(265).add(1.7), 3), bl1 = this.bubbles(bpB.mul(470).add(5.1), 4), blOn = smoothstep(0.30, 0.75, bn).mul(smoothstep(0.42, 0.60, n1.mul(0.5).add(n2.r.mul(0.5)))).toVar();
    const blist = vec4(bl0.xy.mul(bl0.z).add(bl1.xy.mul(bl1.z).mul(0.7)).mul(blOn), 0, mix(float(1), bl0.z.max(bl1.z), blOn.mul(0.75))).toVar();
    const seared = mix(brM, mix(vec3(0.020, 0.0075, 0.0045), vec3(0.042, 0.0135, 0.006), fat), mk.mul(mix(float(0.80), crustR.dot(vec3(0.2126, 0.7152, 0.0722)).oneMinus().mul(0.9).add(0.55).clamp(0.3, 0.8), kS))).mul(blist.w.mul(0.5).add(0.5)).mul(mix(float(1), 0.42, smoothstep(0.60, 0.72, n2.r.add(n3.r.sub(0.5).mul(0.35))).mul(dryS)));
    const plate = texture(t, Q.mul(vec2(2.1, 1.25)).add(n2.ra.sub(0.5).mul(0.03))).b, chCrack = smoothstep(0.085, 0.020, plate.min(texture(t, Q.mul(vec2(5.2, 3.0)).add(n2.ra.sub(0.5).mul(0.02))).b.add(0.02))).toVar(); const ch = smoothstep(0.18, 0.80, char.add(char.mul(char.oneMinus()).mul(n2.r.sub(0.5).mul(2.2)))).toVar();
    // -------- sawn rib ends and the ridge under the membrane --------
    const bk = sa.b.mul(sa.b).mul(wall).mul(U.bone).toVar(), boneK = smoothstep(0.35, 0.65, bk).toVar(), core = smoothstep(0.08, 0.28, sa.a), spong = smoothstep(0.32, 0.90, sa.a);
    const boneC = mix(mix(vec3(0.62, 0.51, 0.385), vec3(0.47, 0.345, 0.215), den).mul(mix(float(0.86), 1.06, n2.r)), mix(mix(vec3(0.115, 0.012, 0.012), vec3(0.40, 0.120, 0.085), spong), mix(vec3(0.030, 0.011, 0.007), vec3(0.200, 0.098, 0.050), spong), den), core).mul(mix(float(1), 0.42, bn.mul(n1.add(0.35)).clamp(0, 1)));
    // -------- a sausage that split: a ragged crack along the top showing juicy mince --------
    const crk = this.crack(positionGeometry.x, positionGeometry.z, n2.r.sub(0.5).mul(0.35)).mul(face).toVar(), lipK = smoothstep(0.0, 0.5, crk).mul(smoothstep(1.0, 0.6, crk));
    let col = mix(mix(mix(mix(raw, seared, den.max(bq.mul(0.92))), boneC, boneK), mix(U.in3.mul(mix(float(0.45), 1.15, n2.g.mul(1.6).add(n3.r.sub(0.5)).clamp(0, 1))), U.inF, smoothstep(0.60, 0.74, n2.r)), smoothstep(0.45, 0.75, crk)).mul(lipK.mul(0.55).oneMinus()), mix(mix(vec3(0.0022, 0.0019, 0.0018), vec3(0.0075, 0.0062, 0.0056), n3.r), vec3(0.085, 0.080, 0.076), smoothstep(0.56, 0.72, n2.r.mul(0.7).add(n3.r.mul(0.3))).mul(smoothstep(0.35, 0.95, rim).mul(0.55).add(0.05))), ch.mul(chCrack.mul(0.75).oneMinus()));
    col = col.mul(mix(float(1), 0.72, oil.mul(0.6).add(wet.mul(0.25)).clamp(0, 1).mul(ch.oneMinus())));        // wet surfaces are darker
    col = col.mul(mix(float(1), 0.70, smoothstep(0.25, 0.75, den).mul(smoothstep(0.62, 0.30, bn)).mul(wall.oneMinus())));   // between the bar marks a crust still forms: no pale stripes
    // what melted and ran down the flank: darker, tacky, shining streaks
    const cooked1 = runs.mul(den).mul(smoothstep(0.05, 0.40, A.b.max(B.r))).toVar(); col = mix(col, col.mul(vec3(0.62, 0.40, 0.24)), cooked1.mul(0.40));
    // -------- wet film: juice beads, liquid fat, bubbles --------
    const pool = smoothstep(0.40, 0.66, n1.mul(0.45).add(n2.r.mul(0.35)).add(hgt.oneMinus().mul(0.35)).add(oil.mul(0.35)).sub(0.12)).toVar();
    const bp = Q.mul(vec2(0.44, 0.25)), cellA = this.bubbles(bp.mul(210), 0), cellB = this.bubbles(bp.mul(380).add(7.3), 1), act = bub.mul(den);
    const bA = cellA.z.mul(smoothstep(0.92, 0.35, cellA.w.add(act.oneMinus().mul(0.9)))), bB = cellB.z.mul(smoothstep(0.98, 0.35, cellB.w.add(act.oneMinus().mul(0.8))));
    const dryB = smoothstep(0.35, 0.9, brown).mul(den); const film = wet.mul(den.oneMinus()).mul(0.95).mul(pool.mul(0.55).add(0.45)).add(oil.mul(pool).mul(0.55)).add(bA.add(bB).mul(0.45)).add(wet.mul(den).mul(0.35).mul(pool)).add(dryB.mul(smoothstep(0.62, 0.80, pool)).mul(0.45)).mul(ch.mul(fat.mul(0.6).oneMinus()).oneMinus()).mul(dryB.mul(0.45).oneMinus()).max(U.casing.mul(mix(float(0.62), 0.40, dryB)).mul(ch.mul(0.8).oneMinus())).max(smoothstep(0.5, 0.9, crk).mul(0.9)).max(cooked1.mul(0.75)).max(U.cheese.mul(den).mul(0.55).mul(ch.oneMinus())).mul(boneK.mul(0.75).oneMinus()).clamp(0, 1).toVar();
    // salt: coarse parrillera crystals that sit proud, then dissolve as juice comes up
    const sc = this.bubbles(bp.mul(300).add(3.1), 2), crystal = sc.z.mul(step(sc.w, salt.mul(smoothstep(0.38, 0.68, n2.r.mul(0.6).add(n1.mul(0.45)))).mul(0.85).mul(den.mul(0.72).oneMinus()))).mul(step(0.01, salt)).toVar();
    col = mix(col, mix(vec3(0.74, 0.72, 0.69).mul(mix(float(1), 0.42, brown)), vec3(0.045, 0.036, 0.03), ch), crystal.mul(mix(float(0.92), 0.5, wet)));
    // -------- normals: low-frequency for diffuse (poor man's SSS), full detail on the coat --------
    const nL = normalLocal, up = face.mul(2).sub(1), T = cross(vec3(0, 0, 1).mul(up), nL).mul(up).normalize(), Bz = cross(nL, T).mul(-1);
    const relief = texture(this.mats.tex.stone.n, Q.mul(vec2(1.1, 0.62)).add(0.2)).xy, wr = texture(this.mats.tex.stone.n, Q.mul(vec2(3.7, 2.1))).xy.mul(1.3), dry = smoothstep(0.15, 0.9, brown).toVar();
    const E = 0.004, gx = positionGeometry.x, gz = positionGeometry.z, h0 = this.bulge(gx, gz, face), swell = vec2(this.bulge(gx.add(E), gz, face).sub(h0), this.bulge(gx, gz.add(E), face).sub(h0)).div(-E).mul(smoothstep(0.3, 0.8, abs(normalGeometry.y))).toVar();
    const base = swell.add(dn.xy.mul(mix(float(0.35), 1, smoothstep(0.45, 0.9, abs(normalGeometry.y))).mul(wall.oneMinus()).mul(dry.mul(0.55).oneMinus()).mul(den.mul(0.6).oneMinus())).add(relief.mul(wall.mul(0.75).oneMinus()).mul(den.mul(0.5).oneMinus()).mul(kS.mul(0.6).oneMinus())).add(scanN.mul(0.85).mul(den.mul(0.55).oneMinus()).mul(dry.mul(0.7).oneMinus()))), flank = smoothstep(0.55, 0.92, abs(normalGeometry.y)).toVar(), crust = wr.mul(dry.mul(0.95)).mul(flank).mul(kS.mul(0.5).oneMinus()).add(crustN.mul(dry).mul(1.3)), beads = cellA.xy.mul(bA).add(cellB.xy.mul(bB)).mul(0.9).mul(den.mul(0.8).add(0.2)).add(sc.xy.mul(crystal).mul(1.8));
    const Ts = cross(vec3(0, 1, 0), nL), sw = Ts.mul(sn.x).add(vec3(0, 1, 0).mul(sn.y)).mul(wall), pert = (v: N, soft: N = 1) => nL.add(vec3(1, 0, 0).mul(v.x)).add(vec3(0, 0, 1).mul(v.y)).add(sw.mul(soft)).normalize();
    const world = (n: N) => modelWorldMatrix.mul(vec4(n, 0)).xyz.normalize();
    const wax = fat.mul(U.casing.max(U.cheese).oneMinus()).mul(ch.oneMinus()).toVar(), nd = world(pert(base.mul(mix(float(0.75), 1.25, den)).mul(wax.mul(0.15).oneMinus()).add(crust).add(blist.xy.mul(0.42)).add(sc.xy.mul(crystal)).add(n3.ra.sub(0.5).mul(ch.mul(1.6).add(dry.mul(0.55)).add(0.16))).add(n2.ra.sub(0.5).mul(ch.mul(1.4))), wax.mul(0.55).oneMinus())), nc = world(pert(base.mul(mix(float(0.80), 1.15, den)).mul(pool.mul(0.45).oneMinus()).add(crust.mul(0.6)).add(blist.xy.mul(0.55)).add(n3.ra.sub(0.5).mul(0.42)).add(n2.ra.sub(0.5).mul(0.20)).add(beads)));
    void T; void Bz; void rim; void lipK; void vol; void rim; void abs; void sin; void positionLocal; void normalGeometry;
    // cheap subsurface: light that went into the meat comes back out red at grazing angles, more at thin edges and through fat; a crust stops it
    const fres = tsl.cameraPosition.sub(positionWorld).normalize().dot(tsl.normalWorld).clamp(0, 1).oneMinus(), sss = mix(vec3(0.20, 0.016, 0.012), vec3(0.24, 0.13, 0.065), fatV.max(U.cheese)).mul(fres.mul(fres).mul(0.8).add(0.06)).mul(smoothstep(0.2, 0.9, rim).mul(0.6).add(wall.mul(0.5)).add(0.25)).mul(den.mul(0.8).oneMinus()).mul(dry.oneMinus()).mul(U.casing.mul(0.6).oneMinus()).mul(0.20).toVar();
    const rough = mix(mix(mix(float(0.36), 0.40, fat), 0.58, dry), 0.93, ch).sub(oil.mul(0.12)).add(n3.r.sub(0.5).mul(0.14)).sub(crystal.mul(0.15));
    const m = this.mats.make({ color: col, rough, normalW: nd, coat: film.max(wax.mul(mix(float(0.55), 0.20, dry))).max(den.oneMinus().mul(0.32).mul(wall.mul(0.75).oneMinus())).max(den.mul(mix(float(0.22), 0.04, dry)).mul(ch.oneMinus())).mul(wall.mul(dry).mul(0.65).oneMinus()).mul(dry.mul(0.55).oneMinus()),   /* a dry browned flank does not mirror the sky */   /* raw meat is wet all over; a cooked crust keeps a film of rendered fat */ wrap: mix(float(0.14), 0.62, wax.mul(den.mul(0.5).oneMinus()).mul(wall.mul(0.7).oneMinus())), specTint: mix(vec3(1, 1, 1), vec3(0.42, 0.28, 0.17), den.mul(dry.max(0.55))).mul(ch.mul(0.80).oneMinus()), emissive: sss.add(vec3(3.2, 0.36, 0.02).mul(smoothstep(0.35, 0.95, chCrack).mul(smoothstep(0.6, 0.95, ch))).mul(this.glow).mul(smoothstep(0.58, 0.72, n1.mul(0.75).add(n2.r.mul(0.25)))).mul(smoothstep(0.10, 0.70, rim))), coatRough: mix(mix(mix(float(0.17), 0.21, U.casing), 0.13, oil.max(dryB.mul(0.6))), 0.34, wax.mul(film.oneMinus()).mul(0.8)).add(n2.r.sub(0.5).mul(0.14)).add(n3.r.sub(0.5).mul(0.10)), coatNormalW: nc,
      ao: mix(float(0.62), 1, smoothstep(0.15, 0.65, hgt.add(fat.mul(0.2)))) }) as N;
    m.positionNode = this.deform();
    m.maskNode = positionGeometry.x.sub(this.cutX).mul(this.cutSide).lessThan(0).and(positionGeometry.x.greaterThan(this.sliceLo)).and(positionGeometry.x.lessThan(this.sliceHi));
    return m as THREE.Material;
  }
  /** One jittered cell layer: xy = slope inside the dome, z = dome mask, w = random. Radius breathes with time for bubbles. */
  private bubbles(p: N, layer: number): N {
    return Fn(() => {
      const g = floor(p), f = fract(p), h = texture(this.mats.noise.tile, g.add(0.5 + layer * 37).div(512)).level(0), h2 = texture(this.mats.noise.tile, g.add(181.5 + layer * 11).div(512)).level(0);
      const rnd = fract(h.r.mul(91.7).add(h2.g.mul(47.3))), ph = fract(h2.r.mul(77.1).add(h.g.mul(13.7))), life = layer < 2 ? fract(this.time.mul(rnd.mul(0.9).add(0.7)).add(ph)) : float(0.7);
      const c = vec2(0.5).add(vec2(fract(h.g.mul(33.1)), fract(h2.g.mul(29.9))).sub(0.5).mul(0.42)), r = life.sqrt().mul(0.20).add(0.09).mul(rnd.mul(0.6).add(0.6)), d = f.sub(c), l = length(d).div(r);
      const alive = layer < 2 ? step(life, 0.93) : float(1);
      return vec4(d.div(r).mul(smoothstep(1.05, 0.75, l)), smoothstep(1.0, 0.82, l).mul(alive), rnd);
    })();
  }

  /** Cut face: colour comes from the maximum temperature each voxel ever reached and the juice it still holds. */
  private section(): THREE.Material {
    const U = this.U, q = uv(), t = this.mats.noise.tile, u = positionGeometry.x.div(U.size.x).add(0.5), X = q.x.mul(U.size.y), Y = q.y.mul(U.th), qn = vec2(X.div(0.25), Y.div(0.043)).add(U.off), n = texture(t, qn.mul(vec2(11, 2.4))), n2 = texture(t, qn.mul(vec2(38, 8)));
    const wf = texture(t, vec2(X.mul(5), Y.mul(5))).ra.sub(0.5), fa = X.mul(0.50).add(Y.mul(0.866)).add(wf.x.mul(0.003)), fb = X.mul(0.866).sub(Y.mul(0.50)).add(wf.y.mul(0.004));
    const bundle = texture(t, vec2(fb.mul(95), fa.mul(70))).level(1.2).r.mul(0.55).add(texture(t, vec2(fb.mul(41.3), fa.mul(33.7)).add(vec2(0.37, 0.61))).level(1.0).r.mul(0.45)), strand = texture(t, vec2(fb.mul(260), fa.mul(200))).level(0.8).r, gap = smoothstep(0.42, 0.33, bundle);   // cut across the grain: the bundles show as small rounded cells, not streaks
    const V = texture3D(this.vox, vec3(u, q.x, q.y).add(vec3(0, n.r.sub(0.5).mul(0.008), n2.r.sub(0.5).mul(0.010)))), T = V.r.mul(255).add(bundle.sub(0.5).mul(2.5)).add(n.r.sub(0.5).mul(3)), juice = V.g, fat = V.b;
    // bundles cut across the grain: rounded polygonal cells
    const lean = vec2(q.x.add(q.y.mul(0.055)), q.y), bun = texture(t, vec2(lean.x.mul(3.6), lean.y.mul(1.05))).r, fine = texture(t, vec2(lean.x.mul(10.5), lean.y.mul(2.9))).r, wav = (a: number, o: number) => q.y.sub(a).add(texture(t, vec2(q.x.mul(0.45).add(o), o)).r.sub(0.5).mul(0.42)).add(texture(t, vec2(q.x.mul(2.2).add(o), o)).r.sub(0.5).mul(0.09)).abs();
    const th = texture(t, vec2(q.x.mul(1.3), 0.7)).r, seam = smoothstep(0.022, 0.008, wav(0.34, 0.13)).mul(smoothstep(0.42, 0.56, th)).max(smoothstep(0.018, 0.006, wav(0.66, 0.57)).mul(smoothstep(0.56, 0.44, th))).max(smoothstep(0.010, 0.004, wav(0.50, 0.81)).mul(0.6));
    const raw = U.in0, rare = U.in1, med = U.in2, pink = U.in3, grey = U.in4, crust = vec3(0.085, 0.028, 0.012);
    let c = mix(raw, rare, smoothstep(38, 50, T)); c = mix(c, med, smoothstep(50, 58, T)); c = mix(c, pink, smoothstep(60, 72, T)); c = mix(c, grey, smoothstep(71, 86, T)); c = mix(c, vec3(0.19, 0.105, 0.062), smoothstep(84, 100, T)); c = mix(c, crust, smoothstep(112, 165, T));   // beef stays rosy to about 68 °C and turns grey toward the crust (the colour runs a little behind the peak temperature)
    { const SC = meatScans(), Pm = vec2(X, Y).add(U.off.mul(0.23)), sl = SC.rodaja, mr = SC.marmol, lumv = vec3(0.2126, 0.7152, 0.0722), rr = (s: Scan, a: N): N => texture(s.c, a.div(s.tile)).rgb.div(vec3(s.mean.x, s.mean.y, s.mean.z)), rS = mix(rr(sl, Pm), rr(sl, Pm.mul(vec2(0.77, -0.81)).add(0.37)), smoothstep(0.4, 0.6, n.g)), rM = rr(mr, Pm.mul(1.3));
      const d = mix(rM, rS, smoothstep(45, 60, T)), dl = d.dot(lumv), dd = mix(vec3(dl, dl, dl), d, 0.6).clamp(0.3, 2.6); c = c.mul(mix(vec3(1, 1, 1), dd, U.scan.mul(0.85).mul(smoothstep(110, 80, T)))); }
    c = c.mul(mix(float(0.95), 1.04, smoothstep(0.34, 0.66, bundle))).mul(mix(float(0.98), 1.02, smoothstep(0.34, 0.66, strand))).mul(mix(float(0.97), 1.03, smoothstep(0.38, 0.62, n2.r))).mul(gap.mul(0.05).oneMinus());
    // the seared line at both skins comes from the browning the solver stored there
    const skinAt = (fc: number) => texture(this.skinA, vec2(u, q.x.clamp(0.004, 0.996).add(fc).mul(0.5))), line = (d: N, a: N) => smoothstep(float(0.060).add(n.r.sub(0.5).mul(0.07)).add(a.b.mul(0.055)), float(0.012), d).mul(smoothstep(0.08, 0.55, a.b.max(a.a)));
    const sear = line(q.y.oneMinus(), skinAt(1)).max(line(q.y, skinAt(0))).toVar();
    // under each seared skin a few millimetres of grey-brown, thicker the harder that side was cooked; the voxels are too coarse to draw it
    const gband = (d: N, a: N) => smoothstep(float(0.11).add(n.r.sub(0.5).mul(0.04)).add(a.b.mul(0.05)), float(0.03), d).mul(smoothstep(0.10, 0.50, a.b));
    c = mix(c, grey.mul(mix(float(0.92), 1.05, bundle)), gband(q.y.oneMinus(), skinAt(1)).max(gband(q.y, skinAt(0))).mul(0.8));
    const F = smoothstep(0.50, 0.85, fat.add(n2.r.sub(0.5).mul(0.18))).mul(0.85).max(seam.mul(strand.mul(0.5).add(0.12)).mul(smoothstep(0.35, 0.65, n.r)).clamp(0, 0.24)); c = mix(c, mix(U.inF, U.inF.mul(vec3(0.81, 0.60, 0.29)), smoothstep(60, 130, T)), F); c = mix(c, mix(vec3(0.060, 0.021, 0.009), vec3(0.17, 0.062, 0.018), F), sear.mul(0.92));
    const bon = smoothstep(0.40, 0.60, V.a.add(n2.r.sub(0.5).mul(0.25))).toVar(), sp = smoothstep(0.66, 0.92, V.a); c = mix(c, mix(vec3(0.60, 0.48, 0.34), mix(vec3(0.10, 0.032, 0.020), vec3(0.34, 0.17, 0.10), smoothstep(0.35, 0.60, n2.r)), sp), bon);
    const f = this.mats.box(positionWorld, tsl.normalWorld), bump = vec2(bundle.sub(0.5).mul(0.9).add(strand.sub(0.5).mul(0.9)).add(n2.r.sub(0.5).mul(0.5)), bundle.sub(0.5).mul(-0.85).add(strand.sub(0.5).mul(-0.55))).mul(0.18), nW = this.mats.perturb(tsl.normalWorld, f.T, f.B, bump);
    const m = this.mats.make({ color: c, rough: float(0.52).sub(juice.mul(0.16)), normalW: nW, coat: smoothstep(0.10, 0.6, juice).mul(mix(float(0.35), 0.65, smoothstep(0.44, 0.56, bundle))).mul(sear.mul(0.7).oneMinus()), coatRough: float(0.18), coatNormalW: tsl.normalWorld }) as N;   // the juice is a smooth film over the fibres: one broad sheen, no glitter
    const p = this.lumpy(positionGeometry).toVar(); m.positionNode = vec3(p.x.mul(this.shrink), p.y.mul(this.plump), p.z.mul(this.shrink));
    return m as THREE.Material;
  }

  /** `heat` = summed flare intensity, for the glow of charred edges. */
  update(s: MeatSnap, heat: number): void {
    if (s.skinA && s.skinB) { (this.skinA.image.data as Uint8Array).set(s.skinA); this.skinA.needsUpdate = true; (this.skinB.image.data as Uint8Array).set(s.skinB); this.skinB.needsUpdate = true; }
    const b = Math.max(...s.stats.brown); const burnt = (s.stats.charArea[0] + s.stats.charArea[1]) / 2; this.rug.value = 0.35 + 0.65 * Math.min(1, b * 1.6) + 0.7 * burnt;
    this.glow.value = s.pose.place === 'parrilla' ? burnt * (0.35 + Math.min(1, heat)) : 0;
    this.shrink.value = s.stats.shrink * (1 - 0.07 * burnt); this.plump.value = s.stats.plump; this.curl.value = (this.spec.length < 0.25 ? 0 : 1) * Math.max(-0.004, Math.min(0.026, s.stats.curl + 0.012 * burnt)); this.melt.value = s.stats.melt; this.burst.value = s.stats.burst; this.toast.value = Math.min(1, b * 1.1 + burnt);
    this.ends.forEach((g, i) => g.position.set((i ? 1 : -1) * (this.spec.length * 0.5 - 0.0015) * (this.shrink.value as number), this.spec.thickness * 0.46, 0));
  }
  setVox(v: VoxAnswer): void {
    const d = this.vox.image.data as unknown as Uint8Array, [nx, ny, nz] = v.dims, c = this.spec;
    for (let i = 0; i < v.maxTemp.length; i++) { const x = ((i % nx) + 0.5) / nx, y = ((((i / nx) | 0) % ny) + 0.5) / ny, z = (((i / (nx * ny)) | 0) + 0.5) / nz; d[i * 4] = v.maxTemp[i]!; d[i * 4 + 1] = v.juice[i]!; d[i * 4 + 2] = fatAt(c, x, y, z) * 255; d[i * 4 + 3] = c.bones ? boneAt(c, x, y, z) * 255 : 0; } this.vox.needsUpdate = true;
  }
  /** Splits the cut at local x (raw coordinates). Pass null to heal. */
  setCut(x: number | null): void {
    if (x === this.cutAt) return; this.cutAt = x;
    for (const c of this.caps) { c.removeFromParent(); c.geometry.dispose(); } this.caps = [];
    this.half.visible = x !== null; this.cutX.value = x ?? 10;
    for (const g of this.slices) g.removeFromParent(); this.slices = []; delete this.half.userData.lo;
    if (x !== null) {
      // the cut that shows the inside, then a few strips across the grain laid over like shingles, the way a vacío is served
      const bife = this.spec.kind === 'bife', L = this.spec.length, w = bife ? 0.017 : 0.019, flat = !this.spec.bones && !this.U.casing.value && this.spec.kind !== 'provoleta' && (L > 0.25 || bife), n = flat ? Math.max(0, Math.min(4, Math.floor((L / 2 - (bife ? 0.022 : 0.05) - x) / w))) : 0;   // a bife is taken off its bone and served in strips
      this.half.userData.lo = x + n * w;
      const cap = (at: number, d: 1 | -1, to: THREE.Object3D): void => { const m = this.part(sectionGeometry(this.spec, at, d), this.kit.section); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; to.add(m); this.caps.push(m); };
      cap(x, 1, this.mesh); cap(x + n * w, -1, this.half);
      for (let i = 0; i < n; i++) {
        const lo = x + i * w, hi = lo + w, g = new THREE.Group(), body = this.part(this.mesh.geometry, this.kit.skin); body.userData.half = -1; body.userData.lo = lo; body.userData.hi = hi; body.castShadow = body.receiveShadow = true; body.frustumCulled = false;
        g.add(body); cap(lo, -1, g); cap(hi, 1, g); g.userData.lo = lo; g.userData.hi = hi; g.userData.i = i; this.mesh.add(g); this.slices.push(g);
      }
    }
    this.setOpen(0);
  }
  /** Opens the two halves like a book so the cross-section faces the player. */
  setOpen(k: number): void {
    this.cutAmount = k; const s = this.shrink.value as number, x = (this.cutAt ?? 0) * s;
// hinge on the far edge of the cut; the body may be upside down, which mirrors local z
    const f = this.flipSign.value as number, hz = -0.42 * this.spec.width * s * f, turn = (o: THREE.Object3D, a: number, dx: number) => { const c = Math.cos(a), n = Math.sin(a); o.rotation.set(0, a, 0); o.position.set(x - (x * c + hz * n) + dx * k, 0, hz - (-x * n + hz * c) + 0.035 * k * f); };
    turn(this.mesh, -0.80 * k * f, -0.012); turn(this.half, 0.80 * k * f, 0.012);
    if (this.rib) this.rib.visible = this.cutAt === null;   // the cook takes the rib off before slicing: a full-length bone left lying beside the slices read as a plank
    // each strip tips over onto the next, pivoting on its bottom edge, in front of the open cut
    const n = this.slices.length, th = this.thickness * (this.plump.value as number), lean = 1.42 * k;   // nearly flat, cut face up, the way slices are served
    for (const g of this.slices) { const i = g.userData.i as number, hi = (g.userData.hi as number) * s, px = hi + (i * 0.016 + 0.006) * k; const a = -lean * f, c = Math.cos(a), sn = Math.sin(a), py = f < 0 ? th : 0; g.rotation.set(0, 0, a); g.position.set(px - (hi * c - py * sn), py - (hi * sn + py * c), 0); }   // the pivot is the edge on the board: local top when the piece lies flipped
  }
  /** pose -> transform. `lift` raises it (tongs), `roll` 0..1 is the animated flip around the long axis. */
  place(base: number, lift: number, roll: number, yaw: number, x: number, z: number, tilt = 0): void {
    const th = this.thickness * (this.plump.value as number), a = roll * Math.PI;
    this.group.position.set(x, base + lift + 0.0005, z); this.group.rotation.set(0, yaw, tilt);
    const hw = this.spec.width * 0.5 * (this.shrink.value as number);
    // pivot about the mid-plane, lifting by the swept half width while on edge
    this.body.rotation.x = -a; const c = Math.cos(a), sn = Math.sin(a), mid = th / 2;
    this.body.position.set(0, mid + Math.abs(sn) * hw * 0.86 - mid * c + (this.dish ? 0.0045 : 0), mid * sn); // the near edge rises and rolls away from the cook
    this.flipSign.value = c >= 0 ? 1 : -1;
  }
}
