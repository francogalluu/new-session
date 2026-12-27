// The picture behind the title while the game loads: public/portada.webp. Run it again when the yard, the light or the title's camera change.
// PORT=5310 node tools/portada.cjs [quality]   with a server on that port (tools/serve.sh or vite preview). Slow on a software renderer: 5 to 10 minutes.
// It is the title's own frame at 16:9 plus a margin on every side (index.html places it so that the inner frame lands exactly on the live picture, whatever the window's shape).
const { chromium } = require('playwright'), { execFileSync } = require('child_process'), path = require('path'), W = 1422, H = 800, FW = 1872, FH = 1067;
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] }), p = await b.newPage({ viewport: { width: FW, height: FH } }); p.setDefaultTimeout(900000); p.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await p.goto(`http://localhost:${process.env.PORT || 5310}/?captura=1&webgl=1&limpio=1&calidad=${process.argv[2] || 'media'}`); await p.waitForFunction('window.listo===true', null, { timeout: 900000 });
  await p.evaluate(async ([W, H, FW, FH]) => { const a = window.asador, c = a.view.camera; a.game.rig.shot = 'titulo'; c.aspect = 16 / 9; c.fov = 40; c.setViewOffset(W, H, -(FW - W) / 2, -(FH - H) / 2, FW, FH); a.game.rig.snap(); for (let i = 0; i < 6; i++) await a.frame(1 / 30); }, [W, H, FW, FH]);
  const png = '/tmp/portada.png', out = path.join(__dirname, '../public/portada.webp'); await p.screenshot({ path: png }); await b.close();
  execFileSync('python3', ['-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGB").save(sys.argv[2], "WEBP", quality=78, method=6)', png, out]); console.log(out, require('fs').statSync(out).size);
})();
