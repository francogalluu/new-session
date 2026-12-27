import * as THREE from 'three/webgpu';
import { tsl, type N } from './tsl';
import { BOARD, BRASERO, FIREBOX, GRILL, TABLE, TRAY } from '../config/layout';
import type { FireSnap } from '../shared/protocol';
import { hedge, layTable } from './table'; import { choppingBoard, clutter, grounded, greenery, lawn, loadSky, neighbours, photoSky, yardWalls, type Greenery } from './yardprops'; import { prop } from './props'; import { CHAIRS } from './people/cast';
import { circle, merge, rbox, sweep, v3, vChannel, charcoal, brickGeometry, grassTuft } from './geo';
import type { Materials } from './materials';
import { Firewood } from './wood';
import { Rng, fbm3, hash3, smooth } from '../shared/rng';
import { SUN_DIR } from './lighting';
const { vec2, vec3, float, mix, smoothstep, positionWorld, normalWorld, texture, uniform, positionLocal, attribute, positionGeometry, hash, instanceIndex, dot, cameraPosition, normalLocal, faceDirection, abs, sin, uv, fract, pow } = tsl;

const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E3 = new THREE.Euler();
function inst(g: THREE.BufferGeometry, m: THREE.Material, list: { p: THREE.Vector3; r?: [number, number, number]; s?: THREE.Vector3 }[], cast = true): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(g, m, list.length); const one = v3(1, 1, 1);
  list.forEach((l, i) => im.setMatrixAt(i, M4.compose(l.p, Q.setFromEuler(E3.set(...(l.r ?? [0, 0, 0]))), l.s ?? one)));
  im.castShadow = cast; im.receiveShadow = true; im.frustumCulled = false; return im;
}
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, cast = true) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; return o; };

export class Backyard {
  readonly root = new THREE.Group();
  readonly grill = new THREE.Group();
  readonly wheel = new THREE.Group();
  readonly tongs = new THREE.Group();
  readonly tongArms: THREE.Object3D[] = [];
  readonly shovel = new THREE.Group(); readonly shovelRod = new THREE.Group();
  readonly knife = new THREE.Group();
  readonly fan = new THREE.Group();
  readonly logs = new THREE.Group(); private paperBalls: THREE.Mesh[] = []; private sticks!: THREE.InstancedMesh; private uTinder: N = uniform(0); private uStick: N = uniform(0); private slots: (string | null)[] = Array(8).fill(null);
  readonly saltBowl = new THREE.Group();
  readonly wind: N = uniform(0.4);
  private chains: THREE.InstancedMesh; private links = 0;

  private fire: Firewood;
  constructor(private mats: Materials, readonly time: N, quality: number, renderer: THREE.WebGPURenderer) {
    this.fire = new Firewood(renderer, mats);
    this.parrilla(); this.buildGrill(); this.brasero(); this.counter(); this.tools(); this.garden(quality);
    const link = new THREE.TorusGeometry(0.0085, 0.0019, 6, 12); link.scale(0.72, 1.35, 1);
    this.links = 4 * 44; this.chains = new THREE.InstancedMesh(link, mats.iron(0.8), this.links); this.chains.castShadow = true; this.chains.frustumCulled = false; this.root.add(this.chains);
    this.setGrill(GRILL.startH);
  }

  // ---------------------------------------------------------------- masonry
  private parrilla(): void {
    const m = this.mats, r = new Rng(3), bl = 0.235, bh = 0.052, bd = 0.11, j = 0.011, bricks: { p: THREE.Vector3; r: [number, number, number]; s: THREE.Vector3 }[] = [];
    const put = (x: number, y: number, z: number, ry: number, sx = 1) => bricks.push({ p: v3(x + r.gauss() * 0.0012, y + r.gauss() * 0.001, z + r.gauss() * 0.0018), r: [r.gauss() * 0.006, ry + r.gauss() * 0.006, r.gauss() * 0.006], s: v3(sx * r.range(0.985, 1.005), r.range(0.95, 1.03), 1) });
    const wallX0 = FIREBOX.x0 - 0.11, wallX1 = FIREBOX.x1 + 0.115;
    // back wall
    for (let c = 0; c < 24; c++) { const y = 0.70 + c * (bh + j) + bh / 2, off = c % 2 ? 0 : (bl + j) / 2; for (let x = wallX0 + off - bl / 2; x < wallX1 + bl / 2; x += bl + j) { const a = Math.max(wallX0, x - bl / 2), b = Math.min(wallX1, x + bl / 2); if (b - a > 0.03) put((a + b) / 2, y, FIREBOX.z0 - bd / 2, 0, (b - a) / bl); } }
    // left wall full height, right wall low so the sun can rake in
    const side = (x: number, rows: number) => { for (let c = 0; c < rows; c++) { const y = 0.70 + c * (bh + j) + bh / 2, off = c % 2 ? 0 : (bl + j) / 2; for (let z = FIREBOX.z0 + off; z < FIREBOX.z1 + 0.06 + bl / 2; z += bl + j) { const a = Math.max(FIREBOX.z0, z - bl / 2), b = Math.min(FIREBOX.z1 + 0.06, z + bl / 2); if (b - a > 0.03) put(x, y, (a + b) / 2, Math.PI / 2, (b - a) / bl); } } };
    side(FIREBOX.x0 - bd / 2, 24); side(FIREBOX.x1 + bd / 2, 5);
    // front ledge: headers
    for (let x = wallX0 + 0.055; x < wallX1; x += bd + j) bricks.push({ p: v3(x + r.gauss() * 0.001, 0.775 + r.gauss() * 0.0015, FIREBOX.z1 + 0.075), r: [r.gauss() * 0.01, Math.PI / 2 + r.gauss() * 0.008, r.gauss() * 0.008], s: v3(1, r.range(0.97, 1.05), 1) });
    // lower front courses
    for (let c = 0; c < 12; c++) { const y = 0.745 - 0.0 - c * (bh + j) - bh / 2 - 0.002, off = c % 2 ? 0 : (bl + j) / 2; for (let x = wallX0 + off; x < wallX1 + bl / 2; x += bl + j) { const a = Math.max(wallX0, x - bl / 2), b = Math.min(wallX1, x + bl / 2); if (b - a > 0.03) put((a + b) / 2, y, FIREBOX.z1 + 0.13, 0, (b - a) / bl); } }
    const bm = m.brick(); for (let k = 0; k < 4; k++) this.root.add(inst(brickGeometry(bl, bh, bd, k + 1), bm, bricks.filter((_, i) => i % 4 === k)));
    const mortar = m.world(m.tex.stone, 0.5, (s) => ({ color: mix(vec3(0.36, 0.325, 0.28).mul(s.color.mul(1.6).add(0.55)), vec3(0.02, 0.017, 0.015), smoothstep(0.0, 0.35, positionWorld.y.sub(0.9)).mul(smoothstep(1.0, 0.2, abs(positionWorld.x.add(0.25)))).mul(smoothstep(0.42, 0, positionWorld.z)).mul(0.88)), rough: float(0.97), spec: false }), 1.6);
    // joints pressed by hand: hollow in the middle, crumbling, here and there squeezed out over the brick
    const bed = (w: number, h: number, seed: number) => { const pg = new THREE.PlaneGeometry(w, h, Math.round(w / 0.0075), Math.round(h / 0.0075)), P = pg.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const x = P.getX(i) + seed, y = P.getY(i); P.setZ(i, Math.min(0.0022, (fbm3(x * 9, y * 9, seed, 3, 61) - 0.5) * 0.0060 + (fbm3(x * 55, y * 55, seed, 3, 62) - 0.5) * 0.0045)); } pg.computeVertexNormals(); return pg; };
    this.root.add(mesh(new THREE.BoxGeometry(wallX1 - wallX0, 1.52, bd - 0.03), mortar, (wallX0 + wallX1) / 2, 1.45, FIREBOX.z0 - bd / 2 - 0.015)); this.root.add(mesh(bed(wallX1 - wallX0, 1.52, 1), mortar, (wallX0 + wallX1) / 2, 1.45, FIREBOX.z0 - 0.0065));
    this.root.add(mesh(new THREE.BoxGeometry(bd - 0.03, 1.52, 0.74), mortar, FIREBOX.x0 - bd / 2 - 0.014, 1.45, 0.02)); const lb = mesh(bed(0.74, 1.52, 7), mortar, FIREBOX.x0 - 0.0065, 1.45, 0.02); lb.rotation.y = Math.PI / 2; this.root.add(lb);
    this.root.add(mesh(new THREE.BoxGeometry(bd - 0.007, 0.315, 0.74), mortar, FIREBOX.x1 + bd / 2, 0.85, 0.02));
    this.root.add(mesh(new THREE.BoxGeometry(wallX1 - wallX0, 0.78, 0.2), mortar, (wallX0 + wallX1) / 2, 0.385, FIREBOX.z1 + 0.074));
    // firebrick floor under a drift of ash
    const fl: typeof bricks = []; for (let i = 0; i < 8; i++) for (let k = 0; k < 7; k++) fl.push({ p: v3(FIREBOX.x0 + 0.1 + i * 0.226 + (k % 2) * 0.113, FIREBOX.floorY - 0.033 + r.gauss() * 0.0012, FIREBOX.z0 + 0.05 + k * 0.113), r: [r.gauss() * 0.006, r.gauss() * 0.01, 0], s: v3(0.95, 1, 1) });
    this.root.add(inst(rbox(0.232, 0.06, 0.111, 0.004, 2), m.brick(0.3), fl, false));
    const W = FIREBOX.x1 - FIREBOX.x0, D = FIREBOX.z1 - FIREBOX.z0, ag = new THREE.PlaneGeometry(W, D + 0.03, 220, 100).rotateX(-Math.PI / 2), P = ag.attributes.position as THREE.BufferAttribute, turned = new Float32Array(P.count), mid = (FIREBOX.x0 + FIREBOX.x1) / 2;
    // where the shovel went: flat-bottomed tracks with the powder shoved up at both sides and heaped at the end. [x from, x to, z, lean, width]
    const tracks = [[0.05, 0.50, 0.10, 0.10, 0.074], [0.16, 0.53, -0.09, -0.05, 0.070], [-0.95, -0.55, 0.24, 0.04, 0.068], [0.30, 0.52, 0.23, 0.22, 0.062]] as const;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), z = P.getZ(i), X = x + mid; let y = (fbm3(x * 5 + 9, z * 5, 0, 3, 77) - 0.50) * 0.026 + (fbm3(x * 19, z * 19, 2, 3, 78) - 0.5) * 0.0045 + 0.0015 + (z < 0 ? 0.022 * Math.pow(Math.max(0, -z / (D / 2) - 0.72) / 0.28, 2) : -0.016 * Math.pow(Math.max(0, z / (D / 2) - 0.55) / 0.45, 1.5)) + 0.014 * Math.pow(Math.max(0, Math.abs(x) / (W / 2) - 0.85) / 0.15, 2), k = 0;
      for (const [a, b, c, lean, hw] of tracks) { const t = (X - a) / (b - a), d = Math.abs(z - c - lean * (X - a) - 0.006 * Math.sin(X * 23)), inside = smooth(-0.04, 0.05, t) * smooth(1.02, 0.94, t), flat = smooth(hw + 0.008, hw - 0.006, d) * inside; y += (-y * 0.65 - 0.0035) * flat + 0.0075 * Math.exp(-Math.pow((d - hw - 0.007) / 0.008, 2)) * inside * (0.6 + 0.8 * fbm3(x * 40, z * 40, c, 2, 79)) + 0.013 * Math.exp(-Math.pow((t - 1.03) / 0.06, 2)) * smooth(hw + 0.02, hw - 0.02, d); k = Math.max(k, flat); }
      P.setY(i, y); turned[i] = k;
    }
    ag.computeVertexNormals(); ag.setAttribute('turned', new THREE.BufferAttribute(turned, 1));
    // wood ash is a powder: almost no grain, soft clouds of white and grey, charcoal dust smeared along the tracks
    const t = m.noise.tile, p = positionWorld, a1 = texture(t, p.xz.mul(1.9)).r, a2 = texture(t, p.xz.mul(6.3).add(0.3)).r, a3 = texture(m.noise.fine, p.xz.mul(2.3)).r, tk = attribute('turned', 'float'), drag = texture(t, vec2(p.x.mul(1.1), p.z.mul(17))).level(1).r, tone = a1.mul(0.50).add(a2.mul(0.34)).add(a3.mul(0.16)), dust = smoothstep(0.50, 0.70, texture(t, p.xz.mul(3.1).add(0.61)).r.mul(0.7).add(a3.mul(0.3))).mul(0.55).max(tk.mul(smoothstep(0.42, 0.62, drag)).mul(0.60));
    const f = m.box(p, normalWorld), bump = vec2(a2.sub(texture(t, p.xz.mul(6.3).add(vec2(0.312, 0.3))).r), a2.sub(texture(t, p.xz.mul(6.3).add(vec2(0.3, 0.312))).r)).mul(0.9).add(vec2(a3.sub(0.5).mul(0.05)));
    this.root.add(mesh(ag, m.make({ color: mix(mix(vec3(0.215, 0.205, 0.195), vec3(0.500, 0.485, 0.460), smoothstep(0.34, 0.66, tone)), vec3(0.085, 0.080, 0.077), dust), rough: float(1), normalW: m.perturb(normalWorld, f.T, f.B, bump), spec: false }), mid, FIREBOX.floorY, 0, false));
    // hood
    const hood = new THREE.CylinderGeometry(0.30, 1.02, 0.95, 4, 1, true, Math.PI / 4); hood.scale(1.0, 1, 0.62);
    const hm = m.world(m.tex.plaster, 2, (s) => ({ color: mix(s.color, vec3(0.03, 0.025, 0.02), smoothstep(2.25, 2.02, s.p.y).mul(0.7)) })); hm.side = THREE.DoubleSide;
    this.root.add(mesh(hood, hm, -0.24, 2.60, 0.0));
    this.root.add(mesh(new THREE.BoxGeometry(1.55, 0.10, 0.045), m.world(m.tex.plaster, 1.3), -0.24, 2.10, 0.44)); this.root.add(mesh(rbox(1.95, 0.09, 0.09, 0.006), m.world(m.tex.wood, 0.5, (s) => ({ color: s.color.mul(0.5) })), -0.22, 2.08, 0.42));
    // loose charcoal crumbs
    const cr: { p: THREE.Vector3; r: [number, number, number]; s: THREE.Vector3 }[] = []; for (let i = 0; i < 700; i++) { const s = 0.0010 + 0.0048 * Math.pow(r.next(), 4); cr.push({ p: v3(r.range(FIREBOX.x0, FIREBOX.x1), FIREBOX.floorY + 0.004 + s * 0.5, r.range(FIREBOX.z0, FIREBOX.z1)), r: [r.next() * 6, r.next() * 6, 0], s: v3(s, s * 0.8, s) }); }
    const ci = float(instanceIndex); this.root.add(inst(charcoal(3, 1), m.make({ color: mix(vec3(0.012), vec3(0.33, 0.31, 0.29), smoothstep(0.55, 0.9, hash(ci))), rough: float(0.85), spec: false }), cr, false));
  }

  // ---------------------------------------------------------------- grill
  private buildGrill(): void {
    const m = this.mats, len = GRILL.z1 - GRILL.z0, nb = Math.floor((GRILL.x1 - GRILL.x0) / GRILL.pitch), r = new Rng(9);
    // channels: outside scorched, inside baked grease that shines
    const f = m.box(positionWorld, normalWorld), s = m.sample(m.tex.iron, positionWorld.xz.div(vec2(0.4, 0.4)).add(vec2(positionGeometry.y.mul(2.5), 0))), nW = m.perturb(normalWorld, f.T, f.B, s.nxy, 0.24);
    const y = positionGeometry.y, inside = smoothstep(-0.0008, -0.004, y).mul(smoothstep(0.1, 0.5, normalWorld.y)), lip = smoothstep(-0.0010, -0.0002, y);
    const gl = texture(m.noise.tile, vec2(positionWorld.x.mul(9), positionWorld.z.mul(1.7))).r, grease = inside.mul(smoothstep(0.25, 0.5, gl)).toVar(), polish = lip.mul(smoothstep(0.30, 0.62, texture(m.noise.tile, vec2(positionWorld.x.mul(4), positionWorld.z.mul(5))).r));
    const mat = m.make({ color: mix(mix(mix(vec3(0.028, 0.023, 0.020), s.color.mul(0.40), 0.35), vec3(0.016, 0.009, 0.005), grease), vec3(0.085, 0.080, 0.076), polish.mul(0.45)), rough: mix(mix(s.rough.max(0.58), 0.26, grease), 0.52, polish), metal: mix(s.metal.mul(0.40).mul(grease.oneMinus()), 0.75, polish.mul(0.35)), normalW: nW });
    const vs: { p: THREE.Vector3; r: [number, number, number] }[] = []; for (let i = 0; i < nb; i++) vs.push({ p: v3(GRILL.x0 + (i + 0.5) * GRILL.pitch, r.gauss() * 0.00025, 0), r: [0, r.gauss() * 0.0012, r.gauss() * 0.012] });
    this.grill.add(inst(vChannel(GRILL.vWidth, len), mat, vs));
    const iron = m.iron(0.75), w = GRILL.x1 - GRILL.x0 + 0.05, cx = (GRILL.x0 + GRILL.x1) / 2;
    const bar = (a: THREE.Vector3, b: THREE.Vector3, W: number, H: number) => sweep([[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]], [a, b]);
    // frame, cross ties, front gutter
    for (const z of [GRILL.z0 - 0.007, 0.0, GRILL.z1 - 0.10]) this.grill.add(mesh(rbox(w, 0.007, 0.022, 0.0012), iron, cx, -0.0165, z));
    for (const x of [GRILL.x0 - 0.022, GRILL.x1 + 0.022]) this.grill.add(mesh(rbox(0.006, 0.034, len + 0.03, 0.0012), iron, x, -0.006, 0));
    this.grill.add(mesh(rbox(w, 0.034, 0.006, 0.0012), iron, cx, -0.006, GRILL.z0 - 0.018));
    const gut: [number, number][] = []; for (let i = 0; i <= 10; i++) { const a = Math.PI + (i / 10) * Math.PI; gut.push([Math.cos(a) * 0.026, Math.sin(a) * 0.024]); } for (let i = 10; i >= 0; i--) { const a = Math.PI + (i / 10) * Math.PI; gut.push([Math.cos(a) * 0.0242, Math.sin(a) * 0.0222]); }
    const gn = texture(m.noise.tile, positionWorld.xz.mul(vec2(3, 14))).r, gm = m.make({ color: mix(s.color.mul(0.55), vec3(0.030, 0.014, 0.006), smoothstep(0.35, 0.55, gn)), rough: mix(float(0.55), 0.16, smoothstep(0.35, 0.55, gn)), metal: s.metal.mul(0.6), normalW: nW }); gm.side = THREE.DoubleSide;
    this.grill.add(mesh(sweep(gut, [v3(GRILL.x0 - 0.03, 0, 0), v3(cx, 0, 0), v3(GRILL.x1 + 0.03, 0, 0)]), gm, 0, -0.006, GRILL.z1 + 0.024));
    for (const sx of [-1, 1]) { const hx = cx + sx * 0.30, pts: THREE.Vector3[] = []; for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI; pts.push(v3(hx + Math.cos(a) * 0.05, -0.006, GRILL.z1 + 0.05 + Math.sin(a) * 0.032)); } this.grill.add(mesh(sweep(circle(0.0042, 10), pts), iron)); }
    // corner eyes for the chains
    for (const x of [GRILL.x0 - 0.024, GRILL.x1 + 0.024]) for (const z of [GRILL.z0 + 0.03, GRILL.z1 - 0.05]) this.grill.add(mesh(new THREE.TorusGeometry(0.009, 0.0026, 8, 16), iron, x, 0.018, z));
    this.root.add(this.grill);
    // axle and crank wheel under the hood
    for (const z of [GRILL.z0 + 0.03, GRILL.z1 - 0.05]) this.root.add(mesh(new THREE.CylinderGeometry(0.011, 0.011, 1.75, 14).rotateZ(Math.PI / 2), iron, -0.20, 1.86, z));
    const wh = this.wheel; wh.position.set(0.69, 1.40, GRILL.z1 + 0.02);
    const ww = m.iron(0.7); wh.add(mesh(new THREE.TorusGeometry(0.105, 0.008, 10, 48), ww)); for (let i = 0; i < 4; i++) { const b = mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.205, 8), ww); b.rotation.z = (i * Math.PI) / 4; wh.add(b); }
    wh.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.05, 16).rotateX(Math.PI / 2), ww)); wh.add(mesh(new THREE.CapsuleGeometry(0.011, 0.055, 4, 12).rotateX(Math.PI / 2), m.world(m.tex.wood, 0.3), 0.09, 0, 0.045));
    this.root.add(wh); this.root.add(mesh(bar(v3(0.69, 0.98, GRILL.z1 - 0.01), v3(0.69, 1.92, GRILL.z1 - 0.01), 0.03, 0.006), iron));
  }
  setGrill(h: number): void {
    const y = FIREBOX.floorY + h; this.grill.position.y = y; this.wheel.rotation.z = -(h - GRILL.minH) * 38;
    let k = 0; const per = this.links / 4, step = 0.0195, z90 = Math.PI / 2;
    for (const x of [GRILL.x0 - 0.024, GRILL.x1 + 0.024]) for (const z of [GRILL.z0 + 0.03, GRILL.z1 - 0.05]) { const n = Math.min(per, Math.floor((1.86 - y - 0.03) / step)); for (let i = 0; i < per; i++, k++) { if (i < n) M4.compose(_a.set(x, y + 0.032 + i * step, z), Q.setFromEuler(E3.set(0, i % 2 ? z90 : 0, 0)), _b.set(1, 1, 1)); else M4.makeScale(0, 0, 0); this.chains.setMatrixAt(k, M4); } }
    this.chains.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- fire basket
  private brasero(): void {
    const m = this.mats, B = BRASERO, iron = m.iron(0.8), parts: THREE.BufferGeometry[] = [], R = 0.0062;
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r = R) => parts.push(sweep(circle(r, 9), [a, b], Math.abs(a.y - b.y) > 0.05 ? v3(1, 0, 0) : v3(0, 1, 0)));
    for (let x = B.x0; x <= B.x1 + 0.001; x += 0.05) rod(v3(x, B.barsY, B.z0), v3(x, B.barsY, B.z1));
    for (const y of [B.barsY, B.barsY + 0.09, B.barsY + 0.19]) { rod(v3(B.x0, y, B.z0), v3(B.x1, y, B.z0), 0.007); rod(v3(B.x0, y, B.z1), v3(B.x1, y, B.z1), 0.007); rod(v3(B.x0, y, B.z0), v3(B.x0, y, B.z1), 0.007); rod(v3(B.x1, y, B.z0), v3(B.x1, y, B.z1), 0.007); }
    for (let i = 0; i <= 4; i++) { const x = B.x0 + (i / 4) * (B.x1 - B.x0), y0 = i % 4 === 0 ? FIREBOX.floorY : B.barsY; rod(v3(x, y0, B.z1), v3(x, B.barsY + 0.19, B.z1)); rod(v3(x, y0, B.z0), v3(x, B.barsY + 0.19, B.z0)); }
    for (let i = 1; i < 5; i++) { const z = B.z0 + (i / 5) * (B.z1 - B.z0); rod(v3(B.x0, B.barsY, z), v3(B.x0, B.barsY + 0.19, z)); rod(v3(B.x1, B.barsY, z), v3(B.x1, B.barsY + 0.19, z)); }
    this.root.add(mesh(merge(parts), iron));
    // quebracho split with an axe, each billet its own wedge
    const lm = this.fire.burning(this.time), shapes = Firewood.shapes(8, 21, 0.42, 0.034, 20); 
    this.tinder(); const y0 = B.barsY; ([[0.44, 0.036, 1, -0.78, y0 + 0.045, 0.05, 0.10, 0.06], [0.42, 0.031, 2, -0.79, y0 + 0.042, -0.09, -0.14, -0.03], [0.46, 0.033, 3, -0.77, y0 + 0.108, -0.015, 0.55, 0.13], [0.38, 0.027, 4, -0.80, y0 + 0.155, 0.02, -0.65, -0.22], [0.42, 0.034, 5, -0.785, y0 + 0.048, 0.135, 0.02, 0.0], [0.40, 0.030, 6, -0.77, y0 + 0.112, -0.115, -0.42, -0.05], [0.42, 0.033, 7, -0.78, y0 + 0.172, 0.09, 0.18, 0.05], [0.39, 0.030, 8, -0.79, y0 + 0.215, -0.03, 0.75, -0.04]] as const).forEach(([l, r, s, x, y, z, ry, rz]) => { const o = mesh(shapes[s - 1]!.rotateZ(Math.PI / 2).rotateX(s * 2.1).scale(l / 0.42, r / 0.034, r / 0.034), lm); o.position.set(x, y, z); o.rotation.set(0, ry, rz); o.userData.burnt = 1; o.userData.id = s; this.logs.add(o); this.hearths.push({ x, y: y + r * 0.75, z, yaw: ry, half: l * 0.36, level: 0, size: 1 }); });
    this.root.add(this.logs);
  }
  /** Newspaper balls and thin sticks waiting in the basket. */
  private tinder(): void {
    const m = this.mats, B = BRASERO, cx = (B.x0 + B.x1) / 2, pg = positionGeometry, n = tsl.texture3D(m.noise.vol, pg.mul(6)), hot = smoothstep(0.35, 0.75, n.r.add(this.uTinder.sub(0.5)));
    const ink = smoothstep(0.46, 0.54, sin(pg.y.mul(900)).mul(0.5).add(0.5)).mul(smoothstep(0.42, 0.6, n.a)).mul(0.5), paper = m.make({ color: mix(vec3(0.62, 0.58, 0.49).mul(ink.oneMinus()), vec3(0.02), hot), rough: float(0.95), emissive: vec3(5, 1.3, 0.12).mul(hot.mul(hot.oneMinus()).mul(4)).mul(this.uTinder), spec: false });
    for (let k = 0; k < 4; k++) {
      const g = new THREE.IcosahedronGeometry(0.052, 9), P = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), f = 1 - 0.55 * Math.pow(Math.abs(fbm3(x * 26 + k * 9, y * 26, z * 26, 3, k + 3) - 0.5) * 2.6, 0.6); P.setXYZ(i, x * f, y * f * 0.86, z * f); }
      g.computeVertexNormals(); const o = mesh(g, paper); o.position.set(cx + [-0.07, 0.07, 0.0, 0.03][k]!, B.barsY + 0.044, [-0.06, 0.0, 0.08, -0.13][k]!); o.rotation.set(k, k * 2, 0); this.paperBalls.push(o); this.root.add(o);
    }
    const wood = m.make({ color: mix(mix(vec3(0.50, 0.33, 0.17), vec3(0.30, 0.17, 0.08), n.a), vec3(0.014), smoothstep(0.2, 0.7, this.uStick.add(n.r.sub(0.5)))), rough: float(0.85), emissive: vec3(1.5, 0.30, 0.025).mul(smoothstep(0.55, 0.95, n.r.add(this.uStick.mul(0.25)))).mul(this.uStick), spec: false }), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
    this.sticks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0045, 0.006, 0.24, 6, 1), wood, 44); this.sticks.castShadow = this.sticks.receiveShadow = true; this.sticks.frustumCulled = false;
    for (let i = 0; i < 44; i++) { const a = hash3(i, 1, 5) * 6.283, t = 1.05 + hash3(i, 2, 5) * 0.42, r = 0.03 + hash3(i, 3, 5) * 0.10; Q.setFromEuler(new THREE.Euler(0, a, t, 'YXZ')); S.setScalar(0.75 + hash3(i, 4, 5) * 0.5); M.compose(v3(cx + Math.cos(a * 3) * r, B.barsY + 0.035 + hash3(i, 5, 5) * 0.075, -0.02 + Math.sin(a * 3) * r), Q, S); this.sticks.setMatrixAt(i, M); }
    this.root.add(this.sticks);
  }
  /** Where flame stands on each log of the picture. One entry per slot, always the same objects. */
  /** How wet the paving is after a drizzle, 0..1: darker tiles, puddles shining in the hollows. */
  readonly wet = uniform(0);
  readonly chairs: THREE.Group[] = [];
  /** Swap a few procedural props for scanned ones (Poly Haven, CC0); whatever fails to load stays as it was. */
  async dress(): Promise<void> {
    await Promise.all([
      prop('silla_plastica.glb').then((ch) => { for (const c of this.chairs) { for (const k of [...c.children]) k.visible = false; const o = ch.clone(true); o.rotation.y = Math.PI; c.add(o); } }),
      loadSky(),
      lawn(this.mats).then((mt) => { this.ground.material = mt; }),
      yardWalls(this.mats).then(async (W) => { this.walls[0]!.material = W.back; this.walls[1]!.material = W.side; this.gardenRoot.add(await neighbours(this.mats, W)); }),
      greenery(this.mats, { time: this.time, wind: this.wind, quality: this.quality, canes: this.canes, santaRita: this.santaRita }).then((g) => { this.gardenRoot.add(g); }, (e) => { this.paperGarden(); throw e; }),
      clutter(this.mats, this.time, this.wind).then((g) => { this.gardenRoot.add(g); }),
      Promise.resolve().then(() => { const T = this.chairs[0]?.parent; if (T) T.add(grounded([[0, 0, 1.25, 0.95, 0, 0.55], ...this.chairs.map((c) => [c.position.x, c.position.z, 0.42, 0.42, c.rotation.y, 0.55] as [number, number, number, number, number, number])])); }),
      choppingBoard(BOARD.w, 0.03, BOARD.d).then((b) => { if (!b || !this.board) return; this.board.geometry = b.geometry; this.board.material = b.material; }),
      prop('wine_bordeaux.glb').then((g) => { const b = g.getObjectByName('wine_bottles_01_bordeaux')?.clone(true) ?? g.clone(true); b.position.set(0, 0, 0); const v = this.root.getObjectByName('vino'); if (!b || !v) return; v.visible = false; b.position.copy(v.position); b.rotation.y = 2.2; b.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const mt = (m.material as THREE.MeshPhysicalMaterial).clone(); const nm = mt.name.replace('wine_bottles_01_', ''); if (nm.startsWith('glass')) { mt.color.setRGB(0.03, 0.10, 0.04); mt.opacity = 0.93; } else if (nm.startsWith('wine')) { mt.color.setRGB(0.12, 0.0, 0.02); mt.opacity = 1; mt.transparent = false; mt.depthWrite = true; } m.material = mt; }); v.parent!.add(b);   /* a dark green bottle of red, like the one it replaces */ }),
    ].map((p) => p.catch((e) => console.warn('prop', e))));
  }
  readonly hearths: { x: number; y: number; z: number; yaw: number; half: number; level: number; size: number }[] = [];
  /** The basket as the sim has it: each log keeps its place until it has burnt away. */
  setFire(f: FireSnap): void {
    const keys = f.logs.map((l) => l.x.toFixed(4) + l.z.toFixed(4)); this.slots.forEach((k, i) => { if (k && !keys.includes(k)) this.slots[i] = null; }); keys.forEach((k) => { if (!this.slots.includes(k)) { const i = this.slots.indexOf(null); if (i >= 0) this.slots[i] = k; } });
    this.logs.children.forEach((o, i) => { const k = this.slots[i], l = k ? f.logs[keys.indexOf(k)] : undefined; o.visible = !!l; this.hearths[i]!.level = l ? l.flame : 0; if (l) { const b = Math.min(1, l.burnt * 1.6 + l.flame * 0.35); o.userData.burnt = b; o.scale.setScalar(1 - 0.38 * Math.max(0, l.burnt - 0.35) / 0.65); } });
    const lit = Math.min(1, f.small * 1.5); this.uTinder.value = f.paper > 0 ? lit : 0; this.uStick.value = lit; this.paperBalls.forEach((o, i) => { o.visible = f.paper > (i < 2 ? i * 0.5 : 9); o.scale.setScalar(0.55 + 0.45 * Math.min(1, Math.max(0, f.paper * 2 - i))); }); this.sticks.count = Math.round(44 * Math.min(1, f.kindling)); this.sticks.visible = this.sticks.count > 0;
  }

  // ---------------------------------------------------------------- counter, board, still life
  private counter(): void {
    const m = this.mats, x0 = FIREBOX.x1 + 0.115, stone = m.world(m.tex.stone, 0.8);
    this.root.add(mesh(rbox(1.0, 0.06, 0.78, 0.008, 3), stone, x0 + 0.5, 0.925, 0.03)); this.root.add(mesh(new THREE.BoxGeometry(0.96, 0.9, 0.70), m.world(m.tex.plaster, 1.4), x0 + 0.5, 0.445, 0.0));
    const q = positionGeometry.xz.div(vec2(BOARD.w + 0.04, BOARD.d + 0.03)).add(0.5), w = m.sample(m.tex.wood, vec2(q.x.mul(0.62).add(0.06), q.y.mul(1.35))), f = m.box(positionWorld, normalWorld), wn = m.perturb(normalWorld, vec3(1, 0, 0), vec3(0, 0, 1), w.nxy, smoothstep(0.5, 0.9, normalWorld.y)); void f;
    const jx = positionGeometry.x.div(BOARD.w / 2), jz = positionGeometry.z.div(BOARD.d / 2), gr = smoothstep(0.012, 0.004, abs(tsl.max(abs(jx).sub(0.93).mul(BOARD.w / 2), abs(jz).sub(0.90).mul(BOARD.d / 2)))).mul(step01(normalWorld.y));
    this.root.add(mesh(rbox(BOARD.w, 0.03, BOARD.d, 0.006, 4), m.make({ color: mix(w.color, vec3(w.color.dot(vec3(0.3, 0.6, 0.1))).mul(vec3(1.08, 0.97, 0.82)), 0.45).mul(0.88).mul(mix(float(1), 0.38, gr)), rough: w.rough.mul(0.35).add(0.58), normalW: wn })   /* scrubbed, greyed by years of washing, so the meat on it stands apart */   /* oiled end-use wood, not varnish: no mirror */, BOARD.x, BOARD.y - 0.015, BOARD.z));
    this.board = this.root.children[this.root.children.length - 1] as THREE.Mesh;
    // salt bowl: turned wood, coarse salt heap
    const pr: THREE.Vector2[] = [[0, 0], [0.030, 0], [0.040, 0.006], [0.049, 0.020], [0.052, 0.034], [0.0505, 0.0375], [0.0475, 0.035], [0.043, 0.020], [0.030, 0.010], [0, 0.008]].map(([x, y]) => new THREE.Vector2(x, y));
    this.saltBowl.add(mesh(new THREE.LatheGeometry(new THREE.SplineCurve(pr).getPoints(48), 56), m.world(m.tex.wood, 0.23, (s) => ({ color: s.color.mul(0.75), rough: s.rough.mul(0.8) }))));
    const salt = m.make({ color: vec3(0.82, 0.81, 0.79), rough: float(0.38), coat: float(0.5), coatRough: float(0.1) }), r = new Rng(31), cr: { p: THREE.Vector3; r: [number, number, number]; s: THREE.Vector3 }[] = [];
    const heap = new THREE.SphereGeometry(0.0435, 40, 16, 0, 6.2832, 0, 1.2); heap.scale(1, 0.42, 1); this.saltBowl.add(mesh(heap, salt, 0, 0.0125, 0)); for (let i = 0; i < 900; i++) { const a = r.next() * 6.283, d = Math.sqrt(r.next()) * 0.041, s = r.range(0.0007, 0.0019); cr.push({ p: v3(Math.cos(a) * d, 0.0125 + 0.42 * Math.sqrt(Math.max(0, 0.0435 ** 2 - d * d)) + s * 0.4, Math.sin(a) * d), r: [r.next() * 3, r.next() * 3, r.next() * 3], s: v3(s, s * r.range(0.7, 1), s) }); }
    for (let i = 0; i < 90; i++) { const a = r.next() * 6.283, d = 0.055 + 0.07 * r.next() ** 2, s = r.range(0.0006, 0.0013); cr.push({ p: v3(Math.cos(a) * d, s * 0.5 - 0.0, Math.sin(a) * d), r: [0, r.next() * 3, 0], s: v3(s, s, s) }); }
    this.saltBowl.add(inst(rbox(1, 1, 1, 0.12, 1), salt, cr)); this.saltBowl.position.set(0.79, 0.955, -0.20); this.root.add(this.saltBowl);
    this.fernet(1.19, 0.955, -0.25); this.tray();
    // checked dish towel, rumpled
    const tg = new THREE.PlaneGeometry(0.30, 0.22, 90, 66).rotateX(-Math.PI / 2), P = tg.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i), n = fbm3(x * 9 + z * 5, z * 4, 0, 3, 5), k = Math.abs(fbm3(x * 5 + 3, z * 11 + x * 6, 1, 2, 6) - 0.5); P.setXYZ(i, x * 0.92 + z * 0.12, 0.004 + n * 0.024 + 0.030 * Math.max(0, 0.16 - k) / 0.16 * 0.6, z + 0.012 * Math.sin(x * 22)); } tg.computeVertexNormals();
    const tu = uv(), cx = smoothstep(0.44, 0.50, abs(fract(tu.x.mul(9)).sub(0.5))).max(smoothstep(0.22, 0.26, abs(fract(tu.x.mul(3)).sub(0.5)))), cz = smoothstep(0.22, 0.26, abs(fract(tu.y.mul(2.2)).sub(0.5))), weave = sin(tu.x.mul(900)).mul(sin(tu.y.mul(660))).mul(0.06).add(1);
    const tm = m.make({ color: mix(vec3(0.60, 0.55, 0.48), vec3(0.34, 0.035, 0.03), cx.mul(0.5).add(cz.mul(0.5))).mul(weave), rough: float(0.95), side: THREE.DoubleSide, normalW: normalWorld.add(vec3(sin(tu.x.mul(1700)), 0, sin(tu.y.mul(1250))).mul(0.16)).add(vec3(texture(m.noise.tile, tu.mul(9)).r.sub(0.5), 0, texture(m.noise.tile, tu.mul(9).add(0.3)).r.sub(0.5)).mul(0.5)).normalize() }); const tw = mesh(tg, tm, 0.93, 0.956, 0.335); tw.rotation.y = -0.12; tw.scale.set(1, 0.7, 0.62); this.root.add(tw);
  }
  /** White enamel dish with a blue rim, chipped where it always gets knocked. */
  private tray(): void {
    const m = this.mats, w = TRAY.w + 0.05, d = TRAY.d + 0.05, h = 0.030, g = new THREE.PlaneGeometry(w, d, 72, 96).rotateX(-Math.PI / 2), P = g.attributes.position as THREE.BufferAttribute, R = 0.07, rim = new Float32Array(P.count);
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i), qx = Math.max(0, Math.abs(x) - (w / 2 - R)), qz = Math.max(0, Math.abs(z) - (d / 2 - R)), l = Math.max(Math.abs(x) - (w / 2 - R), Math.abs(z) - (d / 2 - R), 0), n = Math.hypot(qx, qz) || 1, k = Math.min(1, l / n), nx = Math.sign(x) * (Math.min(Math.abs(x), w / 2 - R) + qx * k), nz = Math.sign(z) * (Math.min(Math.abs(z), d / 2 - R) + qz * k), e = R - l, t = Math.max(0, Math.min(1, (0.030 - e) / 0.020)); rim[i] = 1 - Math.min(1, e / 0.012); P.setXYZ(i, nx, h * t * t * (3 - 2 * t) - 0.004 * Math.max(0, rim[i]! - 0.4), nz); }
    g.computeVertexNormals(); g.setAttribute('rim', new THREE.BufferAttribute(rim, 1));
    const p = positionGeometry, t = m.noise.tile, rr = attribute('rim', 'float'), n1 = texture(t, p.xz.mul(5)).r, n2 = texture(t, p.xz.mul(21)).r, chip = smoothstep(0.60, 0.63, n1.mul(0.5).add(n2.mul(0.5))).mul(smoothstep(0.25, 0.7, rr)), blue = smoothstep(0.42, 0.50, rr.add(n2.sub(0.5).mul(0.06))), fleck = smoothstep(0.66, 0.72, texture(t, p.xz.mul(3.7).add(0.3)).r.mul(0.5).add(texture(t, p.xz.mul(17)).r.mul(0.5))).mul(0.35);
    const mat = m.make({ color: mix(mix(mix(vec3(0.70, 0.695, 0.66).mul(mix(float(0.90), 1.03, n1)), vec3(0.30, 0.30, 0.30), fleck), vec3(0.018, 0.045, 0.16), blue), vec3(0.030, 0.020, 0.016), chip), rough: mix(float(0.20).add(n1.sub(0.5).mul(0.16)), 0.8, chip), coat: chip.oneMinus().mul(0.6), coatRough: float(0.10), side: THREE.DoubleSide });
    this.root.add(mesh(g, mat, TRAY.x, TRAY.y - 0.0015, TRAY.z));
  }
  board!: THREE.Mesh;

  private fernet(x: number, y: number, z: number): void {
    const m = this.mats, g = new THREE.Group(), Rb = 0.029, Rt = 0.036, H = 0.145, prof = (t: number) => Rb + (Rt - Rb) * t;
    const lv = 0.72, liq = new THREE.LatheGeometry([new THREE.Vector2(0, 0.012), new THREE.Vector2(prof(0.08) - 0.003, 0.012), new THREE.Vector2(prof(lv) - 0.0022, H * lv), new THREE.Vector2(0, H * lv)], 48);
    const bw = positionLocal, dews = texture(m.noise.tile, vec2(uv().x.mul(3), uv().y.mul(2.4))), drops = smoothstep(0.20, 0.08, dews.g), runs = smoothstep(0.60, 0.70, texture(m.noise.tile, vec2(uv().x.mul(9), uv().y.mul(0.35))).r);
    const liqM = mesh(liq, m.make({ color: mix(vec3(0.014, 0.0032, 0.0012), vec3(0.20, 0.048, 0.010), pow(float(1).sub(abs(dot(normalWorld, cameraPosition.sub(positionWorld).normalize()))), 1.6)), rough: float(0.25), coat: float(1), coatRough: mix(float(0.22), 0.05, drops) })); g.add(liqM);
    const fo = new THREE.LatheGeometry([new THREE.Vector2(prof(lv) - 0.0022, H * lv - 0.001), new THREE.Vector2(prof(0.9) - 0.0018, H * 0.90), new THREE.Vector2(prof(0.9) - 0.006, H * 0.925), new THREE.Vector2(0, H * 0.93)], 48), fn = tsl.texture3D(m.noise.vol, positionGeometry.mul(26));
    const top = new THREE.Group(); g.add(top); top.add(mesh(fo, m.make({ color: mix(vec3(0.44, 0.27, 0.13), vec3(0.72, 0.55, 0.36), smoothstep(0.05, 0.35, fn.g)), rough: float(0.75) })));
    const ice = m.make({ color: mix(vec3(0.52, 0.46, 0.38), vec3(0.86, 0.84, 0.80), smoothstep(0.35, 0.65, tsl.texture3D(m.noise.vol, positionGeometry.mul(22)).r)), rough: float(0.10), coat: float(1), coatRough: float(0.04) }); for (const [ix, iz, ry, rz] of [[0.010, 0.008, 0.4, 0.3], [-0.012, -0.006, 1.2, -0.35]] as const) { const c = mesh(rbox(0.022, 0.022, 0.022, 0.004, 3), ice, ix, H * 0.905, iz); c.rotation.set(0.3, ry, rz); top.add(c); }
    // glass shell with condensation: opaque where droplets sit, near invisible elsewhere
    const v = cameraPosition.sub(positionWorld).normalize(), fres = pow(float(1).sub(abs(dot(normalWorld, v))), 3), shell = new THREE.LatheGeometry([new THREE.Vector2(0.001, 0), new THREE.Vector2(Rb, 0), new THREE.Vector2(Rb + 0.001, 0.004), new THREE.Vector2(Rt + 0.0005, H - 0.001), new THREE.Vector2(Rt - 0.0006, H), new THREE.Vector2(Rt - 0.0018, H - 0.002)], 64);
    const cold = smoothstep(H * 0.95, H * 0.55, positionGeometry.y), op = fres.mul(0.55).add(0.05).add(cold.mul(0.05)).add(drops.mul(cold).mul(0.16)).add(runs.mul(cold).mul(0.03)).clamp(0, 0.85);
    const gm = m.make({ color: vec3(0.75, 0.78, 0.80).mul(0.8), rough: float(0.06), opacity: op, coat: float(1), coatRough: float(0.03), embers: false }); gm.transparent = true; gm.depthWrite = false; const sh = mesh(shell, gm, 0, 0, 0, false); g.add(sh);
    g.position.set(x, y, z); this.root.add(g); this.fernetParts = { liq: liqM, top, H, lv };
  }
  private fernetParts: { liq: THREE.Object3D; top: THREE.Object3D; H: number; lv: number } | null = null;
  /** The cook's fernet goes down as the afternoon does: 1 = just poured, 0 = the last sip. Foam and ice ride on the surface; the ice melts. */
  setFernet(k: number): void { const F = this.fernetParts; if (!F) return; const f = 0.16 + (F.lv - 0.16) * Math.min(1, Math.max(0, k)); F.liq.scale.y = f / F.lv; F.top.position.y = F.H * (f - F.lv); const s = 0.55 + 0.45 * k; for (const c of F.top.children.slice(1)) c.scale.setScalar(s); F.top.children[0]!.scale.set(1, 0.4 + 0.6 * k, 1); }

  // ---------------------------------------------------------------- tools
  private tools(): void {
    const m = this.mats, iron = m.iron(0.95), steelN = texture(m.noise.tile, vec2(positionGeometry.x.mul(1.5), positionGeometry.y.add(positionGeometry.z).mul(60))).r, steel = m.make({ color: vec3(0.52, 0.53, 0.545).mul(mix(float(0.86), 1.06, steelN)).mul(mix(float(0.88), 1.04, texture(m.noise.tile, positionGeometry.xz.mul(vec2(9, 3))).r)), rough: mix(float(0.24), 0.34, steelN).add(texture(m.noise.tile, positionGeometry.xz.mul(vec2(13, 17))).r.sub(0.4).mul(0.12)), metal: float(1) }), wood = m.world(m.tex.wood, 0.3, (s) => ({ color: s.color.mul(0.8) }));
    // tongs: two sprung flat stainless strips with folded edges and scalloped, sooty tips. Local: tip at origin, handle toward +z and up
    const zt = positionGeometry.z, soot = smoothstep(0.075, 0.0, zt.add(steelN.sub(0.5).mul(0.06))), brush = texture(m.noise.tile, vec2(positionGeometry.y.mul(60), zt.mul(1.3))).r, blot = texture(m.noise.tile, vec2(zt.mul(2.3), positionGeometry.y.mul(7))).r;
    const inox = m.make({ color: mix(vec3(0.40, 0.405, 0.415).mul(mix(float(0.78), 1.06, brush)), vec3(0.030, 0.021, 0.015), soot.mul(0.88)), rough: mix(mix(float(0.07), 0.16, brush), 0.66, soot).add(smoothstep(0.52, 0.70, blot).mul(0.12)), metal: soot.mul(0.7).oneMinus() });
    const HW = 0.0092, arc = (d: number): [number, number][] => Array.from({ length: 17 }, (_, i) => { const k = d * ((i / 16) * 2 - 1), fold = 0.0022 * Math.pow(Math.max(0, Math.abs(k) - 0.72) / 0.28, 1.6); return [-fold + (d > 0 ? 0.0005 : -0.0005), HW * k]; });
    for (const s of [1, -1]) {
      const a = new THREE.Group(), pts: THREE.Vector3[] = []; for (let i = 0; i <= 64; i++) { const t = Math.pow(i / 64, 1.5); pts.push(v3(s * (0.004 + 0.021 * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.55) - 0.020 * Math.pow(Math.max(0, t - 0.82) / 0.18, 2)), 0, t * 0.40)); }
      // the strip narrows a little behind the spoon-shaped tip; the fold faces outward on both arms
      const g = sweep([...arc(1), ...arc(-1)].map(([x, y]) => [x * s, y * s] as [number, number]), pts, v3(0, 1, 0), (u) => { const z = Math.pow(u, 1.5) * 0.40; return [1, z < 0.05 ? 1.22 - 0.42 * (z / 0.05) ** 2 : 0.80 + 0.12 * Math.min(1, (z - 0.05) / 0.2)]; });
      const P = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const z = P.getZ(i); if (z < 0.022) { const e = 1 - z / 0.022, y = P.getY(i); P.setZ(i, z + e * (0.0034 * Math.abs(Math.sin((y / HW) * Math.PI * 1.25 + Math.PI / 2)) * -1 + 0.010 * (y / HW / 1.22) ** 2)); } } g.computeVertexNormals();
      a.add(mesh(g, inox)); this.tongs.add(a); this.tongArms.push(a);
    }
    this.tongs.add(mesh(new THREE.TorusGeometry(0.006, 0.0012, 8, 20, Math.PI).rotateX(Math.PI / 2), steel, 0, 0, 0.40));
    this.root.add(this.tongs);
    // shovel: flat blade with raised sides, long rod, wooden grip. Blade edge at origin, blade width along z, pushes along x
    const sh = this.shovel, bw = 0.15, bl = 0.13, sg = new THREE.PlaneGeometry(bl, bw, 14, 16).rotateX(-Math.PI / 2), P = sg.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) { const x = P.getX(i) + bl / 2, z = P.getZ(i), e = Math.max(0, Math.abs(z) / (bw / 2) - 0.8) / 0.2, bk = Math.max(0, x / bl - 0.75) / 0.25; P.setXYZ(i, x, 0.024 * e * e * Math.min(1, x / 0.03) + 0.028 * bk * bk, z); } sg.computeVertexNormals();
    const bm = m.iron(0.85); bm.side = THREE.DoubleSide; sh.add(mesh(sg, bm)); const rod = this.shovelRod; rod.position.set(bl * 0.7, 0.012, 0); // the rod pivots at the heel, so it can duck under the grill's front rail
    rod.add(mesh(sweep(circle(0.0065, 12), [v3(0, 0, 0), v3(0.05, 0.004, 0), v3(0.30, 0, 0), v3(0.86, 0, 0)], v3(0, 0, 1)), iron)); rod.add(mesh(sweep(circle(0.0125, 16), [v3(0.78, 0, 0), v3(0.86, 0, 0), v3(1.06, 0, 0)], v3(0, 0, 1), (t) => [0.85 + 0.3 * Math.sin(t * 3), 0.85 + 0.3 * Math.sin(t * 3)]), wood)); sh.add(rod); sh.visible = false; this.root.add(sh);
    // criollo knife: carbon steel blade, horn and wood handle with brass bolster. Blade along +x from the bolster
    const kn = this.knife, bs = new THREE.Shape(); bs.moveTo(0, -0.012); bs.quadraticCurveTo(0.12, -0.016, 0.175, -0.010); bs.quadraticCurveTo(0.200, -0.004, 0.212, 0.008); bs.lineTo(0, 0.012); bs.closePath();
    const bg = new THREE.ExtrudeGeometry(bs, { depth: 0.0006, bevelEnabled: true, bevelThickness: 0.0011, bevelSize: 0.0042, bevelSegments: 2, curveSegments: 24 }); bg.translate(0, 0, -0.0003); bg.rotateX(Math.PI / 2); kn.add(mesh(bg, steel)); const brass = m.plain([0.62, 0.40, 0.14], 0.3, 1); kn.add(mesh(rbox(0.012, 0.013, 0.027, 0.004, 3), brass, -0.006, 0, 0));
    kn.add(mesh(sweep(circle(1, 20).map(([x, y]) => [x * 0.0095, y * 0.0125] as [number, number]), [v3(-0.012, 0, 0), v3(-0.04, 0, 0.001), v3(-0.08, 0, 0), v3(-0.115, 0, -0.003)], v3(0, 0, 1), (t) => [0.92 + 0.18 * Math.sin(t * 3.4), 0.92 + 0.2 * Math.sin(t * 3.0 + 0.2)]), m.world(m.tex.wood, 0.18, (s) => ({ color: s.color.mul(0.5), rough: s.rough.mul(0.7) })))); kn.add(mesh(rbox(0.010, 0.017, 0.024, 0.006, 3), brass, -0.118, 0, -0.003));
    this.root.add(kn);
    // woven palm fan
    const fg = new THREE.CircleGeometry(0.13, 48, 0, Math.PI * 2); fg.scale(1, 0.85, 1); const uvv = uv().mul(26), wv = sin(uvv.x.mul(6.283)).mul(sin(uvv.y.mul(6.283))); this.fan.add(mesh(fg, m.make({ color: mix(vec3(0.42, 0.29, 0.13), vec3(0.62, 0.47, 0.25), wv.mul(0.5).add(0.5)), rough: float(0.8), side: THREE.DoubleSide }))); this.fan.add(mesh(sweep(circle(0.007, 10), [v3(0, 0.02, 0), v3(0, -0.25, 0)], v3(0, 0, 1)), wood)); this.fan.visible = false; this.root.add(this.fan);
    this.restTools();
  }
  /** Tools lying on the counter when not in hand. */
  restTools(): void {
    this.tongs.position.set(0.735, 0.966, -0.02); this.tongs.rotation.set(0, 0.06, 0); this.knife.position.set(1.205, 0.9625, 0.262); this.knife.rotation.set(0, 2.96, 0); this.shovel.visible = false; this.fan.visible = false;
  }

  // ---------------------------------------------------------------- backyard
  /** Ground under the blades. The tile is read twice, turned and at sizes that never line up, and big soft patches run over it: no stripes at a distance. */
  private turf(): THREE.Material {
    const m = this.mats, t = m.noise.tile, p = positionWorld.xz, a = m.sample(m.tex.grass, p.div(1.2)), b = m.sample(m.tex.grass, vec2(p.x.mul(0.8).add(p.y.mul(0.6)), p.y.mul(0.8).sub(p.x.mul(0.6))).div(1.73).add(0.37)), k = smoothstep(0.35, 0.65, texture(t, p.mul(0.31)).r), c = mix(a.color, b.color, k), l = dot(c, vec3(0.3, 0.6, 0.1));
    const macro = texture(t, p.mul(0.083)).r.mul(0.6).add(texture(t, p.mul(0.23).add(0.4)).r.mul(0.4)), dry = smoothstep(0.54, 0.74, texture(t, p.mul(0.13).add(0.7)).r), hue = mix(mix(vec3(0.42, 0.74, 0.14), vec3(0.66, 0.92, 0.20), macro), vec3(1.10, 0.92, 0.36), dry.mul(0.45));
    return m.make({ color: hue.mul(l.mul(0.95).add(0.020)).mul(mix(float(0.62), 1.30, macro)), rough: float(0.95), normalW: m.perturb(normalWorld, vec3(1, 0, 0), vec3(0, 0, 1), mix(a.nxy, b.nxy, k), 0.5), embers: false, spec: false, specTint: vec3(0.12) });
  }
  /** Handmade terracotta laid on sand and lime: every tile a little turned, tipped and sunk, chipped at the corners, with moss where the damp stays. */
  private patio(g: THREE.Group, quality: number): void {
    const m = this.mats, t = m.noise.tile, r = new Rng(515), S = 0.300, x0 = -2.5, z0 = -1.5, nx = 21, nz = 14, L: { p: THREE.Vector3; r: [number, number, number]; s: THREE.Vector3 }[] = [];
    // soft pillow face, worn arrises
    const n = quality > 0.9 ? 8 : 5, H = 0.142, tile = new THREE.PlaneGeometry(2, 2, n + 2, n + 2).rotateX(-Math.PI / 2), P = tile.attributes.position as THREE.BufferAttribute, ln = (v: number) => { const i = Math.round(((v + 1) / 2) * (n + 2)); return i === 0 ? -1 : i === n + 2 ? 1 : (((i - 1) / n) * 2 - 1) * 0.965; };
    for (let i = 0; i < P.count; i++) { const u = ln(P.getX(i)), w = ln(P.getZ(i)), e = Math.max(Math.abs(u), Math.abs(w)), c = Math.abs(u) * Math.abs(w), k = H * (1 - 0.022 * c * c * c); P.setXYZ(i, u * k, e > 0.99 ? -0.012 : -0.0016 * Math.pow(e, 6), w * k); } tile.computeVertexNormals();
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) L.push({ p: v3(x0 + (i + 0.5) * S + r.gauss() * 0.0022 + (fbm3(j * 0.6, 1, 1, 2, 5) - 0.5) * 0.016, 0.025 + r.gauss() * 0.0011 + (fbm3(i * 0.33, j * 0.33, 2, 2, 6) - 0.5) * 0.010, z0 + (j + 0.5) * S + r.gauss() * 0.0022 + (fbm3(i * 0.6, 3, 1, 2, 7) - 0.5) * 0.014), r: [r.gauss() * 0.0045, (r.int(4) * Math.PI) / 2 + r.gauss() * 0.0075, r.gauss() * 0.0045], s: v3(r.range(0.982, 1.004), 1, r.range(0.982, 1.004)) });
    const id = float(instanceIndex), h1 = hash(id.add(3)), h2 = hash(id.add(57)), h3 = hash(id.add(211)), w = positionWorld.xz, q = positionGeometry.xz, cl = m.sample(m.tex.clay, q.div(0.5).add(vec2(h1, h2))), n1 = texture(t, w.mul(0.9)).r, n2 = texture(t, q.mul(6).add(vec2(h2, h1))).r, n3 = texture(m.noise.fine, w.mul(1.9)).r;
    const edge = float(H).sub(max2(abs(q.x), abs(q.y))), corner = vec2(float(H).sub(abs(q.x)), float(H).sub(abs(q.y))).length(), chip = smoothstep(0.655, 0.69, n2.add(smoothstep(0.030, 0.0, edge).mul(0.10)).add(smoothstep(0.055, 0.0, corner).mul(0.16)).add(h3.sub(0.5).mul(0.10)).add(n3.sub(0.5).mul(0.06))).mul(smoothstep(0.045, 0.030, edge));
    // one tile in nine is cracked right across
    const ck = abs(q.x.mul(sin(h2.mul(6.28))).add(q.y.mul(tsl.cos(h2.mul(6.28)))).add(n2.sub(0.5).mul(0.05)).add(h1.sub(0.5).mul(0.08))), crack = smoothstep(0.0016, 0.0005, ck).mul(tsl.step(0.89, h3));
    const lum = dot(cl.color, vec3(0.45, 0.45, 0.1)).mul(4.2), tint = mix(mix(vec3(0.300, 0.118, 0.062), vec3(0.385, 0.185, 0.105), h1), mix(vec3(0.235, 0.088, 0.055), vec3(0.42, 0.245, 0.150), h2), smoothstep(0.65, 0.95, h3)), worn = smoothstep(0.40, 0.62, n1);
    let c = tint.mul(mix(float(0.62), 1.30, lum.clamp(0, 1))).mul(mix(float(0.80), 1.12, n3)); c = mix(c, vec3(0.40, 0.33, 0.25), smoothstep(0.46, 0.72, n1.mul(0.55).add(n3.mul(0.30)).add(smoothstep(0.05, 0.0, edge).mul(0.16))).mul(0.42)); c = mix(c, c.mul(vec3(0.42, 0.40, 0.42)), smoothstep(0.54, 0.70, texture(t, w.mul(1.7).add(0.21)).r).mul(0.55));
    c = mix(c, vec3(0.44, 0.215, 0.125).mul(mix(float(0.6), 1.2, n3)), chip.mul(0.85)).mul(crack.mul(0.82).oneMinus()).mul(smoothstep(-0.006, 0.0, positionGeometry.y).mul(0.65).add(0.35)); const moss = this.moss(w, n3); c = mix(c, moss.c, moss.k.mul(smoothstep(0.022, 0.0, edge.add(n2.sub(0.5).mul(0.03)))).mul(0.85));
    const pool = smoothstep(0.50, 0.62, n1.mul(0.7).add(n3.mul(0.3)).add(this.wet.mul(0.12))).mul(this.wet).toVar(); c = c.mul(this.wet.mul(0.38).oneMinus()); g.add(inst(tile, m.make({ color: c, rough: mix(mix(float(0.86), 0.58, worn.mul(chip.oneMinus())).add(n3.sub(0.5).mul(0.16)), mix(float(0.42), 0.06, pool), this.wet.mul(0.8)), coat: pool.mul(0.9), coatRough: float(0.03), normalW: m.perturb(normalWorld, vec3(1, 0, 0), vec3(0, 0, 1), cl.nxy, 0.55), embers: false }), L, false));
    // bed: sandy lime, sunk between the tiles, green where the lawn's damp reaches it
    const bw = nx * S + 0.02, bd = nz * S + 0.02, cx = x0 + (nx * S) / 2, cz = z0 + (nz * S) / 2, sand = mix(vec3(0.105, 0.088, 0.070), vec3(0.265, 0.232, 0.190), n3.mul(0.7).add(n1.mul(0.3)));
    g.add(mesh(new THREE.BoxGeometry(bw, 0.04, bd), m.make({ color: mix(sand, moss.c, moss.k), rough: float(0.97), embers: false, spec: false }), cx, -0.0005, cz, false));
  }
  private moss(w: N, fine: N): { c: N; k: N } { const t = this.mats.noise.tile, z = smoothstep(-0.2, -1.35, w.y).max(smoothstep(-1.4, -2.3, w.x)); return { c: mix(vec3(0.028, 0.042, 0.010), vec3(0.105, 0.118, 0.034), fine), k: smoothstep(0.53, 0.70, texture(t, w.mul(1.1).add(0.5)).r.mul(0.7).add(fine.mul(0.3)).add(z.mul(0.16))) }; }
  /** Trunk, forking limbs and twigs; the leaves hang in bunches from the twigs, thinner toward the heart of the crown. */
  private tree(seed: number, foot: THREE.Vector3, trunk: number, limb: number, girth: number, levels: number, put: (p: THREE.Vector3, out: THREE.Vector3, last: boolean) => void): THREE.BufferGeometry {
    const r = new Rng(seed), parts: THREE.BufferGeometry[] = [];
    const grow = (a: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, lv: number): void => {
      const N = lv === 0 ? 6 : 4, path = [a.clone()], d = dir.clone(), p = a.clone(); for (let i = 0; i < N; i++) { d.x += r.gauss() * 0.11; d.z += r.gauss() * 0.11; d.y += lv ? 0.05 - 0.10 * (lv > 1 ? 1 : 0) : 0.10; d.normalize(); p.addScaledVector(d, len / N); path.push(p.clone()); }
      const end = lv >= levels ? 0.25 : 0.62; parts.push(sweep(circle(rad, lv === 0 ? 12 : lv === 1 ? 7 : 4), path, v3(0.13, 0.1, 1).normalize(), (t) => { const k = 1 - (1 - end) * t + (lv === 0 ? 0.55 * Math.pow(1 - t, 6) : 0); return [k, k]; }, false));
      if (lv >= levels - 1) for (let i = lv >= levels ? 1 : 3; i < path.length; i++) put(path[i]!, d, lv >= levels); if (lv >= levels) return;
      const kids = lv === 0 ? 5 : 4, spin = r.next() * 6.28; for (let k = 0; k < kids; k++) { const an = spin + (k / kids) * 6.283 + r.gauss() * 0.3, at = path[Math.min(N, Math.max(2, N - (k % (lv ? 3 : 2))))]!, sp = lv === 0 ? r.range(0.55, 1.05) : r.range(0.45, 0.95), sd = v3(Math.cos(an), 0, Math.sin(an)), nd = d.clone().multiplyScalar(Math.cos(sp)).addScaledVector(sd, Math.sin(sp)).normalize(); grow(at, nd, len * (lv ? r.range(0.55, 0.80) : (limb / trunk) * r.range(0.8, 1.15)), rad * end * r.range(0.62, 0.82), lv + 1); }
    };
    grow(foot, v3(r.gauss() * 0.05, 1, r.gauss() * 0.05), trunk, girth, 0); return merge(parts);
  }
  private gardenRoot!: THREE.Group; private quality = 1; private ground!: THREE.Mesh; private walls: THREE.Mesh[] = []; private canes: Greenery['canes'] = []; private santaRita: Greenery['santaRita'] = [];
  /** Leaves cut out of the shader, as the yard was before the photographed ones: only if those files do not arrive. */
  private paperGarden(): void {
    const m = this.mats, g = this.gardenRoot, r = new Rng(77), quality = this.quality;
    const leaf = new THREE.BufferGeometry(); leaf.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, -0.28, 0.42, 0.06, 0, 1, 0, 0.28, 0.42, 0.06, 0, 0.45, -0.03], 3)); leaf.setAttribute('uv', new THREE.Float32BufferAttribute([0.5, 0, 0, 0.4, 0.5, 1, 1, 0.4, 0.5, 0.45], 2)); leaf.setIndex([0, 4, 1, 1, 4, 2, 0, 3, 4, 3, 2, 4]); leaf.computeVertexNormals();
    const id = float(instanceIndex), h1 = hash(id), h2 = hash(id.add(77)), S = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z), v = cameraPosition.sub(positionWorld).normalize(), trans = pow(dot(v.negate(), S).clamp(0, 1), 3).mul(1.4).add(0.35).mul(abs(dot(normalWorld, S)));
    const base = mix(vec3(0.020, 0.050, 0.010), vec3(0.075, 0.115, 0.020), h1), lm = m.make({ color: base, rough: float(0.42), embers: false, side: THREE.DoubleSide, emissive: mix(vec3(0.10, 0.16, 0.025), vec3(0.34, 0.31, 0.05), h2.mul(h2)).mul(trans).mul(mix(float(0.35), 1.7, h1.mul(h1))) }) as N;
    const sw = sin(this.time.mul(1.3).add(h1.mul(6.28)).add(positionWorld.x)).mul(0.012).mul(this.wind); lm.positionNode = positionLocal.add(vec3(sw, sw.mul(0.4), 0)); lm.normalNode = normalLocal.mul(faceDirection).transformDirection(tsl.modelViewMatrix);
    lm.normalNode = null;
    // a sprig: five leaves on one stalk, so a crown gets its mass from a fifth of the instances
    const sprig = new THREE.BufferGeometry(); { const V: number[] = [], T: number[] = [], X: number[] = [], lp = leaf.attributes.position!, lu = leaf.attributes.uv!, q = new THREE.Vector3(); for (let k = 0; k < 5; k++) { const a = k === 4 ? 0 : (k % 2 ? 1 : -1) * (0.75 + 0.2 * r.next()), y0 = [0.0, 0.18, 0.42, 0.60, 0.72][k]!, sc = [0.62, 0.68, 0.62, 0.55, 0.60][k]!, o = V.length / 3; E3.set(r.gauss() * 0.35, r.gauss() * 0.45, a); for (let i = 0; i < lp.count; i++) { q.fromBufferAttribute(lp as THREE.BufferAttribute, i).multiplyScalar(sc).applyEuler(E3); V.push(q.x, q.y + y0, q.z); T.push(lu.getX(i), lu.getY(i)); } for (const i of leaf.index!.array) X.push(i + o); } sprig.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); sprig.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); sprig.setIndex(X); sprig.computeVertexNormals(); }
    const LS = Math.pow(quality, -0.35);                                    // fewer leaves on low, so each one a little larger
    const leaves: { p: THREE.Vector3; r: [number, number, number]; s: THREE.Vector3 }[] = [], pinks: typeof leaves = [];
    g.add(hedge(m, leaf, lm, quality, 0.55, 9.4, -5.18));
    const wood: THREE.BufferGeometry[] = []; for (const [X, Y, D] of this.canes) for (let j = 0; j < 5; j++) { const k = r.range(0.055, 0.105) * LS; leaves.push({ p: v3(X + r.gauss() * 0.055, Y + r.gauss() * 0.05, -5.495 + r.next() * 0.035), r: [0.35 + r.gauss() * 0.25, r.gauss() * 0.4, Math.PI + D + r.gauss() * 0.8], s: v3(k, k, k) }); }
    const bunch = (n: number, spread: number, size: number, pink = 0) => (p: THREE.Vector3, out: THREE.Vector3, last: boolean) => { for (let i = 0; i < n * quality * (last ? 1 : 0.5); i++) { const k = size * LS * r.range(0.65, 1.25), a = r.next() * 6.283, d = spread * Math.sqrt(r.next()); (r.next() < pink ? pinks : leaves).push({ p: v3(p.x + Math.cos(a) * d + out.x * spread * 0.4, p.y + r.gauss() * spread * 0.42 - 0.25 * d, p.z + Math.sin(a) * d + out.z * spread * 0.4), r: [1.9 + r.gauss() * 0.5, r.gauss() * 0.4, a + Math.PI / 2 + r.gauss() * 0.5], s: v3(k, k, k) }); } };
    wood.push(this.tree(11, v3(5.9, -0.05, -4.15), 2.15, 1.10, 0.125, 3, bunch(13, 0.20, 0.150))); wood.push(this.tree(12, v3(-0.9, -0.05, -8.2), 2.3, 1.25, 0.14, 2, bunch(34, 0.42, 0.22))); wood.push(this.tree(13, v3(9.9, -0.05, -8.4), 2.4, 1.45, 0.15, 2, bunch(34, 0.46, 0.24))); wood.push(this.tree(14, v3(3.1, 0.3, -5.44), 1.45, 0.75, 0.030, 2, bunch(20, 0.20, 0.12, 0.62)));
    g.add(inst(sprig, lm, leaves)); g.add(inst(sprig, m.make({ color: vec3(0.42, 0.03, 0.14), rough: float(0.6), embers: false, side: THREE.DoubleSide, emissive: vec3(0.55, 0.05, 0.16).mul(trans).mul(1.2) }), pinks));
    g.add(mesh(merge(wood), m.make({ color: vec3(0.09, 0.07, 0.055), rough: float(0.95), embers: false, spec: false })));
  }
  private garden(quality: number): void {
    const m = this.mats, g = new THREE.Group(), r = new Rng(77), t = m.noise.tile;
    this.gardenRoot = g; this.quality = quality; this.ground = mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), this.turf(), 0, 0, -8, false); g.add(this.ground);
    this.patio(g, quality);
    // garden wall: whitewashed, exposed bricks on top
    const wall = m.world(m.tex.plaster, 2, (s) => ({ color: mix(s.color.mul(0.95), vec3(0.17, 0.16, 0.09), smoothstep(0.55, 0.0, s.p.y.add(texture(t, s.p.xy.mul(0.4)).r.sub(0.5).mul(0.7))).mul(0.6)), embers: false }));
    this.walls = [mesh(new THREE.BoxGeometry(24, 2.15, 0.16), wall, -2.4, 1.07, -5.6), mesh(new THREE.BoxGeometry(0.16, 2.15, 16), wall, 9.5, 1.07, 2.4)]; g.add(...this.walls); const cope: { p: THREE.Vector3; r: [number, number, number] }[] = []; for (let x = -11.8; x < 9.4; x += 0.245) cope.push({ p: v3(x, 2.18 + r.gauss() * 0.002, -5.6), r: [r.gauss() * 0.012, r.gauss() * 0.012, r.gauss() * 0.010] }); for (let z = -5.35; z < 9; z += 0.245) cope.push({ p: v3(9.5, 2.18 + r.gauss() * 0.002, z), r: [r.gauss() * 0.012, Math.PI / 2 + r.gauss() * 0.012, r.gauss() * 0.010] }); g.add(inst(rbox(0.235, 0.055, 0.20, 0.006), m.brick(0), cope));
    // canes of the creeper and of the bougainvillea; their leaves are photographs (yardprops.ts), so only where each bunch hangs is worked out here
    const id = float(instanceIndex), h1 = hash(id), S = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z), v = cameraPosition.sub(positionWorld).normalize();
    const wood: THREE.BufferGeometry[] = [], cane = (x: number, y: number, dx: number, len: number, lv: number): void => { const path: THREE.Vector3[] = []; let X = x, Y = y, D = dx; for (let i = 0; i <= 14; i++) { path.push(v3(X, Y, -5.508 + 0.006 * r.next())); D += r.gauss() * 0.16 - D * 0.08; X += (D * len) / 14; Y += (len / 14) * (0.75 - 0.35 * Math.abs(D)); if (Y > 2.10) break; if (r.next() < 0.80) this.canes.push([X, Y, D]); if (lv < 2 && i > 2 && r.next() < 0.22) cane(X, Y, D + (r.next() < 0.5 ? -0.8 : 0.8), len * 0.6, lv + 1); } if (path.length > 2) wood.push(sweep(circle(0.006 - lv * 0.0015, 4), path, v3(0, 0.1, 1), () => [1, 1], false)); };
    for (let i = 0; i < 17; i++) { const x = r.range(1.6, 9.0); if (fbm3(x * 0.5, 1, 1, 2, 91) > 0.40) cane(x, 0.95, r.gauss() * 0.5, r.range(0.9, 1.7), 0); }
    wood.push(this.tree(14, v3(2.6, 0.3, -5.42), 1.55, 0.80, 0.030, 2, (p, out) => { this.santaRita.push({ p: p.clone(), out: out.clone() }); }));
    const bt2 = texture(t, vec2(positionWorld.x.add(positionWorld.z).mul(3.1), positionWorld.y.mul(0.7))), bark = m.make({ color: mix(vec3(0.030, 0.023, 0.018), vec3(0.185, 0.150, 0.118), smoothstep(0.30, 0.68, bt2.r)).mul(mix(float(0.55), 1, smoothstep(0, 0.12, bt2.b))), rough: float(0.95), embers: false, spec: false }); g.add(mesh(merge(wood), bark));
    // the family table, waiting: cloth, plates, bread, bottle, chairs
    const T = layTable(m, quality); T.position.set(TABLE.x, 0, TABLE.z); T.rotation.y = TABLE.rot;
    const wd = m.world(m.tex.wood, 0.7, (s) => ({ color: s.color.mul(0.75), embers: false })); for (const [x, z] of [[-0.7, -0.33], [0.7, -0.33], [-0.7, 0.33], [0.7, 0.33]] as const) T.add(mesh(new THREE.BoxGeometry(0.06, 0.77, 0.06), wd, x, 0.385, z));
    for (const [x, z, a] of CHAIRS) { const c = new THREE.Group(); c.name = 'silla'; this.chairs.push(c); c.position.set(x, 0, z); c.rotation.y = a; c.add(mesh(rbox(0.40, 0.025, 0.40, 0.008), wd, 0, 0.45, 0)); for (const [i, j] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]] as const) c.add(mesh(new THREE.BoxGeometry(0.035, j > 0 ? 0.92 : 0.45, 0.035), wd, i, j > 0 ? 0.46 : 0.225, j)); for (const y of [0.62, 0.74, 0.86]) c.add(mesh(new THREE.BoxGeometry(0.36, 0.06, 0.018), wd, 0, y, 0.17)); T.add(c); }
    g.add(T);
    // woodpile, stacked against the garden wall side: thick and thin wedges any way up, ends not quite flush
    const pile: { p: THREE.Vector3; r: [number, number, number]; s: THREE.Vector3 }[] = []; for (let row = 0; row < 6; row++) for (let i = 0; i < 11 - (row % 2); i++) { const k = r.range(0.88, 1.16); pile.push({ p: v3(1.75 + i * 0.105 + (row % 2) * 0.05 + r.gauss() * 0.006, 0.058 + row * 0.090, -1.75 + r.gauss() * 0.028), r: [Math.PI / 2 + r.gauss() * 0.02, r.next() * 6.283, r.gauss() * 0.02], s: v3(k, r.range(0.94, 1.05), k) }); }
    const pm = this.fire.pile(), PS = Firewood.shapes(6, 5, 0.42, 0.054, quality > 0.9 ? 12 : 8); PS.forEach((q, k) => g.add(inst(q, pm, pile.filter((_, i) => (i * 7) % 6 === k))));
    // lawn: real blades where the player can see them, over the baked turf
    const blade = grassTuft(9), bt = uv().y, tufts: typeof pile = [], ng = Math.round(15000 * quality); for (let i = 0; i < ng; i++) { const near = r.next() < 0.55, x = near ? r.range(-0.4, 4.6) : r.range(-2.2, 9.3), z = near ? -1.52 - 2.2 * r.next() ** 1.3 : r.next() < 0.7 ? r.range(-5.45, -1.5) : r.range(-1.6, 2.4); if (z > -1.52 && x < 3.72) { i--; continue; } const k = r.range(0.55, 1.25) * (0.65 + 0.7 * fbm3(x * 0.9, z * 0.9, 0, 2, 5)); tufts.push({ p: v3(x, -0.004, z), r: [r.gauss() * 0.12, r.next() * 6.283, r.gauss() * 0.12], s: v3(1, k, 1) }); }
    const dryB = smoothstep(0.52, 0.80, texture(t, positionWorld.xz.mul(0.21)).r.mul(0.7).add(hash(id.add(9)).mul(0.35))), gm = m.make({ color: mix(vec3(0.012, 0.022, 0.006), mix(mix(vec3(0.060, 0.105, 0.020), vec3(0.115, 0.150, 0.034), h1), vec3(0.25, 0.205, 0.085), dryB.mul(0.55)), smoothstep(0.0, 0.75, bt)), rough: float(0.95), embers: false, spec: false, specTint: vec3(0.10), side: THREE.DoubleSide, normalW: vec3(0, 1, 0).add(normalWorld.mul(0.45)).normalize(), emissive: vec3(0.13, 0.19, 0.030).mul(pow(dot(v.negate(), S).clamp(0, 1), 2).mul(1.2).add(0.09)).mul(bt) }) as N;
    gm.positionNode = positionLocal.add(vec3(sin(this.time.mul(1.7).add(positionWorld.x.mul(2.2)).add(positionWorld.z)).mul(0.006).mul(this.wind).mul(bt.mul(bt)), 0, 0)); g.add(inst(blade, gm, tufts, false));
    this.root.add(g);
  }
}
const _a = v3(0, 0, 0), _b = v3(1, 1, 1);
const max2 = (a: N, b: N): N => tsl.max(a, b);
const step01 = (y: N): N => smoothstep(0.6, 0.9, y);

/** Sky for the background and for the environment map: late-afternoon gradient, sun glow, warm haze, garden silhouettes below. */
export function skyColor(dir: N, tile: THREE.Texture, forEnv: boolean): N {
  const S = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z), d = dir.normalize(), y = d.y, c = dot(d, S).clamp(-1, 1), up = smoothstep(-0.02, 0.75, y);
  let sky = mix(vec3(1.15, 0.70, 0.40), vec3(0.25, 0.36, 0.56), pow(up, 0.55)).mul(1.0);
  sky = sky.add(vec3(1.5, 0.80, 0.34).mul(pow(c.max(0), 6)).mul(0.75)).add(vec3(3.2, 2.0, 1.0).mul(pow(c.max(0), 60)));
  const cl = texture(tile, d.xz.div(y.max(0.06).add(0.12)).mul(0.055)).level(1).r; sky = mix(sky, vec3(1.7, 1.18, 0.82), smoothstep(0.50, 0.72, cl).mul(smoothstep(0.03, 0.25, y)).mul(0.55));
  if (!forEnv) return photoSky(d, sky);
  // surroundings: lawn/patio bounce, hedge and wall band, dark hood above the grill
  const az = tsl.atan(d.z, d.x), tree = texture(tile, vec2(az.mul(0.32), 0.2)).level(1).r.sub(0.5).mul(0.5).add(0.24), band = smoothstep(tree.add(0.05), tree.sub(0.05), y), grd = smoothstep(0.02, -0.06, y);
  const back = smoothstep(-0.55, -0.75, d.z);
  let e = mix(sky, vec3(0.085, 0.105, 0.035).add(vec3(0.42, 0.25, 0.10).mul(pow(c.max(0), 3))), band);
  e = mix(e, vec3(0.20, 0.135, 0.075), grd); e = mix(e, vec3(0.075, 0.035, 0.022), back.mul(smoothstep(0.8, 0.55, y)).mul(smoothstep(0.75, 0.3, d.x)));
  return e.min(6);
}
