import * as THREE from 'three/webgpu';
import { tsl, type N } from '../tsl';
import type { Materials } from '../materials';
import { TABLE } from '../../config/layout';
import { CAST, type PersonId } from './cast';
import { MATS, buildPerson, layout, type Layout, type MatId, type Parts } from './build';
import { DOG_BONES, DOG_P, buildDog } from './dog';
import { Pancho } from './pancho';
import { B, BONES } from './figure';
import { Avatar } from './avatar';
import { Clips, REPERTOIRE } from './mocap';
import { DogRig, PersonRig, type Scene } from './rig';
const { attribute, texture, vec2, vec3, float, mix, smoothstep, normalWorld, positionGeometry, normalGeometry, abs, fract, sin, floor, max, faceDirection } = tsl;

export interface PeopleState { speaking: PersonId | null; plates: Partial<Record<string, number>>; look?: THREE.Vector3; mood?: Partial<Record<PersonId, number>>; /** 0..1 just after a line was said: a short laugh round the table */ laugh?: number; /** 0..1: the table applauds the cook (those holding a glass raise it). */ clap?: number; }

/** Colour of woven cloth from its pattern number and its own coordinates in metres. */
function weave(m: Materials, a: N, b: N, d: N): N {
  const u = d.x, v = d.y, pat = d.z, is = (k: number): N => smoothstep(0.55, 0.45, abs(pat.sub(k))), t = m.noise.tile, w = (x: N, f: number, e: number): N => smoothstep(e, e + 0.04, abs(fract(x.mul(f)).sub(0.5)));
  const cu = w(u, 17, 0.27), cv = w(v, 17, 0.27), th = smoothstep(0.455, 0.475, abs(fract(u.mul(17).add(0.5)).sub(0.5))).max(smoothstep(0.455, 0.475, abs(fract(v.mul(17).add(0.5)).sub(0.5))));
  const plaid = mix(mix(a, b, cu.add(cv).mul(0.5)), vec3(0.42, 0.10, 0.06), th.mul(0.5)), stripes = mix(a, b, w(v, 22, 0.26)), club = mix(a, b, w(v.add(0.012), 7.5, 0.34).mul(smoothstep(0.0, 0.01, v))), fz = texture(t, vec2(u, v).mul(26)).r;
  const jean = mix(a, b, smoothstep(0.35, 0.75, texture(t, vec2(u, v).mul(3.1)).r).mul(0.35).add(texture(m.noise.fine, vec2(u.mul(30), v.mul(9))).r.sub(0.5).mul(0.5))), cellp = vec2(u, v).mul(24), id = floor(cellp).dot(vec2(17.3, 43.1)), q = fract(cellp).sub(0.5).add(vec2(sin(id), sin(id.mul(1.7))).mul(0.22)), flower = smoothstep(0.24, 0.17, (q.length() as N).add(sin(tsl.atan(q.y, q.x).mul(5)).mul(0.035))), print = mix(a, mix(b, vec3(0.62, 0.55, 0.42), smoothstep(0.10, 0.06, q.length())), flower.mul(smoothstep(-0.55, -0.2, sin(id.mul(3.1)))));
  const apron = mix(vec3(0.60, 0.56, 0.47), vec3(0.075, 0.13, 0.20), w(u, 38, 0.34)), knit = mix(a, a.mul(0.72), smoothstep(0.2, 0.9, sin(u.mul(1100)).mul(sin(v.mul(1100))).mul(0.5).add(0.5)));
  return a.mul(is(0)).add(plaid.mul(is(1))).add(stripes.mul(is(2))).add(jean.mul(is(3))).add(print.mul(is(4))).add(apron.mul(is(5))).add(knit.mul(is(6))).add(club.mul(is(7)));
}
export function personMaterials(m: Materials): Record<MatId, THREE.Material> {
  const ca = attribute('ca', 'vec3'), cb = attribute('cb', 'vec3'), d = attribute('dat', 'vec4'), t = m.noise.tile, fine = m.noise.fine, bx = m.box(positionGeometry, normalGeometry), q = bx.q, e = 0.003;
  // skin: blotches, freckles, pores; tight highlight only where it is damp
  const n1 = texture(t, q.mul(3.1)).r, n2 = texture(t, q.mul(17)), po = texture(fine, q.mul(4)), skin = ca.mul(mix(float(0.90), 1.09, n1)).mul(mix(float(0.90), 1.07, n2.r)).mul(mix(vec3(1, 0.97, 0.96), vec3(1, 1.03, 1.03), po.g)), bump = vec3(n2.r.sub(texture(t, q.mul(17).add(vec2(e, 0))).r), n2.r.sub(texture(t, q.mul(17).add(vec2(0, e))).r), po.r.sub(0.5));
  const piel = m.make({ color: skin.mul(mix(vec3(0.50, 0.36, 0.33), vec3(1), d.w)).mul(faceDirection.mul(0.42).add(0.58)),   /* the inside of an ear or a nostril seen through a gap is in shadow */ rough: mix(float(0.52).add(po.r.sub(0.5).mul(0.14)), 0.24, d.x), specTint: vec3(0.70, 0.68, 0.66), ao: d.w, normalW: normalWorld.add(bump.mul(0.35)).normalize(), side: THREE.DoubleSide, embers: false });
  // hair: thousands of fibres drawn along the way it was combed; the light slides across them
  const s1 = texture(t, vec2(d.x.mul(29), d.y.mul(1.3))).r, s2 = texture(t, vec2(d.x.mul(83), d.y.mul(2.1))).r, s1b = texture(t, vec2(d.x.mul(29).add(0.012), d.y.mul(1.3))).r, s2b = texture(t, vec2(d.x.mul(83).add(0.03), d.y.mul(2.1))).r, side = tsl.cross(normalWorld, tsl.tangentWorld).normalize(), slope = s1b.sub(s1).mul(3.2).add(s2b.sub(s2).mul(2.0));
  const pelo = m.make({ color: ca.mul(mix(float(0.55), 1.40, smoothstep(0.20, 0.80, s1.mul(0.55).add(s2.mul(0.45))))).mul(mix(float(0.42), 1, d.w)), rough: float(0.46).add(s2.sub(0.5).mul(0.2)), specTint: vec3(0.75, 0.68, 0.60), ao: d.w, normalW: normalWorld.add(side.mul(slope)).normalize(), side: THREE.DoubleSide, embers: false });
  // cloth: pattern, thread, lint and small wrinkles too fine for the mesh
  const uv2 = vec2(d.x, d.y), wr = (k: number, o: number): N => texture(t, q.mul(k).add(o)).r, wx = wr(5.3, 0).sub(texture(t, q.mul(5.3).add(vec2(0.012, 0))).r), wy = wr(5.3, 0).sub(texture(t, q.mul(5.3).add(vec2(0, 0.012))).r), th = texture(fine, uv2.mul(9));
  const tela = m.make({ color: weave(m, ca, cb, d).mul(mix(float(0.80), 1.16, th.r)).mul(mix(float(0.90), 1.08, wr(2.3, 0.4))).mul(mix(float(0.42), 1, d.w)), rough: float(0.93), ao: d.w, normalW: normalWorld.add(bx.T.mul(wx.mul(1.5).add(th.r.sub(0.5).mul(0.22)))).add(bx.B.mul(wy.mul(1.5).add(th.g.sub(0.5).mul(0.22)))).normalize(), side: THREE.DoubleSide, embers: false });
  // a wet eye always holds a small bright window of sky: a catchlight, strongest on the cornea (coat 1)
  const vw = tsl.cameraPosition.sub(tsl.positionWorld).normalize(), rw = tsl.reflect(vw.negate(), normalWorld), catchL = tsl.pow(tsl.max(tsl.dot(rw, vw.add(vec3(0.18, 0.42, 0)).normalize()), 0), 36).mul(smoothstep(0.9, 1.0, d.y)).mul(d.w).mul(2.6);   /* broad enough to survive at table distance */
  const brillo = m.make({ color: ca.mul(mix(float(0.85), 1.1, texture(t, q.mul(11)).r)), rough: d.x.max(0.05), coat: d.y, coatRough: float(0.04), ao: d.w, emissive: vec3(catchL, catchL, catchL.mul(1.05)), side: THREE.DoubleSide, embers: false }); void max; void cb;
  return { piel, pelo, tela, brillo };
}

export class People {
  readonly root = new THREE.Group(); private bones: THREE.Bone[] = []; private skeleton: THREE.Skeleton; private mats: Record<MatId, THREE.Material>; private meshes: THREE.SkinnedMesh[] = [];
  readonly stats = { triangles: 0, ms: 0 };
  private rigs: PersonRig[]; private dog: DogRig | null; private table = new THREE.Matrix4();
  /** The family's shiba; null if he could not be loaded. His root lives in the yard's axes, not the table's: add it to the scene. */
  pancho: Pancho | null = null;
  /** Where Pancho sits when nothing is going on: by the table, a little behind the grandmother's corner. */
  get home(): { p: THREE.Vector3; yaw: number } { const [x, z, y] = [-1.22, 0.70, 0.35]; this.root.updateMatrixWorld(); return { p: new THREE.Vector3(x, 0, z).applyMatrix4(this.root.matrixWorld).setY(0), yaw: y + TABLE.rot }; }
  private constructor(m: Materials, parts: Parts[], private L: Layout[], dog: boolean) {
    this.mats = personMaterials(m); const inv: THREE.Matrix4[] = [];
    for (const l of L) for (let b = 0; b < BONES; b++) { const p = l.k.p[b] ?? [0, 0, 0]; const o = new THREE.Bone(); o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false; this.bones.push(o); inv.push(new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2])); }
    if (dog) for (const p of DOG_P) { const o = new THREE.Bone(); o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false; this.bones.push(o); inv.push(new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2])); }
    this.rigs = L.map((l, i) => new PersonRig(l, this.bones.slice(i * BONES, (i + 1) * BONES))); this.dog = dog ? new DogRig(this.bones.slice(-DOG_BONES)) : null;
    this.skeleton = new THREE.Skeleton(this.bones, inv);
    for (const id of MATS) {
      const g = new THREE.BufferGeometry(), P = parts.map((p) => p[id]), join = (k: 'pos' | 'nor' | 'sw' | 'ca' | 'cb' | 'dat') => { const n = P.reduce((a, p) => a + p[k].length, 0), o = new Float32Array(n); let i = 0; for (const p of P) { o.set(p[k], i); i += p[k].length; } return o; };
      const si = new Uint16Array(P.reduce((a, p) => a + p.si.length, 0)), idx = new Uint32Array(P.reduce((a, p) => a + p.idx.length, 0)); let i = 0, v = 0, w = 0; for (const p of P) { si.set(p.si, v * 4); for (let j = 0; j < p.idx.length; j++) idx[i++] = p.idx[j]! + v; v += p.pos.length / 3; w += p.si.length; } void w;
      const at = (n: string, a: Float32Array | Uint16Array, k: number) => g.setAttribute(n, new THREE.BufferAttribute(a, k)); at('position', join('pos'), 3); at('normal', join('nor'), 3); at('skinIndex', si, 4); at('skinWeight', join('sw'), 4); at('ca', join('ca'), 3); at('dat', join('dat'), 4);
      if (id === 'pelo') { const f = join('cb'), o = new Float32Array((f.length / 3) * 4); for (let j = 0; j < f.length / 3; j++) { o.set([f[j * 3]!, f[j * 3 + 1]!, f[j * 3 + 2]!, 1], j * 4); } at('tangent', o, 4); } else if (id === 'tela') at('cb', join('cb'), 3);
      g.setIndex(new THREE.BufferAttribute(idx, 1)); this.stats.triangles += idx.length / 3; const o = new THREE.SkinnedMesh(g, this.mats[id]); o.bindMode = THREE.DetachedBindMode; o.bind(this.skeleton, new THREE.Matrix4()); o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 2.1); g.boundingSphere = o.boundingSphere; o.castShadow = o.receiveShadow = true; this.meshes.push(o); this.root.add(o);
    }
    this.root.position.set(TABLE.x, 0, TABLE.z); this.root.rotation.y = TABLE.rot; this.root.updateMatrixWorld(); this.table.copy(this.root.matrixWorld).invert(); this.update(0, 0, { speaking: null, plates: {} });
  }
  /** Bodies are sculpted in up to three workers at once; where workers are not available, one by one here with a pause after each. */
  static async create(m: Materials, quality: 'alta' | 'media' | 'baja', onProgress?: (p: number) => void | Promise<void>, only?: string[]): Promise<People> {
    const t0 = performance.now(), q = quality === 'alta' ? 1.1 : quality === 'media' ? 1.2 : 1.35, cast = only ? CAST.filter((c) => only.includes(c.id)) : CAST, dog = false, wantDog = !only || only.includes('pancho'), jobs = [...cast.map((c, i) => ({ who: CAST.indexOf(c), q, base: i * BONES })), ...(dog ? [{ who: -1, q, base: cast.length * BONES }] : [])], parts: Parts[] = new Array(jobs.length); let done = 0;
    const local = async (): Promise<void> => { for (let i = 0; i < jobs.length; i++) if (!parts[i]) { const j = jobs[i]!; parts[i] = j.who < 0 ? buildDog(j.q, j.base) : buildPerson(cast[i]!, j.q, j.base); await onProgress?.(++done / jobs.length); await new Promise((r) => setTimeout(r, 0)); } };
    if (typeof Worker !== 'undefined') await new Promise<void>((end) => {
      let next = 0, alive = 0; const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1)), stop = (w: Worker): void => { w.terminate(); if (--alive === 0) end(); };
      for (let k = 0; k < n; k++) {
        let w: Worker; try { w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); } catch { continue; } alive++; let mine = -1, timer = 0;
        const give = (): void => { clearTimeout(timer); if (next >= jobs.length) { stop(w); return; } mine = next++; timer = setTimeout(() => stop(w), 30000) as unknown as number; w.postMessage(jobs[mine]); };
        w.onmessage = (e: MessageEvent<{ parts: Parts }>) => { parts[mine] = e.data.parts; void onProgress?.(++done / jobs.length); give(); }; w.onerror = (e) => { e.preventDefault?.(); clearTimeout(timer); stop(w); }; give();
      }
      if (!alive) end();
    });
    await local(); const p = new People(m, parts, cast.map(layout), dog); if (wantDog) { p.pancho = await Pancho.create(m).catch((e) => { console.error('pancho', e); return null; }); p.pancho?.sit(p.home.p, p.home.yaw); } p.stats.ms = performance.now() - t0; return p;
  }
  /** Where the heads are and which way the bodies face, in world axes. */
  heads(): { id: string; at: THREE.Vector3; yaw: number }[] { this.root.updateMatrixWorld(); const o: { id: string; at: THREE.Vector3; yaw: number }[] = this.rigs.map((r) => ({ id: r.L.c.id, at: r.eyes.clone().applyMatrix4(this.root.matrixWorld), yaw: r.L.place[2] + TABLE.rot })); if (this.dog) o.push({ id: 'pancho', at: this.dog.eyes.clone().applyMatrix4(this.root.matrixWorld), yaw: this.dog.place[2] + TABLE.rot }); else if (this.pancho) o.push({ id: 'pancho', at: this.pancho.head(new THREE.Vector3()), yaw: this.pancho.yaw }); return o; }
  private sc: Scene = { speaking: null, plates: {}, look: new THREE.Vector3(-2.3, 1.1, 2.6), mood: {}, heads: {}, clap: 0 };
  update(dt: number, t: number, s: PeopleState): void {
    const c = this.sc; c.speaking = s.speaking; c.plates = s.plates; c.mood = s.mood ?? {}; c.clap = s.clap ?? 0; c.laugh = s.laugh ?? 0; if (s.look) c.look.copy(s.look).applyMatrix4(this.table); for (const r of this.rigs) c.heads[r.L.c.id] = r.eyes;
    const h = Math.min(dt, 0.1); for (const r of this.rigs) r.update(h, t, c); this.dog?.update(h, t, c); if (this.pancho) { if (!this.pancho.moving && s.look) this.pancho.watch(s.look); this.pancho.update(h); } for (const v of this.avatars) v.a.drive(v.rig);
  }
  private avatars: { rig: PersonRig; a: Avatar }[] = [];
  /** Dress a guest in a scanned avatar; the sculpted body stays as the rig and for what the hand holds. */
  async wear(id: PersonId, url: string): Promise<void> {
    const rig = this.rigs.find((r) => r.L.c.id === id); if (!rig) return; const [a, clips] = await Promise.all([Avatar.load(url, rig.L), Clips.load()]); a.move(clips, REPERTOIRE[id]!, rig.L.c.hair.seed);
    for (const m of a.mesh) { this.root.add(m); m.visible = !this.gone.has(id); } rig.hidden = true; rig.keep = [B.prop, B.fork]; this.avatars.push({ rig, a }); a.drive(rig);
  }
  /** Where a guest sits, in the yard (feet on the ground), and which way they face. */
  seat(id: string): { p: THREE.Vector3; yaw: number } | null { const r = this.rigs.find((q) => q.L.c.id === id); if (!r) return null; this.root.updateMatrixWorld(); const m = new THREE.Matrix4().multiplyMatrices(this.root.matrixWorld, r.pose.G), p = new THREE.Vector3().setFromMatrixPosition(m); p.y = 0; const f = new THREE.Vector3(0, 0, 1).transformDirection(m); return { p, yaw: Math.atan2(f.x, f.z) }; }
  /** Who is away from their chair right now (walking the yard as someone else's body). */
  away(id: string, on: boolean): void { for (const v of this.avatars) if (v.rig.L.c.id === id) for (const m of v.a.mesh) m.visible = !on && !this.gone.has(id); }
  private gone = new Set<string>();
  /** Only these sit at the table today; the others' bodies, avatars and what they hold vanish. */
  only(ids: readonly string[]): void { this.gone = new Set(this.rigs.map((r) => r.L.c.id).filter((id) => !ids.includes(id))); for (const r of this.rigs) r.away = this.gone.has(r.L.c.id); for (const v of this.avatars) for (const m of v.a.mesh) m.visible = !this.gone.has(v.rig.L.c.id); if (this.pancho) this.pancho.root.visible = ids.includes('pancho'); }
  dispose(): void { for (const m of this.meshes) m.geometry.dispose(); for (const v of this.avatars) for (const m of v.a.mesh) m.geometry.dispose(); for (const k of MATS) this.mats[k].dispose(); this.skeleton.dispose(); this.root.removeFromParent(); }
}
