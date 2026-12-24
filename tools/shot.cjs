// node tools/shot.cjs out.png "/look.html?..." [w] [h]   (dev server on :5173)
const { chromium } = require('playwright');
(async () => {
  const [out, url, w = 1280, h = 720] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', ...(process.env.CARGS ? process.env.CARGS.split(' ') : []), '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: +w, height: +h } }); const seen = new Set();
  p.on('console', (m) => { const t = m.text().slice(0, 1200); if (!seen.has(t)) { seen.add(t); console.log('[' + m.type() + ']', t); } }); let pe = 0; p.on('pageerror', (e) => { if (pe++ < 3) console.log('[pageerror]', e.message); });
  const t0 = Date.now(); await p.addInitScript(() => { window.__w = console.warn; }); await p.goto('http://localhost:5173' + url + (url.includes('?') ? '&' : '?') + `w=${w}&h=${h}`);
  await p.waitForFunction('window.ready===true', null, { timeout: +(process.env.T||60)*1000 }).catch((e) => console.log('TIMEOUT'));
  await p.screenshot({ path: out }); console.log('done', ((Date.now() - t0) / 1000).toFixed(1) + 's'); await b.close();
})();
