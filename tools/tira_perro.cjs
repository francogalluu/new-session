// Strip of Pancho's trouble in the express asado, in the real game camera: he gets up, runs to the counter, rears up, and,
// if nobody shoos him (TOCAR=1 shoos him once he is up), takes something and runs home.
// node tools/tira_perro.cjs <name> [w] [h] [frames] [every]    PORT=5203   ->  shots/<name>_<i>.png   SIGUE=1: a side camera follows him
const { open } = require('./captura.cjs');
(async () => {
  const [name, w = 640, h = 360, N = 40, EVERY = 3] = process.argv.slice(2), t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
  const { b, p } = await open('webgl=1&calidad=baja', +w, +h); await p.evaluate(async () => { await window.asador.express(); });
  // skip to the cooking, without drawing
  await p.evaluate(async () => { const x = window.asador.game.x; for (let i = 0; i < 4000 && x.beat !== 'cocinar'; i++) { await window.asador.frame(1 / 20, false); if (x.beat === 'avivar') x.tap(0.5, 0.65); else if (x.beat === 'poner') { const r = document.querySelector('.xp-ring'); if (r) { const q = r.getBoundingClientRect(); x.tap((q.left + q.width / 2) / innerWidth, (q.top + q.height / 2) / innerHeight); } } } x.plan = []; x.trouble = null; for (let i = 0; i < 40; i++) await window.asador.frame(1 / 20, false); });
  console.log('cocinando', el());
  await p.evaluate(() => { const x = window.asador.game.x; const board = window.asador.game.cuts.filter((c) => c.pose.place === 'tabla'); x.begin('pancho'); if (!x.trouble.c && board[0]) x.trouble.c = board[0]; });
  for (let i = 0; i < +N; i++) {
    await p.evaluate(async ([k, follow]) => { for (let j = 0; j < k; j++) { if (follow) { const D = window.asador.game.v.people.pancho, q = D.pos; window.asador.look([q.x + 0.25, 0.55, q.z + 1.25], [q.x, 0.22, q.z], 38); } await window.asador.frame(1 / 24, true); } }, [+EVERY, !!process.env.SIGUE]);
    if (process.env.TOCAR && i === 22) await p.evaluate(() => { const x = window.asador.game.x, [ax, ay] = x.troubleAt(); x.tap(Math.min(0.93, Math.max(0.07, ax)), Math.min(0.88, Math.max(0.12, ay))); });
    await p.screenshot({ path: `shots/${name}_${i}.png`, timeout: 120000 });
  }
  console.log(await p.evaluate(() => JSON.stringify({ marks: window.asador.game.x.marks.slice(-3), dog: window.asador.game.v.people?.pancho?.pos })), el());
  await b.close();
})();
