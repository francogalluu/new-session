import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Clips, Player, REPERTOIRE } from '../src/render/people/mocap';

const b = readFileSync('public/models/people/clips.bin'), clips = Clips.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
describe('captured motion', () => {
  it('has every clip the cast asks for', () => { for (const r of Object.values(REPERTOIRE)) for (const id of [...r.calma, ...r.gestos, ...r.habla, r.aplaude]) expect(clips.h.clips[id], id).toBeTruthy(); });
  it('plays for two minutes without a jump', () => {
    for (const [id, r] of Object.entries(REPERTOIRE)) { const p = new Player(clips, r, id.length * 7 + 3); let last = p.update(1 / 30, true).q.map((q) => q.clone()), worst = 0;
      for (let i = 0; i < 3600; i++) { const o = p.update(1 / 30, true); o.q.forEach((q, j) => { expect(Math.abs(q.length() - 1)).toBeLessThan(1e-3); worst = Math.max(worst, q.angleTo(last[j]!)); }); last = o.q.map((q) => q.clone()); }
      expect(worst, id).toBeLessThan(0.45); }
  }, 30000);
});
