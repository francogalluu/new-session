// Every screen of the built game, in order, with a fresh save and with an old one; fails on a missing file, a page error or a console error.
// Run before every upload:  npm run build && node node_modules/vite/bin/vite.js preview --port 5213 --strictPort &   then
//   PORT=5213 node tools/pantallas.cjs [nueva|vieja|ambas]   (default ambas)   pictures in shots/pantallas/, a contact sheet per save; exit 1 on any fault
// Title, levels menu, settings, help, the butcher ("lo de siempre", pay), the yard, pause, carrying the board, the verdict, back to the title.
const { chromium } = require('playwright'); const fs = require('fs'); const PORT = process.env.PORT || 5213;
const ARGS = ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--ignore-gpu-blocklist'];
/** Known noise that is not a fault: three's TSL warns when a node variable is made outside a function. */
const HARMLESS = [/No stack defined for assign/, /Vertex attribute "uv" not found/, /ReadPixels/, /GPU stall due to ReadPixels/];
// A save written before 28 Dec: no "goals" field, second table open.
const OLD = '{"at":1,"open":1,"best":[6.4,0,0,0,0],"runs":3,"fame":24}';
const W = 960, H = 540;
async function pass(b, save) {
  const faults = [], shots = [], dir = 'shots/pantallas'; fs.mkdirSync(dir, { recursive: true }); const t0 = Date.now(), log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', save, ...a);
  const p = await b.newPage({ viewport: { width: W, height: H } });
  p.on('pageerror', (e) => faults.push('pageerror: ' + e.message.slice(0, 300)));
  p.on('console', (m) => { if (m.type() === 'error' && !HARMLESS.some((r) => r.test(m.text()))) faults.push('console: ' + m.text().slice(0, 300)); });
  p.on('response', (r) => { if (r.status() >= 400) faults.push(`missing ${r.status()}: ${r.url()}`); });
  p.on('requestfailed', (r) => faults.push(`failed: ${r.url()} ${r.failure()?.errorText}`));
  await p.addInitScript(([s]) => { localStorage.clear(); if (s) localStorage.setItem('asador.carrera', s); }, [save === 'vieja' ? OLD : null]);
  await p.goto(`http://localhost:${PORT}/?captura=1&guardado=1&webgl=1&calidad=baja&semilla=3`); await p.waitForFunction('window.listo===true', null, { timeout: 300000 });
  const run = (n, draw = false) => p.evaluate(async ([n, draw]) => { for (let i = 0; i < n; i++) await asador.frame(1 / 15, draw && i === n - 1); }, [n, draw]);
  const shot = async (n) => { await p.evaluate(async () => { await asador.frame(1 / 30); await asador.frame(1 / 30); }); const f = `${dir}/${save}_${n}.png`; await p.screenshot({ path: f, timeout: 120000 }); shots.push([n, f]); log(n); };
  const click = (label) => p.evaluate((l) => { const b = [...document.querySelectorAll('#ui button, #ui [role=button]')].find((x) => x.getAttribute('aria-label') === l && x.offsetParent !== null); if (!b) return false; b.click(); return true; }, label);
  const need = (ok, what) => { if (!ok) faults.push('screen: ' + what); };
  const visible = (sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 20 && r.height > 10 && c.visibility !== 'hidden' && +c.opacity > 0.05; }, sel);
  try {
    await shot('titulo'); need(await visible('.eh-title'), 'title menu');
    need(await click('Elegir asado'), 'levels button'); await run(2); await shot('asados');
    // every table row laid out as a row, not squeezed into a column (the 27 Dec fault)
    need(await p.evaluate(() => { const l = [...document.querySelectorAll('.eh-levels .eh-level')]; return l.length === 5 && l.every((e) => e.getBoundingClientRect().width > 180 && e.getBoundingClientRect().height < 160); }), 'levels menu rows');
    need(await click('Volver'), 'levels back'); await run(2);
    need(await click('Ajustes'), 'settings button'); await run(2); await shot('ajustes'); need(await visible('.eh-stage'), 'settings'); need(await p.evaluate(() => [...document.querySelectorAll('.eh-opt[aria-checked=true]')].every((o) => { const l = o.querySelector('.eh-line'); return !l || l.getBoundingClientRect().height < o.getBoundingClientRect().height * 0.6; })), 'settings: chosen option readable (the mark is an underline, not a box over the words)'); await p.keyboard.press('Escape'); await run(2);
    need(await click('Cómo se juega'), 'help button'); await run(2); await shot('ayuda'); need(await visible('.eh-help'), 'help'); await p.keyboard.press('Escape'); await run(2);
    need(await click('Jugar'), 'play button'); await p.waitForFunction('!!asador.shop', null, { timeout: 300000 }); await run(10); await shot('carniceria');
    await p.keyboard.press('f'); await run(200); await p.keyboard.press('Enter'); await run(5); await shot('cuenta'); await p.keyboard.press('Enter');
    await p.waitForFunction('!asador.shop && asador.game && asador.game.phase!=="titulo"', null, { timeout: 300000 }); await run(20); await shot('patio');
    await p.keyboard.press('Escape'); await run(2); await shot('pausa'); need(await visible('.eh-paused'), 'pause menu'); await p.keyboard.press('Escape'); await run(2);
    // everything cooked and on the board, then serve: carrying, the table, the verdict
    await p.evaluate(async () => { const a = asador, g = a.game; let i = 0; for (const c of g.cuts) { c.cooked = true; c.grilled = 200; c.pose.x = 1.0 + (i % 3) * 0.12; c.pose.z = -0.12 + Math.floor(i / 3) * 0.08; c.pose.place = 'tabla'; g.sendPose(c, 'tabla'); c.snap(); i++; } for (let k = 0; k < 10; k++) await a.frame(0.1, false); g.askServe(); for (let k = 0; k < 10; k++) await a.frame(0.1, false); });
    need(await p.evaluate(() => asador.game.phase === 'final'), 'serving'); await p.keyboard.press('Enter'); await run(4); await shot('tabla'); need(await visible('.eh-burbuja.on'), 'spirit level');
    await p.keyboard.down('w'); for (let i = 0; i < 30 && (await p.evaluate(() => asador.game.service?.state === 'lleva')); i++) await run(4); await p.keyboard.up('w');
    for (let i = 0; i < 40 && !(await p.evaluate(() => !!document.querySelector('.eh-paper'))); i++) { await p.keyboard.press(String(1 + (i % 3))); await run(8); }
    await run(10); await shot('veredicto'); need(await visible('.eh-paper'), 'verdict'); need(await p.evaluate(() => document.querySelectorAll('.eh-vgoals li').length === 3), 'requests on the verdict');
    need(await click('Volver al inicio'), 'back to title'); await run(4); await shot('vuelta'); need(await visible('.eh-title'), 'title after the verdict');
    if (save === 'vieja') need(await p.evaluate(() => { const c = JSON.parse(localStorage.getItem('asador.carrera') || '{}'); return Array.isArray(c.goals) && c.best[1] !== undefined && c.runs === 4; }), 'old save kept and extended');
  } catch (e) { faults.push('stopped: ' + e.message.slice(0, 300)); await shot('fallo').catch(() => {}); }
  await p.close();
  try { const { execFileSync } = require('child_process'); execFileSync('python3', ['-c', `
import sys
from PIL import Image, ImageDraw
fs=sys.argv[2:]; n=len(fs); cols=4; rows=(n+cols-1)//cols; im=Image.new('RGB',(cols*480,rows*270))
for i,f in enumerate(fs):
  t=Image.open(f).convert('RGB').resize((480,270)); ImageDraw.Draw(t).text((6,6),f.split('/')[-1],fill=(255,220,90)); im.paste(t,((i%cols)*480,(i//cols)*270))
im.save(sys.argv[1],quality=85)`, `${dir}/${save}_hoja.jpg`, ...shots.map((s) => s[1])]); } catch { /* no PIL: pictures stay one by one */ }
  return faults;
}
(async () => {
  const which = process.argv[2] ?? 'ambas', b = await chromium.launch({ args: ARGS }); let bad = 0;
  for (const s of which === 'ambas' ? ['nueva', 'vieja'] : [which]) { const f = await pass(b, s); console.log(`${s}: ${f.length ? f.length + ' faults' : 'ok'}`); for (const x of [...new Set(f)]) console.log('  ', x); bad += f.length; }
  await b.close(); process.exit(bad ? 1 : 0);
})();
