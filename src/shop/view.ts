/** Everything visible in the shop. No rules in here: the game says what happens, the view acts it out. */
import { Avatar } from '../render/people/avatar';
import { Clips, REPERTOIRE } from '../render/people/mocap';
import * as THREE from 'three/webgpu';
import { loadMeatScans } from '../render/meatscans';
import { dressWithScan, hanging, link, loadScanCuts, scanCutInputs, type ScanCuts } from '../render/scancut';
import { tsl, type N } from '../render/tsl';
import type { Materials } from '../render/materials';
import { MeatView, type MeatKit } from '../render/meat';
import { Post, type Quality } from '../render/post';
import { Rng } from '../shared/rng';
import { bakeGrid, proxyQuads } from './gi';
import { ShopMats, K } from './mats';
import { dialAngle, makeAtlas, type Atlas } from './labels';
import { buildRoom, FLANK, RACKS, RACK_RAIL, type RoomParts } from './room';
import { loadBaked, rawMeatInputs } from '../render/baked';
import { buildGoods, type Spot } from './goods';
import { Kit } from './dress';
import { Props } from './props';
import { rbox } from '../render/geo';
import { Cacho } from './cacho';
import { cachoHead } from './cachohead';
import { AT, CASE, deckY, giScene, SCALE, slots, SUN } from './plan';
import { makePrices, makeStock, type Offer } from './stock';
import type { GoodId, ShopMemory } from './types';
import type { Hit, Stage, Station } from './flow';
export type { Hit, Station };
const { uniform } = tsl;

export interface ShopViewOpts { seed: number; budget?: number; guests?: number; memory?: ShopMemory; onProgress?: (p: number) => void | Promise<void>; }
interface Item { offer: Offer; m: MeatView; pivot: THREE.Group; home: THREE.Vector3; from: THREE.Vector3; yaw: number; lift: number; state: 'bandeja' | 'viaje' | 'balanza' | 'bolsa'; }
type Act = { kind: 'pesar'; item: Item; t: number; said: boolean; onScale: () => void; onBag: () => void } | { kind: 'cosa'; t: number; from: THREE.Vector3; n: number; onBag: () => void };

const STATION: Record<Station, { at: [number, number, number]; yaw: number; pitch: number; yawR: number; pitchR: number; fov: number }> = {
  mostrador: { at: [0.10, 1.62, 1.12], yaw: 0.02, pitch: -0.20, yawR: 0.50, pitchR: 0.22, fov: 50 },
  almacen: { at: [0.72, 1.55, 0.52], yaw: -Math.PI / 2, pitch: -0.24, yawR: 0.42, pitchR: 0.30, fov: 56 },
};
const nap = () => new Promise<void>((r) => setTimeout(r, 0)), ease = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
const BAG = new THREE.Vector3(1.66, 1.003, -0.52);

export class ShopView implements Stage {
  readonly scene = new THREE.Scene(); readonly camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 40);
  readonly items = new Map<number, Item>(); spots!: Map<GoodId, Spot>; station: Station = 'mostrador'; cacho!: Cacho; post!: Post;
  private world = new THREE.Group(); private time: N = uniform(0); private S!: ShopMats; private L!: Atlas; private room!: RoomParts; private down!: THREE.DirectionalLight; private props!: THREE.Material;
  private mx = 0; private my = 0; private yaw = 0; private pitch = 0; private go = 1; private from = new THREE.Vector3(); private fromYaw = 0; private fromFov = 50; private zoom = 0; zooming = false;
  private acts: Act[] = []; private needle = 0; private needleV = 0; private load = 0; private parcel!: THREE.Mesh; private inBag: THREE.Mesh[] = []; private bagN = 0; private t = 0; private frame = 0; private hot: Hit | null = null; private glow = 0;
  private ray = new THREE.Raycaster(); private boxes = new THREE.Box3(); private inv = new THREE.Matrix4(); private r2 = new THREE.Ray(); private v = new THREE.Vector3(); private v2 = new THREE.Vector3(); private quiet = 9; private held: number[] = []; private heldKg = 0; private heldT = 0; private heldCb: (() => void) | null = null;
  private constructor(readonly renderer: THREE.WebGPURenderer, readonly mats: Materials, readonly quality: Quality) {}

  static async create(renderer: THREE.WebGPURenderer, mats: Materials, quality: Quality, opts: ShopViewOpts): Promise<ShopView> {
    const v = new ShopView(renderer, mats, quality), p = async (x: number) => { await opts.onProgress?.(x); await nap(); };
    const gs = giScene(), low = quality === 'baja', grid = bakeGrid(gs, low ? 0.36 : 0.3, low ? 64 : 96); await p(0.15);
    // the room as its own light probe: coarse coloured walls, blurred by roughness later
    const q = proxyQuads(gs, grid), pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3)); pg.setAttribute('color', new THREE.Float32BufferAttribute(q.col, 3)); const pm = new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.DoubleSide }), ps = new THREE.Scene(); ps.add(new THREE.Mesh(pg, pm));
    const gen = new THREE.PMREMGenerator(renderer), env = gen.fromScene(ps, 0, 0.05, 20, { size: 256, position: new THREE.Vector3(0, 1.5, 0.1) } as N).texture; pg.dispose(); pm.dispose(); await p(0.22);
    v.L = makeAtlas(makePrices(opts.seed), opts.seed); await p(0.28); const S = v.S = new ShopMats(renderer, mats, grid, env, v.L.tex);
    v.lights(); await p(0.34); v.world.position.x = AT; v.scene.add(v.world); v.scene.background = new THREE.Color(0, 0, 0);
    v.props = S.props(); const inCase = S.indoor(S.props() as THREE.Material, true, S.sceneLights); const noModels = new URLSearchParams(location.search).has('sinmodelos'), model = (n: string) => noModels ? Promise.resolve(null) : loadBaked(n).catch((e) => { console.warn(n, e); return null; }), [ribs, flank, , cuts] = await Promise.all([model('costillar'), model('vacio'), loadMeatScans(), noModels ? Promise.resolve({} as ScanCuts) : loadScanCuts()]); v.scanCuts = cuts;
    const kit = noModels ? undefined : await Kit.load();
    const cutMat = (c: Parameters<typeof scanCutInputs>[0]) => (v.cutMat ??= S.make(scanCutInputs(c), true)), hungFlank = cuts.colgado?.[0], links = false as boolean;   /* the scenery's knotted strings hang there now */ v.room = buildRoom(S, v.L, v.props, inCase, !ribs, !flank && !hungFlank, kit); v.world.add(v.room.root);
    // the rib racks, modelled and baked in Blender: hung from the rail like the procedural ones they replace
    if (ribs) { const m = S.make(rawMeatInputs(ribs)); for (const [i, [x, yaw, s]] of RACKS.entries()) { const o = new THREE.Mesh(ribs.geo, m), h = (k: number) => { const q = Math.sin((i + 1) * 91.7 + k * 37.3) * 43758.55; return q - Math.floor(q); }; o.scale.set(s * (0.86 + 0.22 * h(1)), s * (0.92 + 0.14 * h(2)), s * (0.90 + 0.20 * h(3))); o.position.set(x, RACK_RAIL.y - 0.17 - 0.74 * s * 0.47, RACK_RAIL.z + 0.055); o.rotation.set(0.05 + 0.06 * (h(5) - 0.5), yaw + 0.35 * (h(6) - 0.5), 0.08 * (h(7) - 0.5));   /* two racks from one model: sized and turned apart */ o.castShadow = o.receiveShadow = true; v.room.root.add(o); } }
    // the whole flank from the photo-scan, and strings of sausages made of the counter's own links (src/render/scancut.ts)
    if (hungFlank) { const o = hanging(hungFlank, cutMat(hungFlank)); o.position.set(FLANK.x - 0.01, RACK_RAIL.y - FLANK.hookLen + 0.03 - hungFlank.size[0] / 2, RACK_RAIL.z + 0.035); o.rotation.set(0.03, 0.22, 0.02); v.room.root.add(o); }
    if (links) for (const [x, n, dark, seed] of [[-0.66, 5, false, 5], [-0.50, 4, true, 6], [-2.42, 5, false, 7]] as const) { const q = new Rng(seed), l = (dark ? cuts.morcilla : cuts.chorizo)!, y0 = RACK_RAIL.y - 0.125; for (const s of [-1, 1]) for (let i = 0; i < n; i++) { const c = l[(i + (s > 0 ? 1 : 0)) % l.length]!, g = link(c, cutMat(c), 0.136), tilt = (i % 2 ? 1 : -1) * 0.32 * q.range(0.6, 1.2); g.position.set(x + s * 0.030 + q.gauss() * 0.004, y0 - 0.055 - i * 0.128 - (s > 0 ? 0.03 : 0), RACK_RAIL.z + 0.018 + s * 0.012 + q.gauss() * 0.003); g.rotation.set(0, q.gauss() * 0.5, Math.PI / 2 + tilt); v.room.root.add(g); } }
    if (flank && !hungFlank) { const o = new THREE.Mesh(flank.geo, S.make(rawMeatInputs(flank))); o.position.set(FLANK.x - 0.013, RACK_RAIL.y - FLANK.hookLen + 0.01 - 0.42, RACK_RAIL.z + 0.05); o.rotation.set(0.03, 0.25, 0); o.castShadow = o.receiveShadow = true; v.room.root.add(o); }   // the whole flank, baked in tools/blender/vacio.py
    await p(0.5);
    const g = buildGoods(v.L, v.props, kit); v.spots = g.spots; v.world.add(g.mesh); if (kit) v.world.add(kit.build(S)); await p(0.58);
    v.cacho = new Cacho(v.props); v.world.add(v.cacho.root); if (!noModels) try { v.cacho.useHead(cachoHead(S)); } catch (e) { console.warn('cacho head', e); } if (!noModels) await Avatar.standing(`${import.meta.env.BASE_URL}models/people/cacho.glb`, 1.74).then(async (a) => { a.move(await Clips.load(), REPERTOIRE.cacho!, 5); v.cacho.useAvatar(a, (m) => S.indoor(m, false, S.sceneLights)); }).catch((e) => console.warn('cacho avatar', e)); v.bag(); await p(0.66);
    v.stockUp(makeStock(opts.seed)); await p(0.82);
    v.post = new Post(renderer, v.scene, v.camera, quality); v.post.build(new THREE.Scene(), v.camera, mats.noise, v.time); v.post.haze.value = 0; v.post.exposure.value = 1.36; v.post.focus.value = 1.95; v.post.focusRange.value = 2.6; v.post.bokeh.value = 1.5; if (v.post.gi) v.post.gi.value = 0.6;
    v.pose(0); await v.post.compile(); await p(1); return v;
  }
  private lights(): void {
    const S = this.S, sh = (l: THREE.DirectionalLight, x: number, y: number, size: number, radius: number) => { const c = l.shadow.camera; c.left = -x; c.right = x; c.top = y; c.bottom = -y; c.near = 0.2; c.far = 12; l.castShadow = true; l.shadow.mapSize.setScalar(size); l.shadow.radius = radius; l.shadow.bias = -0.0005; l.shadow.normalBias = 0.006; this.scene.add(l, l.target); };
    const sun = new THREE.DirectionalLight(0xffffff, 1); sun.position.set(AT + SUN[0] * 5, 0.9 + SUN[1] * 5, 0.2 + SUN[2] * 5); sun.target.position.set(AT, 0.9, 0.2); (sun as N).colorNode = S.sunColor(); sh(sun, 2.9, 2.2, this.quality === 'baja' ? 1024 : 2048, 3); sun.shadow.autoUpdate = false; sun.shadow.needsUpdate = true;
    const d = new THREE.DirectionalLight(new THREE.Color(0.92, 1.0, 1.03), 1); d.position.set(AT + 0.02, 2.95, -0.28); d.target.position.set(AT, 0, -0.30); sh(d, 3.0, 2.6, this.quality === 'baja' ? 1024 : 2048, this.quality === 'baja' ? 5 : 9); d.shadow.camera.near = 0.02; d.shadow.camera.far = 3.2; d.shadow.autoUpdate = false; d.shadow.needsUpdate = true; this.down = d;
    S.sceneLights = [sun, d]; for (const l of S.tubes) this.scene.add(l);
    for (const l of [sun, d, ...S.tubes]) l.layers.enableAll();
  }
  /** The bag on the counter, the parcel that travels, and the ones that pile up inside. */
  private bag(): void {
    const P = new Props(), c: [number, number, number] = [0.50, 0.38, 0.23], w = 0.30, h = 0.27, d = 0.19;
    for (const [x, z, a] of [[0, d / 2, 0], [0, -d / 2, Math.PI], [w / 2, 0, Math.PI / 2], [-w / 2, 0, -Math.PI / 2]] as const) { const W = x ? d : w, g = new THREE.PlaneGeometry(W, h, 12, 12), q = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < q.count; i++) { const u = q.getX(i) / W, v = q.getY(i) / h + 0.5; q.setZ(i, 0.012 * Math.sin(v * 3.1) * Math.cos(u * 3) + 0.004 * Math.sin(u * 17 + v * 9)); q.setY(i, q.getY(i) + (v > 0.95 ? 0.006 * Math.sin(u * 9 + x * 40) : 0)); } g.computeVertexNormals(); const back = g.clone(); { const ix = back.index!; for (let i = 0; i < ix.count; i += 3) { const b = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, b); } back.computeVertexNormals(); } for (const gg of [g, back]) P.add(gg, { c: gg === g ? c : [0.36, 0.27, 0.16], k: K.papel, r: 0.88, at: [x, h / 2, z], rot: [0, a, 0] }); }
    P.add(rbox(w, 0.004, d, 0.001), { c, k: K.papel, r: 0.9, at: [0, 0.003, 0] }); const m = P.build(this.props); m.position.copy(BAG); m.rotation.y = -0.22; this.world.add(m);
    const pack = (): THREE.Mesh => { const q = new Props(), g = rbox(0.21, 0.07, 0.13, 0.026, 6), p = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, p.getY(i) * (1 + 0.10 * Math.sin(x * 60 + z * 40)) + 0.003 * Math.sin(x * 130 + z * 70)); } g.computeVertexNormals(); q.add(g, { c: [0.60, 0.50, 0.36], k: K.papel, r: 0.8 }); q.add(rbox(0.214, 0.075, 0.003, 0.001), { c: [0.80, 0.74, 0.62], k: K.tela, r: 0.9 }); q.add(rbox(0.003, 0.075, 0.134, 0.001), { c: [0.80, 0.74, 0.62], k: K.tela, r: 0.9 }); return q.build(this.props); };
    this.parcel = pack(); this.parcel.visible = false; this.world.add(this.parcel);
    const r = new Rng(4); for (let i = 0; i < 6; i++) { const k = new THREE.Mesh(this.parcel.geometry, this.props); k.position.set(BAG.x + r.range(-0.05, 0.05), BAG.y + 0.05 + i * 0.043, BAG.z + r.range(-0.03, 0.03)); k.rotation.set(r.gauss() * 0.12, -0.22 + r.gauss() * 0.5, i > 3 ? 0.5 : r.gauss() * 0.1); k.castShadow = k.receiveShadow = true; k.visible = false; this.inBag.push(k); this.world.add(k); }
  }
  /* ---------------------------------------------------------------- meat */
  private stockUp(stock: Offer[]): void {
    const by = new Map<string, Offer[]>(); for (const o of stock) by.set(o.spec.kind, [...(by.get(o.spec.kind) ?? []), o]);
    for (const [kind, l] of by) slots(kind as Offer['spec']['kind'], l.length).forEach((s, i) => { this.addItem(l[i]!, new THREE.Vector3(s.x, deckY(s.z), s.z), s.yaw); });
  }
  /** Another Sunday: fresh trays, new prices on the board and the tags. */
  restock(seed: number): void {
    for (const id of [...this.items.keys()]) this.removeOffer(id); this.acts = []; this.held = []; this.heldCb = null; this.load = 0; this.parcel.visible = false; this.setBag(0); this.station = 'mostrador'; this.zooming = false; this.hot = null; this.glow = 0;
    const a = makeAtlas(makePrices(seed), seed); this.L.tex.image = a.tex.image; this.L.tex.needsUpdate = true; a.tex.dispose(); this.stockUp(makeStock(seed)); this.pose(0);
  }
  private meatKit?: MeatKit; private scanCuts: ScanCuts = {}; private cutMat?: THREE.Material;
  private addItem(o: Offer, home: THREE.Vector3, yaw: number): Item {
    const m = new MeatView(this.renderer, this.mats, this.time, o.spec, this.meatKit), pivot = new THREE.Group(); if (!this.meatKit) { this.meatKit = m.kit; for (const k of m.kit.all) this.S.indoor(k, true, this.S.sceneLights); } for (const x of m.group.children.slice(1)) if ((x as THREE.Mesh).isMesh) x.visible = false;
    m.group.traverse((x) => { const q = x as THREE.Mesh; if (!q.isMesh) return; q.geometry.computeBoundingSphere(); q.geometry.boundingSphere!.radius += 0.02; q.frustumCulled = true; });
    dressWithScan(m.group, o.spec, this.scanCuts, o.id, (c) => (this.cutMat ??= this.S.make(scanCutInputs(c), true)));   // real scans and detailed models lie on the trays (src/render/scancut.ts)
    const red = (o.spec.kind === 'vacio' || o.spec.kind === 'matambre') && o.id % 3 !== 0; m.place(0, 0, red ? 1 : 0, 0, 0, 0); // a butcher shows the red side
    // sausages are stuffed by hand: no two lie the same, none is quite straight
    if (m.kit && (o.spec.kind === 'chorizo' || o.spec.kind === 'morcilla')) { const h = (k: number) => { const x = Math.sin(o.id * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); }; yaw += (h(1) - 0.5) * 0.30; m.group.scale.set(0.93 + 0.13 * h(2), 0.95 + 0.10 * h(3), 0.95 + 0.10 * h(3)); (m as unknown as { curl: { value: number } }).curl.value = (h(4) - 0.5) * 0.05; }
    pivot.add(m.group); pivot.position.copy(home); pivot.rotation.set(Math.atan2(CASE.deckB - CASE.deckF, CASE.zf - 0.06 - CASE.zb), yaw, 0); this.world.add(pivot);
    const it: Item = { offer: o, m, pivot, home, from: home.clone(), yaw, lift: 0, state: 'bandeja' }; this.items.set(o.id, it); return it;
  }
  /** A piece cut on request: appears on the scale's side of the block, made for the occasion. */
  addOffer(o: Offer): void { if (!this.items.has(o.id)) this.addItem(o, new THREE.Vector3(1.15, 1.02, -0.55), 0.1); }
  /** Lift it, weigh it, wrap it, bag it. Several can queue up; the queue hurries Cacho. */
  serve(id: number, onScale: () => void, onBag: () => void): boolean { const it = this.items.get(id); if (!it || it.state !== 'bandeja') return false; it.state = 'viaje'; this.acts.push({ kind: 'pesar', item: it, t: 0, said: false, onScale, onBag }); return true; }
  /** To the scale and there it stays while the player makes up his mind. Of several, the first lies on the pan and the dial shows them all. */
  show(ids: number[], onScale: () => void): void {
    this.held = ids; this.heldKg = 0; ids.forEach((id, i) => { const it = this.items.get(id); if (!it) return; this.heldKg += it.offer.spec.massKg; it.state = 'balanza'; it.pivot.visible = i < 2; it.from.copy(it.pivot.position); }); this.heldT = 0; this.heldCb = onScale;
  }
  bagShown(ids: number[], onBag: () => void): void { this.held = []; for (const id of ids) { const it = this.items.get(id); if (it) { it.state = 'bolsa'; it.pivot.visible = false; } } this.acts.unshift({ kind: 'cosa', t: 0, from: new THREE.Vector3(SCALE.x, SCALE.pan, SCALE.z), n: ids.length, onBag }); }
  returnShown(ids: number[]): void { this.held = this.held.filter((x) => !ids.includes(x)); for (const id of ids) { const it = this.items.get(id); if (it) this.home(it); } }
  removeOffer(id: number): void { const it = this.items.get(id); if (!it) return; it.m.dispose(); it.pivot.removeFromParent(); this.items.delete(id); this.quiet = 0; }
  speak(sec: number): void { this.cacho.speak(sec); }
  private home(it: Item): void { it.state = 'bandeja'; it.lift = 0.12; it.pivot.visible = true; it.pivot.scale.setScalar(1); it.pivot.position.copy(it.home); this.quiet = 0; }
  serveGood(id: GoodId, onBag: () => void): void { const b = this.spots.get(id); if (b) this.acts.push({ kind: 'cosa', t: 0, from: b.box.getCenter(new THREE.Vector3()), n: 1, onBag }); }
  /** Back to the tray it came from. */
  putBack(id: number): void { const it = this.items.get(id); if (!it) return; const k = this.acts.findIndex((a) => a.kind === 'pesar' && a.item === it); if (k >= 0) { this.acts.splice(k, 1); this.parcel.visible = false; this.home(it); return; } this.home(it); this.setBag(this.bagN - 1); }
  setBag(n: number): void { this.bagN = Math.max(0, n); this.inBag.forEach((m, i) => (m.visible = i < this.bagN)); this.quiet = 0; }
  get busy(): number { return this.acts.length; }
  get pan(): THREE.Vector3 { return this.v2.set(SCALE.x, SCALE.pan, SCALE.z); }

  /* ---------------------------------------------------------------- pointing */
  look(nx: number, ny: number): void { this.mx = Math.max(-1, Math.min(1, nx)); this.my = Math.max(-1, Math.min(1, ny)); }
  goTo(s: Station): void { if (s === this.station) return; this.from.copy(this.camera.position); this.fromYaw = this.yaw; this.fromFov = this.camera.fov; this.station = s; this.go = 0; }
  pick(nx: number, ny: number): Hit | null {
    this.ray.setFromCamera(this.v2.set(nx, ny, 0) as unknown as THREE.Vector2, this.camera); const o = this.ray.ray; let best = Infinity, hit: Hit | null = null; const p = this.v;
    for (const it of this.items.values()) { if (it.state !== 'bandeja') continue; it.m.group.updateWorldMatrix(true, false); this.inv.copy(it.m.group.matrixWorld).invert(); this.r2.copy(o).applyMatrix4(this.inv); const s = it.offer.spec, pad = 0.012; this.boxes.min.set(-s.length / 2 - pad, -0.02, -s.width / 2 - pad); this.boxes.max.set(s.length / 2 + pad, s.thickness + 0.03, s.width / 2 + pad); if (this.r2.intersectBox(this.boxes, p)) { const d = p.distanceTo(this.r2.origin); if (d < best) { best = d; hit = { t: 'pieza', id: it.offer.id }; } } }
    this.r2.copy(o); this.r2.origin.x -= AT; for (const s of this.spots.values()) if (this.r2.intersectBox(s.box, p)) { const d = p.distanceTo(this.r2.origin); if (d < best) { best = d; hit = { t: 'cosa', id: s.id }; } }
    if (!hit) { this.boxes.min.set(-0.30, 1.28, -1.95); this.boxes.max.set(0.30, 1.92, -1.50); this.boxes.translate(this.v2.set(this.cacho.root.position.x, 0, 0)); if (this.r2.intersectBox(this.boxes, p)) hit = { t: 'cacho' }; }
    if (!hit) { this.boxes.min.set(-2.22, 0.5, -0.2); this.boxes.max.set(-1.82, 0.74, 0.22); if (this.r2.intersectBox(this.boxes, p)) hit = { t: 'gato' }; } return hit;
  }
  highlight(h: Hit | null): void {
    this.hot = h; if (h?.t === 'cosa') { const b = this.spots.get(h.id)!.box, e = 0.012; this.S.hlLo.value.set(b.min.x + AT - e, b.min.y - e, b.min.z - e); this.S.hlHi.value.set(b.max.x + AT + e, b.max.y + e, b.max.z + e); } else this.glow = Math.min(this.glow, 0.0);
  }
  /** Screen position (0..1) of the top of something. */
  anchor(h: Hit | 'balanza', out: { x: number; y: number; ok: boolean }): void {
    const p = this.v; if (h === 'balanza') p.set(AT + SCALE.x, SCALE.pan - 0.05, SCALE.z); else if (h.t === 'pieza') { const it = this.items.get(h.id); if (!it) { out.ok = false; return; } it.pivot.getWorldPosition(p); p.y += it.offer.spec.thickness + 0.03; } else if (h.t === 'cosa') { const b = this.spots.get(h.id)!.box; p.set((b.min.x + b.max.x) / 2 + AT, b.max.y, (b.min.z + b.max.z) / 2); } else if (h.t === 'cacho') p.set(AT + this.cacho.root.position.x, 1.95, -1.72); else p.set(AT - 2.02, 0.74, 0);
    p.project(this.camera); out.x = p.x * 0.5 + 0.5; out.y = 0.5 - p.y * 0.5; out.ok = p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1;
  }
  /* ---------------------------------------------------------------- frame */
  private pose(dt: number): void {
    const s = STATION[this.station], k = 1 - Math.exp(-dt * 7), ty = s.yaw - this.mx * s.yawR, tp = s.pitch + this.my * s.pitchR; this.go = Math.min(1, this.go + dt / 0.75); const e = ease(this.go); this.zoom += ((this.zooming ? 1 : 0) - this.zoom) * (1 - Math.exp(-dt * 9));
    if (dt === 0) { this.yaw = ty; this.pitch = tp; this.go = 1; } else if (this.go < 1) { this.yaw = this.fromYaw + (ty - this.fromYaw) * e; this.pitch += (tp - this.pitch) * k; } else { this.yaw += (ty - this.yaw) * k; this.pitch += (tp - this.pitch) * k; }
    const c = this.camera, b = Math.sin(this.t * 1.1) * 0.0025, w = Math.sin(Math.min(1, this.go) * Math.PI * 3) * 0.012 * (1 - e); this.v.set(AT + s.at[0] + this.mx * 0.06, s.at[1] + b + w, s.at[2]); if (this.go < 1 && dt > 0) c.position.lerpVectors(this.from, this.v, e); else c.position.copy(this.v);
    c.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); const f = (this.go < 1 ? this.fromFov + (s.fov - this.fromFov) * e : s.fov) * (1 - 0.45 * this.zoom); if (Math.abs(c.fov - f) > 0.01) { c.fov = f; c.updateProjectionMatrix(); } c.updateMatrixWorld();
    if (this.post) { const f2 = this.station === 'mostrador' ? 2.0 : 1.75; this.post.focus.value += (f2 - this.post.focus.value) * Math.min(1, dt * 4); }
  }
  /** Pieces waiting on the pan for a yes or a no. */
  private hold(dt: number): void {
    if (!this.held.length) return; this.quiet = 0; this.heldT += dt; const k = ease(this.heldT / 0.6), p = this.v; this.held.slice(0, 2).forEach((id, i) => { const it = this.items.get(id); if (!it) return; const s = it.offer.spec, f = Math.min(1, 0.33 / s.length); p.set(SCALE.x, this.room.pan.position.y - 0.010 + i * 0.035, SCALE.z + i * 0.012).sub(it.from).multiplyScalar(k).add(it.from); p.y += Math.sin(k * Math.PI) * 0.2; it.pivot.position.copy(p); it.pivot.rotation.set(0.10 * i, i * 0.5, 0); it.pivot.scale.setScalar(1 + (f - 1) * k); });
    if (this.heldT > 0.6) { this.load = this.heldKg; const cb = this.heldCb; this.heldCb = null; cb?.(); }
  }
  private act(dt: number): void {
    const a = this.acts[0]; if (!a) { if (!this.held.length) this.load = 0; return; } this.quiet = 0; a.t += dt * (1 + 0.7 * (this.acts.length - 1)); const p = this.v;
    if (a.kind === 'cosa') { const k = ease(a.t / 0.45); this.parcel.visible = true; p.lerpVectors(a.from, BAG, k); p.y += Math.sin(k * Math.PI) * 0.25 + 0.18 * k; this.parcel.position.copy(p); this.parcel.scale.setScalar(0.8); this.parcel.rotation.y = k * 2; if (a.t >= 0.45) { this.parcel.visible = false; this.setBag(this.bagN + a.n); this.acts.shift(); a.onBag(); } return; }
    const it = a.item, pv = it.pivot, up = 0.55, onPan = 1.25, wrap = 1.75, s = it.offer.spec, fit = Math.min(1, 0.33 / s.length);
    if (a.t < up) { const k = ease(a.t / up); p.set(SCALE.x, SCALE.pan - 0.008, SCALE.z).sub(it.home).multiplyScalar(k).add(it.home); p.y += Math.sin(k * Math.PI) * 0.22; pv.position.copy(p); pv.rotation.set(pv.rotation.x * (1 - k), it.yaw * (1 - k), 0); pv.scale.setScalar(1 + (fit - 1) * k); this.load = 0; }
    else if (a.t < onPan) { pv.position.set(SCALE.x, SCALE.pan - 0.010 + this.room.pan.position.y - SCALE.pan, SCALE.z); pv.rotation.set(0, 0, 0); if (!a.said) { a.said = true; this.load = s.massKg; a.onScale(); } }
    else { if (pv.visible) { pv.visible = false; it.state = 'bolsa'; this.load = 0; this.parcel.visible = true; const q = Math.min(1.25, 0.7 + s.massKg * 0.25); this.parcel.scale.setScalar(q); } const k = ease((a.t - onPan) / (wrap - onPan)); p.set(SCALE.x, SCALE.pan + 0.04, SCALE.z).lerp(BAG, k); p.y += Math.sin(k * Math.PI) * 0.12 + 0.22 * k * (1 - k) + 0.1 * k; this.parcel.position.copy(p); this.parcel.rotation.set(0, k * 0.8, 0); if (a.t >= wrap) { this.parcel.visible = false; pv.position.copy(it.home); this.setBag(this.bagN + 1); this.acts.shift(); a.onBag(); } }
  }
  render(dt: number): void {
    this.update(dt); this.post.render();
  }
  update(dt: number): void {
    this.t += dt; this.time.value = this.t; this.quiet += dt; this.pose(dt); this.hold(dt); this.act(dt);
    const deck = Math.atan2(CASE.deckB - CASE.deckF, CASE.zf - 0.06 - CASE.zb);
    for (const it of this.items.values()) if (it.state === 'bandeja') { const on = this.hot?.t === 'pieza' && this.hot.id === it.offer.id ? 1 : 0; if (on !== it.lift) { it.lift += (on - it.lift) * (1 - Math.exp(-dt * 12)); if (Math.abs(on - it.lift) < 0.002) it.lift = on; it.pivot.position.set(it.home.x, it.home.y + 0.045 * it.lift, it.home.z + 0.02 * it.lift); it.pivot.rotation.set(deck + 0.22 * it.lift, it.yaw, 0); this.quiet = 0; } }
    this.glow += ((this.hot?.t === 'cosa' ? 1 : 0) - this.glow) * (1 - Math.exp(-dt * 12)); this.S.hlK.value = this.glow;
    // needle: a real one overshoots
    const h = Math.min(dt, 0.033), n = Math.max(1, Math.round(dt / h)); for (let i = 0; i < n; i++) { this.needleV += ((this.load - this.needle) * 190 - this.needleV * 9) * (dt / n); this.needle += this.needleV * (dt / n); } this.room.needle.rotation.z = -(dialAngle(Math.max(0, this.needle)) - Math.PI * 0.92); this.room.pan.position.y = SCALE.pan - Math.max(0, this.needle) * 0.006;
    this.room.fan.rotation.z -= dt * 17; this.room.fanHead.rotation.y = Math.sin(this.t * 0.42) * 0.55; this.room.ribbons.rotation.set(0.25 + Math.sin(this.t * 11) * 0.10, Math.sin(this.t * 7.3) * 0.12, 0); this.room.cat.scale.y = 1 + Math.sin(this.t * 1.7) * 0.012; this.room.strips.rotation.z = Math.sin(this.t * 0.9) * 0.002;
    const a = this.acts[0]; this.cacho.update(dt, this.t, this.camera.position.x - AT, a?.kind === 'pesar' ? (a.item.pivot.visible ? a.item.pivot.position : this.parcel.position) : this.held.length && this.heldT < 0.9 ? (this.items.get(this.held[0]!)?.pivot.position ?? null) : null);
    if (this.quiet < 0.4 || this.frame % 6 === 0) this.down.shadow.needsUpdate = true; this.frame++;
  }
  resize(w: number, h: number, ratio: number): void { this.renderer.setPixelRatio(ratio); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  dispose(): void { for (const i of this.items.values()) i.m.dispose(); this.scene.traverse((o) => { const q = o as THREE.Mesh; if (q.isMesh) q.geometry.dispose(); const l = o as THREE.DirectionalLight; if (l.isDirectionalLight) l.shadow.dispose(); }); this.S.dispose(); this.post.pipeline.dispose(); }
}
