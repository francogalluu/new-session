import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { Materials } from './materials';
import { rbox } from './geo';
import { SEATS, TABLE, seatYaw } from '../config/layout';
import { Rng, clamp, fbm3 } from '../shared/rng';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const { vec2, vec3, float, mix, smoothstep, texture, texture3D, uv, positionGeometry, normalWorld, positionWorld, cameraPosition, abs, fract, sin, pow, dot, hash, instanceIndex, attribute } = TSL as N;
type Put = { p: THREE.Vector3; r?: [number, number, number]; s?: THREE.Vector3 };
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E3 = new THREE.Euler();
const put = (g: THREE.BufferGeometry, m: THREE.Material, l: Put[], cast = true): THREE.InstancedMesh => { const im = new THREE.InstancedMesh(g, m, l.length), one = v3(1, 1, 1); l.forEach((q, i) => im.setMatrixAt(i, M4.compose(q.p, Q.setFromEuler(E3.set(...(q.r ?? [0, 0, 0]))), q.s ?? one))); im.castShadow = cast; im.receiveShadow = true; im.frustumCulled = false; return im; };
const lathe = (p: [number, number][], n = 40) => new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), n);

const HX = 0.85, HZ = 0.43, DROP = 0.27, TOP = TABLE.y;
/** Cloth over a table: flat on top, rounded over the edge, hanging in folds that open toward the hem and pile up at the corners. uv in metres of cloth. */
function drape(nx: number, nz: number): THREE.BufferGeometry {
  const A = HX + DROP, B = HZ + DROP, pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  // denser where it hangs
  const line = (n: number, half: number, all: number) => Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * 2 - 1, a = Math.abs(t), s = Math.sign(t), k = 0.62; return s * (a < k ? (a / k) * half : half + ((a - k) / (1 - k)) * (all - half)); });
  const X = line(nx, HX, A), Z = line(nz, HZ, B);
  for (const b of Z) for (const a of X) {
    const dx = Math.max(0, Math.abs(a) - HX), dz = Math.max(0, Math.abs(b) - HZ), ang = Math.atan2(dz, dx), over = Math.max(dx, dz, Math.hypot(dx, dz) * 0.86), sx = Math.sign(a) || 1, sz = Math.sign(b) || 1;
    const cx = clamp(a, -HX, HX), cz = clamp(b, -HZ, HZ), corner = dx > 0 && dz > 0 ? Math.sin(2 * ang) : 0, ox = over ? (dx > 0 && dz > 0 ? Math.cos(ang) : dx > 0 ? 1 : 0) * sx : 0, oz = over ? (dx > 0 && dz > 0 ? Math.sin(ang) : dz > 0 ? 1 : 0) * sz : 0;
    // distance along the edge drives the folds
    const s = (dx > 0 ? cz * sx : 0) - (dz > 0 ? cx * sz : 0) + ang * 0.20 * sx * sz + sx * 3 + sz * 5, h = over / DROP, r = 0.014, bend = Math.min(over, r * 1.57), out = r * Math.sin(bend / r), down = r * (1 - Math.cos(bend / r)) + Math.max(0, over - r * 1.57);
    const n1 = fbm3(s * 3.1, 0.3, 1, 3, 71), wave = Math.sin(s * 27 + n1 * 9) * 0.55 + (fbm3(s * 9, h * 0.6, 4, 3, 72) - 0.5) * 1.5, flare = h * h * 0.020 + Math.pow(h, 1.3) * 0.020 * wave + corner * h * 0.060;
    const lie = over ? 0 : (fbm3(a * 4, b * 4, 2, 4, 73) - 0.5) * 0.0024;
    pos.push(cx + ox * (out + flare), TOP - 0.0015 + lie - down * (1 - 0.06 * corner), cz + oz * (out + flare)); uvs.push(a, b);
  }
  const w = nx + 1; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * w + i, b = a + 1, c = a + w, d = c + 1; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
/** A small baker's loaf: pinched ends, three slashes that opened in the oven. */
function loaf(seed: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 72, 40), p = g.attributes.position!, cutA: number[] = [];
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const u = x; let gash = 0; for (const c of [-0.45, 0, 0.45]) { const d = u - c - z * 0.35; if (y > 0) gash = Math.max(gash, Math.exp(-Math.pow(d / 0.10, 2)) * clamp((y - 0.15) * 2) * clamp(1.3 - Math.abs(z) * 1.6)); }
    const k = 1 + 0.10 * (fbm3(x * 3, y * 3, z * 3, 3, seed) - 0.5) + 0.03 * gash; cutA.push(gash); const nip = 1 - 0.30 * Math.pow(Math.abs(u), 6);
    x *= 0.098 * k; y = y > 0 ? y * 0.034 * k * nip : y * 0.018; z *= 0.036 * k * nip; p.setXYZ(i, x, y + 0.018 - 0.004 * gash, z);
  }
  g.setAttribute('gash', new THREE.Float32BufferAttribute(cutA, 1)); g.computeVertexNormals(); return g;
}
/** One lettuce leaf: a disc that ruffles more and more toward the edge. */
function lettuce(seed: number): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(1, 40).toNonIndexed(), c = new THREE.PlaneGeometry(2, 2, 16, 16), p = c.attributes.position!; g.dispose();
  for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i); const q = Math.max(Math.abs(x), Math.abs(y)), l = Math.hypot(x, y) || 1; x *= q / l; y *= q / l; const r = Math.hypot(x, y), a = Math.atan2(y, x), rf = r * r * 0.30 * Math.sin(a * 9 + seed + fbm3(x * 2, y * 2, seed, 2, 5) * 5); p.setXYZ(i, x * 0.055, (0.30 * r * r + rf) * 0.055, y * 0.055 * 0.8); }
  c.computeVertexNormals(); return c;
}

/** The family table, laid: cloth in the table's axes, everything else on top. Chairs come from the garden. */
export function layTable(m: Materials, quality: number): THREE.Group {
  const T = new THREE.Group(), r = new Rng(19), t = m.noise.tile, fine = m.noise.fine, hi = quality > 0.9, view = cameraPosition.sub(positionWorld).normalize(), rim = float(1).sub(abs(dot(normalWorld, view)));
  const add = (o: THREE.Object3D) => (T.add(o), o), one = (g: THREE.BufferGeometry, mt: THREE.Material, x: number, y: number, z: number, ry = 0) => { const o = new THREE.Mesh(g, mt); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; T.add(o); return o; };
  // checked cotton: white, single and double crossings, with the weave showing up close and the creases of the drawer it lives in
  const q = uv(), cell = (x: N) => smoothstep(0.235, 0.265, abs(fract(x.mul(12)).sub(0.5))), a = cell(q.x), b = cell(q.y), th = texture(fine, q.mul(4.2)), tone = texture(t, q.mul(1.7)).r, twill = sin(q.x.add(q.y).mul(2600)).mul(0.5).add(0.5);
  const crease = (x: N) => smoothstep(0.004, 0.0, abs(fract(x.div(0.31).add(0.5)).sub(0.5)).mul(0.31)), fold = crease(q.x).max(crease(q.y)).mul(0.35), spot = smoothstep(0.72, 0.78, texture(t, q.mul(0.9).add(0.37)).r).mul(0.25);
  const red = vec3(0.30, 0.036, 0.032), half = vec3(0.46, 0.21, 0.18), white = vec3(0.60, 0.565, 0.50), col = mix(mix(mix(white, half, a.add(b).min(1)), red, a.mul(b)), vec3(0.20, 0.035, 0.05), spot).mul(mix(float(0.90), 1.06, th.r)).mul(mix(float(0.93), 1.04, tone)).mul(mix(float(0.97), 1.03, twill)).mul(fold.mul(0.18).oneMinus());
  const cloth = m.make({ color: col, rough: float(0.92), embers: false, side: THREE.DoubleSide, normalW: normalWorld.add(vec3(th.r.sub(0.5), 0, th.g.sub(0.5)).mul(0.22)).add(vec3(texture(t, q.mul(2.3)).r.sub(0.5), 0, texture(t, q.mul(2.3).add(0.4)).r.sub(0.5)).mul(0.30)).normalize() });
  one(drape(hi ? 260 : 180, hi ? 180 : 120), cloth, 0, 0, 0);
  // --- places
  const seats = Object.values(SEATS) as (readonly [number, number])[], y = TOP;
  const plate = lathe([[0, 0.0045], [0.066, 0.0045], [0.074, 0.0065], [0.086, 0.012], [0.112, 0.0185], [0.1145, 0.0195], [0.1155, 0.0185], [0.113, 0.0165], [0.088, 0.009], [0.070, 0.0015], [0.066, 0], [0, 0]], hi ? 72 : 48), pr = TSL.length(positionGeometry.xz) as N;
  const line = smoothstep(0.0016, 0.0008, abs(pr.sub(0.105))).add(smoothstep(0.0007, 0.0002, abs(pr.sub(0.1015)))).min(1), china = m.make({ color: mix(vec3(0.60, 0.585, 0.545).mul(mix(float(0.94), 1.03, texture(t, positionGeometry.xz.mul(5)).r)), vec3(0.045, 0.085, 0.20), line.mul(0.85)), rough: float(0.22), coat: float(0.9), coatRough: float(0.05), embers: false, side: THREE.DoubleSide });
  add(put(plate, china, seats.map(([x, z]) => ({ p: v3(x, y, z), r: [0, r.next() * 6, 0] }))));
  // asado cutlery: riveted wooden handles
  const handle = rbox(0.017, 0.011, 0.105, 0.0045, 3), blade = rbox(0.017, 0.0016, 0.115, 0.0007, 2), neck = rbox(0.0055, 0.0025, 0.055, 0.001, 2), palm = rbox(0.021, 0.0022, 0.022, 0.001, 2), tine = rbox(0.0032, 0.002, 0.046, 0.0009, 2);
  const grain = texture(t, positionGeometry.xz.mul(vec2(40, 5)).add(hash(float(instanceIndex)).mul(3))).r, rivet = smoothstep(0.0036, 0.0028, TSL.length(vec2(positionGeometry.x, abs(positionGeometry.z).sub(0.026))) as N).mul(smoothstep(0.0045, 0.0052, positionGeometry.y)), hm = m.make({ color: mix(mix(vec3(0.12, 0.042, 0.018), vec3(0.30, 0.125, 0.055), grain), vec3(0.65, 0.48, 0.22), rivet), metal: rivet, rough: mix(float(0.5), 0.3, rivet), embers: false }), steel = m.make({ color: vec3(0.58, 0.585, 0.59).mul(mix(float(0.85), 1.05, texture(t, positionGeometry.zx.mul(vec2(3, 60))).r)), rough: float(0.27), metal: float(1), embers: false });
  const H: Put[] = [], K: Put[] = [], Nk: Put[] = [], P: Put[] = [], Tn: Put[] = [];
  for (const [sx, sz] of seats) {
    const rot = seatYaw([sx, sz]) + Math.PI, c = Math.cos(rot), s = Math.sin(rot), at = (x: number, z: number, h: number): THREE.Vector3 => v3(sx + x * c + z * s, y + h, sz - x * s + z * c);
    for (const side of [1, -1]) { const j = r.gauss() * 0.05, w = rot + j; H.push({ p: at(side * 0.140, 0.055, 0.006), r: [0, w, 0] }); if (side > 0) K.push({ p: at(side * 0.140, -0.050, 0.0045), r: [0, w, 0] }); else { Nk.push({ p: at(side * 0.140, -0.022, 0.0055), r: [0, w, 0] }); P.push({ p: at(side * 0.140, -0.054, 0.006), r: [0.08, w, 0] }); for (const i of [-1, 0, 1]) Tn.push({ p: at(side * 0.140 + i * 0.0078, -0.084, 0.0085), r: [0.10, w, 0] }); } }
  }
  add(put(handle, hm, H)); add(put(blade, steel, K)); add(put(neck, steel, Nk)); add(put(palm, steel, P)); add(put(tine, steel, Tn));
  // --- tumblers with wine; Tincho and Ruben hold their own
  const cups: [number, number][] = [[-0.275, -0.150], [0.275, -0.150], [0.345, -0.225], [-0.62, 0.185], [0.275, 0.150]], W: Put[] = cups.map(([x, z], i) => ({ p: v3(x, y, z), s: v3(1, [0.62, 0.45, 0.70, 0.30, 0.55][i]!, 1) }));
  add(put(lathe([[0, 0.008], [0.0285, 0.008], [0.0335, 0.094], [0.0325, 0.0955], [0, 0.0955]], 36), m.make({ color: mix(vec3(0.030, 0.0025, 0.005), vec3(0.24, 0.016, 0.022), pow(rim, 1.8)), rough: float(0.10), coat: float(1), coatRough: float(0.03), embers: false }), W.filter((_, i) => i !== 4), false));
  const clear = m.make({ color: vec3(0.66, 0.70, 0.70), rough: float(0.05), opacity: pow(rim, 2.4).mul(0.60).add(0.06).clamp(0, 0.8), coat: float(1), coatRough: float(0.03), embers: false }); clear.transparent = true; clear.depthWrite = false;
  add(put(lathe([[0.001, 0], [0.030, 0], [0.0315, 0.004], [0.0375, 0.099], [0.0372, 0.1005], [0.0360, 0.100]], 44), clear, W.map((w) => ({ p: w.p })), false));
  // --- bread, on its board
  const gash = attribute('gash', 'float'), bn = texture3D(m.noise.vol, positionGeometry.mul(16)), flour = smoothstep(0.50, 0.72, texture(fine, positionGeometry.xz.mul(5)).r.mul(0.5).add(bn.r.mul(0.6))).mul(smoothstep(0.2, 0.9, normalWorld.y)), crust = mix(vec3(0.27, 0.105, 0.030), vec3(0.50, 0.27, 0.095), bn.r).mul(mix(float(0.72), 1.1, texture(fine, positionGeometry.xz.mul(9)).g)), bm = m.make({ color: mix(mix(crust, vec3(0.62, 0.45, 0.25), smoothstep(0.35, 0.85, gash)), vec3(0.62, 0.56, 0.46), flour.mul(0.45)), rough: float(0.78), embers: false });
  const wood = m.world(m.tex.wood, 0.42, (s) => ({ color: s.color.mul(0.95), embers: false })); one(rbox(0.25, 0.014, 0.20, 0.005, 3), wood, -0.425, y + 0.007, 0.0, 0.18);
  for (const [i, x, z, h, ry] of [[1, -0.425, -0.05, 0, 0.30], [2, -0.415, 0.040, 0, 0.10], [3, -0.43, -0.004, 0.036, 0.75]] as const) one(loaf(i), bm, x, y + 0.014 + h, z, ry);
  // --- salad: lettuce, tomato, onion
  one(lathe([[0, 0.006], [0.055, 0.006], [0.088, 0.030], [0.104, 0.062], [0.110, 0.062], [0.108, 0.052], [0.092, 0.020], [0.058, 0], [0, 0]], 56), m.make({ color: mix(vec3(0.17, 0.075, 0.032), vec3(0.36, 0.19, 0.085), texture(t, vec2(positionGeometry.y.mul(9), uv().x.mul(2))).r), rough: float(0.48), embers: false, side: THREE.DoubleSide }), 0.425, y, 0);
  const lp = positionGeometry, lr = (TSL.length(lp.xz) as N).div(0.055), vein = smoothstep(0.55, 0.70, texture(t, lp.xz.mul(7)).r), li = float(instanceIndex), green = mix(mix(vec3(0.42, 0.46, 0.20), vec3(0.17, 0.30, 0.045), smoothstep(0.15, 0.7, lr)), vec3(0.055, 0.135, 0.016), smoothstep(0.6, 1, lr).mul(hash(li).mul(0.7).add(0.3))).mul(mix(float(0.85), 1.15, vein));
  const lm = m.make({ color: green, rough: float(0.36), coat: float(0.35), coatRough: float(0.2), side: THREE.DoubleSide, embers: false, emissive: vec3(0.09, 0.15, 0.02).mul(0.6) }); for (let k = 0; k < 3; k++) { const L: Put[] = []; for (let i = 0; i < 9; i++) { const an = r.next() * 6.283, d = Math.sqrt(r.next()) * 0.075, s = r.range(0.75, 1.1); L.push({ p: v3(0.425 + Math.cos(an) * d, y + 0.052 + (0.075 - d) * 0.35 + r.next() * 0.008, Math.sin(an) * d), r: [r.gauss() * 0.45, an, r.gauss() * 0.45], s: v3(s, s, s) }); } add(put(lettuce(k * 2.1), lm, L)); }
  const wedge = new THREE.SphereGeometry(0.026, 24, 14, 0, Math.PI / 2.4), tm = m.make({ color: vec3(0.42, 0.030, 0.014).mul(mix(float(0.85), 1.1, texture(t, lp.xy.mul(9)).r)), rough: float(0.16), coat: float(1), coatRough: float(0.07), side: THREE.DoubleSide, embers: false }), V: Put[] = []; for (let i = 0; i < 9; i++) { const an = i * 2.4, d = 0.02 + 0.055 * r.next(); V.push({ p: v3(0.425 + Math.cos(an) * d, y + 0.078 + (0.07 - d) * 0.2, Math.sin(an) * d), r: [r.next() * 6, r.next() * 6, r.next() * 6] }); } add(put(wedge, tm, V));
  const ring = new THREE.TorusGeometry(0.018, 0.0019, 6, 30), O: Put[] = []; for (let i = 0; i < 9; i++) { const an = i * 1.9 + 1, d = 0.07 * r.next(), s = r.range(0.7, 1.2); O.push({ p: v3(0.425 + Math.cos(an) * d, y + 0.086 + (0.07 - d) * 0.22, Math.sin(an) * d), r: [1.57 + r.gauss() * 0.4, r.gauss() * 0.4, 0], s: v3(s, s, 1.6) }); } add(put(ring, m.make({ color: vec3(0.60, 0.56, 0.54), rough: float(0.2), coat: float(0.8), coatRough: float(0.1), embers: false }), O));
  // --- chimichurri
  one(lathe([[0, 0.004], [0.026, 0.004], [0.036, 0.034], [0.038, 0.034], [0.030, 0], [0, 0]], 40), china, -0.435, y, 0.235); const cn = texture(t, lp.xz.mul(26)), ch = m.make({ color: mix(mix(vec3(0.10, 0.075, 0.012), vec3(0.035, 0.070, 0.010), smoothstep(0.40, 0.50, cn.r)), vec3(0.36, 0.035, 0.012), smoothstep(0.62, 0.70, cn.g)), rough: float(0.10), coat: float(1), coatRough: float(0.04), embers: false }); one(new THREE.CircleGeometry(0.0335, 36).rotateX(-Math.PI / 2), ch, -0.435, y + 0.028, 0.235);
  // --- wine with its label, and the soda siphon
  const bottle = lathe([[0, 0], [0.034, 0], [0.037, 0.004], [0.0375, 0.012], [0.0375, 0.185], [0.034, 0.205], [0.020, 0.228], [0.0145, 0.245], [0.0140, 0.288], [0.0165, 0.289], [0.0165, 0.297], [0.0140, 0.300], [0, 0.300]], 56), by = lp.y, ang = uv().x, inLabel = smoothstep(0.055, 0.057, by).mul(smoothstep(0.137, 0.135, by)).mul(smoothstep(0.30, 0.31, ang)).mul(smoothstep(0.86, 0.85, ang)), band = smoothstep(0.0012, 0.0006, abs(by.sub(0.064))).max(smoothstep(0.0012, 0.0006, abs(by.sub(0.129)))), cap = smoothstep(0.243, 0.245, by);
  { const vb = one(bottle, m.make({ color: mix(mix(vec3(0.006, 0.014, 0.006).add(vec3(0.03, 0.07, 0.02).mul(pow(rim, 3))), mix(vec3(0.55, 0.49, 0.36), vec3(0.32, 0.03, 0.03), band), inLabel), vec3(0.16, 0.012, 0.018), cap), rough: mix(mix(float(0.07), 0.75, inLabel), 0.35, cap), coat: inLabel.max(cap).oneMinus(), coatRough: float(0.03), embers: false }), -0.640, y, 0.325, 0.5); vb.name = 'vino'; }
  const wl = smoothstep(0.198, 0.196, by), net = smoothstep(0.80, 0.96, sin(ang.mul(6.2832 * 14).add(by.mul(210))).abs().max(sin(ang.mul(6.2832 * 14).sub(by.mul(210))).abs())), sm = m.make({ color: mix(mix(vec3(0.10, 0.17, 0.17), vec3(0.24, 0.36, 0.36), pow(rim, 1.3)), vec3(0.42, 0.50, 0.50), wl.oneMinus().mul(0.3)), rough: mix(float(0.06), 0.35, net), coat: float(1), coatRough: float(0.03), embers: false, normalW: normalWorld }), head = m.make({ color: vec3(0.62, 0.62, 0.60), rough: float(0.22), metal: float(1), embers: false }), sx = -0.515, sz = 0.335;
  one(lathe([[0, 0], [0.040, 0], [0.044, 0.006], [0.0445, 0.190], [0.040, 0.215], [0.022, 0.238], [0.016, 0.245], [0, 0.245]], 56), sm, sx, y, sz); one(lathe([[0.019, 0.236], [0.021, 0.240], [0.021, 0.262], [0.015, 0.268], [0.015, 0.292], [0.011, 0.298], [0, 0.298]], 32), head, sx, y, sz); { const sp = one(new THREE.CapsuleGeometry(0.0062, 0.040, 6, 14), head, sx - 0.026, y + 0.276, sz); sp.rotation.z = 1.25; const lv = one(rbox(0.066, 0.004, 0.013, 0.0018, 2), head, sx + 0.024, y + 0.290, sz); lv.rotation.z = -0.38; }
  // --- picada while they wait: salame, cheese cubes and olives on a little board; the game takes pieces away as it is eaten
  { const px = 0.05, pz = -0.015, pk = new THREE.Group(); pk.name = 'picada'; T.add(pk); const bd = one(rbox(0.21, 0.013, 0.135, 0.004, 3), wood, px, y + 0.0065, pz, -0.22); bd.removeFromParent(); pk.add(bd);
    const yb = y + 0.013, cs = Math.cos(-0.22), sn = Math.sin(-0.22), on = (u: number, w: number, h: number): THREE.Vector3 => v3(px + u * cs + w * sn, yb + h, pz - u * sn + w * cs);
    const sp = texture3D(m.noise.vol, positionGeometry.mul(vec3(260, 60, 260))), fatDot = smoothstep(0.66, 0.74, sp.r), slice = m.make({ color: mix(mix(vec3(0.15, 0.012, 0.016), vec3(0.25, 0.030, 0.030), sp.g), vec3(0.62, 0.50, 0.42), fatDot), rough: mix(float(0.42), 0.6, fatDot), coat: float(0.4), coatRough: float(0.15), embers: false });
    const skinM = m.make({ color: vec3(0.42, 0.33, 0.24).mul(mix(float(0.8), 1.05, texture(fine, positionGeometry.xy.mul(30)).r)), rough: float(0.7), embers: false });
    const S: Put[] = [], C: Put[] = [], O: Put[] = [];
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, rr = i < 7 ? 0.045 : 0.025; S.push({ p: on(-0.035 + Math.cos(a) * rr * 0.6, Math.sin(a) * rr, 0.0022 + i * 0.0003), r: [r.gauss() * 0.08, r.next() * 6, 0.25 * Math.sin(a)] }); }
    for (let i = 0; i < 11; i++) C.push({ p: on(0.045 + (i % 4) * 0.019 + r.gauss() * 0.003, -0.035 + Math.floor(i / 4) * 0.022 + r.gauss() * 0.003, 0.008), r: [0, r.next() * 1.6, 0], s: v3(r.range(0.9, 1.1), r.range(0.85, 1.05), r.range(0.9, 1.1)) });
    for (let i = 0; i < 7; i++) O.push({ p: on(0.02 + r.gauss() * 0.012, 0.045 + r.gauss() * 0.008, 0.007), r: [r.next() * 6, r.next() * 6, 0] });
    const shuffle = (l: Put[]): Put[] => { for (let i = l.length - 1; i > 0; i--) { const j = r.int(i + 1); [l[i], l[j]] = [l[j]!, l[i]!]; } return l; };
    const cheese = m.make({ color: mix(vec3(0.66, 0.52, 0.24), vec3(0.72, 0.60, 0.32), texture(fine, positionGeometry.xz.mul(40)).r), rough: float(0.55), coat: float(0.15), embers: false });
    const olive = m.make({ color: mix(vec3(0.16, 0.20, 0.035), vec3(0.30, 0.34, 0.07), pow(rim, 1.5)), rough: float(0.12), coat: float(1), coatRough: float(0.05), embers: false });
    const ims = [put(new THREE.CylinderGeometry(0.019, 0.019, 0.0035, 28), slice, shuffle(S)), put(new THREE.CylinderGeometry(0.0195, 0.0195, 0.0036, 28, 1, true), skinM, S), put(rbox(0.016, 0.016, 0.016, 0.002, 2), cheese, shuffle(C)), put(new THREE.SphereGeometry(0.0085, 16, 10).scale(1, 0.8, 1.25), olive, shuffle(O))];
    for (const im of ims) { im.userData.n = im.count; pk.add(im); } }
  // --- napkins, one per place under the fork
  const nap = new THREE.PlaneGeometry(0.075, 0.17, 10, 20).rotateX(-Math.PI / 2), np = nap.attributes.position!; for (let i = 0; i < np.count; i++) np.setY(i, 0.0018 + 0.004 * fbm3(np.getX(i) * 14, np.getZ(i) * 14, 1, 3, 3)); nap.computeVertexNormals(); add(put(nap, m.make({ color: vec3(0.58, 0.56, 0.52), rough: float(0.95), embers: false, side: THREE.DoubleSide, normalW: normalWorld.add(vec3(th.r.sub(0.5), 0, th.g.sub(0.5)).mul(0.3)).normalize() }), Nk.map((k) => ({ p: k.p.clone().setY(y), r: [0, k.r![1] + 0.04, 0] }))));
  return T;
}

/** A clipped privet hedge: a lumpy body whose own shading reads as thousands of leaves, with real leaves standing off its faces. */
export function hedge(m: Materials, leaf: THREE.BufferGeometry, lm: THREE.Material, quality: number, x0: number, x1: number, zc: number): THREE.Group {
  const g = new THREE.Group(), r = new Rng(404), L = x1 - x0, H = 1.22, D = 0.52, bump = (x: number, y: number, z: number) => (fbm3(x * 2.1, y * 2.1, z * 2.1, 3, 61) - 0.5) * 0.24 + (fbm3(x * 9, y * 9, z * 9, 3, 62) - 0.5) * 0.11;
  const body = new THREE.BoxGeometry(L, H, D, Math.round(L * 34 * Math.sqrt(quality)), 34, 14), p = body.attributes.position!, n = body.attributes.normal!;
  for (let i = 0; i < p.count; i++) { let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const k = 0.13, ry = Math.max(0, y - H / 2 + k), rz = Math.max(0, Math.abs(z) - D / 2 + k), q = Math.hypot(ry, rz); let ny = n.getY(i), nz = n.getZ(i); if (q > 1e-5 && ry > 0 && rz > 0) { const s = k / q; if (q > k) { y = H / 2 - k + ry * s; z = Math.sign(z) * (D / 2 - k + rz * s); } ny = ry / q; nz = (rz / q) * Math.sign(z); } const b = bump(x + x0 + L / 2, y, z) - 0.03; p.setXYZ(i, x + n.getX(i) * b, Math.max(-H / 2, y + ny * b), z + nz * b); }
  body.computeVertexNormals(); const w = positionWorld, c1 = texture(m.noise.tile, w.xy.mul(3.3)), c2 = texture(m.noise.fine, w.xy.mul(1.35)), c3 = texture(m.noise.fine, w.xz.mul(1.35)), top = smoothstep(0.4, 0.8, normalWorld.y), lf = mix(c2.r, c3.r, top), lit = smoothstep(0.42, 0.66, lf), tone = c1.r;
  g.add(Object.assign(new THREE.Mesh(body, m.make({ color: mix(vec3(0.006, 0.013, 0.003), mix(vec3(0.030, 0.066, 0.010), vec3(0.085, 0.125, 0.022), tone), lit).mul(mix(float(0.55), 1.1, smoothstep(0, 0.9, w.y))), rough: mix(float(0.95), 0.5, lit), embers: false, normalW: normalWorld.add(vec3(c2.r.sub(0.5), c2.g.sub(0.5), 0).mul(1.9)).normalize() })), { receiveShadow: true })); g.children[0]!.position.set(x0 + L / 2, H / 2, zc);
  const l: Put[] = [], N1 = Math.round(L * 1500 * quality); for (let i = 0; i < N1; i++) { const x = r.range(x0, x1), up = r.next() < 0.26, y = up ? H : Math.pow(r.next(), 0.8) * H, z = up ? r.range(-D / 2, D / 2) : D / 2, b = bump(x, y - H / 2, z), s = r.range(0.030, 0.052) * (r.next() < 0.06 ? 1.5 : 1), e = r.next() * 0.03; l.push({ p: v3(x, up ? y + b - 0.02 + e : Math.min(y, H - 0.03), zc + (up ? z : z + b - 0.02 + e)), r: [up ? -0.5 + r.gauss() * 0.7 : 0.7 + r.gauss() * 0.55, r.gauss() * 1.1, r.gauss() * 0.9], s: v3(s, s, s) }); } g.add(put(leaf, lm, l, false));
  return g;
}
