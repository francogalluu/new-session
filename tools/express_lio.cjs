// Pictures of one express trouble as it happens: node tools/express_lio.cjs <name> <tincho|pancho|pelota> [tap seconds, or -1 to let it happen] [w] [h]
// Starts an express run, skips to the cooking, brings the trouble forward and photographs it every 0.6 s of game time.
const { open } = require('./captura.cjs');
(async () => {
  const [name, kind = 'tincho', tapAt = '-1', w = 960, h = 540] = process.argv.slice(2), t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
  const { b, p } = await open('webgl=1&calidad=baja', +w, +h); console.log('abierto', el());
  await p.evaluate(async () => { await window.asador.express(); });
  // play the first steps quickly: tap the coals, send everything over
  for (let i = 0; i < 400; i++) { const st = await p.evaluate(async () => { for (let k = 0; k < 3; k++) await window.asador.frame(1 / 20, false); const x = window.asador.game.x; const r = [...document.querySelectorAll('.xp-ring')].map((e) => { const q = e.getBoundingClientRect(); return [(q.left + q.width / 2) / innerWidth, (q.top + q.height / 2) / innerHeight]; }); if (x.beat === 'avivar') x.tap(0.5, 0.6); else if (x.beat === 'poner' && r[0]) x.tap(r[0][0], r[0][1]); return x.beat; }); if (st === 'cocinar') break; }
  await p.evaluate(async ([k]) => { const x = window.asador.game.x; for (let i = 0; i < 60; i++) await window.asador.frame(1 / 20, false); x.plan = [{ at: x.t + 0.1, kind: k }]; }, [kind]);
  let tapped = false;
  for (let n = 0; n < 12; n++) {
    await p.evaluate(async ([k]) => { for (let i = 0; i < k; i++) await window.asador.frame(1 / 20, false); await window.asador.frame(1 / 30, true); }, [+(process.env.CADA ?? 12)]);
    const st = await p.evaluate(() => { const x = window.asador.game.x, a = document.querySelector('.xp-alert'); const r = a && !a.hidden ? a.getBoundingClientRect() : null; return { tr: x.state.trouble, t: x.trouble?.t ?? -1, a: r ? [(r.left + r.width / 2) / innerWidth, (r.top + r.height / 2) / innerHeight] : null }; });
    await p.screenshot({ path: `shots/${name}_${n}.png`, timeout: 120000 }); console.log(n, el(), JSON.stringify(st));
    if (!tapped && +tapAt >= 0 && st.t >= +tapAt && st.a) { tapped = true; await p.evaluate(([x, y]) => window.asador.game.x.tap(x, y), st.a); console.log('toque', st.a); }
  }
  const marks = await p.evaluate(() => window.asador.game.x.marks.slice(-4)); console.log(JSON.stringify(marks)); await b.close();
})();
