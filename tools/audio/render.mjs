// node tools/audio/render.mjs <outDir> [scene ... | lib | live | soak]   renders to WAV (24-bit) and runs analyze.py on them: loudness, peaks, octave bands, how well each cue cuts through
// MOTOR=node renders without a browser, through the npm package node-web-audio-api found on NODE_PATH (an independent Web Audio: a second opinion, and no waiting for a browser slot); live and soak need the browser.
// TRAZA=<file> takes the solver's recording from there (made by trace.mjs when missing). SOAK=<seconds> sets the length of the leak test.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineForNode, load } from './node.mjs';
const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../..');
const [out = '/tmp/audio', ...only] = process.argv.slice(2); mkdirSync(out, { recursive: true });
if (!only.length || only.includes('lib')) {
  const l = (await load('lib.ts')).all(), dir = join(out, 'lib'); mkdirSync(dir, { recursive: true });
  for (const k of l) k.takes.forEach((t, i) => writeFileSync(join(dir, `${k.key}_${i}.f32`), Buffer.from(t.buffer, t.byteOffset, t.byteLength)));
  writeFileSync(join(dir, 'lib.json'), JSON.stringify(l.map((k) => ({ key: k.key, sr: k.sr, n: k.takes.length, loop: k.loop, ms: k.ms }))));
  console.log('synthesis', l.filter((k) => !k.key.startsWith('voz')).reduce((a, k) => a + k.ms, 0).toFixed(0), 'ms in all; slowest:', [...l].sort((a, b) => b.ms - a.ms).slice(0, 8).map((k) => `${k.key} ${k.ms.toFixed(0)}`).join(', '));
}
const trace = process.env.TRAZA ?? '/tmp/audio-trace.json'; if (!existsSync(trace)) spawnSync('node', [join(here, 'trace.mjs'), trace], { stdio: 'inherit' });
const wav = (f, sr) => {
  const n = f.length, b = Buffer.alloc(44 + n * 3);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 3, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 6, 28); b.writeUInt16LE(6, 32); b.writeUInt16LE(24, 34); b.write('data', 36); b.writeUInt32LE(n * 3, 40);
  for (let i = 0; i < n; i++) b.writeIntLE(Math.max(-8388608, Math.min(8388607, Math.round(f[i] * 8388607))), 44 + i * 3, 3);
  return b;
};
const T = JSON.parse(readFileSync(trace, 'utf8')), save = (n, f) => writeFileSync(join(out, `${n}.wav`), wav(f, 48000)), pick = (all) => (only.length ? all.filter((n) => only.some((o) => n.includes(o))) : all);
if (only.length && only.every((o) => o === 'lib')) { /* no scenes asked for */ }
else if (process.env.MOTOR === 'node') {
  Object.assign(globalThis, engineForNode(createRequire(import.meta.url)('node-web-audio-api')), { window: globalThis }); await load('harness.ts'); traces(T);
  for (const n of pick(SCENES)) { const r = await render(n), [l, q] = r.data, o = new Float32Array(l.length * 2); for (let i = 0; i < l.length; i++) { o[2 * i] = l[i]; o[2 * i + 1] = q[i]; } save(n, o); console.log(n.padEnd(18), 'graph', r.buildMs.toFixed(0), 'ms  render', r.renderMs.toFixed(0), 'ms for', (l.length / 48000).toFixed(0), 's'); }
}
else {
  const { chromium } = createRequire(import.meta.url)('playwright');
  // Bundled in memory and injected in a blank page: no dev server, so it can run next to one.
  const { rolldown } = await import('rolldown');
  const code = (await (await rolldown({ input: join(here, 'harness.ts') })).generate({ format: 'iife', name: 'harness', codeSplitting: false })).output[0].code;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), pg = await br.newPage();
  pg.on('pageerror', (e) => console.error('page:', e.message)); pg.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()));
  await pg.addScriptTag({ content: code }); await pg.waitForFunction('window.SCENES');
  await pg.evaluate((t) => window.traces(t), T);
  for (const n of pick(await pg.evaluate('SCENES'))) {
    const r = await pg.evaluate((x) => window.run(x), n), raw = Buffer.from(r.b64, 'base64');
    save(n, new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))); console.log(n.padEnd(18), 'graph', r.buildMs.toFixed(0), 'ms  render', r.renderMs.toFixed(0), 'ms');
  }
  if (!only.length || only.includes('live')) console.log('live', JSON.stringify(await pg.evaluate('live(6)')));
  if (only.includes('soak')) {                                        // nodes held by the browser after a long run, from its own counter
    const q = await br.newPage(); await q.addScriptTag({ content: code }); const cdp = await q.context().newCDPSession(q); await cdp.send('Performance.enable'); await cdp.send('HeapProfiler.enable'); await q.evaluate('soakStart()');
    const T = +(process.env.SOAK ?? 120); for (let i = 0; i <= 6; i++) { await cdp.send('HeapProfiler.collectGarbage'); const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); console.log('soak', JSON.stringify(await q.evaluate('soakRead()')), 'audio nodes', m.AudioHandlers, 'JS heap MB', (m.JSHeapUsedSize / 1048576).toFixed(1)); if (i < 6) await new Promise((r) => setTimeout(r, (T * 1000) / 6)); }
  }
  await br.close();
}
spawnSync('python3', [join(here, 'analyze.py'), out, ...only], { stdio: 'inherit' });
