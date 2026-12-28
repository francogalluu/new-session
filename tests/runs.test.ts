import { expect, it } from 'vitest';
import { writeSync } from 'node:fs';
import { play, type Style } from './player';
import { LEVELS } from '../src/gameplay/career';
import { slow } from './helpers';

slow();
/* PARTIDAS="1:bueno:s,5:lento" SEMILLA=7 VER=1 npx vitest run --dir tests runs   plays any table (":s" goes through the butcher) and prints it */
const list = (process.env.PARTIDAS ?? '1:bueno,1:descuidado,1:lento').split(','), say = (s: string) => { if (process.env.PARTIDAS) writeSync(2, s + '\n'); };
for (const item of list) it(`plays ${item} from the first match to the verdict`, async () => {
  const [l, style, s] = item.split(':'), r = await play(+l!, style as Style, { seed: +(process.env.SEMILLA ?? 7), shop: s === 's', difficulty: (process.env.DIFICULTAD ?? 'normal') as 'normal', log: process.env.VER ? say : undefined });
  say(`${item} nota ${r.total} (pide ${LEVELS[r.level - 1]!.pass}) ${r.seconds}s [fuego ${r.fireAt.toFixed(0)}, cocido ${r.cookedAt.toFixed(0)}] ${r.pieces} piezas ${r.kg.toFixed(1)} kg eventos ${r.events.join(' ')} perdió ${r.lost.join(' ') || '-'} cayeron ${r.fell}\n   ${r.verdict?.items.map((i) => `${i.label} ${i.score.toFixed(1)}`).join(' · ')}\n   "${r.verdict?.phrase}"${r.stuck.length ? '\n   TRABADO ' + r.stuck.join(' | ') : ''}`); if (process.env.VER) for (const [h, t] of r.hints) say(`     ${t.toFixed(0)}s ${h}`);
  if (process.env.DICHOS) require('fs').writeFileSync(`/tmp/dichos_${item.replace(/:/g, '_')}.txt`, (r.said ?? []).join('\n'));
  expect(r.stuck).toEqual([]); expect(r.total).toBeGreaterThan(0); if (!process.env.PARTIDAS && style === 'bueno') expect(r.total).toBeGreaterThanOrEqual(LEVELS[0]!.pass);
}, 900000);
