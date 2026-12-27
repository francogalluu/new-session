/** Don Cacho. Solid-modelled torso, head and hands; arms solved from the shoulder to wherever the work is. */
import { Avatar } from '../render/people/avatar';
import * as THREE from 'three/webgpu';
import { K } from './mats';
import { Props, type RGB } from './props';
import { egg, mesh as sdf, rod, slab, smax, smin, type Field } from './sdf';
import { circle, rbox, sweep, v3 } from '../render/geo';
import { fbm3, vnoise3 } from '../shared/rng';
import { CACHO } from './plan';

const SKIN: RGB = [0.44, 0.255, 0.180], HAIR: RGB = [0.16, 0.15, 0.14], SHIRT: RGB = [0.36, 0.45, 0.56], APRON: RGB = [0.70, 0.685, 0.64];
const UP = 0.285, FORE = 0.265;
export class Cacho {
  readonly root = new THREE.Group(); private torso = new THREE.Group(); private head = new THREE.Group(); private arms: { up: THREE.Group; fore: THREE.Group; hand: THREE.Group; sh: THREE.Vector3; rest: THREE.Vector3; at: THREE.Vector3; side: number }[] = [];
  private brows!: THREE.Group; private face!: THREE.Object3D; private jaw!: THREE.Group; private talk = 0; private nod = 0; private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3(); private x = 0;
  constructor(private mat: THREE.Material) {
    this.root.position.set(CACHO.x, 0, CACHO.z); this.root.add(this.torso); this.body(); this.makeHead(); for (const s of [-1, 1]) this.arm(s);
  }
  private body(): void {
    const f: Field = (x, y, z) => {
      let d = egg(x, y, z, 0, 1.10, 0.035, 0.225, 0.26, 0.185); d = smin(d, egg(x, y, z, 0, 1.33, -0.01, 0.215, 0.19, 0.130), 0.14); d = smin(d, rod(x, y, z, -0.165, 1.425, -0.015, 0.165, 1.425, -0.015, 0.062), 0.10); d = smin(d, rod(x, y, z, 0, 1.43, -0.01, 0, 1.45, 0.0, 0.066, 0.064), 0.05);   /* an open collar: the neck itself is skin, on the head */ d = smin(d, egg(x, y, z, 0, 0.88, 0, 0.205, 0.22, 0.16), 0.12);
      const fold = 0.006 * Math.sin(y * 38 + x * 14 + fbm3(x * 5, y * 5, z * 5, 2, 3) * 9) * (0.3 + Math.abs(x) * 3) + (fbm3(x * 9, y * 6, z * 9, 3, 7) - 0.5) * 0.020; return d + fold;
    };
    const P = new Props(); P.add(sdf(f, [-0.27, 0.70, -0.22], [0.27, 1.535, 0.27], 0.0115), { c: SHIRT, k: K.tela, r: 0.88, tint: (x, y, z, o) => { if (Math.abs(Math.sin(x * 105)) < 0.16) { o[0] *= 0.60; o[1] *= 0.70; o[2] *= 0.86; } } });
    // the apron follows the belly and carries the morning's work
    const g = (x: number, y: number, z: number): number => { const w = y > 1.20 ? 0.120 - (y - 1.20) * 0.12 : Math.min(0.235, 0.120 + (1.20 - y) * 0.9), sh = Math.abs(f(x, y, z) - 0.009) - 0.0058; /* thick enough for the sampling step, or the shirt shows through in holes */ return Math.max(smax(sh, Math.abs(x) - w, 0.008), y - 1.40, 0.72 - y, -z + 0.0); };
    P.add(sdf(g, [-0.26, 0.70, -0.02], [0.26, 1.42, 0.28], 0.0085), { c: APRON, k: K.tela, r: 0.82, tint: (x, y, z, o) => { const n = fbm3(x * 14 + 3, y * 10, z * 5, 3, 6), s = Math.min(1, Math.max(0, (n - 0.53) * 9)) * Math.max(0, 1 - Math.abs(y - 1.06) * 4.2), t = Math.min(1, Math.max(0, (vnoise3(x * 55, y * 48, z * 5, 9) - 0.80) * 12)) * Math.max(0, 1 - Math.abs(y - 1.05) * 3), q = Math.min(0.55, s * 0.42 + t * 0.22);   /* fewer pinpoint speckles: they read as noise from the counter */ o[0] += (0.30 - o[0]) * q; o[1] += (0.050 - o[1]) * q; o[2] += (0.035 - o[2]) * q; } });
    for (const s of [-1, 1]) P.add(sweep(circle(0.0065, 8), [v3(s * 0.098, 1.385, 0.125), v3(s * 0.088, 1.455, 0.085), v3(s * 0.065, 1.500, 0.0), v3(s * 0.03, 1.500, -0.075)], v3(1, 0, 0), () => [1.6, 0.45]), { c: APRON, k: K.tela, r: 0.85 });
    // collar and a cloth over the shoulder
    for (const s of [-1, 1]) P.add(rbox(0.075, 0.034, 0.007, 0.003), { c: SHIRT, k: K.tela, r: 0.85, at: [s * 0.043, 1.457, 0.076], rot: [-0.55, s * 0.45, s * -0.55] });
    this.torso.add(P.build(this.mat));
  }
  private makeHead(): void {
    const face: Field = (x, y, z) => {
      let d = egg(x, y, z, 0, 0.125, -0.012, 0.081, 0.108, 0.098); d = smin(d, egg(x, y, z, 0, 0.058, 0.014, 0.068, 0.068, 0.078), 0.055); d = smin(d, egg(x, y, z, 0, 0.012, 0.044, 0.036, 0.024, 0.032), 0.035);                           // skull, jowls, chin
      d = smin(d, rod(x, y, z, 0, -0.10, -0.012, 0, 0.03, -0.012, 0.060, 0.058), 0.04); for (const s of [-1, 1]) { d = smin(d, egg(x, y, z, s * 0.041, 0.083, 0.060, 0.024, 0.020, 0.022), 0.022); d = smax(d, -egg(x, y, z, s * 0.0325, 0.1145, 0.0985, 0.0175, 0.0105, 0.0125), 0.012); }                        // cheeks, sockets
      d = smin(d, rod(x, y, z, -0.040, 0.134, 0.073, 0.040, 0.134, 0.073, 0.0085), 0.018); d = smin(d, rod(x, y, z, 0, 0.122, 0.088, 0, 0.080, 0.116, 0.0090, 0.0165), 0.014); for (const s of [-1, 1]) d = smin(d, egg(x, y, z, s * 0.0135, 0.0775, 0.099, 0.0095, 0.0085, 0.0115), 0.008);                                       // brow, nose
      for (const s of [-1, 1]) { d = smin(d, egg(x, y, z, s * 0.0325, 0.1236, 0.0805, 0.0170, 0.0060, 0.0100), 0.004); d = smin(d, egg(x, y, z, s * 0.0325, 0.1024, 0.0795, 0.0165, 0.0048, 0.0095), 0.004); d = smin(d, smax(egg(x, y, z, s * 0.086, 0.098, -0.012, 0.012, 0.033, 0.020), -egg(x, y, z, s * 0.096, 0.100, -0.006, 0.007, 0.021, 0.011), 0.005), 0.010); }              // lids, ears
      d = smax(d, -rod(x, y, z, -0.022, 0.0425, 0.094, 0.022, 0.0425, 0.094, 0.0035), 0.006); for (const s of [-1, 1]) d = smax(d, -rod(x, y, z, s * 0.022, 0.075, 0.098, s * 0.039, 0.048, 0.080, 0.0015), 0.008);
      return d + (fbm3(x * 42, y * 42, z * 42, 3, 2) - 0.5) * 0.0016 + 0.00055 * Math.sin(y * 420 + x * 30) * Math.max(0, 1 - Math.abs(y - 0.165) * 45);
    };
    const P = new Props(); P.add(sdf(face, [-0.112, -0.10, -0.125], [0.112, 0.245, 0.135], 0.0034), { c: SKIN, k: K.piel, r: 0.46, tint: (x, y, z, o) => {
      const red = Math.max(0, 1 - Math.hypot(Math.abs(x) - 0.044, y - 0.080, z - 0.072) / 0.034) * 0.6 + Math.max(0, 1 - Math.hypot(x, y - 0.082, z - 0.116) / 0.024) * 0.75 + (Math.abs(x) > 0.080 ? 0.35 : 0); o[0] *= 1 + 0.06 * red; o[1] *= 1 - 0.30 * red; o[2] *= 1 - 0.28 * red; const beard = Math.max(0, Math.min(1, (0.072 - y) * 22)) * Math.max(0, Math.min(1, (z + 0.02) * 20)) * (y > -0.02 ? 1 : 0) * 0.30; o[0] *= 1 - beard; o[1] *= 1 - beard * 0.85; o[2] *= 1 - beard * 0.6; const lash = Math.abs(y - 0.1130) < 0.0022 && Math.abs(Math.abs(x) - 0.0325) < 0.0165 && z > 0.07 ? 0.25 : 1; o[0] *= lash; o[1] *= lash; o[2] *= lash;
      if ((z < 0.010 && y > 0.075 && Math.abs(x) < 0.094 && Math.abs(x) > 0.05 && !(Math.abs(x) > 0.081 && y < 0.135 && z > -0.034)) || (z < -0.045 && y > 0.03)) { const k = 0.7 + 0.5 * vnoise3(x * 300, y * 90, z * 300, 3); o[0] = HAIR[0] * k; o[1] = HAIR[1] * k; o[2] = HAIR[2] * k; } } });
    for (const s of [-1, 1]) { P.add(new THREE.SphereGeometry(0.0118, 18, 14), { c: [0.62, 0.58, 0.54], r: 0.12, at: [s * 0.0325, 0.1130, 0.0755], tint: (x, y, z, o) => { const q = Math.hypot(x, y); if (z > 0 && q < 0.0055) { const k = q < 0.0026 ? 0.02 : 0.10; o[0] = k * 1.3; o[1] = k * 0.8; o[2] = k * 0.5; } } }); }
    this.face = P.build(this.mat); this.head.add(this.face);
    // moustache and brows out of real strands; the cap hides the rest
    const M = new Props(), B = new Props(); for (let i = 0; i < 260; i++) { const s = i % 2 ? 1 : -1, u = ((i * 0.618) % 1), w = ((i * 0.381) % 1), x0 = s * (0.002 + 0.030 * u), y0 = 0.0660 - 0.004 * u - w * 0.010, z0 = 0.1005 - 0.018 * u * u + 0.007 * (1 - Math.abs(w - 0.5) * 2), l = 0.017 + 0.006 * ((i * 0.77) % 1); M.add(sweep(circle(0.00085, 5), [v3(x0, y0, z0), v3(x0 + s * l * (0.30 + 0.45 * u), y0 - l * 0.55, z0 + 0.0030 - 0.004 * u), v3(x0 + s * l * (0.55 + 0.7 * u), y0 - l * (1.0 - 0.25 * u), z0 - 0.0015 - 0.010 * u)], v3(0, 0, 1), (t) => { const k = 1 - t * 0.6; return [k, k]; }), { c: i % 5 ? [0.13, 0.12, 0.11] : [0.42, 0.40, 0.37], k: K.tela, r: 0.62 }); }
    for (let i = 0; i < 130; i++) { const s = i % 2 ? 1 : -1, u = ((i * 0.618) % 1), w = ((i * 0.381) % 1) - 0.5, x0 = s * (0.013 + 0.034 * u), y0 = 0.1335 + 0.0055 * Math.sin(u * 2.4) + w * 0.0065, z0 = 0.0865 - 0.012 * u * u; B.add(sweep(circle(0.0006, 4), [v3(x0, y0, z0), v3(x0 + s * 0.006, y0 + 0.0022 - w * 0.003, z0 + 0.0024), v3(x0 + s * 0.012, y0 + 0.0008 - w * 0.004, z0 - 0.0006)], v3(0, 0, 1), (t) => { const k = 1 - t * 0.6; return [k, k]; }), { c: [0.08, 0.07, 0.065], k: K.tela, r: 0.65 }); }
    const mo = this.jaw = new THREE.Group(); mo.add(M.build(this.mat)); this.brows = new THREE.Group(); this.brows.add(B.build(this.mat)); this.head.add(mo, this.brows);
    // white butcher's cap: a soft crown over a band
    const C = new Props(), cap: Field = (x, y, z) => { const top = 0.232 + 0.010 * Math.sin(x * 20) - 0.10 * z * 0.6; let d = Math.max(Math.hypot(x / 0.0905, (z + 0.012) / 0.1065) - 1, 0) * 0.09; const r = (Math.hypot(x / 0.0905, (z + 0.012) / 0.1065) - 1) * 0.095 - Math.max(0, y - 0.195) * 0.16; d = smax(smax(r, y - top, 0.018), 0.160 - y + z * 0.10, 0.004); return d + (fbm3(x * 26, y * 26, z * 26, 3, 5) - 0.5) * 0.007 * Math.min(1, Math.max(0, (y - 0.185) * 30)); }; C.add(sdf(cap, [-0.12, 0.13, -0.15], [0.12, 0.27, 0.13], 0.0044), { c: [0.80, 0.79, 0.76], k: K.tela, r: 0.88, tint: (_x, y, z, o) => { const e = y + -z * 0.10; if (e > 0.188 && e < 0.1905) { o[0] *= 0.7; o[1] *= 0.7; o[2] *= 0.7; } } }); this.head.add(C.build(this.mat));
    this.head.position.set(0, 1.578, 0.004); this.torso.add(this.head);   // head carried a little high, so the neck shows between chin and collar
  }
  private arm(side: number): void {
    const up = new THREE.Group(), fore = new THREE.Group(), hand = new THREE.Group(), P = new Props(), Q = new Props(), H = new Props();
    P.add(sdf((x, y, z) => smin(rod(x, y, z, 0, 0, 0, 0, 0, UP * 0.80, 0.063, 0.055), rod(x, y, z, 0, 0, UP * 0.5, 0, 0, UP * 0.88, 0.055, 0.060), 0.02) + 0.004 * Math.sin(z * 95 + fbm3(x * 9, y * 9, z * 9, 2, 1) * 8), [-0.08, -0.08, -0.07], [0.08, 0.08, UP + 0.03], 0.0092), { c: SHIRT, k: K.tela, r: 0.88, tint: (x, _y, _z, o) => { if (Math.abs(Math.sin(x * 105)) < 0.16) { o[0] *= 0.60; o[1] *= 0.70; o[2] *= 0.86; } } }); P.add(sdf((x, y, z) => rod(x, y, z, 0, 0, UP * 0.55, 0, 0, UP, 0.044, 0.041), [-0.06, -0.06, 0.1], [0.06, 0.06, UP + 0.05], 0.0085), { c: SKIN, k: K.piel, r: 0.48 });
    Q.add(sdf((x, y, z) => { let d = rod(x, y, z, 0, 0, 0, 0, 0, FORE * 0.45, 0.041, 0.046); d = smin(d, rod(x, y, z, 0, 0, FORE * 0.45, 0, 0, FORE, 0.042, 0.0285), 0.03); return d + (fbm3(x * 25, y * 25, z * 9, 2, 5) - 0.5) * 0.003; }, [-0.06, -0.06, -0.05], [0.06, 0.06, FORE + 0.04], 0.0072), { c: SKIN, k: K.piel, r: 0.46 });
    for (let i = 0; i < 170; i++) { const a = -0.3 + ((i * 0.618) % 1) * 3.7, z = 0.03 + ((i * 0.381) % 1) * 0.20, r = 0.0445 - Math.max(0, z - 0.12) * 0.11; Q.add(new THREE.CylinderGeometry(0.00022, 0.00035, 0.012, 3), { c: [0.13, 0.10, 0.08], r: 0.6, at: [Math.cos(a) * r, Math.sin(a) * r, z], rot: [1.25, 0, a + 1.57] }); }
    H.add(sdf((x, y, z) => handField(side * x, y, z), [-0.075, -0.075, -0.03], [0.075, 0.045, 0.175], 0.0036), { c: SKIN, k: K.piel, r: 0.44, tint: (x, y, z, o) => { const kn = Math.max(0, 1 - Math.abs(z - 0.088) / 0.012) * (y > 0.004 ? 1 : 0) * 0.35; o[1] *= 1 - kn * 0.35; o[2] *= 1 - kn * 0.35; void x; } });
    up.add(P.build(this.mat)); fore.add(Q.build(this.mat)); hand.add(H.build(this.mat)); this.torso.add(up, fore, hand);
    const sh = v3(side * 0.198, 1.415, -0.012), rest = v3(side * 0.245, 1.302, 0.53); this.arms.push({ up, fore, hand, sh, rest, at: rest.clone(), side });
  }
  /** Swaps the solid-modelled face for one from the family's face builder (see cachohead.ts); the cap stays. */
  useHead(h: { head: THREE.Group; jaw: THREE.Group }): void {
    this.face.removeFromParent(); this.jaw.clear(); this.brows.clear(); this.head.add(h.head); this.jaw.add(h.jaw);
  }
  private avatar: Avatar | null = null; private apron: THREE.Group | null = null; private G = new THREE.Matrix4(); private gest = 0; private blink = 2;
  /** A scanned avatar (docs/ASSETS.md) takes over from the solid-modelled body; this class still decides where he looks and reaches. */
  useAvatar(a: Avatar, wrap?: (m: THREE.Material) => THREE.Material): void { this.avatar = a; this.torso.visible = false; for (const m of a.mesh) this.root.add(m); this.root.add(a.addHat([0.84, 0.84, 0.82], 'gorro')); this.apron = a.addApron([0.82, 0.81, 0.78]); this.root.add(this.apron); if (wrap) { a.relight(wrap); this.apron.traverse((x) => { const mm = x as THREE.Mesh; if (mm.isMesh) { const o = mm.material as THREE.MeshStandardMaterial, k = new THREE.MeshStandardNodeMaterial(); k.setValues({ color: o.color, roughness: 0.95, side: o.side, vertexColors: true }); mm.material = wrap(k); } }); } }
  /** Moves the mouth and nods while he says something. */
  speak(sec: number): void { this.talk = sec; this.nod = 1; }
  /** `work`: shop-local point the right hand goes to, or null. */
  update(dt: number, t: number, lookX: number, work: THREE.Vector3 | null): void {
    const k = 1 - Math.exp(-dt * 9), breathe = Math.sin(t * 1.45) * 0.0035, want = work ? Math.max(-0.2, Math.min(0.85, work.x * 0.62)) : 0; this.x += (want - this.x) * (1 - Math.exp(-dt * 5)); this.root.position.x = CACHO.x + this.x; this.torso.position.y = breathe; this.torso.rotation.set(0.03 + breathe, 0, Math.sin(t * 0.6) * 0.006); this.talk = Math.max(0, this.talk - dt); this.nod *= Math.exp(-dt * 2.2);
    const tx = work ? work.x : lookX, tz = work ? work.z : 1.1, ty = work ? work.y : 1.62, dx = tx - this.root.position.x, dz = tz - CACHO.z, yaw = Math.max(-0.75, Math.min(0.75, Math.atan2(dx, dz) * 0.8)), pit = Math.max(-0.25, Math.min(0.42, -Math.atan2(ty - 1.68, Math.hypot(dx, dz)) * 0.75)); this.head.rotation.y += (yaw - this.head.rotation.y) * k * 0.7; this.head.rotation.x += (pit + this.nod * 0.10 * Math.sin(t * 9) - this.head.rotation.x) * k; this.head.rotation.z = 0.03 * Math.sin(t * 0.7);
    const sp = this.talk > 0 ? Math.abs(Math.sin(t * 11)) * (0.6 + 0.4 * Math.sin(t * 4.7)) : 0; this.jaw.position.y = -0.0022 * sp; this.jaw.scale.y = 1 + 0.05 * sp; this.brows.position.y = 0.0024 * sp + 0.0015 * Math.max(0, Math.sin(t * 0.35));
    if (this.apron) this.apron.rotation.x = 0.04 + this.torso.rotation.x * 0.5;
    if (this.avatar) { const h = (A: Cacho['arms'][number]) => A.at.clone().add(this.a.set(0, 0.048, -0.075)); this.gest += ((this.talk > 0 && !work ? 1 : 0) - this.gest) * (1 - Math.exp(-dt * 3.5)); this.blink -= dt; if (this.blink < -0.2) this.blink = 1.8 + 3.5 * Math.abs(Math.sin(t * 7.7)); this.avatar.driveStanding(this.G, dt, { yaw: this.head.rotation.y, pitch: -this.head.rotation.x, open: sp, talk: this.gest, hands: [h(this.arms.find((A) => A.side > 0)!), h(this.arms.find((A) => A.side < 0)!)], reach: !!work, lean: 0.05, lid: this.blink < 0 ? Math.sin(Math.PI * Math.min(1, -this.blink / 0.2)) : 0, smile: 0.55, brow: 0.5 * sp }); }
    for (const A of this.arms) { this.c.copy(A.rest); if (work && A.side > 0) { this.c.copy(work).sub(this.root.position); this.c.y += 0.045; } else if (work) { this.c.copy(work).sub(this.root.position); this.c.x -= 0.16; this.c.y += 0.015; if (this.c.distanceTo(A.sh) > UP + FORE + 0.1) this.c.copy(A.rest); } A.at.lerp(this.c, k); this.solve(A); }
  }
  private solve(A: Cacho['arms'][number]): void {
    const s = this.a.copy(A.sh), h = this.b.copy(A.at), d = this.c.subVectors(h, s); let L = d.length(); const reach = UP + FORE + 0.075; if (L > reach) { d.multiplyScalar(reach / L); h.copy(s).add(d); L = reach; }
    // the hand itself is 7 cm of the reach
    const w = h.clone().addScaledVector(d.clone().normalize(), -0.075), D = w.clone().sub(s), l = Math.min(UP + FORE - 0.002, D.length()), dir = D.normalize(), ca = (UP * UP + l * l - FORE * FORE) / (2 * UP * l), pole = v3(A.side * 0.75, -0.75, -0.35), n = pole.addScaledVector(dir, -pole.dot(dir)).normalize(), e = s.clone().addScaledVector(dir, UP * ca).addScaledVector(n, UP * Math.sqrt(Math.max(0, 1 - ca * ca))), wr = s.clone().addScaledVector(dir, l), set = (g: THREE.Group, p: THREE.Vector3, q: THREE.Vector3): void => { g.position.copy(p); const m = new THREE.Matrix4().lookAt(q, p, v3(0, 1, 0)); g.quaternion.setFromRotationMatrix(m); }; set(A.up, s, e); set(A.fore, e, wr); const flat = v3(h.x - wr.x, Math.min(0, (h.y - wr.y) * 0.4), h.z - wr.z); if (flat.lengthSq() < 1e-6) flat.set(0, 0, 1); set(A.hand, wr, wr.clone().add(flat));
  }
}
/** Relaxed right hand, back up, fingers curling over an edge. */
function handField(x: number, y: number, z: number): number {
  let d = slab(x, y, z, 0, 0, 0.050, 0.040, 0.0145, 0.044, 0.014); d = smin(d, rod(x, y, z, 0, 0.002, -0.02, 0, 0, 0.03, 0.0275, 0.024), 0.03);
  const F = [[-0.0300, 0.072, 0.0092], [-0.0100, 0.080, 0.0098], [0.0105, 0.076, 0.0095], [0.0295, 0.060, 0.0083]] as const;
  F.forEach(([fx, len, r], i) => { const a = 0.35 + i * 0.05, b = a + 0.75, c = b + 0.45, z0 = 0.088 - Math.abs(i - 1.2) * 0.004, sp = (i - 1.5) * 0.006; const p1 = [fx + sp * 0.5, 0.002 - Math.sin(a) * len * 0.44, z0 + Math.cos(a) * len * 0.44] as const, p2 = [fx + sp, p1[1] - Math.sin(b) * len * 0.32, p1[2] + Math.cos(b) * len * 0.32] as const; let f = rod(x, y, z, fx, 0.002, z0, p1[0], p1[1], p1[2], r * 1.08, r); f = smin(f, rod(x, y, z, p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], r, r * 0.92), 0.004); f = smin(f, rod(x, y, z, p2[0], p2[1], p2[2], p2[0] + sp * 0.3, p2[1] - Math.sin(c) * len * 0.24, p2[2] + Math.cos(c) * len * 0.24, r * 0.92, r * 0.78), 0.004); d = smin(d, f, 0.009); });
  let th = rod(x, y, z, -0.030, -0.004, 0.018, -0.056, -0.014, 0.052, 0.0135, 0.0115); th = smin(th, rod(x, y, z, -0.056, -0.014, 0.052, -0.053, -0.026, 0.082, 0.0112, 0.0085), 0.005); return smin(d, th, 0.014);
}
