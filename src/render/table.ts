import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { Materials } from './materials';
import { TableProps, put, v3, type Put } from './tableprops';
import { TABLE } from '../config/layout';
import { Rng, clamp, fbm3 } from '../shared/rng';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const { vec2, vec3, float, mix, smoothstep, texture, uv, normalWorld, positionWorld, abs, fract, sin } = TSL as N;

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
/** The family table, laid: cloth in the table's axes, everything else on top. Chairs come from the garden. */
export function layTable(m: Materials, quality: number): THREE.Group {
  const T = new THREE.Group(), t = m.noise.tile, fine = m.noise.fine, hi = quality > 0.9;
  const one = (g: THREE.BufferGeometry, mt: THREE.Material): void => { const o = new THREE.Mesh(g, mt); o.castShadow = o.receiveShadow = true; T.add(o); };
  // checked cotton: white, single and double crossings, with the weave showing up close and the creases of the drawer it lives in
  const q = uv(), cell = (x: N) => smoothstep(0.235, 0.265, abs(fract(x.mul(12)).sub(0.5))), a = cell(q.x), b = cell(q.y), th = texture(fine, q.mul(4.2)), tone = texture(t, q.mul(1.7)).r, twill = sin(q.x.add(q.y).mul(2600)).mul(0.5).add(0.5);
  const crease = (x: N) => smoothstep(0.004, 0.0, abs(fract(x.div(0.31).add(0.5)).sub(0.5)).mul(0.31)), fold = crease(q.x).max(crease(q.y)).mul(0.35), spot = smoothstep(0.72, 0.78, texture(t, q.mul(0.9).add(0.37)).r).mul(0.25);
  const red = vec3(0.30, 0.036, 0.032), half = vec3(0.46, 0.21, 0.18), white = vec3(0.60, 0.565, 0.50), col = mix(mix(mix(white, half, a.add(b).min(1)), red, a.mul(b)), vec3(0.20, 0.035, 0.05), spot).mul(mix(float(0.90), 1.06, th.r)).mul(mix(float(0.93), 1.04, tone)).mul(mix(float(0.97), 1.03, twill)).mul(fold.mul(0.18).oneMinus());
  const cloth = m.make({ color: col, rough: float(0.92), embers: false, side: THREE.DoubleSide, normalW: normalWorld.add(vec3(th.r.sub(0.5), 0, th.g.sub(0.5)).mul(0.22)).add(vec3(texture(t, q.mul(2.3)).r.sub(0.5), 0, texture(t, q.mul(2.3).add(0.4)).r.sub(0.5)).mul(0.30)).normalize() });
  one(drape(hi ? 260 : 180, hi ? 180 : 120), cloth);
  const P = new TableProps(m, quality); P.root.name = 'servido'; T.add(P.root); T.userData.dress = (): Promise<void> => P.dress();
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
