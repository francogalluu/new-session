import { describe, expect, it } from 'vitest';
import { SEATS } from '../src/config/layout';
import { MATS, buildPerson, layout } from '../src/render/people/build';
import { CAST, CHAIRS, bodyPlace } from '../src/render/people/cast';
import { DOG_BONES, buildDog } from '../src/render/people/dog';
import { BONES, elbow } from '../src/render/people/figure';

const dist = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

describe('family at the table', () => {
  it('everybody has a plate and faces it, near enough to eat unless they stand serving, and each sits on a chair of their own', () => {
    for (const c of CAST) {
      const seat = SEATS[c.id]!, [x, z, yaw] = bodyPlace(c), dx = seat[0] - x, dz = seat[1] - z, d = Math.hypot(dx, dz); expect(d).toBeGreaterThan(0.15); expect(d).toBeLessThan(c.stand ? 1.4 : 0.75);
      expect((dx * Math.sin(yaw) + dz * Math.cos(yaw)) / d).toBeGreaterThan(0.6); expect(!!c.stand && c.build.sit).toBe(false);
    }
    for (let i = 0; i < CAST.length; i++) for (let j = 0; j < i; j++) { if (CAST[i]!.id === 'suegro' && CAST[j]!.id === 'ruben') continue; /* never at the same table: he takes Rubén's chair */ const a = bodyPlace(CAST[i]!), b = bodyPlace(CAST[j]!); expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(0.38); }
    expect(CHAIRS.length).toBeGreaterThanOrEqual(CAST.filter((c) => c.build.sit).length);
  });
  it('arms keep their length wherever the hand is asked to go', () => {
    for (const t of [[0.1, -0.2, 0.35], [0, -0.5, 0.1], [0.9, 0.4, 0.8], [0.02, 0.02, 0.03]] as const) { const r = elbow([0, 0, 0], [...t], [0.3, -1, -0.2], 0.285, 0.255); expect(dist(r.E, [0, 0, 0])).toBeCloseTo(0.285, 3); expect(dist(r.E, r.W)).toBeCloseTo(0.255, 3); }
    for (const c of CAST) { const { k } = layout(c); for (const i of [0, 1] as const) { expect(dist(k.S[i], k.E[i])).toBeCloseTo(k.lu, 3); expect(dist(k.E[i], k.W[i])).toBeCloseTo(k.lf, 3); } }
  });
  it('fits the triangle budget with sound geometry', () => {
    let tri = 0; const all = [...CAST.map((c, i) => ({ p: buildPerson(c, 1.1, i * BONES), lo: i * BONES, n: BONES })), { p: buildDog(1.1, CAST.length * BONES), lo: CAST.length * BONES, n: DOG_BONES }];
    for (const { p, lo, n } of all) for (const m of MATS) {
      const g = p[m], nv = g.pos.length / 3; tri += g.idx.length / 3; expect(g.pos.every(Number.isFinite) && g.nor.every(Number.isFinite) && g.dat.every(Number.isFinite)).toBe(true); expect(g.idx.every((v) => v < nv)).toBe(true); expect(g.si.every((b, i) => g.sw[i] === 0 || (b >= lo && b < lo + n))).toBe(true);
      let bad = 0; for (let i = 0; i < nv; i++) { const s = g.sw[i * 4]! + g.sw[i * 4 + 1]! + g.sw[i * 4 + 2]! + g.sw[i * 4 + 3]!; if (Math.abs(s - 1) > 0.02) bad++; } expect(bad).toBe(0);
    }
    expect(tri).toBeLessThan(300000);   // the suegro's sculpted rig is only drawn at his table, where Rubén's is not
  }, 60000);
});
