/**
 * A tiny rigid-body solver for the logs of the fire basket (a few long wooden bodies in an iron box): fixed 60 Hz, soft contact constraints in small
 * substeps (after Erin Catto's "Solver2D" soft step), warm starting, and nothing at all to do once the pile sleeps. No randomness: same input, same pile.
 * A body is a bundle of rounded edges running along its length (its outline sampled at a few stations), so crossed logs touch edge on edge as split wood does.
 */

/** Outline of a log along x: `K` points per station, already pulled in by the edge radius `r`. */
export interface Hull { x: Float32Array; y: Float32Array; z: Float32Array; K: number; S: number; r: number; /** half length, mean half thickness and centre of mass */ half: number; thick: number; com: readonly [number, number, number]; }

const cross2 = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;
/** Convex outline of a cloud of (y, z) points, counter-clockwise. */
function outline(p: [number, number][]): [number, number][] {
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const h: [number, number][] = [];
  for (const dir of [0, 1]) { const o = h.length, q = dir ? p.slice().reverse() : p; for (const a of q) { while (h.length >= o + 2 && cross2(h[h.length - 1]![0] - h[h.length - 2]![0], h[h.length - 1]![1] - h[h.length - 2]![1], a[0] - h[h.length - 2]![0], a[1] - h[h.length - 2]![1]) <= 0) h.pop(); h.push(a); } h.pop(); }
  return h;
}
/** Reads the hull off any mesh that is long in x. `stations`: x of the cross-sections, first and last at the ends; a log can only break at the ones between. */
export function hullOf(pos: ArrayLike<number>, stations: readonly number[], K = 10, r = 0.008): Hull {
  const S = stations.length, n = pos.length / 3, rings: [number, number][][] = []; let area = 0, cy = 0, cz = 0;
  for (const s of stations) {
    const w = 0.022, near: [number, number][] = []; for (let i = 0; i < n; i++) if (Math.abs(pos[i * 3]! - s) < w) near.push([pos[i * 3 + 1]!, pos[i * 3 + 2]!]);
    const h = outline(near), m = h.length; rings.push(h); for (let i = 0; i < m; i++) { const a = h[i]!, b = h[(i + 1) % m]!, c = cross2(a[0], a[1], b[0], b[1]); area += c / 2; cy += (a[0] + b[0]) * c / 6; cz += (a[1] + b[1]) * c / 6; }
  }
  cy /= area; cz /= area; const thick = Math.sqrt(area / S / Math.PI), TAU = Math.PI * 2;
  const reach = (h: [number, number][], a: number) => { const dy = Math.cos(a), dz = Math.sin(a); let t = 0.004; for (let i = 0; i < h.length; i++) { const p = h[i]!, q = h[(i + 1) % h.length]!, ey = q[0] - p[0], ez = q[1] - p[1], d = cross2(dy, dz, ey, ez); if (Math.abs(d) < 1e-12) continue; const u = cross2(p[0] - cy, p[1] - cz, dy, dz) / d; if (u >= 0 && u <= 1) t = Math.max(t, cross2(p[0] - cy, p[1] - cz, ey, ez) / d); } return t; };
  // the corners first, then whatever fills the widest gaps between them
  const N = 72, mean = Array.from({ length: N }, (_, i) => rings.reduce((s, h) => s + reach(h, (i / N) * TAU), 0) / S), ang: number[] = [];
  const top = mean.map((v, i) => [v - (mean[(i + N - 5) % N]! + mean[(i + 5) % N]!) / 2, i] as const).sort((a, b) => b[0] - a[0]); for (const [v, i] of top) if (v > 0.002 && ang.length < 4 && ang.every((j) => Math.min((i - j + N) % N, (j - i + N) % N) > 8)) ang.push(i);
  while (ang.length < K) { ang.sort((a, b) => a - b); let best = 0, at = 0; if (!ang.length) { ang.push(0); continue; } for (let i = 0; i < ang.length; i++) { const a = ang[i]!, b = i + 1 < ang.length ? ang[i + 1]! : ang[0]! + N, m = (a + b) >> 1, g = (b - a) * mean[m % N]!; if (g > best && b - a > 1) { best = g; at = m; } } ang.push(at % N); }
  ang.sort((a, b) => a - b);
  const H: Hull = { x: new Float32Array(S * K), y: new Float32Array(S * K), z: new Float32Array(S * K), K, S, r, half: (stations[S - 1]! - stations[0]!) / 2, thick, com: [(stations[0]! + stations[S - 1]!) / 2, cy, cz] };
  for (let s = 0; s < S; s++) for (let k = 0; k < K; k++) {
    // corners wander along a twisted log: take the farthest point close by
    let a = (ang[k]! / N) * TAU, d = 0; for (let j = -2; j <= 2; j++) { const q = (ang[k]! / N) * TAU + j * 0.05, v = reach(rings[s]!, q); if (v > d * 1.02) { d = v; a = q; } }
    const i = s * K + k, q = Math.max(0.002, d - r); H.x[i] = stations[s]! + (s === 0 ? r : s === S - 1 ? -r : 0) - H.com[0]; H.y[i] = Math.cos(a) * q; H.z[i] = Math.sin(a) * q;
  }
  return H;
}
/** Stations `a`..`b` of a hull, as a body of its own. */
export function cutHull(h: Hull, a: number, b: number): Hull {
  const K = h.K, S = b - a + 1, x0 = h.x[a * K]!, x1 = h.x[b * K]!, m = (x0 + x1) / 2, x = h.x.slice(a * K, (b + 1) * K), y = h.y.slice(a * K, (b + 1) * K), z = h.z.slice(a * K, (b + 1) * K); let cy = 0, cz = 0; for (let i = 0; i < y.length; i++) { cy += y[i]! / y.length; cz += z[i]! / z.length; }
  for (let i = 0; i < x.length; i++) { x[i]! -= m; y[i]! -= cy; z[i]! -= cz; if (a > 0 && i < K) x[i]! += h.r; if (b < h.S - 1 && i >= x.length - K) x[i]! -= h.r; }
  return { x, y, z, K, S, r: h.r, half: (x1 - x0) / 2, thick: h.thick, com: [h.com[0] + m, h.com[1] + cy, h.com[2] + cz] };
}

export class Body {
  on = false; readonly p = new Float64Array(3); readonly q = new Float64Array([0, 0, 0, 1]); readonly v = new Float64Array(3); readonly w = new Float64Array(3);
  /** pose one step ago, for drawing between steps */
  readonly p0 = new Float64Array(3); readonly q0 = new Float64Array([0, 0, 0, 1]);
  hull!: Hull; /** burnt down to: across and along */ thin = 1; long = 1; /** kg per litre times what is left of it */ density = 1;
  /** seconds since it left the hand; the basket's walls let it in meanwhile. -1 = at home */ flight = -1;
  /** falls through the bars */ loose = false; /** how far a short piece sinks between two bars */ sag = 0; hit = false;
  im = 0; ia = 0; it = 0; readonly ax = new Float64Array(3); readonly dp = new Float64Array(3); readonly dr = new Float64Array(3); pts = new Float64Array(0); mid = new Float64Array(0); rad = 0; touch = 0;
}
interface Contact { a: Body; b: Body | null; key: number; nx: number; ny: number; nz: number; ax: number; ay: number; az: number; bx: number; by: number; bz: number; s: number; jn: number; jt: number; ju: number; mn: number; mt: number; mu: number; tx: number; ty: number; tz: number; ux: number; uy: number; uz: number; vn: number; max: number; }
export interface Box { x0: number; x1: number; z0: number; z1: number; /** what the logs rest on */ floor: number; /** and what is left under the bars */ pit: number; /** top rail */ rim: number; }

const STEP = 1 / 60, SUB = 5, H = STEP / SUB, G = 9.81, MU = 0.62, SLOP = 0.0006;
// soft contact: 45 Hz, heavily damped
const OM = 2 * Math.PI * 45, A1 = 2 * 8 + H * OM, A2 = H * OM * A1, A3 = 1 / (1 + A2), BIAS = OM / A1, MASS = A2 * A3, SOFT = A3, PUSH = 0.7;

export class Pile {
  readonly bodies: Body[] = []; asleep = true; private still = 0; private awake = 0; private acc = 0; private C: Contact[] = []; private n = 0; private old = new Map<number, Contact>(); private spare: Contact[] = [];
  /** World point and strength 0..1 of a blow; `first` when it is the landing of a thrown log. */
  onHit: (x: number, y: number, z: number, strength: number, first: boolean) => void = () => {};
  /** for the tests */ steps = 0; get contacts(): number { return this.n; }
  constructor(readonly box: Box) {}
  add(): Body { const b = new Body(); this.bodies.push(b); return b; }
  wake(): void { this.asleep = false; this.still = 0; this.awake = 0; }
  /** Mass and inertia after a change of size. */
  weigh(b: Body): void { const h = b.hull, r = h.thick * b.thin, l = h.half * 2 * b.long, m = Math.max(0.02, Math.PI * r * r * l * 1000 * b.density); b.im = 1 / m; b.ia = 1 / (m * r * r * 0.5 * 1.3); b.it = 1 / (m * (l * l / 12 + r * r / 4)); }

  /** Real time in, whole steps out. Returns how far between two steps the picture is, 0..1. */
  advance(dt: number): number { if (this.asleep) return 1; this.acc = Math.min(this.acc + dt, 5 * STEP); while (this.acc >= STEP && !this.asleep) { this.acc -= STEP; this.step(); } return this.asleep ? 1 : this.acc / STEP; }
  /** Lets everything come to rest at once. */
  settle(max = 5): void { this.wake(); for (let i = 0; i < max * 60 && !this.asleep; i++) this.step(); this.sleep(); }
  private sleep(): void { this.asleep = true; this.acc = 0; for (const b of this.bodies) if (b.on) { b.v.fill(0); b.w.fill(0); b.p0.set(b.p); b.q0.set(b.q); } }

  private place(b: Body): void {
    const h = b.hull, N = h.S * h.K, [x, y, z, w] = b.q as unknown as [number, number, number, number]; if (b.pts.length !== N * 3) { b.pts = new Float64Array(N * 3); b.mid = new Float64Array(h.S * 3); }
    const xx = 1 - 2 * (y * y + z * z), xy = 2 * (x * y + z * w), xz = 2 * (x * z - y * w), yx = 2 * (x * y - z * w), yy = 1 - 2 * (x * x + z * z), yz = 2 * (y * z + x * w), zx = 2 * (x * z + y * w), zy = 2 * (y * z - x * w), zz = 1 - 2 * (x * x + y * y);
    b.ax[0] = xx; b.ax[1] = xy; b.ax[2] = xz; b.rad = 0; b.mid.fill(0);
    for (let i = 0; i < N; i++) {
      const u = h.x[i]! * b.long, v = h.y[i]! * b.thin, t = h.z[i]! * b.thin, o = ((i / h.K) | 0) * 3, X = u * xx + v * yx + t * zx + b.p[0]!, Y = u * xy + v * yy + t * zy + b.p[1]!, Z = u * xz + v * yz + t * zz + b.p[2]!;
      b.pts[i * 3] = X; b.pts[i * 3 + 1] = Y; b.pts[i * 3 + 2] = Z; b.mid[o]! += X / h.K; b.mid[o + 1]! += Y / h.K; b.mid[o + 2]! += Z / h.K; b.rad = Math.max(b.rad, Math.hypot(v, t));
    }
    b.rad = b.rad * 1.15 + h.r * b.thin;
  }
  /** Highest wood at (x, z), or the bars. */
  heightAt(x: number, z: number): number {
    let top = this.box.floor; for (const b of this.bodies) if (b.on && b.pts.length) for (let s = 0; s + 1 < b.hull.S; s++) { const m = b.mid, i = s * 3, dx = m[i + 3]! - m[i]!, dz = m[i + 5]! - m[i + 2]!, t = Math.max(0, Math.min(1, ((x - m[i]!) * dx + (z - m[i + 2]!) * dz) / (dx * dx + dz * dz + 1e-9))), d = Math.hypot(x - m[i]! - dx * t, z - m[i + 2]! - dz * t); if (d < b.rad) top = Math.max(top, m[i + 1]! + (m[i + 4]! - m[i + 1]!) * t + Math.sqrt(b.rad * b.rad - d * d) * 0.85); }
    return top;
  }

  private contact(a: Body, b: Body | null, key: number, nx: number, ny: number, nz: number, px: number, py: number, pz: number, s: number, mu: number): void {   // the normal points from b to a
    const o = this.old.get(key), c = o ?? this.spare.pop() ?? ({} as Contact); if (o) this.old.delete(key); else { c.jn = c.jt = c.ju = 0; c.key = key; }
    c.a = a; c.b = b; c.nx = nx; c.ny = ny; c.nz = nz; c.s = s; c.mu = mu; c.max = 0; c.ax = px - a.p[0]!; c.ay = py - a.p[1]!; c.az = pz - a.p[2]!; if (b) { c.bx = px - b.p[0]!; c.by = py - b.p[1]!; c.bz = pz - b.p[2]!; } else c.bx = c.by = c.bz = 0;
    if (Math.abs(ny) > 0.6) { const l = Math.hypot(nx, ny); c.tx = ny / l; c.ty = -nx / l; c.tz = 0; } else { const l = Math.hypot(nx, nz); c.tx = nz / l; c.ty = 0; c.tz = -nx / l; }
    c.ux = ny * c.tz - nz * c.ty; c.uy = nz * c.tx - nx * c.tz; c.uz = nx * c.ty - ny * c.tx;
    c.mn = 1 / this.k(c, nx, ny, nz); c.mt = 1 / Math.max(this.k(c, c.tx, c.ty, c.tz), this.k(c, c.ux, c.uy, c.uz)); c.vn = this.rel(c, nx, ny, nz); this.C[this.n++] = c;
  }
  private k(c: Contact, x: number, y: number, z: number): number { return this.kb(c.a, c.ax, c.ay, c.az, x, y, z) + (c.b ? this.kb(c.b, c.bx, c.by, c.bz, x, y, z) : 0); }
  private kb(b: Body, rx: number, ry: number, rz: number, x: number, y: number, z: number): number { const cx = ry * z - rz * y, cy = rz * x - rx * z, cz = rx * y - ry * x, d = cx * b.ax[0]! + cy * b.ax[1]! + cz * b.ax[2]!; return b.im + b.it * (cx * cx + cy * cy + cz * cz) + (b.ia - b.it) * d * d; }
  private rel(c: Contact, x: number, y: number, z: number): number {
    const a = c.a, b = c.b, v = a.v, w = a.w; let s = x * (v[0]! + w[1]! * c.az - w[2]! * c.ay) + y * (v[1]! + w[2]! * c.ax - w[0]! * c.az) + z * (v[2]! + w[0]! * c.ay - w[1]! * c.ax);
    if (b) { const v = b.v, w = b.w; s -= x * (v[0]! + w[1]! * c.bz - w[2]! * c.by) + y * (v[1]! + w[2]! * c.bx - w[0]! * c.bz) + z * (v[2]! + w[0]! * c.by - w[1]! * c.bx); } return s;
  }
  private push(b: Body, rx: number, ry: number, rz: number, x: number, y: number, z: number): void {
    b.v[0]! += x * b.im; b.v[1]! += y * b.im; b.v[2]! += z * b.im; const cx = ry * z - rz * y, cy = rz * x - rx * z, cz = rx * y - ry * x, d = (cx * b.ax[0]! + cy * b.ax[1]! + cz * b.ax[2]!) * (b.ia - b.it);
    b.w[0]! += cx * b.it + b.ax[0]! * d; b.w[1]! += cy * b.it + b.ax[1]! * d; b.w[2]! += cz * b.it + b.ax[2]! * d;
  }
  private kick(c: Contact, x: number, y: number, z: number): void { this.push(c.a, c.ax, c.ay, c.az, x, y, z); if (c.b) this.push(c.b, c.bx, c.by, c.bz, -x, -y, -z); }

  private walls(b: Body, id: number): void {
    const B = this.box, h = b.hull, r = h.r * b.thin, N = h.S * h.K, P = b.pts, sp = Math.hypot(b.v[0]!, b.v[1]!, b.v[2]!) + Math.hypot(b.w[0]!, b.w[1]!, b.w[2]!) * h.half, m = 0.002 + sp * STEP * 1.5, floor = b.loose ? B.pit : B.floor - b.sag;
    let out = false; for (let i = 0; i < N; i++) {
      const x = P[i * 3]!, y = P[i * 3 + 1]!, z = P[i * 3 + 2]!, key = id * 1e7 + 9e6 + i * 8; let s = y - r - floor;
      if (s < m) this.contact(b, null, key, 0, 1, 0, x, y - r, z, s, 0.7);
      if (z + r > B.z1) out = true; if (b.flight >= 0) continue;
      const mu = y > B.rim ? 0.02 : 0.35;   /* nothing to lean on above the rail */ s = x - r - B.x0; if (s < m) this.contact(b, null, key + 1, 1, 0, 0, x - r, y, z, s, mu); s = B.x1 - x - r; if (s < m) this.contact(b, null, key + 2, -1, 0, 0, x + r, y, z, s, mu);
      s = z - r - B.z0; if (s < m) this.contact(b, null, key + 3, 0, 0, 1, x, y, z - r, s, mu); s = B.z1 - z - r; if (s < m) this.contact(b, null, key + 4, 0, 0, -1, x, y, z + r, s, mu);
    }
    if (b.flight >= 0 && !out) b.flight = -1;
  }
  private pair(a: Body, b: Body, id: number): void {
    const A = a.pts, B = b.pts, ma = a.mid, mb = b.mid, ha = a.hull, hb = b.hull, K = ha.K, L = hb.K, rr = ha.r * a.thin + hb.r * b.thin, sp = Math.hypot(a.v[0]! - b.v[0]!, a.v[1]! - b.v[1]!, a.v[2]! - b.v[2]!) + Math.hypot(a.w[0]!, a.w[1]!, a.w[2]!) * ha.half + Math.hypot(b.w[0]!, b.w[1]!, b.w[2]!) * hb.half, m = 0.002 + sp * STEP * 1.5;
    { const dx = a.p[0]! - b.p[0]!, dy = a.p[1]! - b.p[1]!, dz = a.p[2]! - b.p[2]!, R = ha.half + hb.half + a.rad + b.rad + m; if (dx * dx + dy * dy + dz * dz > R * R) return; }
    for (let s = 0; s + 1 < ha.S; s++) for (let t = 0; t + 1 < hb.S; t++) {
      if (closest(ma, s * 3, s * 3 + 3, mb, t * 3, t * 3 + 3) > (a.rad + b.rad + m) ** 2) continue;
      const cx = _c[0]! - _c[3]!, cy = _c[1]! - _c[4]!, cz = _c[2]! - _c[5]!, lim = rr + m;
      for (let i = 0; i < K; i++) for (let j = 0; j < L; j++) {
        const p = (s * K + i) * 3, q = (t * L + j) * 3, d2 = closest(A, p, p + K * 3, B, q, q + L * 3); if (d2 > lim * lim) continue;
        const d = Math.sqrt(d2) || 1e-6, nx = (_c[0]! - _c[3]!) / d, ny = (_c[1]! - _c[4]!) / d, nz = (_c[2]! - _c[5]!) / d; if (nx * cx + ny * cy + nz * cz < 0) continue;
        const key = id * 1e7 + ((s * 4 + t) * 256 + i * 16 + j) * 4;
        if (_c[6]! > 0.02) this.contact(a, b, key, nx, ny, nz, (_c[0]! + _c[3]!) / 2, (_c[1]! + _c[4]!) / 2, (_c[2]! + _c[5]!) / 2, d - rr, MU);
        else for (let e = 0; e < 2; e++) {   // side by side: hold it at both ends of the stretch they share
          const T = e ? _c[8]! : _c[7]!, x = A[p]! + (A[p + K * 3]! - A[p]!) * T, y = A[p + 1]! + (A[p + K * 3 + 1]! - A[p + 1]!) * T, z = A[p + 2]! + (A[p + K * 3 + 2]! - A[p + 2]!) * T, D = onto(x, y, z, B, q, q + L * 3);
          const l = Math.hypot(D[0]!, D[1]!, D[2]!) || 1e-6; if (l < lim) this.contact(a, b, key + 1 + e, D[0]! / l, D[1]! / l, D[2]! / l, x - D[0]! / 2, y - D[1]! / 2, z - D[2]! / 2, l - rr, MU);
        }
      }
    }
  }

  step(): void {
    const S = this.bodies, C = this.C; this.steps++; this.old.clear(); for (let i = 0; i < this.n; i++) { const c = C[i]!; this.old.set(c.key, c); } this.n = 0;
    for (const b of S) if (b.on) { b.p0.set(b.p); b.q0.set(b.q); this.place(b); b.dp.fill(0); b.dr.fill(0); b.touch = 0; if (b.flight >= 0 && (b.flight += STEP) > 0.6) b.flight = -1; }
    for (let i = 0; i < S.length; i++) if (S[i]!.on) { this.walls(S[i]!, i * 65 + 1); for (let j = i + 1; j < S.length; j++) if (S[j]!.on) this.pair(S[i]!, S[j]!, i * 64 + j + 3000); }
    for (const c of this.old.values()) this.spare.push(c); const n = this.n;
    for (let u = 0; u < SUB; u++) {
      for (const b of S) if (b.on) { b.v[1]! -= G * H; const f = 1 - H * (b.touch ? 3 : 0.3), g = 1 - H * 0.15; b.w[0]! *= f; b.w[1]! *= f; b.w[2]! *= f; b.v[0]! *= g; b.v[1]! *= g; b.v[2]! *= g; }
      for (let i = 0; i < n; i++) { const c = C[i]!; if (c.jn > 0) this.kick(c, c.nx * c.jn + c.tx * c.jt + c.ux * c.ju, c.ny * c.jn + c.ty * c.jt + c.uy * c.ju, c.nz * c.jn + c.tz * c.jt + c.uz * c.ju); else c.jt = c.ju = 0; }
      this.solve(n, true);
      for (const b of S) if (b.on) {
        for (let k = 0; k < 3; k++) { b.p[k]! += b.v[k]! * H; b.dp[k]! += b.v[k]! * H; b.dr[k]! += b.w[k]! * H; }
        const q = b.q, x = b.w[0]! * H / 2, y = b.w[1]! * H / 2, z = b.w[2]! * H / 2, [a, d, e, w] = q as unknown as [number, number, number, number]; q[0] = a + x * w + y * e - z * d; q[1] = d + y * w + z * a - x * e; q[2] = e + z * w + x * d - y * a; q[3] = w - x * a - y * d - z * e; const l = 1 / Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!); q[0]! *= l; q[1]! *= l; q[2]! *= l; q[3]! *= l;
      }
      this.solve(n, false);
    }
    // a hard landing gives a little back, and is heard
    let hx = 0, hy = 0, hz = 0, hs = 0, first = false;
    for (let i = 0; i < n; i++) {
      const c = C[i]!; if (c.max <= 0) continue; c.a.touch = 1; if (c.b) c.b.touch = 1;
      if (c.vn < -0.35) { const j = Math.max(-c.jn, -c.mn * (this.rel(c, c.nx, c.ny, c.nz) + 0.22 * c.vn)); c.jn += j; this.kick(c, c.nx * j, c.ny * j, c.nz * j); const e = -c.vn * Math.min(1, 0.6 / (c.a.im + (c.b ? c.b.im : 0))), f = !c.a.hit || (!!c.b && !c.b.hit); if (e > hs) { hs = e; hx = c.a.p[0]! + c.ax; hy = c.a.p[1]! + c.ay; hz = c.a.p[2]! + c.az; first = f; } }
    }
    if (hs > 0.12) { this.onHit(hx, hy, hz, Math.min(1, hs / 1.8), first); } if (hs > 0) for (let i = 0; i < n; i++) { const c = C[i]!; if (c.max > 0 && c.vn < -0.35) { c.a.hit = true; if (c.b) c.b.hit = true; } }
    let fast = 0; for (const b of S) if (b.on) fast = Math.max(fast, Math.hypot(b.v[0]!, b.v[1]!, b.v[2]!) + Math.hypot(b.w[0]!, b.w[1]!, b.w[2]!) * b.hull.half * b.long);
    this.awake++; this.still = fast < 0.016 ? this.still + 1 : 0; if (this.still > 18 || (this.awake > 420 && fast < 0.08)) this.sleep();
  }
  private solve(n: number, soft: boolean): void {
    const C = this.C; for (let i = 0; i < n; i++) {
      const c = C[i]!, a = c.a, b = c.b, p = a.dp, r = a.dr; let s = c.s + c.nx * (p[0]! + r[1]! * c.az - r[2]! * c.ay) + c.ny * (p[1]! + r[2]! * c.ax - r[0]! * c.az) + c.nz * (p[2]! + r[0]! * c.ay - r[1]! * c.ax);
      if (b) { const p = b.dp, r = b.dr; s -= c.nx * (p[0]! + r[1]! * c.bz - r[2]! * c.by) + c.ny * (p[1]! + r[2]! * c.bx - r[0]! * c.bz) + c.nz * (p[2]! + r[0]! * c.by - r[1]! * c.bx); }
      let bias = 0, mk = 1, ik = 0; if (s > 0) bias = s / H; else if (soft) { bias = Math.max(BIAS * Math.min(0, s + SLOP), -PUSH); mk = MASS; ik = SOFT; }
      let j = -c.mn * mk * (this.rel(c, c.nx, c.ny, c.nz) + bias) - ik * c.jn, o = c.jn; c.jn = Math.max(0, o + j); j = c.jn - o; if (c.jn > c.max) c.max = c.jn; if (j !== 0) this.kick(c, c.nx * j, c.ny * j, c.nz * j);
      if (c.jn <= 0 && c.jt === 0 && c.ju === 0) continue; const f = c.mu * c.jn, ot = c.jt, ou = c.ju; let t = ot - c.mt * this.rel(c, c.tx, c.ty, c.tz), u = ou - c.mt * this.rel(c, c.ux, c.uy, c.uz); const l = Math.hypot(t, u); if (l > f) { t *= f / l; u *= f / l; } c.jt = t; c.ju = u; t -= ot; u -= ou; this.kick(c, c.tx * t + c.ux * u, c.ty * t + c.uy * u, c.tz * t + c.uz * u);
    }
  }
}
/** Closest points of two segments: a point, b point, squared sine of their angle, and the shared stretch of the first. */
const _c = new Float64Array(9), _d = new Float64Array(3);
function closest(A: Float64Array, p: number, q: number, B: Float64Array, s: number, t: number): number {
  const ax = A[p]!, ay = A[p + 1]!, az = A[p + 2]!, ux = A[q]! - ax, uy = A[q + 1]! - ay, uz = A[q + 2]! - az, bx = B[s]!, by = B[s + 1]!, bz = B[s + 2]!, vx = B[t]! - bx, vy = B[t + 1]! - by, vz = B[t + 2]! - bz, wx = ax - bx, wy = ay - by, wz = az - bz;
  const a = ux * ux + uy * uy + uz * uz, b = ux * vx + uy * vy + uz * vz, c = vx * vx + vy * vy + vz * vz, d = ux * wx + uy * wy + uz * wz, e = vx * wx + vy * wy + vz * wz, D = a * c - b * b; let f = D > 1e-12 * a * c ? (b * e - c * d) / D : 0; f = f < 0 ? 0 : f > 1 ? 1 : f; let g = (b * f + e) / c; if (g < 0) { g = 0; f = -d / a; f = f < 0 ? 0 : f > 1 ? 1 : f; } else if (g > 1) { g = 1; f = (b - d) / a; f = f < 0 ? 0 : f > 1 ? 1 : f; }
  _c[0] = ax + ux * f; _c[1] = ay + uy * f; _c[2] = az + uz * f; _c[3] = bx + vx * g; _c[4] = by + vy * g; _c[5] = bz + vz * g; _c[6] = D / (a * c); if (_c[6]! < 0.02) { const m = -d / a, n = (b - d) / a, lo = Math.min(m, n), hi = Math.max(m, n); _c[7] = lo < 0 ? 0 : lo > 1 ? 1 : lo; _c[8] = hi < 0 ? 0 : hi > 1 ? 1 : hi; }
  const x = _c[0]! - _c[3]!, y = _c[1]! - _c[4]!, z = _c[2]! - _c[5]!; return x * x + y * y + z * z;
}
/** From the closest point of a segment to a point. */
function onto(x: number, y: number, z: number, B: Float64Array, s: number, t: number): Float64Array {
  const bx = B[s]!, by = B[s + 1]!, bz = B[s + 2]!, vx = B[t]! - bx, vy = B[t + 1]! - by, vz = B[t + 2]! - bz; let g = ((x - bx) * vx + (y - by) * vy + (z - bz) * vz) / (vx * vx + vy * vy + vz * vz); g = g < 0 ? 0 : g > 1 ? 1 : g; _d[0] = x - bx - vx * g; _d[1] = y - by - vy * g; _d[2] = z - bz - vz * g; return _d;
}
