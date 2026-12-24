// Plays one whole run in a real browser through real mouse and keyboard events: node tools/bot.cjs [prefix] [w] [h] [query]
// SIN_FOTOS=1 skips every picture (fast logic check). Only milestone frames are drawn (software rendering is slow); sim, game, HUD and dialogue run for every step.
const { open } = require('./captura.cjs');
(async () => {
  const [pre = 'bot', w = 960, h = 540, query = 'webgl=1&calidad=baja'] = process.argv.slice(2), t0 = Date.now(), W = +w, H = +h, { b, p } = await open(query, W, H);
  const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...a), said = new Set();
  const st = () => p.evaluate(() => { const { game: g, snapshot } = window.asador, s = snapshot(), r = (x) => Math.round(x * 100) / 100; return { phase: g.phase, place: g.pose.place, flipped: g.pose.flipped, view: g.view3, sim: r(s.simTime), core: r(s.meat.coreC), brown: s.meat.brown.map(r), char: s.meat.char.map(r), salt: r(s.meat.saltG), hint: document.querySelector('.eh-hint')?.textContent, text: document.querySelector('#ui').innerText.replace(/\s+/g, ' ').slice(0, 400) }; });
  const run = async (sec, dt = 0.1) => { const t = await p.evaluate(async ([n, dt]) => { const T = []; for (let i = 0; i < n; i++) { await window.asador.frame(dt, false); if (i % 10 === 0) T.push(document.querySelector('.eh-subs')?.textContent ?? ''); } return T; }, [Math.ceil(sec / dt), dt]); t.filter(Boolean).forEach((x) => said.add(x)); };
  const shot = async (n, k = 3) => { if (process.env.SIN_FOTOS) { const s = await st(); log(n, JSON.stringify(s)); return s; } await p.evaluate(async (k) => { for (let i = 0; i < k; i++) await window.asador.frame(1 / 30); }, k); await p.screenshot({ path: `shots/${pre}_${n}.png`, timeout: 60000 }); const s = await st(); log(n, JSON.stringify(s)); return s; };
  const at = (x, y, z) => p.evaluate(([x, y, z]) => { const c = window.asador.view.camera, v = c.position.clone().set(x, y, z).project(c); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }, [x, y, z]);
  const meat = () => p.evaluate(() => { const g = window.asador.game; return [g.sx.x, g.meatY + 0.02, g.sz.x]; });
  const until = async (f, max, step = 2) => { let t = 0, s; do { await run(step); t += step; s = await st(); } while (!f(s) && t < max); log(f(s) ? 'ok' : 'TIMEOUT', t + 's', JSON.stringify(s)); return s; };
  log('abierto'); await shot('titulo');
  await p.getByRole('button').first().click(); await run(1.5); await shot('previa');
  // salt
  await p.keyboard.press('3'); let m = await meat(); for (const dx of [-0.12, -0.04, 0.05, 0.13]) { await p.mouse.move(...await at(m[0] + dx, m[1], m[2])); await run(0.4); await p.mouse.down(); await run(0.7); await p.mouse.up(); } log('salado', JSON.stringify(await st()));
  // carry to the grill: walk the pointer left until the view changes, then drop
  const carry = async (tx, tz, want) => { await p.keyboard.press('1'); await run(0.5); m = await meat(); await p.mouse.move(...await at(...m)); await run(0.4); await p.mouse.down(); await run(0.3); await p.mouse.move(want === 'parrilla' ? W * 0.10 : W * 0.97, H * 0.55, { steps: 4 }); await run(1.6); for (let i = 0; i < 4; i++) { const q = await at(tx, m[1], tz); await p.mouse.move(Math.max(2, Math.min(W - 2, q[0])), Math.max(2, Math.min(H - 2, q[1]))); await run(0.6); } await p.mouse.up(); await run(0.8); const s = await st(); log('soltado', want, s.place === want ? 'ok' : 'FALLO', JSON.stringify(s)); return s; };
  await carry(0.05, 0.02, 'parrilla'); await shot('puesta');
  await until((s) => /dala vuelta/i.test(s.hint ?? '') || s.brown[0] > 0.62 || s.brown[1] > 0.62, 200); await p.keyboard.press('f'); await run(1); const f = await shot('vuelta'); log('dado vuelta', f.flipped ? 'ok' : 'FALLO');
  await until((s) => s.core > 57, 260); await shot('lista'); await carry(1.05, 0.05, 'tabla');
  await until((s) => /cuchillo/i.test(s.hint ?? s.text), 60); await p.keyboard.press('6'); await run(0.6); m = await meat(); await p.mouse.move(...await at(m[0] + 0.02, m[1], m[2])); await run(0.5); await p.mouse.down(); await run(0.2); await p.mouse.up(); await new Promise((r) => setTimeout(r, 300)); await run(2.5); await shot('corte', 5);
  await p.keyboard.press('Enter'); await run(3); await shot('veredicto'); log('subtitulos distintos', said.size); [...said].slice(0, 12).forEach((x) => console.log('  ', x)); await b.close();
})().catch((e) => { console.error('BOT FALLO', e.message.slice(0, 600)); process.exit(1); });
