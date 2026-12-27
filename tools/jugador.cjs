// Plays like four different people, through real mouse and keyboard events, from the title to the verdict.
// node tools/jugador.cjs <level 1..5> <bueno|descuidado|lento|raro> [directo] [query]      PORT=5330 FOTOS=1 (draws milestones into shots/)
// The good player only knows what the screen says: it obeys the hint line. Prints a JSON row at the end (score, seconds, errors, events, hints that would not go away).
const { chromium } = require('playwright'), fs = require('fs'); const PORT = process.env.PORT || 5330, FOTOS = !!process.env.FOTOS, SEED = process.env.SEMILLA || 7;
const ARGS = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'];
exports.jugar = async (level, style, { direct = false, query = '', W = 1280, H = 720, page = null } = {}) => {
  const t0 = Date.now(), tag = `${style}${level}${direct ? 'd' : ''}`, log = (...a) => console.log(`[${tag} ${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a), errors = [], acts = [], hints = new Map(), said = new Set(); let real = 0;
  const b = page ? null : await chromium.launch({ args: ARGS }), p = page ?? await b.newPage({ viewport: { width: W, height: H } });
  p.removeAllListeners('pageerror'); p.removeAllListeners('console'); p.on('pageerror', (e) => { errors.push(e.message); log('[pageerror]', e.stack?.slice(0, 500)); }); p.on('console', (m) => { if (m.type() === 'error' && !/No stack defined/.test(m.text())) { errors.push(m.text().slice(0, 200)); log('[error]', m.text().slice(0, 300)); } });
  if (!page) { await p.goto(`http://localhost:${PORT}/?captura=1&webgl=1&calidad=baja&semilla=${SEED}&nivel=${process.env.ABIERTO || level}&${query}`); await p.waitForFunction('window.listo===true', null, { timeout: 400000 }); }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), key = async (k, sec = 0.3) => { await p.keyboard.press(k); if (sec) await run(sec); };
  const st = () => p.evaluate(() => { const g = asador.game, s = asador.snapshot(), r = (x) => Math.round(x * 100) / 100, v = g.service; return { phase: g.phase, view: g.view3, tool: g.tool, min: Math.round(s.simTime / 60), bed: r(s.bed.massUnderGrill), total: r(s.bed.massTotal), burning: s.bed.logsBurning, h: r(g.grillH), hint: document.querySelector('.eh-hint.on')?.textContent ?? '', held: g.held?.id ?? -1, ev: g.events?.active ?? null, serve: !document.querySelector('.eh-serve')?.hidden, flare: Math.max(0, ...s.flares.map((f) => f.s)), hunger: r(g.hunger), sv: v && { st: v.state, roll: v.roll.x, pitch: v.pitch.x, lost: v.lost, opts: v.opts.map((o) => ({ key: o.key, kind: o.kind, point: o.point, left: o.left })), who: v.speaking, ask: document.querySelector('.eh-order p')?.textContent ?? '' }, cuts: g.cuts.map((c) => ({ id: c.id, kind: c.kind, place: c.pose.place, dn: c.pose.flipped ? 1 : 0, flips: c.flips, cooked: c.cooked, core: r(c.stats.coreC), peak: r(c.peak), brown: c.stats.brown.map(r), char: c.stats.char.map(r), melt: r(c.stats.melt), salt: r(c.saltedG), kg: r(c.spec.massKg), th: c.spec.thickness, x: r(c.pose.x), z: r(c.pose.z) })) }; });
  const run = async (sec, dt = 0.1) => { if (sec <= 0) return; real += sec; const T = await p.evaluate(async ([n, dt]) => { const T = []; for (let i = 0; i < n; i++) { await asador.frame(dt, false); if (i % 5 === 0) T.push([document.querySelector('.eh-subs.on')?.textContent ?? '', document.querySelector('.eh-hint.on')?.textContent ?? '']); } return T; }, [Math.ceil(sec / dt), dt]); for (const [x, y] of T) { if (x) said.add(x); if (y) hints.set(y, (hints.get(y) ?? 0) + dt * 5); } };
  const shot = async (n, k = 3) => { if (!FOTOS) return; await p.evaluate(async (k) => { for (let i = 0; i < k; i++) await asador.frame(1 / 30); }, k); await p.screenshot({ path: `shots/j_${tag}_${n}.png`, timeout: 120000 }); log('foto', n); };
  const line = (s) => s.cuts.map((c) => `${c.kind.slice(0, 3)}${c.id}:${c.place[0]}${c.flips} ${c.core} ${c.brown} ${c.char}`).join(' · ');
  const clip = (q) => [Math.max(2, Math.min(W - 2, q[0])), Math.max(2, Math.min(H - 2, q[1]))];
  const at = (x, y, z) => p.evaluate(([x, y, z]) => { const c = asador.view.camera, v = c.position.clone().set(x, y, z).project(c); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; }, [x, y, z]);
  const where = (id) => p.evaluate((id) => { const g = asador.game, c = g.cuts.find((q) => q.id === id); return c ? [c.sx.x, g.floorOf(c) + c.rest.x + c.spec.thickness * 0.6, c.sz.x] : [0, 1, 0]; }, id);
  const point = async (id, n = 4) => { for (let i = 0; i < n; i++) { await p.mouse.move(...clip(await at(...await where(id)))); await run(0.2); } return (await p.evaluate(() => asador.game.hover?.id ?? -1)) === id; };
  const VS = ['brasas', 'parrilla', 'tabla'], look = async (v) => { for (let i = 0; i < 3; i++) { const s = (await st()).view; if (s === v) return; await key(VS.indexOf(v) > VS.indexOf(s) ? 'e' : 'q', 0.9); } };
  const carry = async (id, tx, tz, want) => {
    await look(want === 'parrilla' ? 'tabla' : 'parrilla'); await key('1', 0.2); await point(id); await p.mouse.down(); await run(0.3); const got = (await st()).held === id;
    await p.mouse.move(want === 'parrilla' ? W * 0.10 : W * 0.97, H * 0.55, { steps: 4 }); await run(1.2); for (let i = 0; i < 4; i++) { await p.mouse.move(...clip(await at(tx, want === 'parrilla' ? 1.07 : 1.0, tz))); await run(0.4); } await p.mouse.up(); await run(0.4);
    const s = await st(), c = s.cuts.find((q) => q.id === id), ok = c?.place === want; if (!ok) { acts.push(`llevar ${c?.kind}${id} a ${want}: ${got ? 'no quedó' : 'no la agarró'} (${s.hint})`); } return ok;
  };
  const flip = async (id) => { await look('parrilla'); await key('1', 0.1); const ok = await point(id); await key('f', 0.8); return ok; };
  const rake = async () => { await key('2', 0.8); for (const z of [-0.2, -0.07, 0.06, 0.18]) { await p.mouse.move(...clip(await at(-1, 0.82, z))); await run(0.3); await p.mouse.down(); for (const x of [-0.8, -0.6, -0.4, -0.2, 0, 0.2]) { await p.mouse.move(...clip(await at(x, 0.82, z))); await run(0.25); } await p.mouse.up(); await run(0.1); } };
  const wheel = async (up, n) => { await look('parrilla'); await p.mouse.move(W / 2, H / 2); for (let i = 0; i < n; i++) { await p.mouse.wheel(0, up ? -100 : 100); await run(0.06, 0.03); } };
  const click = (name) => p.evaluate((n) => { const b = [...document.querySelectorAll('#ui button')].find((b) => b.getAttribute('aria-label') === n && b.offsetParent); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, name).then(async (q) => { if (!q) { acts.push('no hay botón ' + name); return false; } await p.mouse.click(...q); return true; });

  /* ------------------------------------------------ the butcher */
  const talk = async (...ids) => { for (const id of ids) { const i = await p.evaluate((id) => asador.shop.core.choices().findIndex((c) => c.id === id), id); if (i < 0) { acts.push('charla sin ' + id); return false; } await p.keyboard.press(String(i + 1)); await wait(30); await p.evaluate(async () => { for (let i = 0; i < 25; i++) await asador.frame(1 / 15, false); }); } return true; };
  const shopRun = (n) => p.evaluate(async (n) => { for (let i = 0; i < n; i++) await asador.frame(1 / 15, false); }, n), bag = () => p.evaluate(() => { const c = asador.shop.core, b = c.basket; return { kg: b.meatKg, left: b.left, size: b.size, need: c.guests, list: c.list.map((w) => [w.text, w.ok(b)]), hint: asador.shop.flow.hint().text }; });
  const shopping = async () => {
    if (!await click('Jugar')) return; await p.waitForFunction('!!asador.shop', null, { timeout: 300000 }); await shopRun(10); await shot('tienda', 2);
    if (style === 'bueno' || style === 'lento') {
      await p.keyboard.press('t'); await shopRun(20); await talk('cuenta'); const word = await p.evaluate(() => asador.shop.core.log.at(-1).text); log('Cacho:', word); await p.keyboard.press('Escape'); await shopRun(5); await p.keyboard.press('f'); await shopRun(120); const m = /(\d+),(\d) kilos/.exec(word); const want = m ? +(m[1] + '.' + m[2]) : 0; log('bolsa', JSON.stringify(await bag()));
      // buys by the kilo until what he said, or until the money ends
      for (let i = 0; i < 6; i++) { const g = await bag(); if (!want || g.kg >= want * 0.9 || g.left < 9000) break; await p.keyboard.press('t'); await shopRun(10); const cut = ['k:vacio', 'k:tira', 'k:chorizo', 'k:vacio', 'k:tira', 'k:morcilla'][i], ok = cut === 'k:chorizo' || cut === 'k:morcilla' ? await talk('corte', cut, 'n:4', 'si') : await talk('corte', cut, 'kg:' + (g.left > 40000 ? 2 : 1), 'g:medio', 'si'); await p.keyboard.press('Escape'); await shopRun(20); if (!ok) break; }
    } else if (style === 'descuidado') { await p.keyboard.press('t'); await shopRun(10); await talk('corte', 'k:chorizo', 'n:2', 'si'); await p.keyboard.press('Escape'); await shopRun(20); }
    else { for (const k of 'qeqelbbzx9fffbt12345t'.split('')) { await p.keyboard.press(k); await shopRun(3); } for (let i = 0; i < 25; i++) { await p.mouse.click(Math.random() * W, Math.random() * H); await shopRun(3); } await p.setViewportSize({ width: 900, height: 700 }); await shopRun(3); await p.setViewportSize({ width: W, height: H }); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); }
    await shopRun(40); const g = await bag(); log('compra', JSON.stringify(g)); acts.push(`compró ${g.kg.toFixed(1)} kg`); await shot('bolsa', 2);
    for (let i = 0; i < 6 && !(await p.evaluate(() => asador.shop?.flow.paid)); i++) { await p.keyboard.press('Enter'); await shopRun(15); if (await p.evaluate(() => asador.shop?.core.node === 'salida')) { await shot('te_falta', 2); await p.keyboard.press('1'); await shopRun(15); } } await shot('cuenta', 2); await p.keyboard.press('Enter'); await p.waitForFunction('!asador.shop && asador.game.phase!=="titulo"', null, { timeout: 120000 });
  };

  /* ------------------------------------------------ the fire, by what the hint says */
  const fire = async () => {
    const lazy = style === 'lento' ? 25 : 0; let last = '', same = 0; await run(1);
    for (let i = 0; i < 400; i++) {
      const s = await st(), t = s.hint; if (i === 2) await shot('fuego'); same = t === last ? same + 1 : 0; last = t; if (same === 60) acts.push(`pista pegada: ${t}`); if (s.phase !== 'previa') return;
      const k = /\((D|A|L|P)\)/.exec(t); if (lazy && !same) await run(lazy);
      if (k) { await key(k[1].toLowerCase(), 0.8); continue; }
      if (/tabla \(E\) y salá/.test(t) || /sal \(3\)/.test(t)) { if (style === 'descuidado') { await run(5); if (/O arrancá directo/.test(t)) return; continue; } await look('tabla'); await key('3', 0.3); const c = s.cuts.find((q) => t.includes(NOM[q.kind]) && !q.cooked && q.salt * 3 / Math.max(0.4, q.kg) <= 10) ?? s.cuts.find((q) => SALT.includes(q.kind) && q.salt * 3 / Math.max(0.4, q.kg) <= 10); if (!c) { await run(1); continue; } await point(c.id, 3); await p.mouse.down(); for (let j = 0; j < 8; j++) { await run(0.4); const h = (await st()).hint; if (/tapa del salero/.test(h)) { acts.push('se salió la tapa'); break; } const q = (await st()).cuts.find((q) => q.id === c.id); if (q.salt * 3 / Math.max(0.4, q.kg) > 10) break; } await p.mouse.up(); await run(2.4); continue; }
      if (/pala \(2\)/.test(t)) { await rake(); continue; }
      if (/pinza \(1\)/.test(t)) return;
      await run(3);
    } acts.push('el fuego no llegó nunca'); };
  const NOM = { vacio: 'vacío', tira: 'tira', matambre: 'matambre', chorizo: 'chorizo', morcilla: 'morcilla', molleja: 'molleja', provoleta: 'provoleta' }, SALT = ['vacio', 'tira', 'matambre', 'molleja'], BIG = ['vacio', 'tira', 'matambre'];
  /* ------------------------------------------------ cooking */
  const SLOTS = [[0.02, -0.14], [0.02, 0.10], [0.36, -0.10], [-0.26, -0.05], [0.30, 0.16], [-0.25, 0.2], [0.45, 0.05], [0.12, 0.2], [-0.35, 0.1], [0.4, 0.22]];
  const cook = async () => {
    const start = real, lazy = style === 'lento' ? 20 : 0, LIMIT = style === 'lento' ? 1800 : 1300; let slot = 0, full = 0, n = 0, chori = 0, handled = '', stuck = '', stuckN = 0; await shot('arranque');
    for (let i = 0; i < 700 && real - start < LIMIT; i++) {
      const s = await st(), t = s.hint, on = s.cuts.filter((c) => c.place === 'parrilla'), raw = s.cuts.filter((c) => c.place === 'tabla' && !c.cooked); if (s.phase === 'final') return; if (!on.length && !raw.length) break; const sec = real - start;
      if (++n % 40 === 0) log(`${sec.toFixed(0)}s`, 'bajo', s.bed, 'tot', s.total, 'h', s.h, '|', t, '|', line(s)); if (n === 12) await shot('cocinando'); if (n === 60) await shot('mitad');
      if (t && t === stuck) { if (++stuckN === 25) acts.push(`pista que no se va obedeciéndola: ${t}`); } else { stuck = t; stuckN = 0; }
      if (lazy && t && t !== handled) { handled = t; await run(lazy); continue; }
      if (/Se va rodando/.test(t) && s.ev === 'rueda') { const c = on.filter((q) => ['chorizo', 'morcilla'].includes(q.kind)).sort((a, b) => b.z - a.z)[0]; await key('1', 0.05); await p.mouse.move(...clip(await at(...await where(c.id)))); await run(0.1); await p.mouse.move(...clip(await at(...await where(c.id)))); await run(0.1, 0.05); await p.mouse.down(); await run(0.3); const ok = (await st()).held === c.id; await p.mouse.move(...clip(await at(c.x, 1.07, 0))); await run(0.5); await p.mouse.up(); await run(0.3); acts.push('rodó: ' + (ok ? 'lo salvó' : 'no llegó')); continue; }
      if (/cerca de la tabla/.test(t) && s.ev === 'manoteo') { await look('tabla'); await run(1); acts.push('manoteo: miró'); continue; }
      if (/prendió la grasa/.test(t)) { await wheel(true, 4); await run(2); acts.push('llamarada: subió'); if ((await st()).flare < 0.3) await wheel(false, 3); continue; }
      const named = (l) => l.filter((q) => t.toLowerCase().includes(NOM[q.kind])); let c;
      if (/arrastra(lo|la) a la derecha|saca(lo|la) ya/.test(t) && (c = named(on).sort((a, b) => b.peak - a.peak)[0])) { await carry(c.id, BIG.includes(c.kind) ? 1.02 : 1.44, 0.05, 'tabla'); continue; }
      if (/apretá C/.test(t)) { const q = s.cuts.find((q) => q.kind === 'chorizo' && q.place === 'tabla' && q.cooked); if (q) { await look('tabla'); await point(q.id); await key('c', 0.5); chori++; await look('parrilla'); continue; } }
      if (/apretá F|vuelta con F/.test(t) && (c = named(on).filter((q) => q.flips === 0 || q.brown[q.dn] > 0.4 || q.char[q.dn] > 0.2).sort((a, b) => b.char[b.dn] + b.brown[b.dn] - a.char[a.dn] - a.brown[a.dn])[0])) { if (!await flip(c.id)) acts.push('no pudo apuntarle a ' + c.kind); continue; }
      if (/bajá la parrilla|bajá un poco la parrilla/.test(t) && s.h > 0.13) { await wheel(false, 3); await run(4); continue; }
      if (/\(L\)/.test(t)) { const m = /\((D|A|L|P)\)/.exec(t); await key((m ? m[1] : 'l').toLowerCase(), 0.8); if (m && m[1] === 'L') { await key('l', 0.4); await run(6); } continue; } if (/\((D|A|P)\)/.test(t)) { await key(/\((D|A|P)\)/.exec(t)[1].toLowerCase(), 0.8); continue; }
      if (/pala \(2\)/.test(t)) { await rake(); await look('parrilla'); await key('1'); continue; }
      // a person feeds the fire before the hint has to say so
      if (s.total < 2.2 && s.burning < 1 && sec > 60) { await look('brasas'); await key('l', 0.4); await key('l', 0.4); await look('parrilla'); continue; }
      if (s.bed < 1.9 && s.total - s.bed > 0.7) { await rake(); await key('1'); await look('parrilla'); continue; }
      const bigs = raw.filter((q) => BIG.includes(q.kind)), smalls = raw.filter((q) => !BIG.includes(q.kind)), wantNow = bigs[0] ?? (sec > 70 || !on.length ? smalls[0] : null);
      if (wantNow && full < 14) { const p0 = SLOTS[slot++ % SLOTS.length]; if (!await carry(wantNow.id, ...p0, 'parrilla')) full++; else full = 0; if (raw.length === 1) await shot('llena'); continue; }
      full = Math.max(0, full - 0.25); await look('parrilla'); await run(2);
    }
    if (real - start >= LIMIT) acts.push('no terminó de cocinar en ' + LIMIT + ' s'); log('cocido en', (real - start).toFixed(0), 's', line(await st()));
  };
  const careless = async () => {
    const start = real; for (const c of (await st()).cuts) { for (let k = 0; k < 3; k++) if (await carry(c.id, ...SLOTS[(c.id + k * 3) % SLOTS.length], 'parrilla')) break; } await shot('todo_junto'); await run(200); await shot('abandono'); log('volvió', (await st()).hint, line(await st()));
    for (let i = 0; i < 6; i++) { await look('parrilla'); await key('g', 4); await run(90); } const s = await st(); log('se acuerda', s.hint, line(s)); await shot('quemado'); let tries = 0; for (const c of s.cuts.filter((q) => q.place === 'parrilla').slice(0, -1)) { await carry(c.id, 1.1, 0.05, 'tabla'); if (++tries > 12) break; } void start;
  };
  /* ------------------------------------------------ table */
  const cutIt = async () => { await run(style === 'bueno' ? 22 : 1); const s = await st(), c = s.cuts.filter((q) => q.cooked && BIG.includes(q.kind))[0]; await look('tabla'); if (c) { await key('6', 0.4); await point(c.id); await p.mouse.down(); await run(0.2); await p.mouse.up(); await wait(400); await run(2.5); await shot('corte', 5); } };
  const serve = async () => {
    for (let i = 0; i < 5 && (await st()).phase !== 'final'; i++) { await key('Enter', 0.8); log('servir:', (await st()).hint); } if ((await st()).phase !== 'final') { acts.push('no pudo servir: ' + (await st()).hint); return; }
    await p.mouse.move(W / 2, H / 2); await run(0.5); await shot('tabla_en_mano'); await p.keyboard.down('w'); let mx = 0, my = 0; const t1 = real;
    for (let i = 0; i < 300; i++) { const v = (await st()).sv; if (!v || v.st !== 'lleva') break; if (style === 'descuidado') { mx = 0.9; my = 0.4; } else { mx += (Math.max(-1, Math.min(1, mx + v.roll * 5)) - mx) * 0.7; my += (Math.max(-1, Math.min(1, my + v.pitch * 5)) - my) * 0.7; } if (style === 'lento' && i % 10 === 5) { await p.keyboard.up('w'); await run(2); await p.keyboard.down('w'); } await p.mouse.move(W / 2 * (1 + mx), H / 2 * (1 + my)); await run(0.1, 0.033); }
    await p.keyboard.up('w'); log('caminó', (real - t1).toFixed(0), 's, cayeron', (await st()).sv?.lost); let served = 0;
    for (let i = 0; i < 80; i++) { const s = await st(), v = s.sv; if (!v || v.st === 'listo') break; if (v.opts.length) { if (served === 1) await shot('mesa'); let k = 0; if (style !== 'descuidado') { const a = v.ask.toLowerCase(), want = [[/chori/, 'chorizo'], [/costilla|tira/, 'tira'], [/bland|suave/, 'molleja'], [/achura/, 'molleja'], [/jugoso/, 'jugoso'], [/bien cocid/, 'cocido'], [/a punto/, 'punto']].filter(([r]) => r.test(a)).map((q) => q[1]); k = v.opts.map((o, i) => [want.reduce((t, w) => t + (o.kind === w || o.point === w ? 1 : 0), 0) - i * 0.01, i]).sort((x, y) => y[0] - x[0])[0][1]; } await key(String(k + 1), 0.3); served++; } await run(style === 'lento' ? 5 : 0.7); }
  };
  /* ------------------------------------------------ someone who touches everything */
  const odd = async () => {
    const R = (a) => a[Math.floor(Math.random() * a.length)], K = ['1', '2', '3', '4', '5', '6', 'q', 'e', 'f', 'g', 'c', 'd', 'a', 'l', 'p', 'w', 's', 'Enter', 'Escape', 'Tab', ' ', 'ArrowUp', 'ArrowLeft', 'z', 'x', '7', '0', 'b', 'Delete']; let restarts = 0;
    for (let i = 0; i < 420; i++) {
      const r = Math.random(); if (r < 0.55) await key(R(K), 0.15); else if (r < 0.75) await p.mouse.click(Math.random() * W, Math.random() * H, { button: Math.random() < 0.25 ? 'right' : 'left' }); else if (r < 0.85) { await p.mouse.move(Math.random() * W, Math.random() * H); await p.mouse.down(); await run(0.4); await p.mouse.move(Math.random() * W, Math.random() * H, { steps: 3 }); await run(0.4); if (Math.random() < 0.4) { await p.evaluate(() => dispatchEvent(new Event('blur'))); acts.push('alt-tab llevando'); } if (Math.random() < 0.4) { await key('Escape', 0); await wait(100); await key('Escape', 0); } await p.mouse.up(); }
      else if (r < 0.89) { await p.setViewportSize(R([{ width: 700, height: 900 }, { width: 1280, height: 720 }, { width: 480, height: 320 }, { width: 1920, height: 600 }])); await run(0.2); await p.setViewportSize({ width: W, height: H }); } else await p.mouse.wheel(0, R([-300, 300]));
      await run(0.3); const bad = await p.evaluate(() => { const g = asador.game, e = []; for (const c of g.cuts) { for (const [k, v] of Object.entries({ x: c.pose.x, z: c.pose.z, sx: c.sx.x, core: c.stats.coreC, lift: c.lift.x })) if (!Number.isFinite(v)) e.push(k + ' NaN ' + c.kind); if (c.pose.place === 'aire' && c !== g.held && c.flipT < 0) e.push('pieza en el aire ' + c.kind); } const scr = document.querySelector('.eh')?.dataset.screen; return { e, scr, paused: g.paused, hudPaused: document.querySelector('.eh')?.hasAttribute('data-paused'), shop: !!asador.shop, phase: g.phase }; });
      if (bad.e.length && errors.length < 20) errors.push(...bad.e); if (bad.scr === 'play' && !!bad.hudPaused !== bad.paused && !bad.shop) { errors.push('pausa desincronizada en el paso ' + i); await wait(200); }
      if (bad.hudPaused && Math.random() < 0.5) { await wait(420); await key('Escape', 0); await wait(100); } if (bad.shop) { acts.push('volvió a la carnicería en el paso ' + i); break; } void restarts;
    }
    if (await p.evaluate(() => document.querySelector('.eh')?.hasAttribute('data-paused'))) { await wait(420); await p.evaluate(() => [...document.querySelectorAll('#ui button')].find((b) => b.getAttribute('aria-label') === 'Seguir')?.click()); }
  };
  const helpers = { p, st, run, key, shot, click, look, carry, flip, rake, point, wheel, wait, log, W, H, errors, acts, at, clip }; if (process.env.SOLO_ABRIR || page === 'x') return helpers;
  if (page || process.env.ABIERTO) { await wait(450); await click('Elegir asado'); await wait(200); await shot('niveles'); const q = await p.evaluate((i) => { const r = document.querySelectorAll('.eh-level')[i].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, level - 1); await p.mouse.click(...q); await wait(450); }
  log('título', await p.evaluate(() => document.querySelector('.eh-now')?.textContent)); await shot('titulo'); if (direct) { await click('Directo al fuego'); await run(1); } else await shopping();
  log('patio', (await st()).cuts.map((c) => c.kind + ' ' + c.kg).join(', ')); await shot('patio');
  if (style === 'raro') { await odd(); if (!await p.evaluate(() => !!asador.shop)) { log('estado', JSON.stringify(await st()).slice(0, 900)); } }
  else { await fire(); log('fuego listo a los', real.toFixed(0)); if (style === 'descuidado') await careless(); else await cook(); await shot('en_tabla'); if (style !== 'descuidado') await cutIt(); await serve(); await run(4); await wait(300); await run(1); await shot('veredicto'); }
  const paper = await p.evaluate(() => { const e = document.querySelector('.eh-paper'); return e && { total: e.querySelector('.eh-total')?.getAttribute('aria-label'), items: [...e.querySelectorAll('li')].map((l) => l.getAttribute('aria-label')), frase: e.querySelector('blockquote')?.innerText, news: e.querySelector('.eh-news')?.innerText }; });
  const ev = await p.evaluate(() => ({ hubo: asador.game.events?.log ?? [], perdidas: asador.game.gone.map((c) => c.kind), choris: asador.game.choris.length, final: Object.assign({}, asador.game.service && { mesa: asador.game.service.served.map((q) => `${q.name} ${q.score}`), cayeron: asador.game.service.lost }), realT: asador.game.realT }));
  const long = [...hints].filter(([, s]) => s > 45).map(([t, s]) => `${s.toFixed(0)}s ${t}`), row = { level, style, direct, nota: paper?.total ?? null, segundos: Math.round(real), errores: errors.length, items: paper?.items, frase: paper?.frase, news: paper?.news, eventos: ev, acts, largas: long, lista: [...hints.keys()] }; log('FIN', JSON.stringify(row, null, 1)); fs.appendFileSync('shots/jugador.jsonl', JSON.stringify(row) + '\n');
  if (!page) await b.close(); return row;
};
/** Several runs in one page (loading is the slow part): "1:bueno,3:descuidado:d" goes back to the title from the verdict or the pause and picks the next table there. */
exports.campania = async (list, opts = {}) => {
  const b = await chromium.launch({ args: ARGS }), p = await b.newPage({ viewport: { width: 1280, height: 720 } }), rows = []; await p.goto(`http://localhost:${PORT}/?captura=1&webgl=1&calidad=baja&semilla=${SEED}&nivel=5&${opts.query ?? ''}`); await p.waitForFunction('window.listo===true', null, { timeout: 600000 });
  for (const item of list) {
    const [l, style, d] = item.split(':'); try { rows.push(await exports.jugar(+l, style, { ...opts, direct: d === 'd', page: p })); } catch (e) { console.log('FALLO', item, e.stack?.slice(0, 700)); await p.screenshot({ path: `shots/j_fallo_${style}${l}.png`, timeout: 120000 }).catch(() => {}); }
    const back = () => p.evaluate(() => { const b = [...document.querySelectorAll('#ui button')].filter((b) => b.offsetParent && /Volver al inicio|Seguro/.test(b.getAttribute('aria-label'))).pop(); b?.click(); return !!b; });
    for (let i = 0; i < 8 && await p.evaluate(() => document.querySelector('.eh')?.dataset.screen) !== 'title'; i++) { await new Promise((r) => setTimeout(r, 450)); if (await p.evaluate(() => !!asador.shop)) { await p.evaluate(() => { const f = asador.shop.flow; f.endTalk(); f.pay(); if (!f.paid) f.pay(); f.leave(); }); await p.waitForFunction('!asador.shop', null, { timeout: 60000 }); await new Promise((r) => setTimeout(r, 3000)); } if (!await back()) await p.keyboard.press('Escape'); await new Promise((r) => setTimeout(r, 1500)); }
  }
  console.table(rows.map((r) => ({ nivel: r.level, estilo: r.style, nota: r.nota, segundos: r.segundos, errores: r.errores, eventos: r.eventos.hubo.join(' '), perdidas: r.eventos.perdidas.join(' '), pegadas: r.acts.filter((a) => /pista|no pudo|nunca|terminó/.test(a)).length }))); await b.close(); return rows;
};
if (require.main === module) { const [l = '1', s = 'bueno', ...r] = process.argv.slice(2), opts = { query: r.find((q) => q.includes('=')) ?? '' }, die = (e) => { console.error('JUGADOR FALLO', e.stack?.slice(0, 900)); process.exit(1); }; if (l.includes(':')) exports.campania(l.split(','), opts).catch(die); else exports.jugar(+l, s, { ...opts, direct: r.includes('directo') }).catch(die); }
