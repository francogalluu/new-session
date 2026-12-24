// Frame-exact captures of the real game.
// node tools/captura.cjs "<query>" w h name=estado/camara[/frames[/js]] ...
const { chromium } = require('playwright'); const PORT = process.env.PORT || 5173;
const ARGS = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'];
exports.open = async (query, w, h) => {
  const b = await chromium.launch({ args: ARGS }), p = await b.newPage({ viewport: { width: w, height: h } }); let n = 0;
  p.on('console', (m) => { if (m.type() !== 'debug' && !/ReadPixels/.test(m.text()) && n++ < 12) console.log('[' + m.type() + ']', m.text().slice(0, 1200)); }); p.on('pageerror', (e) => { if (n++ < 12) console.log('[pageerror]', e.stack?.slice(0, 600)); });
  await p.goto(`http://localhost:${PORT}/?captura=1&${query}`); await p.waitForFunction('window.listo===true', null, { timeout: 240000 }); return { b, p };
};
exports.frames = (p, n, dt = 1 / 30) => p.evaluate(async ([n, dt]) => { const T = []; for (let i = 0; i < n; i++) { const t = performance.now(); await window.asador.frame(dt); T.push(Math.round(performance.now() - t)); } return T.join(' '); }, [n, dt]);
// `corte` as extra js: lays the meat on the board, rests it and cuts it open
const CORTE = `(async()=>{const a=window.asador,g=a.game;g.aim(0.9,0.9);g.pose.place='tabla';g.pose.x=1.03;g.pose.z=0.05;g.sx.set(1.03);g.sz.set(0.05);g.wasCooked=true;g.placedReal=100;g.sendPose('tabla');for(let i=0;i<40;i++)await a.frame(0.1,false);g.view3='tabla';g.setTool('cuchillo');g.cut(g.hit.clone().set(1.05,1,0.05));await new Promise(r=>setTimeout(r,500));for(let i=0;i<20;i++)await a.frame(0.1,false)})()`;
if (require.main === module) (async () => {
  // spec: name=estado/camara[/frames[/extra js]], several shots share one page load (shader compilation dominates)
  const [query, w, h, ...specs] = process.argv.slice(2), t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(0) + 's', { b, p } = await exports.open(query, +w, +h); console.log('abierto', el());
  let last = ''; for (const sp of specs) {
    const eq = sp.indexOf('='), name = sp.slice(0, eq), [estado, camara, n = 6, js] = sp.slice(eq + 1).split('/');
    await p.evaluate(async ([e, c, js]) => { if (e) await window.asador.preset(e); window.asador.camera(c); if (js) await (0, eval)(js); }, [estado === last ? '' : estado, camara, js === 'corte' ? CORTE : js]); last = estado;
    const ms = await exports.frames(p, +n); await p.screenshot({ path: `shots/${name}.png`, timeout: 60000 });
    console.log(name, el(), 'ms', ms, await p.evaluate(() => { const s = window.asador.snapshot(), r = (x) => Math.round(x * 100) / 100; return `core ${r(s.meat.coreC)} brown ${s.meat.brown.map(r)} char ${s.meat.char.map(r)} flares ${s.flares.length}`; }));
  } await b.close();
})();
