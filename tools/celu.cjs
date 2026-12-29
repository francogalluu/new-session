// Plays the express asado on an emulated iPhone, from the door to the stars, with real touches (Playwright's touchscreen) and reading only what the screen shows.
// PORT=5301 node tools/celu.cjs <name> [v|h] [seed] [style] [device]     style: bueno (default) | lento | puerta (only the door and the first steps)
// Time advances frame by frame (?captura=1&puerta=1), so the software renderer's slowness does not change the game. Pictures: shots/<name>_<moment>.png
// It ends with the marks and with everything that was ever cut by the edge of the screen or too small to touch.
const { chromium, devices } = require('playwright'), fs = require('fs'); const PORT = process.env.PORT || 5173;
(async () => {
  const [name = 'celu', way = 'v', seed = 7, style = 'bueno', dev = 'iPhone 13'] = process.argv.slice(2), t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(0) + 's'; fs.mkdirSync('shots', { recursive: true });
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required'] }), D = { ...devices[way === 'h' ? dev + ' landscape' : dev] }; delete D.defaultBrowserType;
  const c = await b.newContext(D), p = await c.newPage(), VW = D.viewport.width, VH = D.viewport.height, net = []; let errs = 0;
  p.on('pageerror', (e) => { errs++; console.log('[error]', e.message.slice(0, 300)); }); p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/ReadPixels|GPU stall/.test(m.text())) if (!/No stack defined/.test(m.text())) console.log('[' + m.type() + ']', m.text().slice(0, 300)); });
  p.on('response', (r) => { if (r.status() >= 400) { errs++; console.log('[falta]', r.url()); } if (/\/(models|env|vfx|celu)\//.test(r.url()) && !/\.ts/.test(r.url())) net.push([+(r.headers()['content-length'] || 0), new URL(r.url()).pathname]); });
  const pic = async (k, still) => { if (process.env.SIN_FOTOS && k !== 'final') return; if (!still) await p.evaluate(() => window.asador.frame(1 / 30, true)); await p.screenshot({ path: `shots/${name}_${k}.png`, scale: 'css', timeout: 120000 }); };
  const touch = (x, y) => p.touchscreen.tap(Math.round(x), Math.round(y));
  const press = async (sel) => { const r = await p.locator(sel).first().boundingBox(); if (!r) throw new Error('no está ' + sel); if (r.height < 44) console.log('BOTÓN CHICO', sel, Math.round(r.width) + 'x' + Math.round(r.height)); if (r.x < 0 || r.y < 0 || r.x + r.width > VW || r.y + r.height > VH) console.log('BOTÓN AFUERA', sel, JSON.stringify(r)); await touch(r.x + r.width / 2, r.y + r.height / 2); };
  const vec = process.env.ESCALA ?? '0.6'; await p.goto(`http://localhost:${PORT}/?captura=1&puerta=1&semilla=${seed}&escala=${vec}`); await p.waitForSelector('.pu-go'); await p.screenshot({ path: `shots/${name}_puerta.png`, scale: 'css' });
  await press('.pu-go'); await p.waitForFunction('window.listo===true', null, { timeout: 240000 }); console.log(name, 'cargado', el(), (net.reduce((a, x) => a + x[0], 0) / 1e6).toFixed(1) + ' MB en', net.length, 'archivos');
  if (process.env.RED) console.log(net.sort((a, z) => z[0] - a[0]).map((x) => x.join(' ')).join('\n'));
  const cut = new Map(), seen = new Set(), taps = { n: 0, rings: 0 }, moments = { intro: 1.5, avivar: 2.5, poner: 0.5, cocinar: 8, cocinar2: 45, cocinar3: 87, chori: 1 }; let beat = '', gap = 0, last = 0, busy = '', perro = 0, cuts = 0;
  const look = (n, dt) => p.evaluate(async ([n, dt]) => {
    for (let k = 0; k < n; k++) await window.asador.frame(dt, false); const X = window.asador.game.x; if (!X) return null; const W = innerWidth, H = innerHeight, out = [];
    const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, s: e.dataset.s, t: e.textContent }; }, vis = (q) => [...document.querySelectorAll(q)].filter((e) => e.offsetParent !== null && !e.hidden && getComputedStyle(e).visibility !== 'hidden');
    for (const [q, tag] of [['.xp-big svg', 'título'], ['.xp-sub', 'bajada'], ['.xp-ring i', 'anillo'], ['.xp-ring b', 'cartel de anillo'], ['.xp-alert', 'aviso'], ['.xp-pop', 'puntaje'], ['.xp-line2', 'voz'], ['.xp-meter', 'aguja'], ['.xp-score', 'puntos'], ['.xp-end', 'final']]) for (const e of vis(q)) { const r = e.getBoundingClientRect(); if (!r.width || (q !== '.xp-end' && getComputedStyle(e.closest('.xp-banner') ?? e).opacity === '0')) continue; if (r.left < -1 || r.right > W + 1 || r.top < -1 || r.bottom > H + 1) out.push((r.left < -1 ? '←' : r.right > W + 1 ? '→' : r.top < -1 ? '↑' : '↓') + tag + ': ' + (e.textContent || e.parentElement.dataset.s || '').slice(0, 30)); }
    const m = vis('.xp-meter')[0]; return { ...X.state, shot: window.asador.game.rig.shot, swing: +(window.asador.game.rig.vp.length() + window.asador.game.rig.vt.length()).toFixed(3), rings: vis('.xp-ring').map(box), alert: vis('.xp-alert').map(box)[0], gauge: m ? { v: parseFloat(m.lastChild.style.left), a: parseFloat(m.firstChild.style.left), w: parseFloat(m.firstChild.style.width) } : null, title: document.querySelector('.xp-in .eh-sr')?.textContent ?? '', out, end: !!document.querySelector('.xp-end') };
  }, [n, dt]);
  const late = style === 'lento'; let lastTap = 0;
  for (let i = 0; i < 9000; i++) {
    const st = await look(busy ? 1 : 2, 1 / 20); if (!st) break; busy = st.gauge ? 'aguja' : '';
    for (const o of st.out) cut.set(o, (cut.get(o) ?? 0) + 1);
    if (process.env.CORTES && st.out.some((o) => /anillo/.test(o)) && cuts < 6) { cuts++; console.log('corte', cuts, st.out.join(' | '), 'cámara', st.swing, st.shot); await pic('corte' + cuts, true); } // what the cut looks like, and whether the camera was moving
    if (st.beat !== beat) { beat = st.beat; console.log(el(), beat, st.T.toFixed(0) + 's de juego', st.total, 'puntos'); }
    if (st.end) break;
    for (const [k, t] of Object.entries(moments)) if (!seen.has(k) && beat === k.replace(/\d$/, '') && st.t >= t) { seen.add(k); await pic(k); }
    if (st.shot === 'perro') { perro++; if (perro === 6 || perro === 20 || perro === 34) await pic('perro' + perro); } // Pancho in frame on the phone
    if (style === 'puerta' && beat === 'cocinar' && st.t > 9) break;
    const go = async (x, y, what) => { if (st.T - lastTap < (what === 'fuego' ? 0.12 : 0.3)) return; if (late && what !== 'fuego' && Math.random() < 0.85) return; if (what !== 'fuego') { if (beat === 'cocinar' && last && st.T - last > gap) gap = st.T - last; last = st.T; } lastTap = st.T; taps.n++; await touch(x + (Math.random() - 0.5) * 16, y + (Math.random() - 0.5) * 16); };
    const mood = (s) => st.rings.find((r) => r.s === s);
    if (/Aviv/.test(st.title)) await go(VW / 2 + (Math.random() - 0.5) * 80, VH * 0.6, 'fuego');
    else if (st.gauge) { if (!seen.has('aguja')) { seen.add('aguja'); await pic('aguja'); } if (st.gauge.v > st.gauge.a + 3 && st.gauge.v < st.gauge.a + st.gauge.w - 3) await go(VW / 2, VH * 0.75, 'aguja'); }
    else if (st.alert) { const k = 'lio_' + st.trouble; if (!seen.has(k)) { seen.add(k); await look(10, 1 / 20); await pic(k); continue; } await go(st.alert.x, st.alert.y, 'lio'); }
    else { const r = beat === 'poner' ? st.rings[0] : mood('quema') ?? mood('listo') ?? mood('ya'); if (r) { if (!seen.has('anillo_' + r.s)) { seen.add('anillo_' + r.s); await pic('anillo_' + r.s); } taps.rings++; await go(r.x, r.y, r.s); } }
  }
  await look(40, 1 / 20); await pic('final');
  const S = await p.evaluate(() => { const x = window.asador.game.x; return { marks: x.marks, st: x.state, stars: document.querySelectorAll('.xp-stars .xp-on').length, audio: window.asador.game.audio?.ctx.state }; });
  if (process.env.MARCAS) console.log(S.marks.map((m) => `${m[0]}s ${m[1]} ${m[2]} ${m[3]}`).join(' | ')); console.log(name, 'TOTAL', S.st.total, 'estrellas', S.stars, 'toques', taps.n, 'hueco', gap.toFixed(0) + 's', 'sonido', S.audio, 'errores', errs, el());
  console.log(cut.size ? 'SE CORTA: ' + [...cut].map(([k, n]) => `${k} (${n})`).join(', ') : 'nada se corta');
  if (style !== 'puerta' && process.env.OTRA !== '0') { await press('.xp-again'); await p.waitForFunction(() => window.asador.game.x?.state.beat === 'intro', null, { timeout: 60000 }); await look(4, 1 / 20); await press('.xp-pause'); await p.waitForTimeout(300); await pic('pausa', true); await press('[aria-label="Seguir"]'); await look(4, 1 / 20); console.log('otra vuelta y pausa: bien'); await press('.xp-pause'); await press('[aria-label="Volver al inicio"]'); await press('[aria-label^="¿Seguro"]'); await p.waitForSelector('[aria-label="Asado express"]'); await p.waitForTimeout(1500); await pic('menu'); await press('[aria-label="Cómo se juega"]'); await p.waitForTimeout(600); await pic('ayuda', true); await press('[aria-label="Entendido"]'); await press('[aria-label="Asado express"]'); await p.waitForFunction(() => window.asador.game.x?.state.beat === 'intro', null, { timeout: 60000 }); console.log('menú, ayuda y de vuelta a jugar: bien', el()); }
  await b.close();
})().catch((e) => { console.error('FALLÓ', e); process.exit(1); });
