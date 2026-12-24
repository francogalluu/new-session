// node tools/audio/render.mjs <outDir> [scene ...]   renders to WAV (24-bit) and runs analyze.py on them
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../..');
const [out = '/tmp/audio', ...only] = process.argv.slice(2); mkdirSync(out, { recursive: true });
// Bundled in memory and injected in a blank page: no dev server, so it can run next to one.
const { rolldown } = await import('rolldown');
const code = (await (await rolldown({ input: join(here, 'harness.ts') })).generate({ format: 'iife', name: 'harness', codeSplitting: false })).output[0].code;
const wav = (f, sr) => {
  const n = f.length, b = Buffer.alloc(44 + n * 3);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 3, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 6, 28); b.writeUInt16LE(6, 32); b.writeUInt16LE(24, 34); b.write('data', 36); b.writeUInt32LE(n * 3, 40);
  for (let i = 0; i < n; i++) b.writeIntLE(Math.max(-8388608, Math.min(8388607, Math.round(f[i] * 8388607))), 44 + i * 3, 3);
  return b;
};
{
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }), pg = await br.newPage();
  pg.on('pageerror', (e) => console.error('page:', e.message)); pg.on('console', (m) => m.type() === 'error' && console.error('console:', m.text()));
  await pg.addScriptTag({ content: code }); await pg.waitForFunction('window.SCENES');
  const cold = []; for (let i = 0; i < 3; i++) { const q = await br.newPage(); await q.addScriptTag({ content: code }); cold.push(await q.evaluate('cold()')); await q.close(); }
  console.log('cold page, live constructor ms:', cold.join(' '));
  const all = await pg.evaluate('SCENES'), names = only.length ? all.filter((n) => only.some((o) => n.includes(o))) : all, build = [];
  for (const n of names) {
    const r = await pg.evaluate((x) => window.run(x), n), raw = Buffer.from(r.b64, 'base64');
    writeFileSync(join(out, `${n}.wav`), wav(new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)), 48000));
    build.push(r.buildMs); console.log(n.padEnd(18), 'constructor', r.buildMs.toFixed(0), 'ms  render', r.renderMs.toFixed(0), 'ms');
  }
  console.log('constructor ms  first', build[0].toFixed(0), ' median', build.sort((a, b) => a - b)[build.length >> 1].toFixed(0), ' max', build.at(-1).toFixed(0));
  if (!only.length || only.includes('seams')) console.log((await pg.evaluate('seams()')).join('\n'));
  if (!only.length || only.includes('live')) console.log('live', JSON.stringify(await pg.evaluate('live(6)')));
  await br.close();
}
spawnSync('python3', [join(here, 'analyze.py'), out, ...only], { stdio: 'inherit' });
