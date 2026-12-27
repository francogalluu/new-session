// Pictures of the UI bench, no 3D: PORT=5201 node tools/interfaz.cjs title levels:1024:600 good
// TODO=1 runs every state at every size and lists what is cut off or on top of something else (pictures only of those; FOTOS=1 for all)
const { chromium } = require('playwright');
const STATES = 'loading title levels settings help play full brasas servir hand pause paused_help mesa mesa8 carga good largo error puerta tienda charla bolsa cuenta lista'.split(' ');
const SIZES = [[1024, 600], [900, 760], [1280, 720], [1920, 1080], [2560, 1080], [640, 420], [393, 852], [852, 393]];
/** Runs in the page: painted boxes of each block (text, drawings, buttons), then what sticks out and what overlaps. */
const audit = () => {
  const vis = (e) => { for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.05) return false; } return true; };
  const B = ['.eh-rail', '.eh-clock', '.eh-ctl', '.eh-status', '.eh-br', '.eh-hint', '.eh-hand', '.eh-subs', '.eh-order', '.eh-serve', '.eh-thermo', '.eh-col', '.eh-paper', '.eh-applause', '.ti-hint', '.ti-list', '.ti-say', '.ti-talk', '.ti-money', '.ti-nav', '.ti-bag', '.ti-sum', '.pu-in'];
  const out = [], R = [], W = innerWidth, H = innerHeight;
  for (const q of B) for (const el of document.querySelectorAll(q)) {
    if (!vis(el)) continue; const r = [];
    const t = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); while (t.nextNode()) { const n = t.currentNode, p = n.parentElement; if (!n.data.trim() || p.closest('.eh-sr') || !vis(p)) continue; const g = document.createRange(); g.selectNodeContents(n); for (const c of g.getClientRects()) r.push(c); }
    for (const s of el.querySelectorAll('.eh-b svg, .eh-i, .eh-sign, .eh-btn, .eh-filete, .eh-truco')) if (vis(s)) r.push(s.getBoundingClientRect());
    if (/paper|talk|list|sum|bag/.test(q)) r.push(el.getBoundingClientRect());
    const z = r.filter((c) => c.width > 0 && c.height > 0); if (!z.length) continue;
    const sc = (() => { for (let x = el; x && x !== document.body; x = x.parentElement) { const o = getComputedStyle(x).overflowY; if ((o === 'auto' || o === 'scroll') && x.scrollHeight > x.clientHeight + 2) return x; } return null; })();
    const b = { q, l: Math.min(...z.map((c) => c.left)), t: Math.min(...z.map((c) => c.top)), r: Math.max(...z.map((c) => c.right)), b: Math.max(...z.map((c) => c.bottom)), z }; R.push(b);
    if (sc) out.push(`${q} scrolls (${sc.scrollHeight} in ${sc.clientHeight})`);
    const o = [b.l < -1 && 'left ' + Math.round(-b.l), b.t < -1 && 'top ' + Math.round(-b.t), b.r > W + 1 && 'right ' + Math.round(b.r - W), b.b > H + 1 && 'bottom ' + Math.round(b.b - H)].filter(Boolean); if (o.length && !sc && !/hand/.test(q)) out.push(`${q} off ${o.join(', ')}`);
  }
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) { const a = R[i], b = R[j]; if (document.querySelector(a.q).contains(document.querySelector(b.q)) || document.querySelector(b.q).contains(document.querySelector(a.q))) continue; let m = 0; for (const x of a.z) for (const y of b.z) { const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), h = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top); if (w > 2 && h > 3) m = Math.max(m, w * h); } if (m > 12 && !(a.q === '.ti-nav' && /bag|sum/.test(b.q))) out.push(`${a.q} x ${b.q} ${Math.round(m)}px2`); }
  let small = 99; const t = document.createTreeWalker(document.getElementById('ui'), NodeFilter.SHOW_TEXT); while (t.nextNode()) { const p = t.currentNode.parentElement; if (t.currentNode.data.trim() && !p.closest('.eh-sr') && vis(p)) { const g = document.createRange(); g.selectNodeContents(t.currentNode); const f = parseFloat(getComputedStyle(p).fontSize) * (p.currentCSSZoom ?? 1); if (g.getBoundingClientRect().height > 0) small = Math.min(small, f); } }
  return { out, small: Math.round(small * 10) / 10 };
};
(async () => {
  const b = await chromium.launch(), port = process.env.PORT || 5201, all = process.env.TODO, list = process.argv.slice(2);
  const jobs = all ? (list.length ? list : STATES).flatMap((s) => SIZES.map(([w, h]) => [s, w, h])) : list.map((s) => { const [n, w = 1280, h = 720] = s.split(':'); return [n, +w, +h]; });
  const run = async () => { const p = await b.newPage(); let job; p.on('pageerror', (e) => console.log(job, 'ERROR', e.message));
    while ((job = jobs.shift())) { const [n, w, h] = job; await p.setViewportSize({ width: w, height: h }); await p.goto(`http://localhost:${port}/src/ui/dev.html?s=${n}`); await p.waitForTimeout(all ? 900 : 2200); const r = await p.evaluate(audit), bad = r.out.length > 0; if (bad || !all || process.env.FOTOS) await p.screenshot({ path: `shots/ui_${n}_${w}.png` }); console.log(`${n} ${w}x${h}${bad ? '  ' + r.out.join(' | ') : ' ok'}  (smallest text ${r.small})`); } };
  await Promise.all([run(), run(), run()]); await b.close(); })();
