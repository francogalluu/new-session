// The title menu as it looks after a few express runs: "Domingo N · Récord X" under «Asado express».
// PORT=5203 node tools/menu_domingo.cjs <name> w h
const { open } = require('./captura.cjs');
(async () => {
  const [name = 'menu', w = 960, h = 540] = process.argv.slice(2), { b, p } = await open('webgl=1&calidad=baja&domingo=3', +w, +h);
  await p.evaluate(async () => { const a = window.asador; a.hud.expressRecord({ level: 3, best: 3304, runs: 5 }); a.hud.title(); for (let i = 0; i < 20; i++) await a.frame(1 / 30, true); });
  await p.screenshot({ path: `shots/${name}.png` }); console.log('ok', name); await b.close();
})();
