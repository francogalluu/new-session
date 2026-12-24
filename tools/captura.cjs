// Frame-exact captures of the real game.
// node tools/captura.cjs shot  out.png "<query>" [w] [h] [frames]
// node tools/captura.cjs grid  "<query>|name,<query>|name" ...
const { chromium } = require('playwright'); const PORT = process.env.PORT || 5173;
const ARGS = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'];
exports.open = async (query, w, h) => {
  const b = await chromium.launch({ args: ARGS }), p = await b.newPage({ viewport: { width: w, height: h } }); let n = 0;
  p.on('console', (m) => { if (m.type() !== 'debug' && !/ReadPixels/.test(m.text()) && n++ < 12) console.log('[' + m.type() + ']', m.text().slice(0, 1200)); }); p.on('pageerror', (e) => { if (n++ < 12) console.log('[pageerror]', e.stack?.slice(0, 600)); });
  await p.goto(`http://localhost:${PORT}/?captura=1&${query}`); await p.waitForFunction('window.listo===true', null, { timeout: 90000 }); return { b, p };
};
exports.frames = (p, n, dt = 1 / 30) => p.evaluate(async ([n, dt]) => { for (let i = 0; i < n; i++) await window.asador.frame(dt); }, [n, dt]);
if (require.main === module) (async () => {
  const [out, query, w = 960, h = 540, n = 8] = process.argv.slice(2), t0 = Date.now(), { b, p } = await exports.open(query, +w, +h);
  console.log(out, 'open', ((Date.now() - t0) / 1000).toFixed(0) + 's'); await exports.frames(p, +n); await p.screenshot({ path: out, timeout: 60000 });
  console.log(out, await p.evaluate(() => { const s = window.asador.snapshot(); return JSON.stringify({ core: s.meat.coreC, brown: s.meat.brown, char: s.meat.char, flares: s.flares.length, rates: s.rates, embers: s.emberCount, pose: s.pose }); }), ((Date.now() - t0) / 1000).toFixed(0) + 's'); await b.close();
})();
