// The whole way in, for real: title, "Jugar", the butcher ("lo de siempre", pay, leave), the yard with what was bought. PORT=5204 node tools/recorrido.cjs [query]
const { chromium } = require('playwright'); const PORT = process.env.PORT || 5204;
const ARGS = ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--ignore-gpu-blocklist'];
(async () => {
  const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...a), b = await chromium.launch({ args: ARGS }), p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  p.on('pageerror', (e) => log('[pageerror]', e.stack?.slice(0, 500))); p.on('console', (m) => { if (m.type() === 'error') log('[error]', m.text().slice(0, 500)); });
  await p.goto(`http://localhost:${PORT}/?captura=1&webgl=1&calidad=baja&semilla=3&${process.argv[2] ?? ''}`); await p.waitForFunction('window.listo===true', null, { timeout: 240000 }); log('titulo');
  const shot = async (n) => { await p.evaluate(async () => { await asador.frame(1 / 30); await asador.frame(1 / 30); }); await p.screenshot({ path: `shots/${n}.png`, timeout: 90000 }); log(n); };
  log('menu', await p.evaluate(() => [...document.querySelectorAll('#ui button')].map((b) => b.getAttribute('aria-label') + ':' + b.className).join(' | '))); await p.evaluate(() => [...document.querySelectorAll('#ui button')].find((b) => b.getAttribute('aria-label') === 'Jugar').click()); await p.waitForFunction('!!asador.shop', null, { timeout: 200000 }); log('adentro');
  const run = (n) => p.evaluate(async (n) => { for (let i = 0; i < n; i++) await asador.frame(1 / 15, false); }, n);
  await run(10); if (!process.env.SIN_FOTO) await shot('r_tienda'); await p.keyboard.press('f'); await run(200); log('bolsa', await p.evaluate('asador.shop.core.basket.size')); if (!process.env.SIN_FOTO) await shot('r_bolsa');
  await p.keyboard.press('Enter'); await run(5); log('texto', await p.evaluate(() => document.getElementById('ui').innerText.slice(0, 700).replace(/\n+/g, ' | '))); if (!process.env.SIN_FOTO) await shot('r_cuenta');
  await p.keyboard.press('Enter'); await p.waitForFunction('!asador.shop && asador.game.phase!=="titulo"', null, { timeout: 60000 }); log('patio', await p.evaluate(() => JSON.stringify({ piezas: asador.game.cuts.map((c) => c.spec.kind), fuego: asador.snapshot()?.fire, memoria: localStorage.getItem('asador.cacho') })));
  await p.evaluate(async () => { for (let i = 0; i < 20; i++) await asador.frame(1 / 30, false); }); await shot('r_patio'); await b.close(); log('FIN');
})().catch((e) => { console.log(e.stack); process.exit(1); });
