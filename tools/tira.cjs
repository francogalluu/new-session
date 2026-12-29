// Strips of consecutive frames of the cook's hand in the express asado, in the real game camera.
// node tools/tira.cjs <name> [w] [h] [frames] [dt]    PORT=5203   ->  shots/<name>_<action>_<i>.png  (abanico, pinza, vuelta, chori)
const { open } = require('./captura.cjs');
(async () => {
  const [name, w = 640, h = 360, N = 10, DT = 1 / 15] = process.argv.slice(2), t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
  const { b, p } = await open('webgl=1&calidad=baja', +w, +h); await p.evaluate(async () => { await window.asador.express(); });
  const done = new Set(), want = (process.env.ACC || 'abanico,pinza,vuelta,chori').split(',');
  const strip = async (k, tap) => { done.add(k); for (let i = 0; i < +N; i++) { if (tap && (k === 'abanico' || i === 0)) await p.evaluate(([x, y]) => window.asador.game.x.tap(x, y), tap); await p.evaluate((dt) => window.asador.frame(dt, true), +DT); await p.screenshot({ path: `shots/${name}_${k}_${i}.png`, timeout: 120000 }); } console.log('tira', k, el()); };
  for (let i = 0; i < 5000 && done.size < want.length; i++) {
    const st = await p.evaluate(async () => { for (let k = 0; k < 2; k++) await window.asador.frame(1 / 20, false); const x = window.asador.game.x; if (!x) return null;
      const rect = (q) => [...document.querySelectorAll(q)].map((e) => { const r = e.getBoundingClientRect(); return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight, s: e.dataset.s, hidden: e.hidden || e.offsetParent === null }; });
      return { ...x.state, rings: rect('.xp-ring'), alert: rect('.xp-alert')[0], end: !!document.querySelector('.xp-end') }; });
    if (!st || st.end) break; const tap = (x, y) => p.evaluate(([x, y]) => window.asador.game.x.tap(x, y), [x, y]);
    if (st.beat === 'avivar') { if (st.t > 1.5 && want.includes('abanico') && !done.has('abanico')) await strip('abanico', [0.5, 0.65]); else await tap(0.5, 0.65); }
    else if (st.gauge !== null) { const [a, z] = st.zone; if (st.gauge > a + 0.02 && st.gauge < z - 0.02) await tap(0.5, 0.5); }
    else if (st.trouble && st.alert && !st.alert.hidden) await tap(st.alert.x, st.alert.y);
    else if (st.beat === 'poner') { const r = st.rings[0]; if (r) { if (want.includes('pinza') && !done.has('pinza')) await strip('pinza', [r.x, r.y]); else if (i % 2 === 0) await tap(r.x, r.y); } }
    else if (st.beat === 'chori') { const r = st.rings[0]; if (r && want.includes('chori') && !done.has('chori')) await strip('chori', [r.x, r.y]); else if (r) await tap(r.x, r.y); }
    else { const r = st.rings.find((q) => q.s === 'quema') ?? st.rings.find((q) => q.s === 'listo') ?? st.rings.find((q) => q.s === 'ya'); if (r) { if (r.s === 'ya' && want.includes('vuelta') && !done.has('vuelta')) await strip('vuelta', [r.x, r.y]); else await tap(r.x, r.y); } }
  }
  await b.close();
})();
