import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { B } from './figure';
import type { Layout } from './build';
import type { PersonRig } from './rig';

/**
 * A scanned avatar (Microsoft Rocketbox, MIT: see docs/ASSETS.md) worn over a guest's rig. The sculpted rig still decides
 * everything (where the guest looks, talks, drinks, claps, where the hands rest); this copies that pose onto the avatar's
 * 3ds Max Biped skeleton: trunk, neck, head and eyes turn as the rig's do, both arms and both legs are solved again for the
 * avatar's own lengths so wrists and feet land where the rig put them, fingers rest half curled, the jaw opens with speech.
 */
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3();
const _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _n = new THREE.Matrix4();
/** three's loader turns spaces in node names into underscores. */
const nm = (n: string): string => n.replace(/_/g, ' ').replace(/^Bip0\d /, 'Bip01 ');
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

/** Rotation taking direction d0 (with reference n0 fixing the twist) onto d1 (reference n1). */
function turn(d0: THREE.Vector3, n0: THREE.Vector3, d1: THREE.Vector3, n1: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const f = (d: THREE.Vector3, n: THREE.Vector3, m: THREE.Matrix4) => { const a = _e.copy(d).normalize(), c = _f.crossVectors(a, n).normalize(), b = new THREE.Vector3().crossVectors(c, a); return m.makeBasis(a, b, c); };
  f(d0, n0, _m).transpose(); f(d1, n1, _n).multiply(_m); return out.setFromRotationMatrix(_n);
}
/** Two-bone reach: elbow (or knee) position for a root at S aiming at W, bending toward `pole`. */
function reach(S: THREE.Vector3, W: THREE.Vector3, pole: THREE.Vector3, a: number, b: number, E: THREE.Vector3): THREE.Vector3 {
  const d = _a.copy(W).sub(S); let L = d.length(); d.divideScalar(L || 1); L = Math.min(L, (a + b) * 0.995); L = Math.max(L, Math.abs(a - b) * 1.05);
  const c = Math.min(1, Math.max(-1, (a * a + L * L - b * b) / (2 * a * L))), h = a * Math.sqrt(1 - c * c), side = _b.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
  return E.copy(S).addScaledVector(d, a * c).addScaledVector(side, h);
}

interface Rest { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3; parent: number; }
const NAMES = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'MJaw', 'LEye', 'REye', 'L Clavicle', 'R Clavicle', 'L UpperArm', 'R UpperArm', 'L Forearm', 'R Forearm', 'L Hand', 'R Hand', 'L Thigh', 'R Thigh', 'L Calf', 'R Calf', 'L Foot', 'R Foot', 'LEyeBlinkTop', 'REyeBlinkTop', 'LEyeBlinkBottom', 'REyeBlinkBottom'] as const;
type Name = (typeof NAMES)[number];

export class Avatar {
  readonly mesh: THREE.SkinnedMesh[] = []; private bones: THREE.Bone[] = []; private rest: Rest[] = []; private ix = {} as Record<Name, number>;
  private D: THREE.Quaternion[] = []; private P: THREE.Vector3[] = []; private done: Uint8Array; private fixed: Uint8Array; private s = 1;
  private A = new Map<number, THREE.Quaternion>(); private fingers: { i: number; axis: THREE.Vector3; ang: number }[] = []; private order: number[] = [];
  private len = { ua: [0, 0], fa: [0, 0], th: [0, 0], ca: [0, 0] }; private tgt = [new THREE.Vector3(), new THREE.Vector3()];

  private constructor(private L: Layout | null, scene: THREE.Group, height = 1.75) {
    scene.updateMatrixWorld(true); let src: THREE.SkinnedMesh[] = []; scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) src.push(o as THREE.SkinnedMesh); }); src = src.filter((m) => m.skeleton === src[0]!.skeleton);
    const sk = src[0]!.skeleton, joints = sk.bones, bm = src[0]!.bindMatrix.clone();
    // bind pose of every joint, in the avatar's own frame; then turn it so it faces +z with +x to its left, like the rig
    const W = joints.map((_, j) => bm.clone().multiply(sk.boneInverses[j]!.clone().invert()));
    const pos = (n: string) => _c.setFromMatrixPosition(W[joints.findIndex((b) => b.name.endsWith(n))]!).clone();
    const left = pos('LEye').sub(pos('REye')).normalize(), up = pos('Head').sub(pos('Pelvis')).normalize(), fwd = new THREE.Vector3().crossVectors(left, up).normalize(), lx = new THREE.Vector3().crossVectors(up, fwd);
    const F = new THREE.Matrix4().makeBasis(lx, up, fwd).transpose();   // avatar axes to rig axes
    for (let j = 0; j < joints.length; j++) { W[j]!.premultiply(F); const r: Rest = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3(), parent: joints.indexOf(joints[j]!.parent as THREE.Bone) }; W[j]!.decompose(r.p, r.q, r.s); this.rest.push(r); }
    for (const n of NAMES) this.ix[n] = joints.findIndex((b) => nm(b.name) === `Bip01 ${n}`);
    const miss = NAMES.filter((n) => this.ix[n] < 0); if (miss.length) console.error("avatar: missing", miss.join(","), joints.slice(0, 12).map((b) => b.name).join("|"));
    const R = (n: Name) => this.rest[this.ix[n]]!.p;
    // size: the trunk, pelvis to head, matches the rig's
    const k = L?.k.p ?? [], kv = (b: number) => new THREE.Vector3(...(k[b] as [number, number, number]));
    this.s = L ? kv(B.head).distanceTo(kv(B.pelvis)) / R('Head').distanceTo(R('Pelvis')) : height / (this.topRest(src, F) || 1.75);
    for (const i of [0, 1]) { const sd = i ? 'R' : 'L'; this.len.ua[i] = R(`${sd} UpperArm` as Name).distanceTo(R(`${sd} Forearm` as Name)) * this.s; this.len.fa[i] = R(`${sd} Forearm` as Name).distanceTo(R(`${sd} Hand` as Name)) * this.s; this.len.th[i] = R(`${sd} Thigh` as Name).distanceTo(R(`${sd} Calf` as Name)) * this.s; this.len.ca[i] = R(`${sd} Calf` as Name).distanceTo(R(`${sd} Foot` as Name)) * this.s; }
    // trunk and head: each avatar segment laid along the rig's resting segment, twist kept by the side axis
    const seg = (n: Name, to: Name, b: number, bt: number) => L && this.A.set(this.ix[n], turn(_c.copy(R(to)).sub(R(n)), X, _d.copy(kv(bt)).sub(kv(b)), X, new THREE.Quaternion()));
    seg('Pelvis', 'Spine1', B.pelvis, B.chest); seg('Spine', 'Spine2', B.spine, B.chest); seg('Spine1', 'Neck', B.spine, B.neck); seg('Spine2', 'Neck', B.chest, B.neck); seg('Neck', 'Head', B.neck, B.head);
    this.A.set(this.ix.Head, (this.A.get(this.ix.Neck) ?? new THREE.Quaternion()).clone());
    for (const i of [0, 1] as const) { const sd = i ? 'R' : 'L'; seg(`${sd} Clavicle` as Name, `${sd} UpperArm` as Name, B.clavL + i, B.uarL + i); }
    // hands: the avatar's resting hand (fingers out, back up) onto the rig's resting hand frame
    for (const i of [0, 1] as const) {
      const sd = i ? 'R' : 'L', h = this.ix[`${sd} Hand` as Name], fi = (n: number) => this.rest[joints.findIndex((b) => nm(b.name) === `Bip01 ${sd} Finger${n}`)]!.p;
      const fing = _c.copy(fi(2)).sub(this.rest[h]!.p).normalize(), across = _d.copy(fi(1)).sub(fi(3)).normalize(), back = new THREE.Vector3().crossVectors(across, fing).multiplyScalar(i ? -1 : 1).normalize();
      const fr = L?.hand[i], ourF = fr ? new THREE.Vector3(...fr.Z).negate() : new THREE.Vector3(0, -0.35, 1).normalize(), ourB = fr ? new THREE.Vector3(...fr.Y) : new THREE.Vector3(0, 1, 0.35).normalize();
      this.A.set(h, turn(fing.clone(), back, ourF, ourB, new THREE.Quaternion()));
      // a hand at rest is never flat: each finger joint bends a little toward the palm, the thumb less
      for (let f = 0; f < 5; f++) for (let jn = 0; jn < 3; jn++) { const j = joints.findIndex((b) => nm(b.name) === `Bip01 ${sd} Finger${f}${jn ? jn : ''}`); if (j >= 0) this.fingers.push({ i: j, axis: new THREE.Vector3().crossVectors(back, fing).normalize(), ang: f === 0 ? 0.12 + 0.10 * jn : 0.22 + 0.16 * jn + 0.05 * f }); }
    }
    // new bones, bound in the turned frame; the meshes follow them
    const inv: THREE.Matrix4[] = []; for (let j = 0; j < joints.length; j++) { const o = new THREE.Bone(); o.name = joints[j]!.name; o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false; this.bones.push(o); inv.push(W[j]!.clone().invert()); this.D.push(new THREE.Quaternion()); this.P.push(new THREE.Vector3()); }
    const skel = new THREE.Skeleton(this.bones, inv);
    for (const m of src) {
      const g = m.geometry.clone(); g.applyMatrix4(F.clone().multiply(m.bindMatrix)); const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
      for (const mt of mats) { mt.envMapIntensity = 0.6; if (mt.transparent || mt.alphaMap || mt.name.includes('opacity')) { mt.transparent = false; mt.alphaTest = 0.4; mt.side = THREE.DoubleSide; mt.depthWrite = true; } if (mt.name.includes('head')) { mt.roughness = 0.52; } }
      const o = new THREE.SkinnedMesh(g, m.material); o.bindMode = THREE.DetachedBindMode; o.bind(skel, new THREE.Matrix4()); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; this.mesh.push(o);
    }
    { let t = -1e9; for (const o of this.mesh) { const p = o.geometry.attributes.position!; for (let i = 0; i < p.count; i++) t = Math.max(t, p.getY(i)); } this.top = t; }
    this.done = new Uint8Array(joints.length); this.fixed = new Uint8Array(joints.length);
    // parents before children
    const seen = new Set<number>(), visit = (j: number): void => { if (seen.has(j)) return; const p = this.rest[j]!.parent; if (p >= 0) visit(p); seen.add(j); this.order.push(j); }; for (let j = 0; j < joints.length; j++) visit(j);
  }

  private hat: { o: THREE.Mesh; at: THREE.Vector3 } | null = null; private top = 0;
  /** A boina on the crown, tipped a little back and to one side; it follows the head bone. */
  addHat(color: readonly number[], kind: 'boina' | 'gorro' = 'boina'): THREE.Mesh {
    const g = kind === 'gorro' ? new THREE.SphereGeometry(0.118, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.62) : new THREE.SphereGeometry(0.112, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.5); if (kind === 'gorro') { g.scale(1, 0.62, 1.05); g.translate(0, 0.012, 0); } else g.scale(1, 0.30, 1.04); const stem = new THREE.CylinderGeometry(0.004, 0.006, 0.014, 8); stem.translate(0, 0.036, 0);
    const band = new THREE.TorusGeometry(0.098, 0.006, 6, 36); band.rotateX(Math.PI / 2); const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color[0], color[1], color[2]), roughness: 0.96 }); if (kind === 'gorro') { stem.scale(0, 0, 0); band.scale(0.97, 0.97, 4.5); band.translate(0, -0.012, 0); }
    const o = new THREE.Mesh(g, m); for (const x of [stem, band]) { const c = new THREE.Mesh(x, m); c.castShadow = true; o.add(c); } o.matrixAutoUpdate = false; o.castShadow = true; o.frustumCulled = false;
    const h = this.rest[this.ix.Head]!; this.hat = { o, at: new THREE.Vector3(0, this.top - (kind === 'gorro' ? 0.072 : 0.042) - h.p.y, kind === 'gorro' ? -0.004 : 0.012) }; return o;
  }
  /** A butcher's apron hanging from the chest past the knees, in the avatar's resting frame scaled to its height. */
  addApron(color: readonly number[]): THREE.Group {
    const s = this.s, R = (n: Name) => this.rest[this.ix[n]]!.p, top = R('Neck').y * s - 0.015, waist = R('Spine').y * s + 0.02, knee = R('L Calf').y * s + 0.02, hip = R('L Thigh').distanceTo(R('R Thigh')) * s;
    const rows = 26, cols = 14, pos: number[] = [], idx: number[] = [], uvs: number[] = [], col: number[] = [];
    for (let r = 0; r <= rows; r++) { const y = knee + (top - knee) * (r / rows), bib = Math.min(1, Math.max(0, (y - waist) / 0.05)), half = (1 - bib) * hip * 1.35 + bib * 0.118, rad = 0.17 + (1 - bib) * 0.06 + 0.04 * Math.sin(Math.PI * Math.min(1, Math.max(0, (y - knee) / (top - knee)))), cz = -0.03 - bib * 0.02;
      for (let c = 0; c <= cols; c++) { const a = (c / cols - 0.5) * 2 * (half / rad); const fold = 0.006 * Math.sin(y * 37 + c) + (1 - bib) * 0.010 * Math.sin(c * 1.9 + y * 3); pos.push(rad * Math.sin(a), y, cz + rad * Math.cos(a) + fold); uvs.push(c / cols, r / rows); const sh = (0.72 + 0.28 * Math.cos(a * 1.3)) * (0.86 + 0.14 * Math.min(1, (y - knee) / 0.3)) * (1 - 0.10 * (1 - bib) * (0.5 + 0.5 * Math.sin(c * 1.9 + y * 3))); col.push(sh, sh * 0.99, sh * 0.97); } }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1; idx.push(a, b, d, b, e, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color[0], color[1], color[2]), roughness: 0.92, side: THREE.DoubleSide, vertexColors: true }), o = new THREE.Group(), a = new THREE.Mesh(g, m); a.castShadow = a.receiveShadow = true; o.add(a);
    // neck strap: from the bib's top corners up and round behind the neck
    const nk = R('Neck').y * s, tz = -0.03 - 0.02 + 0.17 + 0.04 * 0.0; for (const sd of [-1, 1]) { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 6), m), p0 = new THREE.Vector3(sd * 0.105, top, tz + 0.01), p1 = new THREE.Vector3(sd * 0.055, nk + 0.05, -0.02), mid = p0.clone().add(p1).multiplyScalar(0.5); st.position.copy(mid); st.scale.y = p0.distanceTo(p1); st.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize()); o.add(st); }
    return o;
  }
  /** Swap every material for a node material with the same maps, passed through `wrap` (the shop lights its own materials). */
  relight(wrap: (m: THREE.Material) => THREE.Material, gain = 1): void {
    const done = new Map<THREE.Material, THREE.Material>();
    const conv = (m: THREE.Material): THREE.Material => { let n = done.get(m); if (n) return n; const o = m as THREE.MeshStandardMaterial, k = new THREE.MeshStandardNodeMaterial(); k.setValues({ map: o.map, normalMap: o.normalMap, color: o.color.clone().multiplyScalar(gain), roughness: o.roughness, metalness: o.metalness, alphaTest: o.alphaTest, side: o.side, transparent: o.transparent, vertexColors: o.vertexColors }); k.name = o.name; n = wrap(k); done.set(m, n); return n; };
    for (const o of this.mesh) o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
    if (this.hat) this.hat.o.traverse((x) => { const mm = x as THREE.Mesh; if (mm.isMesh) mm.material = conv(mm.material as THREE.Material); });
  }
  static async load(url: string, L: Layout): Promise<Avatar> { const g = await new GLTFLoader().loadAsync(url); return new Avatar(L, g.scene); }
  /** An avatar with no rig behind it (Don Cacho), scaled to `height` metres; drive it with driveStanding. */
  static async standing(url: string, height: number): Promise<Avatar> { const g = await new GLTFLoader().loadAsync(url); return new Avatar(null, g.scene, height); }
  private topRest(src: THREE.SkinnedMesh[], F: THREE.Matrix4): number { let t = -1e9; const v = new THREE.Vector3(); for (const m of src) { const p = m.geometry.attributes.position!; for (let i = 0; i < p.count; i += 7) { v.fromBufferAttribute(p, i).applyMatrix4(m.bindMatrix).applyMatrix4(F); t = Math.max(t, v.y); } } return t; }
  /**
   * Standing, facing +z in its own frame: the head turns by `yaw` and `pitch` (radians), the jaw opens by `open` (0..1),
   * each hand reaches for its point (frame of `G`, metres) or hangs at the side when null.
   */
  driveStanding(G: THREE.Matrix4, yaw: number, pitch: number, open: number, hands: [THREE.Vector3 | null, THREE.Vector3 | null], lean = 0): void {
    const ix = this.ix, D = this.D, P = this.P, rs = this.rest, s = this.s; this.done.fill(0); this.fixed.fill(0);
    const local = (j: number) => { const p = rs[j]!.parent; if (p < 0 || !this.done[p]) { P[j]!.copy(rs[j]!.p).multiplyScalar(s); return; } P[j]!.copy(rs[j]!.p).sub(rs[p]!.p).multiplyScalar(s).applyQuaternion(D[p]!).add(P[p]!); };
    const neck = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * 0.4, yaw * 0.45, 0, 'YXZ')), head = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    for (const j of this.order) {
      if (this.fixed[j]) { this.done[j] = 1; continue; }
      const p = rs[j]!.parent; D[j]!.copy(p >= 0 && this.done[p] ? D[p]! : _r.identity()); local(j);
      if (j === ix.Spine) D[j]!.setFromAxisAngle(X, lean * 0.5); else if (j === ix.Spine2) D[j]!.setFromAxisAngle(X, lean);
      else if (j === ix.Neck) D[j]!.copy(neck); else if (j === ix.Head || j === ix.LEye || j === ix.REye) D[j]!.copy(head);
      else if (j === ix.MJaw) D[j]!.copy(head).multiply(_r.setFromAxisAngle(X, 0.16 * open));
      else if (j === ix['L Hand'] || j === ix['R Hand']) D[j]!.copy(this.A.get(j)!);
      else if (j === ix['L Clavicle'] || j === ix['R Clavicle']) D[j]!.setFromAxisAngle(Z, (j === ix['L Clavicle'] ? -1 : 1) * 0.06);
      this.done[j] = 1;
      for (const i of [0, 1] as const) {
        const sd = i ? 'R' : 'L', ua = ix[`${sd} UpperArm` as Name], sg = i ? -1 : 1;
        if (j !== ua) continue; const S = P[ua]!, t = this.tgt[i]!; if (hands[i]) t.copy(hands[i]!); else t.copy(S).add(_c.set(sg * 0.06, -0.50 * s, 0.10)); const d = _d.copy(t).sub(S), m = 0.97 * (this.len.ua[i]! + this.len.fa[i]!); if (d.length() > m) t.copy(S).addScaledVector(d.normalize(), m);
        this.limb(ua, ix[`${sd} Forearm` as Name], ix[`${sd} Hand` as Name], t, _s.set(sg * 0.7, -0.7, -0.4), this.len.ua[i]!, this.len.fa[i]!, Z);
      }
    }
    for (const f of this.fingers) { const p = rs[f.i]!.parent; D[f.i]!.copy(D[p]!).multiply(_r.setFromAxisAngle(f.axis, f.ang * 2.1)); local(f.i); }
    if (this.hat) { const at = _b.copy(this.hat.at).multiplyScalar(s).applyQuaternion(D[ix.Head]!).add(P[ix.Head]!); this.hat.o.matrix.compose(at, _r.copy(D[ix.Head]!).multiply(_c.set(0, 0, 0).length() ? _q : _q.setFromEuler(new THREE.Euler(-0.06, 0, 0))), _s.set(s, s, s)).premultiply(G); }
    for (let j = 0; j < this.bones.length; j++) this.bones[j]!.matrixWorld.compose(P[j]!, _q.copy(D[j]!).multiply(rs[j]!.q), _s.copy(rs[j]!.s).multiplyScalar(s)).premultiply(G);
  }

  /** Copy the rig's pose onto the avatar. Matrices are in the people group's frame, like the rig's bones. */
  drive(rig: PersonRig): void {
    const { x, q, G } = rig.pose, k = this.L!.k.p, ix = this.ix, D = this.D, P = this.P, rs = this.rest, s = this.s; this.done.fill(0);
    const set = (j: number, d: THREE.Quaternion) => { D[j]!.copy(d); };
    const local = (j: number) => { const p = rs[j]!.parent; if (p < 0 || !this.done[p]) { P[j]!.copy(rs[j]!.p).multiplyScalar(s); return; } P[j]!.copy(rs[j]!.p).sub(rs[p]!.p).multiplyScalar(s).applyQuaternion(D[p]!).add(P[p]!); };
    const rigQ = (b: number, j: number) => _q.copy(q[b]!).multiply(this.A.get(j) ?? _r.identity());
    this.fixed.fill(0);
    for (const j of this.order) {
      if (this.fixed[j]) { this.done[j] = 1; continue; }
      const p = rs[j]!.parent; D[j]!.copy(p >= 0 && this.done[p] ? D[p]! : _r.identity());
      if (j === ix.Pelvis) { set(j, rigQ(B.pelvis, j)); P[j]!.copy(x[B.pelvis]!); this.done[j] = 1; continue; }
      local(j);
      if (j === ix.Spine) set(j, rigQ(B.spine, j)); else if (j === ix.Spine1) set(j, _q.copy(q[B.spine]!).slerp(q[B.chest]!, 0.5).multiply(this.A.get(j)!)); else if (j === ix.Spine2) set(j, rigQ(B.chest, j));
      else if (j === ix.Neck) set(j, rigQ(B.neck, j)); else if (j === ix.Head) set(j, rigQ(B.head, j));
      else if (j === ix.LEye || j === ix.REye) set(j, _q.copy(q[j === ix.LEye ? B.eyeL : B.eyeR]!).multiply(this.A.get(ix.Head)!));
      else if (j === ix.MJaw) { const rel = _r.copy(q[B.head]!).invert().multiply(q[B.jaw]!), open = Math.max(0, 2 * Math.atan2(rel.x, rel.w)) / 0.05; set(j, _q.copy(q[B.head]!).multiply(this.A.get(ix.Head)!).multiply(_r.setFromAxisAngle(X, 0.16 * Math.min(1.3, open)))); }
      else if (j === ix.LEyeBlinkTop || j === ix.REyeBlinkTop) { const rel = _r.copy(q[B.head]!).invert().multiply(q[B.lids]!), lid = 2 * Math.atan2(rel.x, rel.w); set(j, _q.copy(q[B.head]!).multiply(this.A.get(ix.Head)!).multiply(_r.setFromAxisAngle(X, Math.max(0, lid - 0.05) * 0.9))); }
      else if (j === ix['L Clavicle'] || j === ix['R Clavicle']) set(j, rigQ(j === ix['L Clavicle'] ? B.clavL : B.clavR, j));
      else if (j === ix['L Hand'] || j === ix['R Hand']) set(j, rigQ(j === ix['L Hand'] ? B.hanL : B.hanR, j));
      else if (j === ix['L Foot'] || j === ix['R Foot']) set(j, q[j === ix['L Foot'] ? B.footL : B.footR]!);
      this.done[j] = 1;
      // limbs: once the root joint is placed, solve both bones again for the avatar's lengths
      for (const i of [0, 1] as const) {
        const sd = i ? 'R' : 'L', ua = ix[`${sd} UpperArm` as Name], fa = ix[`${sd} Forearm` as Name], ha = ix[`${sd} Hand` as Name], th = ix[`${sd} Thigh` as Name], ca = ix[`${sd} Calf` as Name], ft = ix[`${sd} Foot` as Name];
        if (j === ua) { const S = P[ua]!, t = this.tgt[i]!.copy(x[B.hanL + i]!), d = _d.copy(t).sub(S), m = 0.84 * (this.len.ua[i]! + this.len.fa[i]!);   /* out of reach: the hand stays at table height, nearer the body */ if (d.length() > m) { const dy = d.y, hz = Math.sqrt(Math.max(0, m * m - dy * dy)), hl = Math.hypot(d.x, d.z) || 1; if (Math.abs(dy) < m) t.set(S.x + d.x / hl * hz, t.y, S.z + d.z / hl * hz); else t.copy(S).addScaledVector(d.normalize(), m); } this.limb(ua, fa, ha, t, _s.copy(x[B.farL + i]!).sub(x[B.uarL + i]!).add(_c.set(0, -0.25, 0)), this.len.ua[i]!, this.len.fa[i]!, Z); }   /* never at full stretch: the elbow keeps a bend */
        if (j === th) this.limb(th, ca, ft, x[B.footL + i]!, _s.copy(x[B.shiL + i]!).sub(x[B.thiL + i]!).add(_d.set(0, 0, 0.3)), this.len.th[i]!, this.len.ca[i]!, _c.set(0, 0, -1));
      }
    }
    for (const f of this.fingers) { const p = rs[f.i]!.parent; D[f.i]!.copy(D[p]!).multiply(_r.setFromAxisAngle(f.axis, f.ang)); local(f.i); }
    // what the right hand holds moves with the avatar's hand, which sits where the avatar's arm could reach
    { const dv = _a.copy(P[ix['R Hand']]!).sub(x[B.hanR]!), M = _m.copy(G).multiply(_n.makeTranslation(dv.x, dv.y, dv.z)).multiply(new THREE.Matrix4().copy(G).invert()); for (const b of [B.prop, B.fork]) rig.boneAt(b).matrixWorld.premultiply(M); }
    if (this.hat) { const j = ix.Head, at = _b.copy(this.hat.at).multiplyScalar(s).applyQuaternion(_q.copy(q[B.head]!).multiply(this.A.get(j)!)).add(P[j]!); this.hat.o.matrix.compose(at, _r.copy(q[B.head]!).multiply(this.A.get(j)!).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, 0, 0.10))), _s.set(s, s, s)).premultiply(G); }

    for (let j = 0; j < this.bones.length; j++) this.bones[j]!.matrixWorld.compose(P[j]!, _q.copy(D[j]!).multiply(rs[j]!.q), _s.copy(rs[j]!.s).multiplyScalar(s)).premultiply(G);
    void k;
  }

  /** Upper and lower bone of an arm or a leg, so the end lands on `target`; `bend` is where it folds in the resting pose. */
  private limb(a: number, b: number, c: number, target: THREE.Vector3, pole: THREE.Vector3, la: number, lb: number, bend: THREE.Vector3): void {
    const rs = this.rest, D = this.D, P = this.P, S = P[a]!, E = reach(S, target, pole, la, lb, new THREE.Vector3());
    const d0 = _c.copy(rs[b]!.p).sub(rs[a]!.p).normalize(), n0 = new THREE.Vector3().crossVectors(d0, bend), d1 = new THREE.Vector3().copy(E).sub(S), f1 = new THREE.Vector3().copy(target).sub(E).normalize().multiplyScalar(lb).add(E).sub(E), n1 = new THREE.Vector3().crossVectors(d1, f1);
    turn(d0, n0, d1, n1, D[a]!);
    P[b]!.copy(E); const e0 = new THREE.Vector3().copy(rs[c]!.p).sub(rs[b]!.p).normalize(); turn(e0, n0, f1, n1, D[b]!); this.fixed[b] = 1;
  }
}
