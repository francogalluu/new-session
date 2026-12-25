// node tools/lab/detalle.cjs <port> "<query>" name "x,y,z,ax,ay,az[,fov]" ["js"] [name cam js ...]   pictures of tools/lab/detalle.html in shots/
const { open } = require('./abrir.cjs'); (async () => {
  const [port, query, ...r] = process.argv.slice(2), t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(0) + 's', { b, p } = await open(port, query); console.log('abierto', el());
  while (r.length) { const n = r.shift(), cam = r.shift(), js = r.shift() || ''; await p.evaluate(async ([cam, js]) => { const L = window.lab; if (cam) L.look(...cam.split(',').map(Number)); if (js) await (0, eval)(`(async()=>{const L=window.lab,T=L.THREE;${js}})()`); await L.frames(+(new URLSearchParams(location.search).get('n') ?? 7)); }, [cam, js]); await p.locator('canvas').screenshot({ path: `shots/${n}.png`, timeout: 60000 }); console.log(n, el()); } await b.close();
})().catch((e) => { console.log('ERR', e.message.slice(0, 500)); process.exit(1); });
