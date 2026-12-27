import { test } from 'vitest';
import { writeFileSync } from 'node:fs';
import { boneAt, fatAt, makeSpec, meatOutline, outline, thicknessAt } from '../../src/shared/cuts';
import { Rng } from '../../src/shared/rng';
test('map', () => {
  const c = makeSpec('bife', new Rng(3)); const W = 470, H = 270, d = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = 1 - y / H, q = (x + y * W) * 3, o = outline(c, u, v);
    if (o <= 0) { d[q] = 255; d[q + 1] = 255; d[q + 2] = 255; continue; }
    const b = boneAt(c, u, v, 0.5), f = fatAt(c, u, v, 0.97), t = thicknessAt(c, u, v) / c.thickness, m = meatOutline(c, u, v) > 0;
    const r = b > 0.5 ? [235, 225, 200] : f > 0.5 ? [250, 235, 210] : [170, 30, 40];
    d[q] = r[0]! * t; d[q + 1] = r[1]! * t; d[q + 2] = (m || b > 0.5 ? r[2]! : 255) * t;
  }
  writeFileSync('/tmp/bife/map.ppm', Buffer.concat([Buffer.from(`P6 ${W} ${H} 255\n`), d]));
  console.log('mass', c.massKg, 'L', c.length, 'W', c.width, 'T', c.thickness);
});
