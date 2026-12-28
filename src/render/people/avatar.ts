import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { B } from './figure';
import type { Layout } from './build';
import { plateToBody } from './cast';
import { Player, mixPose, type Clips, type Repertoire } from './mocap';
import { TABLE } from '../../config/layout';
import type { PersonRig } from './rig';
import { avatarMaterials, relightPerson } from './skin';

/**
 * A scanned avatar (Microsoft Rocketbox, MIT: see docs/ASSETS.md) that moves with captured motion (mocap.ts). At the table the
 * sculpted guest's rig stays as the brain (what they look at, when they talk, drink or clap, the face); the body comes from clips of people
 * sitting at a table, corrected so that they sit on this chair, rest their hands on this cloth, clear of the plate, and hold this glass.
 */
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3();
const _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _n = new THREE.Matrix4();
/** three's loader turns spaces in node names into underscores. */
const nm = (n: string): string => n.replace(/_/g, ' ').replace(/^Bip0\d /, 'Bip01 ');
const X_ = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), _s4 = new THREE.Quaternion(), _eu = new THREE.Euler(0, 0, 0, 'YXZ');
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, ease = (x: number): number => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (t * 6 - 15) + 10); };
/** Height of the chairs' seats; standing heights of the cast, metres. */
const SEAT = 0.465, TALL: Record<string, number> = { viejo: 1.72, vieja: 1.62, ruben: 1.75, suegro: 1.76, abuela: 1.53, tincho: 1.80, caro: 1.66, primo: 1.34 };
const basis = (x: [number, number, number], y: [number, number, number]): THREE.Quaternion => { const a = new THREE.Vector3(...x).normalize(), c = a.clone().cross(new THREE.Vector3(...y)).normalize(), b = c.clone().cross(a); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(a, b, c)); };
/** Hand joints: x runs to the fingers, y out of the palm. Right hand round an upright glass; both hands flat, fingers forward and a little in. */
const GRIP = basis([0.42, -0.05, 0.90], [0.90, 0, -0.42]), FLAT = [basis([-0.30, -0.18, 0.92], [0, -1, -0.2]), basis([0.30, -0.18, 0.92], [0, -1, -0.2])];
/** How far a full smile carries each face joint (metres: out, up, forward), left side. */
const SMILE: Record<string, [number, number, number]> = { MouthCorner: [0.0045, 0.0062, -0.0030], Cheek: [0.0012, 0.0036, 0.0018], Caninus: [0.0012, 0.0022, -0.0004], Upperlip: [0.0006, 0.0010, -0.0006], MouthBottom: [0.0022, 0.0016, -0.0014], Masseter: [0.0012, 0.0010, 0] };
const TRUNK = [1, 2, 3];
/** Who carries their back bent forward, radians. */
const LEAN: Record<string, number> = { abuela: 0.20, viejo: 0.05 };
interface Table { y: number; plate: THREE.Vector3; /** metres outside the top (negative inside), for a point in the guest's axes */ out: (p: THREE.Vector3) => number; }
interface Drive { dt: number; seat: number | null; lean: number; yaw: number; pitch: number; roll: number; aimYaw: number; aimPitch: number; open: number; lid: number; brow: number; smile: number; talk: number; clap: number; gaze?: number; table: Table | null; grip: { at: THREE.Vector3; q: THREE.Quaternion; r: number; up: boolean } | null; rest: [THREE.Vector3 | null, THREE.Vector3 | null] | null; reach: boolean; }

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
  private order: number[] = []; private names: string[] = []; private short: string[] = [];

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
    this.names = joints.map((b) => nm(b.name)); this.short = this.names.map((n) => n.replace('Bip01 ', '')); this.s = (L ? TALL[L.c.id] ?? height : height) / (this.topRest(src, F) || 1.75);
    // new bones, bound in the turned frame; the meshes follow them
    const inv: THREE.Matrix4[] = []; for (let j = 0; j < joints.length; j++) { const o = new THREE.Bone(); o.name = joints[j]!.name; o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false; this.bones.push(o); inv.push(W[j]!.clone().invert()); this.D.push(new THREE.Quaternion()); this.P.push(new THREE.Vector3()); }
    const skel = new THREE.Skeleton(this.bones, inv);
    for (const m of src) {
      const g = m.geometry.clone(); g.applyMatrix4(F.clone().multiply(m.bindMatrix));
      const o = new THREE.SkinnedMesh(g, m.material); o.bindMode = THREE.DetachedBindMode; o.bind(skel, new THREE.Matrix4()); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; this.mesh.push(o);
    }
    avatarMaterials(this.mesh);
    { let t = -1e9; for (const o of this.mesh) { const p = o.geometry.attributes.position!; for (let i = 0; i < p.count; i++) t = Math.max(t, p.getY(i)); } this.top = t; }
    this.done = new Uint8Array(joints.length); this.fixed = new Uint8Array(joints.length);
    // parents before children
    const seen = new Set<number>(), visit = (j: number): void => { if (seen.has(j)) return; const p = this.rest[j]!.parent; if (p >= 0) visit(p); seen.add(j); this.order.push(j); }; for (let j = 0; j < joints.length; j++) visit(j);
  }

  private hat: { o: THREE.Mesh; at: THREE.Vector3; tip: number } | null = null; private top = 0;
  /** A boina on the crown, tipped a little back and to one side; it follows the head bone. */
  addHat(color: readonly number[], kind: 'boina' | 'gorro' = 'boina'): THREE.Mesh {
    const g = kind === 'gorro' ? new THREE.SphereGeometry(0.118, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.62) : new THREE.SphereGeometry(0.112, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.5); if (kind === 'gorro') { g.scale(1, 0.62, 1.05); g.translate(0, 0.012, 0); } else g.scale(1, 0.30, 1.04); const stem = new THREE.CylinderGeometry(0.004, 0.006, 0.014, 8); stem.translate(0, 0.036, 0);
    const band = new THREE.TorusGeometry(0.098, 0.006, 6, 36); band.rotateX(Math.PI / 2); const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color[0], color[1], color[2]), roughness: 0.96 }); if (kind === 'gorro') { stem.scale(0, 0, 0); band.scale(0.97, 0.97, 4.5); band.translate(0, -0.012, 0); }
    const o = new THREE.Mesh(g, m); for (const x of [stem, band]) { const c = new THREE.Mesh(x, m); c.castShadow = true; o.add(c); } o.matrixAutoUpdate = false; o.castShadow = true; o.frustumCulled = false;
    const h = this.rest[this.ix.Head]!; this.hat = { o, at: new THREE.Vector3(0, this.top - (kind === 'gorro' ? 0.072 : 0.042) - h.p.y, kind === 'gorro' ? -0.004 : 0.012), tip: kind === 'gorro' ? 0 : 0.10 }; return o;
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
    const conv = (m: THREE.Material): THREE.Material => { let n = done.get(m); if (n) return n; if ((m as THREE.Material & { isNodeMaterial?: boolean }).isNodeMaterial) { n = relightPerson(m, wrap, gain); done.set(m, n); return n; } const o = m as THREE.MeshStandardMaterial, k = new THREE.MeshStandardNodeMaterial(); k.setValues({ map: o.map, normalMap: o.normalMap, color: o.color.clone().multiplyScalar(gain), roughness: o.roughness, metalness: o.metalness, alphaTest: o.alphaTest, side: o.side, transparent: o.transparent, vertexColors: o.vertexColors }); k.name = o.name; n = wrap(k); done.set(m, n); return n; };
    for (const o of this.mesh) o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
    if (this.hat) this.hat.o.traverse((x) => { const mm = x as THREE.Mesh; if (mm.isMesh) mm.material = conv(mm.material as THREE.Material); });
  }
  static async load(url: string, L: Layout): Promise<Avatar> { const g = await new GLTFLoader().loadAsync(url); return new Avatar(L, g.scene); }
  /** An avatar with no rig behind it (Don Cacho), scaled to `height` metres; drive it with driveStanding. */
  static async standing(url: string, height: number): Promise<Avatar> { const g = await new GLTFLoader().loadAsync(url); return new Avatar(null, g.scene, height); }
  private topRest(src: THREE.SkinnedMesh[], F: THREE.Matrix4): number { let t = -1e9; const v = new THREE.Vector3(); for (const m of src) { const p = m.geometry.attributes.position!; for (let i = 0; i < p.count; i += 7) { v.fromBufferAttribute(p, i).applyMatrix4(m.bindMatrix).applyMatrix4(F); t = Math.max(t, v.y); } } return t; }
  // ------------------------------------------------------------------------------------------------ captured motion
  private clips: Clips | null = null; player: Player | null = null; private bj: number[] = []; private fj: number[] = []; private off: THREE.Vector3[] = []; private Q: THREE.Quaternion[] = []; private X: THREE.Vector3[] = []; private aim = { y: 0, p: 0 }; private started = 0; private push = [new THREE.Vector3(), new THREE.Vector3()];
  /** Gives the avatar its clips. Until then it stays in its resting pose. */
  move(clips: Clips, rep: Repertoire, seed: number): void {
    this.clips = clips; this.player = new Player(clips, rep, seed); const h = clips.h, find = (n: string) => this.rest.length && this.names.indexOf(`Bip01 ${n}`); this.bj = h.body.map(find) as number[]; this.fj = h.fingers.map(find) as number[];
    this.off = this.bj.map((j, i) => { const p = h.parent[i]!; if (p < 0) return new THREE.Vector3(); const a = this.rest[this.bj[p]!]!; return this.rest[j]!.p.clone().sub(a.p).multiplyScalar(this.s).applyQuaternion(a.q.clone().invert()); }); this.Q = this.bj.map(() => new THREE.Quaternion()); this.X = this.bj.map(() => new THREE.Vector3());
  }
  /** Bends arm `i` (elbow kept on the side it already is) so the wrist lands on `T`; `lift` raises the elbow. Returns the forearm's lowest height above `table`'s cloth. */
  private bend(i: number, T: THREE.Vector3, lift: number, hang = 0): void {
    const { Q, X } = this, u = 7 + i * 4, S = X[u]!, E = X[u + 1]!, W = X[u + 2]!, a = this.off[u + 1]!.length(), b = this.off[u + 2]!.length(), e0 = E.clone().sub(S), f0 = W.clone().sub(E), d0 = W.clone().sub(S).normalize(), pole = e0.clone().addScaledVector(d0, -e0.dot(d0));
    const d = T.clone().sub(S); let L = d.length(); const m = 0.965 * (a + b); if (L > m) { d.multiplyScalar(m / L); L = m; T.copy(S).add(d); } d.divideScalar(L || 1); pole.applyQuaternion(_q.setFromUnitVectors(d0, d)); if (hang) pole.normalize().lerp(_d.set(i ? -0.26 : 0.26, -1, -0.70).normalize(), hang).multiplyScalar(0.12); pole.y += lift * 0.12; pole.addScaledVector(d, -pole.dot(d)).normalize();
    const c = Math.min(1, Math.max(-1, (a * a + L * L - b * b) / (2 * a * L))), E1 = S.clone().addScaledVector(d, a * c).addScaledVector(pole, a * Math.sqrt(1 - c * c)), e1 = E1.clone().sub(S), f1 = T.clone().sub(E1), n0 = e0.clone().cross(f0), n1 = e1.clone().cross(f1); if (n0.length() < 1e-4) n0.crossVectors(e0, pole);
    const h0 = Math.atan2(f0.x, f0.z), h1 = Math.atan2(f1.x, f1.z); let dh = h1 - h0; if (dh > Math.PI) dh -= 2 * Math.PI; if (dh < -Math.PI) dh += 2 * Math.PI;
    Q[u]!.premultiply(turn(e0, n0, e1, n1, new THREE.Quaternion())); Q[u + 1]!.premultiply(turn(f0, n0, f1, n1, new THREE.Quaternion())); Q[u + 2]!.premultiply(_q.setFromAxisAngle(Y, dh * 0.6)); E.copy(E1); W.copy(T);
  }
  private pose(o: Drive): void {
    const pl = this.player!, { Q, X, off, s, D, P, rest: rs } = this, par = this.clips!.h.parent, S = pl.update(o.dt, o.talk < 0.2 && o.clap < 0.1 && !o.grip?.up), T = o.table;
    const fk = (j: number, l: THREE.Quaternion, at = Q, x = X): void => { const p = par[j]!; at[j]!.copy(at[p]!).multiply(l); x[j]!.copy(off[j]!).applyQuaternion(at[p]!).add(x[p]!); };
    const tk = o.talk > 0.01 ? pl.talk(o.dt) : null, cl = o.clap > 0.01 ? pl.clap(o.dt) : null; if (cl) mixPose(S, cl, 0.85 * o.clap, TRUNK, []); if (tk) mixPose(S, tk, 0.35 * o.talk, TRUNK, []);
    // trunk: the clip's own, with a share of the turn of the head
    Q[0]!.copy(S.q[0]!); X[0]!.set(S.p.x * s, o.seat === null ? S.p.y * s : o.seat + (S.p.y - 0.45) * s, S.p.z * s); fk(1, S.q[1]!); if (o.lean) Q[1]!.premultiply(_q.setFromAxisAngle(X_, o.lean * 0.5)); fk(2, S.q[2]!); Q[2]!.premultiply(_q.setFromAxisAngle(Y, o.yaw * 0.07)); fk(3, S.q[3]!); Q[3]!.premultiply(_q.setFromEuler(_eu.set(o.lean * 0.5, o.yaw * 0.13, 0)));
    // arms: talking hands and applause over the calm ones
    const F = S.f; let held = 0;
    for (const i of [0, 1] as const) {
      const c0 = 6 + i * 4, js = [c0, c0 + 1, c0 + 2, c0 + 3], fs = Array.from({ length: 15 }, (_, k) => i * 15 + k), grip = i === 1 ? o.grip : null; let g = 0;
      if (tk && !grip) { for (const j of js) fk(j, tk.q[j]!); const y = (X[c0 + 3]!.y - X[3]!.y) / s; g = o.talk * smooth(-0.34, -0.16, y); if (g > 0.001) mixPose(S, tk, g, js, fs); }
      if (cl && !o.grip) mixPose(S, cl, o.clap, js, fs);   /* whoever holds a glass raises it, and the other hand stays on the cloth */
      for (const j of js) fk(j, S.q[j]!); const W = X[c0 + 3]!, hq = Q[c0 + 3]!, sg = i ? -1 : 1;
      if (grip) {   // the glass decides, the hand goes with it: palm against it, thumb side up
        mixPose(S, pl.glass, 1, [], fs); hq.copy(grip.q).multiply(GRIP); const w = _c.copy(grip.at).sub(_a.set(0.088, 0, 0).applyQuaternion(hq).multiplyScalar(s)).sub(_b.set(0, grip.r + 0.012, 0).applyQuaternion(hq).multiplyScalar(s)).clone(), keep = hq.clone(); this.bend(i, w, this.raise[i]!, 0.75); hq.copy(keep); this.settle(i, w, T, o.dt, true);
      } else {
        const yc = (W.y - X[0]!.y) / s + S.p.y, t = W.clone(); let moved = 0;
        if (T && o.seat !== null) {
          const low = Math.max((1 - smooth(0.06, 0.28, yc - 0.785)) * (1 - (o.grip ? 0 : o.clap)) * (1 - 0.85 * g), o.grip ? o.clap : 0), palm = _a.set(0.075 * s, 0, 0).applyQuaternion(hq).add(t);
          t.y += (T.y + 0.006 + (yc - 0.745) * (o.grip ? 1 - o.clap : 1) * s - t.y) * low;
          for (let it = 0; it < 3; it++) {   /* sideways round the plate, and the wrist never behind the edge: a palm rests on cloth, not on air */
            palm.set(0.075 * s, 0, 0).applyQuaternion(hq).add(t); let nx = palm.x - T.plate.x + sg * 0.06, nz = palm.z - T.plate.z; const r = Math.hypot(nx, nz) || 1, need = 0.175 - r; if (need > 0) { nx /= r; nz /= r; if (nz < 0) nz *= 0.2; if (Math.abs(nx) < 0.5) nx = Math.sign(nx || sg) * 0.5; t.x += nx * need * low; t.z += nz * need * low; }
            const out = T.out(t) + 0.012; if (out > 0) { const e = 0.01, gx = (T.out(_d.set(t.x + e, t.y, t.z)) + 0.012 - out) / e, gz = (T.out(_d.set(t.x, t.y, t.z + e)) + 0.012 - out) / e; t.x -= gx * out * low; t.z -= gz * out * low; }
          }
          moved = low; const pu = this.push[i]!, k = o.dt > 0 ? 1 - Math.exp(-o.dt * 7) : 1; if (this.started) { pu.x += (t.x - W.x - pu.x) * k; pu.z += (t.z - W.z - pu.z) * k; } else pu.set(t.x - W.x, 0, t.z - W.z); t.x = W.x + pu.x; t.z = W.z + pu.z;   /* corrections glide: a hand that crosses its plate goes over it, it does not jump round */
        }
        const rest = o.rest?.[i]; if (rest) { const w = o.reach ? 1 : 1 - g; t.lerp(rest, w); hq.slerp(_q.copy(FLAT[i]!), w); moved = Math.max(moved, w); }
        if (T && T.out(t) < 0.02) t.y = Math.max(t.y, T.y + 0.022);
        if (moved > 0.001 || t.distanceToSquared(W) > 1e-7) { const keep = hq.clone(); this.bend(i, t, this.raise[i]!); if (rest) hq.copy(keep); } this.settle(i, W, T, o.dt);
        held = Math.max(held, 1 - smooth(0.17, 0.27, _a.copy(W).sub(X[3]!).sub(_b.set(0, 0.36 * s, 0.10 * s)).length() / s));   /* a hand at the face: the head stays with it */
      }
    }
    this.started = 1;
    // neck and head: towards what they look at, with a fifth of the captured wandering left in
    const gz = 0.80 * (1 - 0.75 * held) * (o.gaze ?? 1); fk(4, S.q[4]!); Q[4]!.slerp(_q.setFromEuler(_eu.set(-o.pitch * 0.4, o.yaw * 0.5, o.roll * 0.4)).multiply(rs[this.bj[4]!]!.q), 0.55 * gz); fk(5, S.q[5]!); Q[5]!.slerp(_q.setFromEuler(_eu.set(-o.pitch, o.yaw, o.roll)).multiply(rs[this.bj[5]!]!.q), gz);
    // legs: feet flat where the clip has them, at this body's ankle height
    for (const i of [0, 1] as const) {
      const b = 14 + i * 4; for (let j = b; j < b + 4; j++) fk(j, S.q[j]!); const H = X[b]!, K = X[b + 1]!, A = X[b + 2]!, foot = Q[b + 2]!.clone(), ank = rs[this.bj[b + 2]!]!.p.y * s, la = off[b + 1]!.length(), lb = off[b + 2]!.length();
      const t = A.clone(); t.y = ank + Math.max(0, (A.y - X[0]!.y) / s + S.p.y - 0.115) * s; const e0 = K.clone().sub(H), f0 = A.clone().sub(K), n0 = e0.clone().cross(f0), E1 = reach(H, t, e0, la, lb, new THREE.Vector3()), dr = t.clone().sub(E1).setLength(lb); if (n0.length() < 1e-5) n0.set(1, 0, 0);
      const e1 = E1.clone().sub(H), n1 = e1.clone().cross(dr); if (n1.length() < 1e-5) n1.copy(n0); Q[b]!.premultiply(turn(e0, n0, e1, n1, new THREE.Quaternion())); Q[b + 1]!.premultiply(turn(f0, n0, dr, n1, new THREE.Quaternion())); K.copy(E1); A.copy(E1).add(dr); Q[b + 2]!.copy(foot); fk(b + 3, S.q[b + 3]!);
    }
    // onto the avatar's own joints
    this.done.fill(0); this.fixed.fill(0); this.bj.forEach((j, i) => { D[j]!.copy(Q[i]!).multiply(_q.copy(rs[j]!.q).invert()); P[j]!.copy(X[i]!); this.fixed[j] = 1; });
    const ix = this.ix, hd = D[ix.Head]!, sm = o.smile * 1.3 + o.clap * 0.9, br = o.brow, up = (x: number, y: number, z: number): THREE.Vector3 => _a.set(x, y, z).multiplyScalar(s).applyQuaternion(hd);
    { const a = _a.set(Math.sin(o.aimYaw) * Math.cos(o.aimPitch), Math.sin(o.aimPitch), Math.cos(o.aimYaw) * Math.cos(o.aimPitch)).applyQuaternion(_q.copy(hd).invert()), k = 1 - Math.exp(-Math.max(o.dt, 1e-4) * 26); this.aim.y += (Math.min(0.5, Math.max(-0.5, Math.atan2(a.x, a.z))) - this.aim.y) * k; this.aim.p += (Math.min(0.22, Math.max(-0.36, Math.asin(Math.min(1, Math.max(-1, a.y))))) - this.aim.p) * k; }
    for (const j of this.order) {
      if (this.fixed[j]) { this.done[j] = 1; continue; } const p = rs[j]!.parent; D[j]!.copy(p >= 0 ? D[p]! : _r.identity()); if (p >= 0) P[j]!.copy(rs[j]!.p).sub(rs[p]!.p).multiplyScalar(s).applyQuaternion(D[p]!).add(P[p]!); else P[j]!.copy(rs[j]!.p).multiplyScalar(s);
      const n = this.short[j]!; if (n === 'MJaw') D[j]!.multiply(_r.setFromAxisAngle(X_, 0.17 * Math.min(1.3, o.open))); else if (n === 'LEye' || n === 'REye') D[j]!.multiply(_r.setFromEuler(_eu.set(-this.aim.p, this.aim.y, 0)));
      else if (n.endsWith('EyeBlinkTop')) D[j]!.multiply(_r.setFromAxisAngle(X_, Math.max(-0.12, o.lid * 0.62 - this.aim.p * 0.45 + 0.05 * sm))); else if (n.endsWith('EyeBlinkBottom')) { P[j]!.add(up(0, 0.0016 * sm, 0)); }
      else { const l = n[0] === 'L' ? 1 : -1, m = SMILE[n.slice(1)]; if (m) P[j]!.add(up(l * m[0] * sm, m[1] * sm, m[2] * sm)); if (n.includes('Eyebrow')) P[j]!.add(up(0, 0.0045 * br + 0.0006 * sm, 0)); }
      this.done[j] = 1;
    }
    this.fj.forEach((j, k) => { const p = rs[j]!.parent, q = _s4.copy(D[p]!).multiply(rs[p]!.q).multiply(F[k]!); D[j]!.copy(q).multiply(_q.copy(rs[j]!.q).invert()); P[j]!.copy(rs[j]!.p).sub(rs[p]!.p).multiplyScalar(s).applyQuaternion(D[p]!).add(P[p]!); });
  }
  private raise = [0, 0]; private last = [0, 1].map(() => ({ u: new THREE.Quaternion(), f: new THREE.Quaternion(), on: false }));
  /** Lifts the elbow little by little while the forearm would cut through the table's edge, and lets it down again after. No arm turns faster than an arm can. */
  private settle(i: number, W: THREE.Vector3, T: Table | null, dt: number, holds = false): void {
    const { Q, X, off } = this, u = 7 + i * 4, E = X[u + 1]!, L = this.last[i]!; if (T) { let low = 0; for (const k of [0, 0.3, 0.6]) { _d.copy(E).lerp(W, k); if (T.out(_d) < 0) low = Math.max(low, T.y + 0.045 - _d.y); } this.raise[i] = Math.min(2.2, Math.max(0, this.raise[i]! + (low > 0 ? low * 90 : -0.5) * Math.min(dt, 0.05))); }
    if (L.on && dt > 0 && !holds) { const m = Math.max(0.02, 8.5 * dt); let cut = false; for (const [q, p] of [[Q[u]!, L.u], [Q[u + 1]!, L.f]] as const) { const a = q.angleTo(p); if (a > m) { _q.copy(q); q.copy(p).slerp(_q, m / a); cut = true; } } if (cut) { E.copy(off[u + 1]!).applyQuaternion(Q[u]!).add(X[u]!); X[u + 2]!.copy(off[u + 2]!).applyQuaternion(Q[u + 1]!).add(E); if (T && T.out(X[u + 2]!) < 0) { const y = T.y + 0.022 - X[u + 2]!.y; if (y > 0) this.bend(i, X[u + 2]!.clone().add(_c.set(0, y, 0)), 0); } } }
    L.u.copy(Q[u]!); L.f.copy(Q[u + 1]!); L.on = true;
  }
  private flush(G: THREE.Matrix4): void {
    const { s, D, P, rest: rs } = this; if (this.hat) { const j = this.ix.Head; this.hat.o.matrix.compose(_b.copy(this.hat.at).multiplyScalar(s).applyQuaternion(D[j]!).add(P[j]!), _r.copy(D[j]!).multiply(_q.setFromEuler(_eu.set(-0.10, 0, this.hat.tip))), _s.set(s, s, s)).premultiply(G); }
    for (let j = 0; j < this.bones.length; j++) this.bones[j]!.matrixWorld.compose(P[j]!, _q.copy(D[j]!).multiply(rs[j]!.q), _s.copy(rs[j]!.s).multiplyScalar(s)).premultiply(G);
  }
  /** Where the mouth is, in the avatar's own axes, after the last pose. */
  mouth(o: THREE.Vector3): THREE.Vector3 { const i = this.names.indexOf('Bip01 MUpperLip'), j = this.names.indexOf('Bip01 MBottomLip'); return o.copy(this.P[i]!).add(this.P[j]!).multiplyScalar(0.5); }
  /**
   * Standing, facing +z in its own frame: turns the head by `yaw` and `pitch` (radians, pitch up), opens the jaw by `open` (0..1), talks
   * with the hands by `talk` (0..1). `hands` are where they rest or reach (frame of `G`, metres); `reach`: nothing takes them from there.
   */
  driveStanding(G: THREE.Matrix4, dt: number, o: { yaw: number; pitch: number; open: number; talk: number; hands: [THREE.Vector3 | null, THREE.Vector3 | null]; reach: boolean; lean?: number; lid?: number; smile?: number; brow?: number }): void {
    if (!this.player) return; this.pose({ dt, seat: null, lean: o.lean ?? 0, yaw: o.yaw, pitch: o.pitch, roll: 0, aimYaw: o.yaw * 1.2, aimPitch: o.pitch, open: o.open, lid: o.lid ?? 0, brow: o.brow ?? 0, smile: o.smile ?? 0.4, talk: o.talk, clap: 0, table: null, grip: null, rest: o.hands, reach: o.reach }); this.flush(G);
  }

  private tableOf: Table | null = null; private mouthAt = new THREE.Vector3(); private lift = 0;
  /** One frame of a guest at the table: the rig says what they look at, say, drink and applaud; the clips say how a body does it. */
  drive(rig: PersonRig): void {
    if (!this.player) return; const L = this.L!, c = L.c, b = rig.brain, G = rig.pose.G, sit = c.build.sit, s = this.s;
    const T = (this.tableOf ??= { y: TABLE.y, plate: new THREE.Vector3(...plateToBody(c, [0, TABLE.y, 0], true)), out: (p) => { const [px, pz, a] = L.place, k = Math.cos(a), n = Math.sin(a), x = px + p.x * k + p.z * n, z = pz - p.x * n + p.z * k; return Math.max(Math.abs(x) - 0.85, Math.abs(z) - 0.43); } });
    // the glass (or mate, or bread) goes from its place on the table to the lips and back; an applause raises it
    let grip: Drive['grip'] = null;
    if (c.holds !== 'nada') {
      const mate = c.holds === 'mate', pan = c.holds === 'pan', e = ease(b.sip), q = new THREE.Quaternion(), at = rig.propRest.clone(), cg = ease(b.clap); if (pan) { at.y += 0.012; }
      if (cg > 0.001 && !pan) at.lerp(_a.set(-0.17 * s, this.X[7]!.y + 0.10 * s, this.X[3]!.z + 0.30 * s), cg);
      if (e > 0.001) { q.setFromAxisAngle(X_, (mate ? -0.12 : pan ? -0.2 : -0.12 - 0.62 * ease((b.sip - 0.72) * 3.6)) * e).premultiply(_r.setFromAxisAngle(Y, 0.22 * e)); const lip = _a.copy(this.mouthAt).sub(_b.set(...(mate ? [0.026, 0.104, -0.030] : pan ? [0, 0.004, -0.030] : [0, 0.050, -0.030]) as [number, number, number]).applyQuaternion(q)); if (mate || pan) lip.z += 0.012; if (pan) lip.y -= 0.034; at.lerp(lip, e); at.z += 0.07 * Math.sin(Math.PI * e); at.y += 0.03 * Math.sin(Math.PI * e); }
      grip = { at, q, r: mate ? 0.040 : pan ? 0.022 : 0.033, up: b.sip > 0.02 };
    }
    this.pose({ dt: b.dt, seat: sit ? SEAT + (c.id === 'primo' ? 0.07 : c.id === 'abuela' ? 0.04 : 0) : null, lean: LEAN[c.id] ?? 0, yaw: b.yaw, pitch: b.pitch, roll: b.roll, aimYaw: b.aimYaw, aimPitch: b.aimPitch, open: b.open, lid: b.lid, brow: b.brow, smile: b.smile, talk: b.talk * Math.min(1, 0.45 + 0.5 * c.energy), clap: b.clap, table: T, grip, rest: null, reach: false, gaze: grip?.up ? 1.2 : 1 });
    this.mouth(this.mouthAt); if (grip) { const M = _m.copy(G).multiply(_n.compose(grip.at, grip.q, _s.set(1, 1, 1))); for (const k of [B.prop, B.fork]) rig.boneAt(k).matrixWorld.copy(M); }
    this.flush(G); rig.eyes.copy(this.P[this.ix.LEye]!).add(this.P[this.ix.REye]!).multiplyScalar(0.5).applyMatrix4(G);
  }
}
