// Plays the express asado frame by frame like a person who reads only the screen: it taps what glows, the warnings and the gauge.
// node tools/express.cjs <name> [w] [h] [query] [style]     PORT=5203   style: bueno (default) | lento (taps late, misses some) | mal (careless: taps at random, misses the gauge, lets trouble happen)
// Pictures at the named moments go to shots/<name>_<moment>.png; prints the marks as they come and the tally.
const { open } = require('./captura.cjs'), fs = require('fs');
(async () => {
  const [name, w = 960, h = 540, query = 'webgl=1&calidad=baja', style = 'bueno'] = process.argv.slice(2), t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
  const { b, p } = await open(query, +w, +h); console.log('abierto', el());
  await p.evaluate(async () => { await window.asador.express(); });
  const shots = new Set(), want = { intro: 1, avivar: 2, poner: 1.2, cocinar: 6, cocinar2: 40, lio: 0, chori: 1.0, gauge: 0, fin: 2.5 }; let lioShot = 0, gaugeShot = 0, last = '';
  const taps = []; const snap = async (k) => { if (process.env.SIN_FOTOS && k !== 'tally') return; if (shots.has(k)) return; shots.add(k); await p.evaluate(() => window.asador.frame(1 / 30, true)); await p.screenshot({ path: `shots/${name}_${k}.png`, timeout: 120000 }); console.log('foto', k, el()); };
  const late = style === 'lento', bad = style === 'mal';
  for (let i = 0; i < 4000; i++) {
    const st = await p.evaluate(async () => { for (let k = 0; k < 2; k++) await window.asador.frame(1 / 20, false); const x = window.asador.game.x; if (!x) return null;
      const rect = (q) => [...document.querySelectorAll(q)].map((e) => { const r = e.getBoundingClientRect(); return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight, s: e.dataset.s, hidden: e.hidden || e.offsetParent === null }; });
      return { ...x.state, rings: rect('.xp-ring'), alert: rect('.xp-alert')[0], pops: [...document.querySelectorAll('.xp-pop b')].map((e) => e.textContent), end: !!document.querySelector('.xp-end'), total: x.state.total }; });
    if (!st) break;
    if (st.beat !== last) { console.log(el(), 'paso', st.beat, 'juego', st.T.toFixed(0) + 's', 'puntos', st.total); last = st.beat; }
    const tap = (x, y) => { taps.push([st.T, st.beat]); return p.evaluate(([x, y]) => window.asador.game.x.tap(x, y), [x, y]); };
    if (bad) { // careless: whatever is under the thumb, whenever
      if (st.beat === 'avivar') { if (i % 4 === 0) await tap(0.45 + Math.random() * 0.1, 0.6 + Math.random() * 0.1); }
      else if (st.gauge !== null) { if (Math.random() < 0.06) await tap(0.5, 0.5); }
      else if (st.trouble && st.alert && !st.alert.hidden) { if (Math.random() < 0.02) await tap(st.alert.x, st.alert.y); }
      else if (st.beat === 'poner') { const r = st.rings[0]; if (r && i % 6 === 0) await tap(r.x, r.y); }
      else { const r = st.rings[Math.floor(Math.random() * st.rings.length)]; if (r && Math.random() < 0.12) await tap(r.x, r.y); }
    }
    else if (st.beat === 'avivar') { if (i % (late ? 3 : 1) === 0) await tap(0.45 + Math.random() * 0.1, 0.6 + Math.random() * 0.1); }
    else if (st.gauge !== null) { if (!gaugeShot++) await snap('gauge'); const [a, z] = st.zone, ok = st.gauge > a + 0.02 && st.gauge < z - 0.02; if (ok && (!late || Math.random() < 0.4)) await tap(0.5, 0.5); }
    else if (st.trouble && st.alert && !st.alert.hidden) { if (!lioShot++) await snap('lio'); if (!late || Math.random() < 0.08) await tap(st.alert.x, st.alert.y); }
    else if (st.beat === 'poner') { const r = st.rings[0]; if (r && i % (late ? 4 : 2) === 0) await tap(r.x, r.y); }
    else { const r = st.rings.find((q) => q.s === 'quema') ?? st.rings.find((q) => q.s === 'listo') ?? st.rings.find((q) => q.s === 'ya'); if (r && (!late || Math.random() < 0.15)) await tap(r.x, r.y); }
    for (const [k, t] of Object.entries(want)) if (st.beat === k.replace(/\d$/, '') && st.t >= t && t > 0) await snap(k);
    if (st.beat === 'fin' && st.t > 4 && !st.end) { console.log('sin cartel final'); break; }
    if (st.end) { await p.evaluate(async () => { for (let k = 0; k < 40; k++) await window.asador.frame(1 / 20, false); }); await snap('tally'); console.log('total', st.total, el()); break; }
  }
  const log = await p.evaluate(() => window.asador.game.x?.state); console.log(JSON.stringify(log));
  console.log('PIEL', JSON.stringify(await p.evaluate(() => { const out = []; for (const [id, m] of window.asador.view.meats) { const d = m.skinA.image.data, n = d.length / 2, f = (o) => { const s = [0, 0, 0, 0]; for (let i = o; i < o + n; i += 4) for (let k = 0; k < 4; k++) s[k] += d[i + k]; return s.map((v) => Math.round(v / (n / 4))); }; out.push([id, m.spec.kind, f(0), f(n), m.group.visible, +m.group.rotation.x.toFixed(2), +m.body?.rotation?.x?.toFixed?.(2)]); } return out; })));
  console.log('PIEZAS', JSON.stringify(await p.evaluate(() => window.asador.game.cuts.map((c) => [c.kind, c.pose.place, c.pose.flipped, c.stats.brown.map((v) => +v.toFixed(2)), Math.round(c.stats.coreC)]))));
  const res = await p.evaluate(() => window.asador.game.x?.result); console.log('RESULTADO', JSON.stringify(res));
  // the longest stretch with nothing to tap, outside the fire step
  const cook = taps.filter(([, b]) => b !== 'avivar').map(([t]) => t); let gap = 0, at = 0; for (let i = 1; i < cook.length; i++) if (cook[i] - cook[i - 1] > gap) { gap = cook[i] - cook[i - 1]; at = cook[i - 1]; }
  const marks = await p.evaluate(() => window.asador.game.x?.marks ?? []); console.log(marks.map((m) => `${m[0]}s ${m[1]} ${m[2]} ${m[3]}`).join('\n'));
  console.log('toques', taps.length, 'hueco mas largo', gap.toFixed(1) + 's a los', at.toFixed(0) + 's');
  await b.close();
})();
