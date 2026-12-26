/** Don Cacho's head, sculpted by the same face builder as the family (eyes, lids, skin, hair strands), so he stops
 *  looking like a toy beside them. The whole man is built once and only what moves with the head is kept. */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { buildPerson, layout, MATS, type MatId, type Parts } from '../render/people/build';
import { B } from '../render/people/figure';
import { CAST, type Person } from '../render/people/cast';
import { personMaterials } from '../render/people/people';
import type { ShopMats } from './mats';
import type { Face } from '../render/people/head';
import type { Hair } from '../render/people/hair';

const HEAD = new Set<number>([B.head, B.jaw, B.lids, B.eyeL, B.eyeR, B.cornL, B.cornR, B.brow]);

/** 60, forty years behind the same counter: broad face, heavy grey moustache, cropped hair under the cap. */
function cacho(): Person {
  const base = CAST.find((c) => c.id === 'viejo')!;
  const face: Face = { ...base.face, wide: 1.07, long: 1.0, jaw: 0.004, chin: 0.001, fat: 0.55, age: 0.62, noseL: 1.12, noseW: 1.14, hump: 0.3, lips: 0.9, mouthW: 0.0275, brow: 1.2, browArch: 0.25, browThick: 1.35, smile: 0.55, neck: 0.062, ears: 1.08, open: 0.92, tilt: -0.01 };
  const hair: Hair = { ...base.hair, style: 'corto', recede: 0.010, thick: 0.006, colour: [0.20, 0.19, 0.18], second: [0.46, 0.44, 0.41], mix: 0.45, moustache: 1.5, beardColour: [0.24, 0.23, 0.22], strands: 240, seed: 71 };
  return { ...base, headScale: 1.04, skin: [0.47, 0.275, 0.195], iris: [0.07, 0.045, 0.028], face, hair, boina: undefined, glasses: false };
}

export interface CachoHead { head: THREE.Group; jaw: THREE.Group; }

/** Meshes in Cacho's head-group frame: origin at the old neck joint, eyes 11.3 cm above it. */
export function cachoHead(S: ShopMats): CachoHead {
  const c = cacho(), L = layout(c), parts: Parts = buildPerson(c, 1.15, 0), H = L.k.head, off = new THREE.Vector3(0, 0.113, 0.0755 - 0.070 * L.hs);
  const proxy = Object.assign(Object.create(Object.getPrototypeOf(S.m)), S.m, { make: (o: Parameters<ShopMats['make']>[0]) => S.make(o) });
  const mats = personMaterials(proxy), head = new THREE.Group(), jaw = new THREE.Group();
  for (const id of MATS) { const p = parts[id]; for (const want of [false, true]) { const g = pick(p, id, H, off, want); if (!g) continue; const m = new THREE.Mesh(g, mats[id]); m.castShadow = m.receiveShadow = true; (want ? jaw : head).add(m); } }
  // a plain neck from inside the collar up behind the jaw: the sculpted one stops at the chin
  { const sk = c.skin, nk = new THREE.Mesh(new THREE.CylinderGeometry(0.050, 0.058, 0.13, 28, 1, true), S.make({ color: TSL.vec3(sk[0] * 0.82, sk[1] * 0.78, sk[2] * 0.76), rough: TSL.float(0.55), wrap: TSL.float(0.3) })); nk.position.set(0, -0.04, -0.016); nk.castShadow = nk.receiveShadow = true; head.add(nk); }
  return { head, jaw };
}

/** Triangles whose corners all ride on the head; `jaw` picks those the jaw carries. */
function pick(p: Parts[MatId], id: MatId, H: number[], off: THREE.Vector3, jaw: boolean): THREE.BufferGeometry | null {
  const nv = p.pos.length / 3, on = new Uint8Array(nv), isJaw = new Uint8Array(nv);
  for (let v = 0; v < nv; v++) { let h = 0, j = 0; for (let k = 0; k < 4; k++) { const b = p.si[v * 4 + k]!, w = p.sw[v * 4 + k]!; if (HEAD.has(b) || (b === B.neck && id === 'piel')) h += w; if (b === B.jaw) j += w; } on[v] = h > 0.30 ? 1 : 0; isJaw[v] = j > 0.5 ? 1 : 0; }
  const map = new Int32Array(nv).fill(-1), idx: number[] = [], keep: number[] = [];
  for (let i = 0; i < p.idx.length; i += 3) {
    const a = p.idx[i]!, b = p.idx[i + 1]!, d = p.idx[i + 2]!; if (!on[a] || !on[b] || !on[d]) continue;
    if (id === 'pelo' && [a, b, d].some((v) => p.pos[v * 3 + 1]! - H[1]! + off.y > 0.146 + 0.10 * (p.pos[v * 3 + 2]! - H[2]! + off.z))) continue;   // the cap hides the crown
    if ([a, b, d].some((v) => p.pos[v * 3 + 1]! - H[1]! + off.y < -0.03)) continue;   // the neck down into the collar, not the shoulders
    if ((isJaw[a]! + isJaw[b]! + isJaw[d]! >= 2) !== jaw) continue;
    for (const v of [a, b, d]) { if (map[v]! < 0) { map[v] = keep.length; keep.push(v); } idx.push(map[v]!); }
  }
  if (!idx.length) return null;
  const n = keep.length, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), ca = new Float32Array(n * 3), dat = new Float32Array(n * 4), cb = new Float32Array(n * 3);
  keep.forEach((v, i) => { for (let k = 0; k < 3; k++) { pos[i * 3 + k] = p.pos[v * 3 + k]! - H[k]! + off.getComponent(k); nor[i * 3 + k] = p.nor[v * 3 + k]!; ca[i * 3 + k] = p.ca[v * 3 + k]!; cb[i * 3 + k] = p.cb[v * 3 + k]!; } for (let k = 0; k < 4; k++) dat[i * 4 + k] = p.dat[v * 4 + k]!; });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('ca', new THREE.BufferAttribute(ca, 3)); g.setAttribute('dat', new THREE.BufferAttribute(dat, 4));
  if (id === 'pelo') { const t = new Float32Array(n * 4); for (let i = 0; i < n; i++) t.set([cb[i * 3]!, cb[i * 3 + 1]!, cb[i * 3 + 2]!, 1], i * 4); g.setAttribute('tangent', new THREE.BufferAttribute(t, 4)); } else g.setAttribute('cb', new THREE.BufferAttribute(cb, 3));
  g.setIndex(idx); return g;
}
