import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { Firewood } from '../src/render/wood';
import { LogPile } from '../src/render/logpile';
import { BRASERO } from '../src/config/layout';
import type { FireSnap } from '../src/shared/protocol';

const pile = () => new LogPile(Firewood.shapes(8, 21, 0.36, 0.032, 12).map((g, i) => g.rotateZ(Math.PI / 2).rotateX(i * 2.1)), new THREE.MeshBasicMaterial());
const fire = (logs: FireSnap['logs']): FireSnap => ({ paper: 0, kindling: 0, small: 0, lit: true, logs, logsLeft: 0, paperLeft: 0, kindlingLeft: 0 });
const log = (i: number, burnt = 0, flame = 0) => ({ x: i * 0.01, z: 0, burnt, flame });
const poses = (p: LogPile) => p.pile.bodies.filter((b) => b.on).map((b) => [...b.p, ...b.q]);
const inside = (p: LogPile) => { const v = new THREE.Vector3(), b = new THREE.Box3(); p.group.updateMatrixWorld(true); for (const o of p.group.children as THREE.Mesh[]) if (o.visible) { const P = o.geometry.attributes.position as THREE.BufferAttribute; for (let i = 0; i < P.count; i++) b.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld)); } const e = 0.006; return b.min.x > BRASERO.x0 - e && b.max.x < BRASERO.x1 + e && b.min.z > BRASERO.z0 - e && b.max.z < BRASERO.z1 + e && b.min.y > BRASERO.barsY - e; };
const rest = (p: LogPile, max = 400) => { let n = 0; while (!p.pile.asleep && n++ < max) p.update(1 / 60); return n; };

describe('logs in the basket', () => {
  it('eight thrown one by one come to rest inside, the same way every time', () => {
    const run = () => { const p = pile(), logs: FireSnap['logs'] = []; for (let i = 0; i < 8; i++) { logs.push(log(i + 1)); p.set(fire(logs)); expect(rest(p)).toBeLessThan(300); } return p; };
    const a = run(), b = run(); expect(inside(a)).toBe(true); expect(poses(a)).toEqual(poses(b)); const s = a.pile.steps; for (let i = 0; i < 60; i++) a.update(1 / 60); expect(a.pile.steps).toBe(s);
  });
  it('a fire that was already going is at rest from the first picture', () => { const p = pile(); p.set(fire([log(1, 0.9, 0.5), log(2, 0.6, 0.7), log(3, 0.3, 0.7), log(4, 0.1, 0.4)])); expect(p.pile.asleep).toBe(true); expect(inside(p)).toBe(true); });
  it('a burnt log breaks, its pieces go, and another game starts clean', () => {
    const p = pile(), kinds: string[] = []; p.onImpact = (_x, _y, _z, _s, k) => { kinds.push(k); }; p.set(fire([log(1, 0.9, 0.3), log(2, 0.2, 0.7)])); p.set(fire([log(1, 1), log(2, 0.2, 0.7)])); rest(p); expect(kinds).toContain('quiebra'); expect(p.pile.bodies.filter((b) => b.on).length).toBeGreaterThan(2);
    p.set(fire([log(2, 0.2, 0.7)])); for (let i = 0; i < 400; i++) p.update(1 / 60); expect(p.pile.bodies.filter((b) => b.on).length).toBe(1); p.set(fire([])); expect(p.group.children.some((o) => o.visible)).toBe(false);
  });
});
