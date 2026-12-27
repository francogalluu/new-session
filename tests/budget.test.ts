import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { FINE_N, TILE_N, VOL_N, half, noiseData } from '../src/render/noisedata';

/**
 * How much the player downloads. Every byte in public/ is fetched before or right after the title, so it is a budget like any other.
 * Over a limit? First `python3 tools/optimizar.py` (textures to WebP, small integers for geometry). If it still does not fit, make something else smaller,
 * or raise the limit here in the same commit and say why in its message.
 */
const PUBLIC = fileURLToPath(new URL('../public', import.meta.url)), KB = 1000, MB = 1e6;
const TOTAL = 12 * MB, FILES = 70;
/** Folder (longest match wins): what the whole folder may weigh, and what one file in it may. */
const FOLDERS: Record<string, [total: number, file: number]> = {
  'models/people': [6 * MB, 750 * KB],     // 8 people today, about 520 kB each
  'models/props': [2 * MB, 400 * KB],
  'models/carne': [1.6 * MB, 250 * KB],    // surface detail of the meat, 1024 px
  'models': [1.8 * MB, 400 * KB],          // baked pieces of the shop: .bin, _color, _normal, _ao
  'env': [300 * KB, 150 * KB],
  '': [600 * KB, 300 * KB],                // cover picture and whatever else sits at the root
};
/** What the page's host serves and can review. AVIF and HEIC cannot be reviewed there, and one such file stops the game from being shared. */
const ALLOWED = /\.(webp|jpg|png|glb|bin|mp3|json|txt)$/;
const all = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(join(d, e.name)) : [join(d, e.name)]));
const files = all(PUBLIC).map((f) => ({ name: relative(PUBLIC, f).replaceAll('\\', '/'), path: f, size: statSync(f).size })), folderOf = (n: string): string => Object.keys(FOLDERS).filter((k) => !k || n.startsWith(k + '/')).sort((a, b) => b.length - a.length)[0]!;
const mb = (n: number): string => (n >= MB ? (n / MB).toFixed(2) + ' MB' : Math.round(n / KB) + ' kB'), heavy = (l: typeof files): string => [...l].sort((a, b) => b.size - a.size).slice(0, 5).map((f) => `${f.name} ${mb(f.size)}`).join(', ');

describe('download budget', () => {
  test('everything together', () => { const n = files.reduce((a, f) => a + f.size, 0); expect(n, `public/ weighs ${mb(n)}, the limit is ${mb(TOTAL)}. Heaviest: ${heavy(files)}. Try python3 tools/optimizar.py`).toBeLessThanOrEqual(TOTAL); expect(files.length, `${files.length} files in public/: pack textures into their .glb`).toBeLessThanOrEqual(FILES); });
  test.each(Object.entries(FOLDERS))('folder "%s"', (k, [total, one]) => {
    const l = files.filter((f) => folderOf(f.name) === k), n = l.reduce((a, f) => a + f.size, 0); expect(n, `public/${k} weighs ${mb(n)}, its limit is ${mb(total)}. Heaviest: ${heavy(l)}`).toBeLessThanOrEqual(total);
    for (const f of l) expect(f.size, `public/${f.name} weighs ${mb(f.size)}; one file there may weigh ${mb(one)}. Try python3 tools/optimizar.py`).toBeLessThanOrEqual(one);
  });
  test('only formats the page can serve and review', () => { expect(files.map((f) => f.name).filter((n) => !ALLOWED.test(n))).toEqual([]); });
  test('models went through tools/optimizar.py', () => {
    for (const f of files.filter((f) => f.name.endsWith('.glb'))) { const b = readFileSync(f.path), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as { asset: { extras?: { light?: string } } }; expect(j.asset.extras?.light, `public/${f.name} is as exported: run python3 tools/optimizar.py`).toBeTruthy(); }
  });
});

describe('noise tiles', () => {
  test('float16 truncates like three.js did', () => { expect([0, 1, 0.5, 0.1, 2 ** -14, 2 ** -20, 3e-5].map(half)).toEqual([0, 15360, 14336, 11878, 1024, 16, 503]); });
  /* every material is built on these numbers: a change here changes the whole picture */
  test('same numbers as ever', () => { const h = (d: ArrayLike<number>): number => { let x = 2166136261; for (let i = 0; i < d.length; i += 7) x = Math.imul(x ^ d[i]!, 16777619) >>> 0; return x; }, v = noiseData('vol'), t = noiseData('tile'), f = noiseData('fine'); expect([v.length, t.length, f.length]).toEqual([VOL_N ** 3 * 4, TILE_N ** 2 * 4, FINE_N ** 2 * 4]); expect([h(v), h(t), h(f)]).toMatchInlineSnapshot(`
    [
      2909551535,
      2097885690,
      1552743968,
    ]
  `); });
});
