import { it } from 'vitest';
import { writeFileSync } from 'fs';
import { sideFieldTexture, meatFieldTexture } from './geo';
import { VACIO } from '../shared/vacio';
it('dump', () => {
  for (const [n, t] of [['side', sideFieldTexture(VACIO)], ['field', meatFieldTexture(VACIO)]] as const) {
    const { width: w, height: h, data } = t.image as { width: number; height: number; data: Uint8Array };
    for (let ch = 0; ch < 4; ch++) { const b = Buffer.alloc(w * h); for (let i = 0; i < w * h; i++) b[i] = data[i * 4 + ch]!; writeFileSync(`/tmp/cp/dbg/${n}${ch}.pgm`, Buffer.concat([Buffer.from(`P5 ${w} ${h} 255\n`), b])); }
  }
});
