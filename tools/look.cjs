// node tools/look.cjs '{"name":{"cam":"...",...},...}' [w] [h] [query]
const { chromium } = require('playwright');
(async () => {
  const [spec, w = 960, h = 540, q = ''] = process.argv.slice(2), S = JSON.parse(spec), t0 = Date.now();
  const b = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h } }); let n = 0;
  p.on('console', (m) => { if (m.type() !== 'debug' && !/ReadPixels/.test(m.text()) && n++ < 12) console.log('[' + m.type() + ']', m.text().slice(0, 1500)); }); p.on('pageerror', (e) => { if (n++ < 12) console.log('[pageerror]', e.message); });
  await p.goto(`http://localhost:${process.env.PORT || 5173}/look.html?w=${w}&h=${h}${q}`); await p.waitForFunction('window.ready===true', null, { timeout: 50000 });
  for (const k in S) { const r = await p.evaluate((g) => window.go(g), S[k]); await p.screenshot({ path: `shots/${k}.png`, timeout: 300000 }); console.log(k, r, ((Date.now() - t0) / 1000).toFixed(0) + 's'); }
  await b.close();
})();
