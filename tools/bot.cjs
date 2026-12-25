// Plays one whole run in a real browser through real mouse and keyboard events: node tools/bot.cjs [prefix] [w] [h] [query]
// SIN_FOTOS=1 skips every picture (fast logic check). Only milestone frames are drawn (software rendering is slow); sim, game, HUD and dialogue run for every step.
const { open } = require('./captura.cjs');
(async () => {
  const [pre = 'bot', w = 960, h = 540, query = 'webgl=1&calidad=baja'] = process.argv.slice(2), t0 = Date.now(), W = +w, H = +h, { b, p } = await open(query, W, H);
  const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', ...a), said = new Set(), hints = new Set(); let real = 0;
  const st = () => p.evaluate(() => { const { game: g, snapshot } = window.asador, s = snapshot(), r = (x) => Math.round(x * 100) / 100; return { phase: g.phase, view: g.view3, min: Math.round(s.simTime / 60), bed: r(s.bed.massUnderGrill), hint: document.querySelector('.eh-hint.on')?.textContent ?? '', cuts: g.cuts.map((c) => ({ id: c.id, kind: c.kind, place: c.pose.place, dn: c.pose.flipped ? 1 : 0, flips: c.flips, cooked: c.cooked, core: r(c.stats.coreC), brown: c.stats.brown.map(r), char: c.stats.char.map(r), melt: r(c.stats.melt), burst: r(c.stats.burst) })) }; });
  const run = async (sec, dt = 0.1) => { real += sec; const t = await p.evaluate(async ([n, dt]) => { const T = []; for (let i = 0; i < n; i++) { await window.asador.frame(dt, false); if (i % 10 === 0) T.push([document.querySelector('.eh-subs.on')?.textContent ?? '', document.querySelector('.eh-hint.on')?.textContent ?? '']); } return T; }, [Math.ceil(sec / dt), dt]); t.forEach(([x, y]) => { if (x) said.add(x); if (y) hints.add(y); }); };
  const shot = async (n, k = 3) => { if (!process.env.SIN_FOTOS) { await p.evaluate(async (k) => { for (let i = 0; i < k; i++) await window.asador.frame(1 / 30); }, k); await p.screenshot({ path: `shots/${pre}_${n}.png`, timeout: 60000 }); } const s = await st(); log(n, s.phase, s.min + ' min', '|', s.hint, '|', s.cuts.map((c) => `${c.kind[0]}${c.kind[1]}${c.id}:${c.place[0]}${c.flips} ${c.core} ${c.brown} ${c.char}${c.burst > 0.05 ? ' b' + c.burst : ''}${c.melt > 0.05 ? ' m' + c.melt : ''}`).join(' · ')); return s; };
  const at = (x, y, z) => p.evaluate(([x, y, z]) => { const c = window.asador.view.camera, v = c.position.clone().set(x, y, z).project(c); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }, [x, y, z]);
  const clip = (q) => [Math.max(2, Math.min(W - 2, q[0])), Math.max(2, Math.min(H - 2, q[1]))];
  const where = (id) => p.evaluate((id) => { const g = window.asador.game, c = g.cuts.find((q) => q.id === id); return [c.sx.x, g.floorOf(c) + c.rest.x + c.spec.thickness * 0.6, c.sz.x]; }, id);
  const point = async (id) => { await p.mouse.move(...clip(await at(...await where(id)))); for (let i = 0; i < 5; i++) { await run(0.2); await p.mouse.move(...clip(await at(...await where(id)))); } await run(0.1); };
  const look = async (v) => { for (let i = 0; i < 3; i++) { const s = (await st()).view; if (s === v) return; await p.keyboard.press(['brasas', 'parrilla', 'tabla'].indexOf(v) > ['brasas', 'parrilla', 'tabla'].indexOf(s) ? 'e' : 'q'); await run(0.9); } };
  const carry = async (id, tx, tz, want) => {
    await look(want === 'parrilla' ? 'tabla' : 'parrilla'); await p.keyboard.press('1'); await run(0.2); await point(id); await p.mouse.down(); await run(0.2); const ok = await p.evaluate((id) => window.asador.game.held?.id === id, id);
    await p.mouse.move(want === 'parrilla' ? W * 0.10 : W * 0.97, H * 0.55, { steps: 3 }); await run(1.2); for (let i = 0; i < 3; i++) { await p.mouse.move(...clip(await at(tx, want === 'parrilla' ? 1.07 : 1.0, tz))); await run(0.4); } await p.mouse.up(); await run(0.5);
    const c = (await st()).cuts.find((q) => q.id === id); if (!ok || c.place !== want) log('LLEVAR', c.kind + id, want, 'FALLO', ok ? '' : '(no la agarró)'); return c.place === want;
  };
  log('abierto'); await shot('titulo'); await p.evaluate(() => [...document.querySelectorAll('#ui button')].find((b) => b.getAttribute('aria-label') === 'Directo al fuego').click()); await run(1.5); let s = await shot('previa');
  // the fire, from nothing
  for (const k of ['d', 'd', 'a', 'a', 'l', 'l', 'l', 'l', 'l', 'p']) { await p.keyboard.press(k); await run(0.4); } await run(4); await shot('fuego'); await look('tabla');
  await p.keyboard.press('3'); for (const c of s.cuts.filter((c) => ['vacio', 'tira', 'molleja', 'matambre'].includes(c.kind))) { await point(c.id); await p.mouse.down(); await run(c.kind === 'vacio' ? 2.6 : 1); await p.mouse.up(); } await shot('salado');
  for (let i = 0; i < 60 && (await p.evaluate(() => window.asador.snapshot().bed.massTotal)) < 4; i++) await run(2); await look('brasas'); await shot('brasas');
  const rake = async () => { await p.keyboard.press('2'); await run(0.8); for (const z of [-0.12, 0.0, 0.12]) { await p.mouse.move(...clip(await at(-0.85, 0.82, z))); await run(0.3); await p.mouse.down(); for (const x of [-0.6, -0.4, -0.2, 0, 0.2]) { await p.mouse.move(...clip(await at(x, 0.82, z))); await run(0.25); } await p.mouse.up(); await run(0.1); } }; for (let i = 0; i < 5 && (await st()).bed < 2.6; i++) await rake(); await shot('arrastradas'); log('fuego listo a los', real.toFixed(0), 's');
  // big things first, small ones when the first side is done
  const SPOT = { vacio: [0.02, -0.12], tira: [0.02, 0.10], matambre: [0.1, 0.1], chorizo: [0.40, 0.05], morcilla: [0.36, 0.2], molleja: [-0.3, 0.2], provoleta: [0.45, -0.2] }, LATE = { chorizo: 60, morcilla: 110, molleja: 60, provoleta: 100 }, READY = { vacio: 56, tira: 60, matambre: 64, chorizo: 72, morcilla: 58, molleja: 72 };
  const start = real; let n = 0, miss = 0;
  for (let i = 0; i < 400 && real - start < 520; i++) {
    s = await st(); if (s.cuts.every((c) => c.place === 'tabla' && c.cooked)) break; let did = false;
    for (const c of s.cuts) {
      if (c.place === 'tabla' && !c.cooked && real - start >= (LATE[c.kind] ?? 0)) { await carry(c.id, ...SPOT[c.kind], 'parrilla'); did = true; if (++n === s.cuts.length) await shot('llena'); break; }
      if (c.place !== 'parrilla') continue; const up = 1 - c.dn, done = c.kind === 'provoleta' ? c.melt > 0.6 : c.core > READY[c.kind] && c.flips > 0;
      if (done || Math.min(...c.char) > 0.3) { await carry(c.id, ['vacio', 'matambre'].includes(c.kind) ? 1.02 : 1.44, 0.05, 'tabla'); did = true; break; }
      if (c.kind !== 'provoleta' && (c.brown[c.dn] > 0.45 && c.brown[up] < 0.35 || c.flips === 0 && c.core > READY[c.kind] - 14 && c.brown[c.dn] > 0.2 || c.flips === 0 && c.core > READY[c.kind] || c.char[c.dn] > 0.1)) { await look('parrilla'); await p.keyboard.press('1'); await point(c.id); const e = await p.evaluate(() => window.asador.game.hover?.id ?? -1); if (e !== c.id && miss++ < 6) log('APUNTAR', c.kind + c.id, 'da', e, await p.evaluate((q) => { const g = window.asador.game, el = document.elementFromPoint(q[0], q[1]); return `${el?.tagName}.${el?.className} mx ${g.mx.toFixed(2)} my ${g.my.toFixed(2)} held ${g.held?.id}`; }, clip(await at(...await where(c.id))))); await p.keyboard.press('f'); await run(0.8); did = true; break; }
    }
    if (!did) { await look('parrilla'); if (s.bed < 1.9 && s.cuts.some((c) => c.place === 'parrilla')) { await rake(); await p.keyboard.press('l'); await p.keyboard.press('1'); await look('parrilla'); } await run(2); }
    if (i === 45) await shot('mitad');
  }
  await shot('lista'); await run(20); await look('tabla'); await p.keyboard.press('6'); await run(0.4); const big = s.cuts.find((c) => c.kind === 'vacio') ?? s.cuts[0]; await point(big.id); await p.mouse.down(); await run(0.2); await p.mouse.up(); await new Promise((r) => setTimeout(r, 300)); await run(2.5); await shot('corte', 5);
  await p.keyboard.press('Enter'); await run(0.6); await p.keyboard.press('Enter'); await p.mouse.move(W / 2, H / 2);
  // carry the board: hold W and keep it level with the mouse, a little late, the way a person does; then serve what each guest likes best
  await p.keyboard.down('w'); const sv = () => p.evaluate(() => { const v = window.asador.game.service; return v && { st: v.state, roll: v.roll.x, pitch: v.pitch.x, opts: v.opts.map((o) => o.key), who: v.speaking, lost: v.lost, served: v.served.map((q) => q.name + ' ' + q.score) }; });
  let mx = 0, my = 0; for (let i = 0; i < 60; i++) { const v = await sv(); if (!v || v.st !== 'lleva') break; if (i === 20) await shot('tabla'); mx += (Math.max(-1, Math.min(1, mx + v.roll * 5)) - mx) * 0.7; my += (Math.max(-1, Math.min(1, my + v.pitch * 5)) - my) * 0.7; await p.mouse.move(W / 2 * (1 + mx), H / 2 * (1 + my)); await run(0.1, 0.033); }
  await p.keyboard.up('w'); for (let i = 0; i < 40; i++) { const v = await sv(); if (!v || v.st === 'listo') break; if (v.opts.length) { await p.keyboard.press(String(1 + i % v.opts.length)); if (v.served.length === 3) await shot('mesa'); } await run(0.7); }
  log('mesa', JSON.stringify(await sv())); log('eventos', JSON.stringify(await p.evaluate(() => ({ hubo: window.asador.game.events?.log, perdidas: window.asador.game.gone.map((c) => c.kind) }))));
  await run(4); await shot('veredicto'); log('segundos de juego', real.toFixed(0)); console.log(await p.evaluate(() => document.querySelector('.eh-paper')?.innerText.replace(/\n+/g, ' / ') + ' ' + [...document.querySelectorAll('.eh-paper [aria-label]')].map((e) => e.getAttribute('aria-label')).join(' / ')));
  console.log('pistas:'); hints.forEach((x) => console.log('  ', x)); console.log('dichos:', said.size); await b.close();
})().catch((e) => { console.error('BOT FALLO', e.message.slice(0, 600)); process.exit(1); });
