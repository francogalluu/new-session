/** UI bench: dev.html?s=<screen>&bg=claro|oscuro. Never imported by the game. */
import { Hud, type Verdict } from './hud';
import { LEVELS, title } from '../gameplay/career';
const q = new URLSearchParams(location.search), s = q.get('s') ?? 'title', dark = q.get('bg') === 'oscuro';
const c = document.getElementById('bg') as HTMLCanvasElement, W = (c.width = 960), H = (c.height = 540), g = c.getContext('2d')!;
let r = 7; const R = () => (r = (r * 16807) % 2147483647) / 2147483647;
// a rough painted stand-in for the scene: wall, sun, embers, grill, meat
const sky = g.createLinearGradient(0, 0, 0, H * 0.6);
if (dark) { sky.addColorStop(0, '#0d0b10'); sky.addColorStop(1, '#2a1710'); } else { sky.addColorStop(0, '#ffe9bd'); sky.addColorStop(1, '#c98d55'); }
g.fillStyle = sky; g.fillRect(0, 0, W, H);
for (let i = 0; i < 260; i++) { const x = R() * W, y = R() * H * 0.62, m = R(); g.fillStyle = dark ? `rgba(${40 + m * 60},${22 + m * 26},${14},.28)` : `rgba(${200 + m * 55},${150 + m * 80},${90 + m * 90},.3)`; g.beginPath(); g.ellipse(x, y, 20 + R() * 70, 10 + R() * 34, R() * 3, 0, 7); g.fill(); }
const deck = g.createLinearGradient(0, H * 0.45, 0, H); deck.addColorStop(0, dark ? '#1d1310' : '#8a6a52'); deck.addColorStop(1, dark ? '#0b0706' : '#d9c0a0'); g.fillStyle = deck; g.fillRect(0, H * 0.5, W, H);
for (let i = 0; i < 700; i++) { const x = 150 + R() * 640, y = H * 0.56 + R() * 170; g.fillStyle = `rgba(255,${60 + R() * 110},${20 + R() * 30},${dark ? 0.55 : 0.28})`; g.beginPath(); g.arc(x, y, 2 + R() * 9, 0, 7); g.fill(); }
g.strokeStyle = dark ? '#2b2523' : '#5a4d45'; g.lineWidth = 5; for (let x = 170; x < 800; x += 19) { g.beginPath(); g.moveTo(480 + (x - 480) * 0.8, H * 0.5); g.lineTo(480 + (x - 480) * 1.35, H * 0.92); g.stroke(); }
const m = g.createRadialGradient(470, 340, 20, 480, 350, 190); m.addColorStop(0, '#a5572f'); m.addColorStop(0.7, '#6d2f1a'); m.addColorStop(1, '#3b170d'); g.fillStyle = m; g.beginPath(); g.ellipse(480, 350, 180, 66, -0.06, 0, 7); g.fill();
const n = g.getImageData(0, 0, W, H); for (let i = 0; i < n.data.length; i += 4) { const e = (R() - 0.5) * 22; n.data[i]! += e; n.data[i + 1]! += e; n.data[i + 2]! += e; } g.putImageData(n, 0, 0);

const log = (k: string) => (...a: unknown[]) => console.log(k, JSON.stringify(a));
const hud: Hud = new Hud(document.getElementById('ui')!, { onPlay: () => hud.play(), onTool: log('tool'), onView: log('view'), onPause: log('pause'), onSpeed: log('speed'), onRestart: log('restart'), onSetting: log('setting'), onReply: log('reply'), onLevel: log('onLevel'), onOrder: log('onOrder'), onServe: log("onServe"), onTitle: () => {}, onFuel: log('fuel') });
(window as unknown as { hud: Hud }).hud = hud;
c.addEventListener('pointerdown', log('canvas'));
window.addEventListener('keydown', (e) => console.log('gamekey', e.key));
const good: Verdict = { total: 8.7, applause: true, who: 'El viejo', phrase: 'Mirá vos. Me voy a tener que callar todo el postre.', items: [
  { label: 'Punto', score: 9, note: 'Rosado y parejo. La vieja pidió el suyo "un ratito más".' }, { label: 'Costra', score: 9, note: 'Dorada como techo de iglesia.' }, { label: 'Parejo', score: 8, note: 'De punta a punta, casi sin sorpresas.' },
  { label: 'Jugosidad', score: 9, note: 'El pan hizo horas extras.' }, { label: 'Sal', score: 8, note: 'Ni una mano de más.' }, { label: 'Tiempo', score: 8, note: 'Nadie llegó a tocar la ensalada.' }] };
const bad: Verdict = { total: 2.4, applause: false, who: 'El Tincho', phrase: 'Un aplauso para el delivery.', items: [
  { label: 'Punto', score: 1, note: 'Pasó por cocido y siguió de largo.' }, { label: 'Costra', score: 0, note: 'Eso no es costra, es revestimiento.' }, { label: 'Parejo', score: 5, note: 'Un lado sí, un lado no.' },
  { label: 'Jugosidad', score: 2, note: 'Se pasó el vino como si fuera agua. Porque era necesario.' }, { label: 'Sal', score: 3, note: 'Alguien preguntó si era dietético.' }, { label: 'Tiempo', score: 4, note: 'El primo chico cumplió años esperando.' }] };
const CAREER = { at: 1, fame: title(31), levels: LEVELS.map((l, i) => ({ name: l.name, brief: l.brief, best: i === 0 ? 8.7 : 0, open: i < 2 })) };
const game = () => { hud.play(); hud.setClock(2460); hud.setTool('pala'); };
({
  loading: () => hud.loading(0.62, 'Buscando los fósforos que estaban acá recién...'), title: () => { hud.career = CAREER; hud.title(); }, levels: () => { hud.career = CAREER; hud.title(); (document.querySelector('[aria-label="Elegir asado"]') as HTMLElement | null)?.click(); }, play: game,
  hint: () => { game(); hud.setView('brasas'); hud.setThermometer(47); hud.hint('Arrastrá la carne con la pinza hasta la parrilla'); },
  say: () => { game(); hud.setTool('pinza'); hud.setView('tabla'); hud.say({ who: 'El Tincho', text: '¿Falta mucho o pedimos una pizza?', ms: 60000, replies: [{ id: 'a', label: 'Ya sale' }, { id: 'b', label: '¿Querés venir vos?' }] }); },
  say2: () => { game(); hud.say({ who: 'El viejo', text: 'Yo no quiero decir nada, pero una vez que se prende la grasa, el que manda es el fuego. Corré la brasa de ahí abajo.', ms: 60000 }); hud.hint('Apagá la llamarada: corré las brasas con la pala o subí la parrilla'); },
  noise: () => { game(); hud.say({ who: 'Pancho', text: '(Pancho cambia de lugar. Ahora está más cerca.)', ms: 60000 }); },
  hand: () => { game(); hud.setTool('mano'); hud.handTest(Number(q.get('n') ?? 4)); }, pause: () => { game(); hud.pause(true); },
  good: () => hud.verdict({ ...good, news: 'Se corrió la bola. Lo que sigue: Vienen los pibes.', next: 'El que sigue' }), bad: () => hud.verdict(bad), error: () => hud.error('Tu navegador no pudo encender la parrilla 3D. Probá con otro más nuevo o actualizá los controladores de video.'),
} as Record<string, () => void>)[s]?.();
if (q.has('over')) hud.say({ who: 'El viejo', text: 'El domingo que viene cocinás vos.', ms: 60000 });
