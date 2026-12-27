// Captures of the shop. PORT=5194 node tools/tienda.cjs "<query>" w h name=[js][/frames] ...   (js may use `v`, the ShopView, and `g`, the ShopGame)
const { chromium } = require('playwright'); const PORT = process.env.PORT || 5194;
const ARGS = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'];
(async () => {
  const [query, w, h, ...specs] = process.argv.slice(2), t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(0) + 's', b = await chromium.launch({ args: ARGS });
  try {
    const p = await b.newPage({ viewport: { width: +w, height: +h } }); let n = 0; p.on('console', (m) => { if (m.type() !== 'debug' && !/ReadPixels/.test(m.text()) && n++ < 30) console.log('[' + m.type() + ']', m.text().slice(0, 900)); }); p.on('pageerror', (e) => { if (n++ < 12) console.log('[pageerror]', e.stack?.slice(0, 700)); });
    await p.goto(`http://localhost:${PORT}/tienda.html?captura=1&${query}`); let bad = null; p.on('pageerror', () => { bad = 1; }); await Promise.race([p.waitForFunction('window.listo===true', null, { timeout: 240000 }), (async () => { while (!bad) await new Promise((r) => setTimeout(r, 500)); throw new Error('the page failed before it was ready'); })()]); console.log('abierto', el());
    for (const s of specs) { const i = s.indexOf('='), name = s.slice(0, i), [js, k = 4] = s.slice(i + 1).split('/'); if (js) await p.evaluate((js) => (0, eval)(`(()=>{const v=tienda.view,g=tienda.game;${js}})()`), js); const ms = await p.evaluate(async (k) => { const T = []; for (let i = 0; i < k; i++) { const t = performance.now(); await tienda.frame(1 / 15); T.push(Math.round(performance.now() - t)); } return T.join(' '); }, +k); await p.screenshot({ path: `shots/${name}.png`, timeout: 60000 }); console.log(name, el(), 'ms', ms, JSON.stringify(await p.evaluate('tienda.info()'))); }
  } finally { await b.close(); }
})();
