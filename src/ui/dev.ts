/** UI bench: dev.html?s=<screen>&bg=claro|oscuro. Never imported by the game. */
import { Hud, type Verdict } from './hud';
import { LEVELS, goalsOf, title } from '../gameplay/career';
import { ShopCore } from '../shop/talk';
import { ShopFlow, type Hit, type Stage, type Station } from '../shop/flow';
import { ShopUi } from '../shop/ui';
import { door } from './celular';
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
const hud: Hud = new Hud(document.getElementById('ui')!, { onExpress: () => {}, onPlay: () => hud.play(), onTool: log('tool'), onView: log('view'), onPause: log('pause'), onSpeed: log('speed'), onRestart: log('restart'), onSetting: log('setting'), onReply: log('reply'), onLevel: log('onLevel'), onOrder: log('onOrder'), onServe: log("onServe"), onTitle: () => {}, onFuel: log('fuel') });
(window as unknown as { hud: Hud }).hud = hud;
c.addEventListener('pointerdown', log('canvas'));
window.addEventListener('keydown', (e) => console.log('gamekey', e.key));
const good: Verdict = { total: 8.7, applause: true, who: 'El viejo', phrase: 'Mirá vos. Me voy a tener que callar todo el postre.', items: [
  { label: 'Punto', score: 9, note: 'Rosado y parejo. La vieja pidió el suyo "un ratito más".' }, { label: 'Costra', score: 9, note: 'Dorada como techo de iglesia.' }, { label: 'Parejo', score: 8, note: 'De punta a punta, casi sin sorpresas.' },
  { label: 'Jugosidad', score: 9, note: 'El pan hizo horas extras.' }, { label: 'Sal', score: 8, note: 'Ni una mano de más.' }, { label: 'Tiempo', score: 8, note: 'Nadie llegó a tocar la ensalada.' }] };
const bad: Verdict = { total: 2.4, applause: false, tip: 'armá más brasa abajo antes de empezar y bajá la parrilla (rueda o S) para que dore.', who: 'El Tincho', phrase: 'Un aplauso para el delivery.', items: [
  { label: 'Punto', score: 1, note: 'Pasó por cocido y siguió de largo.' }, { label: 'Costra', score: 0, note: 'Eso no es costra, es revestimiento.' }, { label: 'Parejo', score: 5, note: 'Un lado sí, un lado no.' },
  { label: 'Jugosidad', score: 2, note: 'Se pasó el vino como si fuera agua. Porque era necesario.' }, { label: 'Sal', score: 3, note: 'Alguien preguntó si era dietético.' }, { label: 'Tiempo', score: 4, note: 'El primo chico cumplió años esperando.' }] };
const CAREER = { at: 1, fame: title(31), levels: LEVELS.map((l, i) => ({ name: l.name, brief: l.brief, best: i === 0 ? 8.7 : 0, open: i < 2, goals: goalsOf(i).map((g, k) => ({ name: g.name, how: g.how, done: i === 0 && k !== 1 })) })) };
/** The real shop screen and conversation over a stage that does nothing. */
const shop = (what: (f: ShopFlow, ui: ShopUi) => void): void => {
  hud.hidden(true); let at: Station = 'mostrador', f!: ShopFlow; const no = () => {}, stage = { get station() { return at; }, busy: 0, goTo: (x: Station) => { at = x; }, highlight: no, speak: no, serve: (_: number, a: () => void, b: () => void) => { a(); b(); return true; }, serveGood: (_: string, b: () => void) => b(), addOffer: no, removeOffer: no, show: (_: number[], a: () => void) => a(), bagShown: (_: number[], b: () => void) => b(), returnShown: no, putBack: no, setBag: no } as Stage;
  const ui = new ShopUi(document.getElementById('ui')!, { usual: () => f.usual(), pay: () => f.pay(), talk: () => f.talk(), endTalk: () => f.endTalk(), choose: (id) => f.choose(id), station: (x) => f.station(x), takeOut: (k) => f.takeOut(k), leave: () => f.leave() });
  f = new ShopFlow(new ShopCore(3), stage, ui); (window as unknown as { shop: unknown }).shop = { f, ui }; f.start(); f.update(0.1); what(f, ui); window.addEventListener('keydown', (e) => ui.key(e));
};
const full = (): void => {
  game(); hud.setTool('mano'); hud.setClock(5000); hud.hint('Va a llover: las brasas pierden calor. Juntalas debajo de la carne, bajá un poco la parrilla y no te vayas a ningún lado.');
  hud.status([{ name: 'Fuego', text: 'brasas para arrastrar', tone: 'ojo', k: 0.4 }, { name: 'Vacío', text: 'dorado, para dar vuelta', tone: 'bien', k: 0.7 }, { name: 'Chorizos ×4', text: 'quemándose', tone: 'mal', k: 0.9 }, { name: 'Tira de asado', text: 'para mirar', tone: 'bien', k: 0.5 }, { name: 'Provoleta', text: 'para mirar', tone: 'bien', k: 0.5 }, { name: 'Mollejas ×2', text: 'crudas', tone: 'nada', k: 0.2 }]);
  hud.piece({ name: 'Tira de asado', rows: [['Abajo', 'dorada, un poco pasada', 'ojo'], ['Arriba', 'pálida', 'nada'], ['Adentro', 'a punto', 'bien']], x: 0.5, y: 0.6 });
  hud.say({ who: 'La abuela', text: 'Nene, yo no quiero apurar a nadie, pero a mi edad un asado de tres horas es una apuesta. ¿Falta mucho?', ms: 60000, replies: [{ id: 'a', label: 'Diez minutos, abuela' }, { id: 'b', label: 'Lo bueno se hace esperar' }, { id: 'c', label: 'Preguntale al viejo' }] });
};
const table = (n: number): void => { hud.play(); hud.setServing(true); hud.order({ who: 'La abuela', text: 'A mí dame algo blandito, que con estos dientes ya no negocio. Y si hay molleja, mejor.', options: [['Vacío de la punta', 'cocido', 1], ['Vacío del medio', 'jugoso', 3], ['Chorizo', 'bien dorado', 4], ['Morcilla', 'pasable', 2], ['Tira de asado', 'a punto', 2], ['Molleja', 'bien dorada', 1], ['Provoleta', 'con historia', 1], ['Matambre', 'seco', 2]].slice(0, n).map(([label, sub, left], i) => ({ id: 'o' + i, label: label as string, sub: sub as string, left: left as number })) }); };
const menu = (label: string): void => { hud.career = CAREER; hud.title(); (document.querySelector(`[aria-label="${label}"]`) as HTMLElement | null)?.click(); };
const game = () => { hud.play(); hud.setClock(2460); hud.setTool('pala'); };
({
  loading: () => hud.loading(0.62, 'Buscando los fósforos que estaban acá recién...'), title: () => { hud.career = CAREER; hud.title(); }, levels: () => { hud.career = CAREER; hud.title(); (document.querySelector('[aria-label="Elegir asado"]') as HTMLElement | null)?.click(); }, play: game,
  hint: () => { game(); hud.setView('brasas'); hud.setThermometer(47); hud.hint('Arrastrá la carne con la pinza hasta la parrilla'); },
  say: () => { game(); hud.setTool('pinza'); hud.setView('tabla'); hud.say({ who: 'El Tincho', text: '¿Falta mucho o pedimos una pizza?', ms: 60000, replies: [{ id: 'a', label: 'Ya sale' }, { id: 'b', label: '¿Querés venir vos?' }] }); },
  say2: () => { game(); hud.say({ who: 'El viejo', text: 'Yo no quiero decir nada, pero una vez que se prende la grasa, el que manda es el fuego. Corré la brasa de ahí abajo.', ms: 60000 }); hud.hint('Apagá la llamarada: corré las brasas con la pala o subí la parrilla'); },
  noise: () => { game(); hud.say({ who: 'Pancho', text: '(Pancho cambia de lugar. Ahora está más cerca.)', ms: 60000 }); },
  hand: () => { game(); hud.setTool('mano'); hud.handTest(Number(q.get('n') ?? 4)); }, pause: () => { game(); hud.pause(true); },
  good: () => hud.verdict({ ...good, news: 'Se corrió la bola. Lo que sigue: Vienen los pibes.', next: 'El que sigue' }), bad: () => hud.verdict(bad), error: () => hud.error('Tu navegador no pudo encender la parrilla 3D. Probá con otro más nuevo o actualizá los controladores de video.'),
  full, brasas: () => { full(); hud.setView('brasas'); hud.fuel({ diario: 3, astillas: 0, lenio: 7, fosforo: 1 }, 'lenio'); }, servir: () => { full(); hud.clearLines(); hud.setView('tabla'); hud.holding(true); hud.serve(true); hud.say({ who: 'El viejo', text: 'Dejala descansar un cachito, que se acomodan los jugos.', ms: 60000 }); }, mesa: () => table(4), mesa8: () => table(8), carga: () => { hud.play(); hud.setServing(true); hud.hint('Agarraste la tabla. Mantené apretado (o W) para caminar y equilibrala con el mouse.'); },
  help: () => menu('Cómo se juega'), settings: () => menu('Ajustes'), paused_help: () => { game(); hud.pause(true); (document.querySelector('[aria-label="Cómo se juega"]') as HTMLElement).click(); },
  largo: () => hud.verdict({ ...good, goals: goalsOf(2).map((g, k) => ({ name: g.name, how: g.how, done: k < 2, fresh: k === 1 })), tip: 'para llevar la tabla, caminá despacio y mantenela derecha con el mouse: si se inclina, se cae lo de arriba.', title: 'Conociendo al suegro', phrase: 'Yo de asados algo sé, y te digo la verdad: este estaba mejor que el mío. No lo repitas.', items: [...good.items, { label: 'La mesa', score: 8, note: 'Pancho, feliz. Ezequiel el primo chico, no tanto. Vieron irse un chorizo al pasto.' }], news: 'En el barrio ya te dicen otra cosa: el que sabe. Lo que sigue: El cumple de la abuela.', next: 'El que sigue' }),
  puerta: () => { hud.hidden(true); void door(document.getElementById('ui')!).then((x) => console.log('puerta', x)); },
  tienda: () => shop((f) => { f.usual(); for (let i = 0; i < 400; i++) f.update(0.05); const o = f.core.stock.find((x) => !f.core.basket.pieces.includes(x))!; f.point({ t: 'pieza', id: o.id } as Hit); (window as unknown as { shop: { ui: ShopUi } }).shop.ui.placeLabel(0.5, 0.5, true); f.click({ t: 'gato' }); f.update(0.05); }),
  charla: () => shop((f) => { f.talk(); f.update(3); f.update(3); }), bolsa: () => shop((f, u) => { f.usual(); u.toggleBag(); }), cuenta: () => shop((f) => { f.usual(); f.station('almacen'); f.pay(); if (!f.paid) f.pay(); }), lista: () => shop((_, u) => u.toggleList()),
} as Record<string, () => void>)[s]?.();
if (q.has('over')) hud.say({ who: 'El viejo', text: 'El domingo que viene cocinás vos.', ms: 60000 });
