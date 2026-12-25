// Which materials ask for shader programs. PORT=5202 node tools/progs.cjs "tienda.html?captura=1&webgl=1&calidad=baja"  (after boot, before the first frame)
const { chromium } = require('playwright'); const PORT = process.env.PORT || 5202;
const ARGS = ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--ignore-gpu-blocklist'];
(async () => {
  const b = await chromium.launch({ args: ARGS }), p = await b.newPage({ viewport: { width: 320, height: 180 } });
  await p.addInitScript(() => { const G = WebGL2RenderingContext.prototype, f = G.shaderSource; window.src = []; G.shaderSource = function (s, t) { window.src.push(t); return f.call(this, s, t); }; });
  await p.goto(`http://localhost:${PORT}/${process.argv[2]}`); await p.waitForFunction('window.listo===true', null, { timeout: 240000 });
  const r = await p.evaluate(() => { const m = new Map(); for (const t of window.src) { const v = /gl_Position/.test(t) ? 'v' : 'f', k = v + ' ' + t.length; m.set(k, [(m.get(k)?.[0] ?? 0) + 1, (m.get(k)?.[1] ?? new Set()).add(t)]); } return [...m].map(([k, [n, s]]) => [k, n, s.size]).sort((a, b) => b[1] - a[1]).slice(0, 40); });
  console.log('shaders'); for (const x of r) console.log(x.join('  ')); await b.close();
})();
