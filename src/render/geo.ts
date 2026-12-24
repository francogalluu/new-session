import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm3, Rng, vnoise3 } from '../shared/rng';
import { VACIO, fatCapAt, outline, thicknessAt, fatAt, type CutSpec } from '../shared/vacio';

export const rbox = (w: number, h: number, d: number, r: number, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));

/** Sweeps a closed, counter-clockwise 2D profile along a polyline/curve (faces outward). `up` fixes the frame. scale(t) lets blades and handles taper. */
export function sweep(profile: [number, number][], path: THREE.Vector3[], up = new THREE.Vector3(0, 1, 0), scale: (t: number) => [number, number] = () => [1, 1], caps = true): THREE.BufferGeometry {
  const n = profile.length, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const T = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3(), p = new THREE.Vector3();
  let len = 0;
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 1)]!, b = path[Math.min(path.length - 1, i + 1)]!;
    T.subVectors(b, a).normalize(); S.crossVectors(T, up).normalize(); U.crossVectors(S, T).normalize();
    if (i) len += path[i]!.distanceTo(path[i - 1]!);
    const [sx, sy] = scale(i / (path.length - 1));
    for (let k = 0; k <= n; k++) {
      const q = profile[k % n]!;
      p.copy(path[i]!).addScaledVector(S, q[0] * sx).addScaledVector(U, q[1] * sy);
      pos.push(p.x, p.y, p.z); uv.push(k / n, len);
    }
  }
  const m = n + 1;
  for (let i = 0; i < path.length - 1; i++) for (let k = 0; k < n; k++) { const a = i * m + k, b = a + 1, c = a + m, d = c + 1; idx.push(a, c, b, b, c, d); }
  if (caps) for (const e of [0, path.length - 1]) {
    const base = pos.length / 3; let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < n; k++) { const o = (e * m + k) * 3; pos.push(pos[o]!, pos[o + 1]!, pos[o + 2]!); uv.push(0, 0); cx += pos[o]!; cy += pos[o + 1]!; cz += pos[o + 2]!; }
    pos.push(cx / n, cy / n, cz / n); uv.push(0, 0);
    for (let k = 0; k < n; k++) { const a = base + k, b = base + ((k + 1) % n); if (e) idx.push(b, a, base + n); else idx.push(a, b, base + n); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
export const circle = (r: number, n = 12): [number, number][] => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * 6.28318) * r, Math.sin((i / n) * 6.28318) * r]);
export const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const c = gs.map((g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); return q; });
  return mergeGeometries(c)!;
}

/** V-shaped grill channel ("canaleta"): thin folded sheet, lips up, running along z, top lips at y=0. */
export function vChannel(w: number, len: number): THREE.BufferGeometry {
  const h = w * 0.62, t = 0.0016, hw = w / 2;
  // closed cross-section x,y; rounded lips
  const pr: [number, number][] = [[-hw - 0.0006, -0.0014], [-hw - 0.0002, -0.0003], [-hw + 0.0007, 0], [-hw + 0.0015, -0.0006], [-hw + 0.0021, -0.0022], [-0.0014, -h + t * 1.3], [0, -h + t * 1.05], [0.0014, -h + t * 1.3],
    [hw - 0.0021, -0.0022], [hw - 0.0015, -0.0006], [hw - 0.0007, 0], [hw + 0.0002, -0.0003], [hw + 0.0006, -0.0014], [0.0016, -h - t * 0.8], [0, -h - t], [-0.0016, -h - t * 0.8]];
  const path = [0, 0.25, 0.5, 0.75, 1].map((s) => v3(0, 0, (s - 0.5) * len));
  return sweep(pr.map(([x, y]) => [-x, y] as [number, number]), path);
}

/** Charcoal chunk: broken along the grain, flat facets, sharp-ish edges. Unit radius. */
export function charcoal(seed: number, detail: number): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g, 1e-4);
  const r = new Rng(seed * 977 + 13), P = g.attributes.position as THREE.BufferAttribute, v = v3(0, 0, 0);
  // hardwood breaks along the grain (x): long splits, near-square snapped ends, a couple of oblique chips
  const planes: { n: THREE.Vector3; d: number }[] = [], a0 = r.next() * 6.28, sides = 4 + (seed % 3);
  for (let i = 0; i < sides; i++) { const a = a0 + ((i + r.range(-0.28, 0.28)) / sides) * 6.283; planes.push({ n: v3(r.range(-0.14, 0.14), Math.sin(a), Math.cos(a)).normalize(), d: r.range(0.50, 0.70) }); }
  for (const e of [1, -1]) planes.push({ n: v3(e, r.range(-0.35, 0.35), r.range(-0.35, 0.35)).normalize(), d: r.range(0.60, 0.82) });
  for (let i = 0; i < 3; i++) planes.push({ n: v3(r.gauss(), r.gauss(), r.gauss()).normalize(), d: r.range(0.66, 0.84) });
  const s = v3(r.range(1.25, 1.75), r.range(0.88, 1.08), r.range(1.0, 1.3));
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    for (const pl of planes) { const k = v.dot(pl.n) - pl.d; if (k > 0) v.addScaledVector(pl.n, -k * 0.985); }
    const nn = (fbm3(v.x * 2.2 + 7, v.y * 2.2 + seed, v.z * 2.2 + 3, 3, seed) - 0.5) * 0.13 + (vnoise3(v.x * 1.0, v.y * 11, v.z * 11, seed) - 0.5) * 0.085;
    v.multiplyScalar(1 + nn).multiply(s); P.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export interface MeatGeo { geo: THREE.BufferGeometry; maxT: number; }
/** Closed mesh of the cut from its procedural definition. uv = (u,v); `face` = 0 lean, 1 fat; `rim` = 1 at the outline. */
export function meatGeometry(c: CutSpec = VACIO, rings = 64, segs = 240): MeatGeo {
  const pos: number[] = [], uv: number[] = [], face: number[] = [], rim: number[] = [], idx: number[] = [];
  const R: number[] = [];
  for (let k = 0; k < segs; k++) {
    const a = (k / segs) * Math.PI * 2, ca = Math.cos(a) / 2, sa = Math.sin(a) / 2; let lo = 0.3, hi = 1.4;
    for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (outline(c, 0.5 + ca * m, 0.5 + sa * m) > 0) lo = m; else hi = m; }
    R.push(lo * 0.9995);
  }
  const H0 = c.thickness * 0.92; let maxT = 0;
  for (let f = 0; f < 2; f++) for (let j = 0; j <= rings; j++) {
    const t = j / rings, s = 1 - Math.pow(1 - t, 2.1);
    for (let k = 0; k < segs; k++) {
      const a = (k / segs) * Math.PI * 2, u = 0.5 + Math.cos(a) * 0.5 * s * R[k]!, v = 0.5 + Math.sin(a) * 0.5 * s * R[k]!;
      const o = Math.max(0, outline(c, u, v)), th = j === rings ? 0 : thicknessAt(c, u, v), e = Math.pow(Math.min(1, o / 0.13), 0.46);
      const yb = 0.40 * H0 * Math.pow(1 - e, 1.5) + (fbm3(u * 6, v * 9, 4.4, 3, c.seed + 71) - 0.5) * 0.004 * e, y = f ? yb + th : yb;
      maxT = Math.max(maxT, y);
      pos.push((u - 0.5) * c.length, y, (v - 0.5) * c.width); uv.push(u, v); face.push(f); rim.push(1 - e);
    }
  }
  const row = segs, off = (rings + 1) * segs;
  for (let f = 0; f < 2; f++) for (let j = 0; j < rings; j++) for (let k = 0; k < segs; k++) {
    const a = f * off + j * row + k, b = f * off + j * row + ((k + 1) % segs), d = a + row, e = b + row;
    if (f) idx.push(a, b, d, b, e, d); else idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('face', new THREE.Float32BufferAttribute(face, 1)); g.setAttribute('rim', new THREE.Float32BufferAttribute(rim, 1)); g.setIndex(idx); g.computeVertexNormals();
  // weld normals across the rim and the centre fan
  const N = g.attributes.normal as THREE.BufferAttribute;
  for (let k = 0; k < segs; k++) { const a = rings * segs + k, b = off + a, x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1; N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); }
  for (let f = 0; f < 2; f++) for (let k = 0; k < segs; k++) N.setXYZ(f * off + k, 0, f ? 1 : -1, 0);
  return { geo: g, maxT };
}

/** Per-face raster of the cut's own fat fields: R cap cover, G face fat (marbling), B cap depth 0..1, A insideness. */
export function meatFieldTexture(c: CutSpec = VACIO, w = 384, h = 220): THREE.DataTexture {
  const d = new Uint8Array(w * h * 2 * 4);
  for (let f = 0; f < 2; f++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w, v = (y + 0.5) / h, q = (x + (y + f * h) * w) * 4, o = outline(c, u, v);
    if (o < -0.12) continue;
    const cap = f ? fatCapAt(c, u, v) : 0;
    d[q] = Math.min(255, (cap / c.fatCap) * 200); d[q + 1] = fatAt(c, u, v, f ? 0.985 : 0.03) * 255; d[q + 3] = Math.max(0, Math.min(1, o * 2)) * 255;
    d[q + 2] = f ? 0 : Math.max(0, Math.min(1, (fbm3(u * 2.6 + 5, v * 2.1, 9.1, 4, c.seed + 81) - 0.44) * 6)) * 255;
  }
  const t = new THREE.DataTexture(d, w, h * 2); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

/** Cross-section polygon at local x = cx: strip between lower and upper surface. uv = (v, w). */
export function sectionGeometry(c: CutSpec, cx: number, dir: 1 | -1, n = 90, m = 14): THREE.BufferGeometry {
  const u = cx / c.length + 0.5, pos: number[] = [], uv: number[] = [], idx: number[] = [], H0 = c.thickness * 0.92;
  let v0 = 0.5, v1 = 0.5; while (outline(c, u, v0) > 0 && v0 > -0.1) v0 -= 0.001; while (outline(c, u, v1) > 0 && v1 < 1.1) v1 += 0.001;
  for (let i = 0; i <= n; i++) {
    const v = v0 + (v1 - v0) * (0.5 - 0.5 * Math.cos((i / n) * Math.PI)), o = Math.max(0, outline(c, u, v)), e = Math.pow(Math.min(1, o / 0.13), 0.46), th = thicknessAt(c, u, v);
    const yb = 0.40 * H0 * Math.pow(1 - e, 1.5) + (fbm3(u * 6, v * 9, 4.4, 3, c.seed + 71) - 0.5) * 0.004 * e;
    for (let j = 0; j <= m; j++) { pos.push(cx, yb + (th * j) / m, (v - 0.5) * c.width); uv.push(v, j / m); }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + 1, d = a + m + 1, e = d + 1; if (dir > 0) idx.push(a, b, d, b, e, d); else idx.push(a, d, b, b, d, e); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
