// node tools/audio/trace.mjs <out.json>: what the simulation feeds the sound, scene by scene; prints how busy each one is
import { writeFileSync } from 'node:fs';
import { load } from './node.mjs';
const T = (await load('trace.ts')).record(), out = process.argv[2] ?? '/tmp/audio-trace.json'; writeFileSync(out, JSON.stringify(T));
const q = (a, p) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * p)] ?? 0, f = (x) => x.toFixed(2).padStart(6);
console.log('scene        sec  sizzle p10 p50 p90   evap p50  drip p50  flame p50  bedT p50  mass p50 flares%  events/s: drip pop spark flare collapse sear');
for (const [n, l] of Object.entries(T)) for (let a = 0; a < l.length; a += n === 'asado' || n === 'encendido' ? 300 : l.length) {
  const s = l.slice(a, n === 'asado' || n === 'encendido' ? a + 300 : undefined), sec = s.length / 10, g = (k) => s.map(k), ev = (t) => s.reduce((c, x) => c + x.events.filter((e) => e.type === t).length, 0) / sec;
  console.log(`${n}+${a / 10}`.padEnd(13), String(sec).padStart(3), '      ', ...[0.1, 0.5, 0.9].map((p) => f(q(g((x) => x.rates.sizzle), p))), '  ', f(q(g((x) => x.rates.evap), 0.5)), '  ', f(q(g((x) => x.rates.drip), 0.5)), '   ', f(q(g((x) => x.bed.flame), 0.5)), '   ', q(g((x) => x.bed.meanTempC), 0.5).toFixed(0).padStart(5), '   ', f(q(g((x) => x.bed.massTotal), 0.5)), '  ', f(s.filter((x) => x.flares.length).length / s.length), '     ', ...['drip', 'pop', 'spark', 'flare', 'collapse', 'sear'].map((t) => f(ev(t))), ' char', q(g((x) => Math.max(0, ...x.meats.map((m) => m.char[m.pose.flipped ? 1 : 0]))), 1).toFixed(2));
}
