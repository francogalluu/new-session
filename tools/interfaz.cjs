// Pictures of the UI bench, no 3D: PORT=5201 node tools/interfaz.cjs title levels good
const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(), port = process.env.PORT || 5201;
  await Promise.all(process.argv.slice(2).map(async (s) => { const [name, w = 1280, h = 720] = s.split(':'), p = await b.newPage({ viewport: { width: +w, height: +h } }); p.on('pageerror', (e) => console.log(name, 'ERROR', e.message)); await p.goto(`http://localhost:${port}/src/ui/dev.html?s=${name}`); await p.waitForTimeout(2500); await p.screenshot({ path: `shots/ui_${name}_${w}.png` }); console.log(name, w); }));
  await b.close(); })();
