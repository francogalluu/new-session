// Frame-exact captures of the real game.
// node tools/captura.cjs "<query>" w h name=estado/camara[/frames[/js]] ...
const { chromium } = require('playwright'); const PORT = process.env.PORT || 5173;
const ARGS = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'];
exports.open = async (query, w, h) => {
  const b = await chromium.launch({ args: ARGS }), p = await b.newPage({ viewport: { width: w, height: h } }); let n = 0;
  p.on('console', (m) => { if (m.type() !== 'debug' && !/ReadPixels/.test(m.text()) && n++ < 12) console.log('[' + m.type() + ']', m.text().slice(0, 1200)); }); p.on('pageerror', (e) => { if (n++ < 12) console.log('[pageerror]', e.stack?.slice(0, 600)); }); p.on('response', (r) => { if (r.status() >= 400) console.log('[FALTA ' + r.status() + ']', r.url()); }); p.on('requestfailed', (r) => console.log('[FALTA]', r.url(), r.failure()?.errorText));
  await p.goto(`http://localhost:${PORT}/?captura=1&${query}`); await p.waitForFunction('window.listo===true', null, { timeout: 240000 }); return { b, p };
};
exports.frames = (p, n, dt = 1 / 30) => p.evaluate(async ([n, dt]) => { const T = []; for (let i = 0; i < n; i++) { const t = performance.now(); await window.asador.frame(dt); T.push(Math.round(performance.now() - t)); } return T.join(' '); }, [n, dt]);
// `correr(n)` inside the extra js lets hands and springs settle without drawing: ...;correr(30)
const CORRER = 'window.correr=async(n=30,dt=1/30)=>{for(let i=0;i<n;i++)await asador.frame(dt,false)}';
// `corte` as extra js: lays the meat on the board, rests it and cuts it open
const CORTE = `(async()=>{const a=window.asador,g=a.game,c=g.cuts.find(q=>q.pose.place==='parrilla')??g.cuts[0];g.start();for(const q of g.cuts)if(q!==c&&q.pose.x>0.8&&q.pose.x<1.3){q.pose.x=1.5;q.snap()}g.setView('tabla');g.aim(0,0);c.pose.x=1.03;c.pose.z=0.05;c.cooked=true;c.grilled=150;g.sendPose(c,'tabla');c.pose.place='tabla';c.snap();for(let i=0;i<40;i++)await a.frame(0.1,false);g.setTool('cuchillo');for(let i=0;i<10;i++)await a.frame(0.1,false);g.cut();await new Promise(r=>setTimeout(r,300));for(let i=0;i<20;i++)await a.frame(0.1,false)})()`;
if (require.main === module) (async () => {
  // spec: name=estado/camara[/frames[/extra js]], several shots share one page load (shader compilation dominates)
  const [query, w, h, ...specs] = process.argv.slice(2), t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(0) + 's', { b, p } = await exports.open(query, +w, +h); await p.evaluate(CORRER); console.log('abierto', el());
  let last = ''; for (const sp of specs) {
    const eq = sp.indexOf('='), name = sp.slice(0, eq), [estado, camara, n = 6, js] = sp.slice(eq + 1).split('/');
    await p.evaluate(async ([e, c, js]) => { if (e) await window.asador.preset(e); window.asador.camera(c); if (js) await (0, eval)(js); }, [estado === last ? '' : estado, camara, js === 'corte' ? CORTE : js]); last = estado;
    const ms = await exports.frames(p, +n); await p.screenshot({ path: `shots/${name}.png`, timeout: 60000 });
    console.log(name, el(), 'ms', ms, await p.evaluate(() => { const s = window.asador.snapshot(), r = (x) => Math.round(x * 100) / 100; return `core ${r(s.meat.coreC)} brown ${s.meat.brown.map(r)} char ${s.meat.char.map(r)} flares ${s.flares.length}`; }));
  } await b.close();
})();
