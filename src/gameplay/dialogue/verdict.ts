/** The family's verdict: numbers from the finished piece of meat, words that agree with the numbers. */
import type { MeatStats } from '../../shared/protocol';
import type { Verdict } from '../../ui/hud';
import { clamp, hash3, lerp, smooth } from '../../shared/rng';
import { NAMES, rawness, type CharacterId } from './types';
import type { Cut } from '../piece';
import { INFO, cap, judge, lo, the } from '../cuts';

export interface VerdictExtra {
  target: 'jugoso' | 'punto' | 'cocido';
  realSeconds: number;  // whole run
  flips: number;
  flares: number;       // flare-up episodes
  rested: number;       // simulated seconds on the board before the first cut
  evenness: number;     // 0..1
  coreMax?: number;     // hottest the centre got; the piece may have cooled since
  hard?: boolean;       // hungry family
  hurry?: number;       // this table's own patience, 1 = normal
}
export type Outcome = 'incendio' | 'despareja' | 'cruda' | 'quemada' | 'reseca' | 'pasada' | 'salada' | 'sosa' | 'palida' | 'apurada' | 'tardia' | 'floja' | 'bien' | 'gloria';

/** Doneness along the cross section: 0..1 raw, 1..2 jugoso, 2..3 a punto, 3..4 cocido. p = 0 is the rawest tissue. */
function level(m: MeatStats, p: number): number {
  const r = rawness(m), c = [r, m.fracJugoso + m.fracRaw - r, m.fracPunto, m.fracCocido], sum = c.reduce((a, b) => a + b, 0) || 1;
  let q = p * sum;
  for (let i = 0; i < 4; i++) { if (q <= c[i]! && c[i]! > 0) return i + q / c[i]!; q -= c[i]!; }
  return 4;
}
export const doneness = (m: MeatStats): number => (level(m, 0.04) + level(m, 0.1) + level(m, 0.2) + level(m, 0.3)) / 4;

type Bands = [min: number, notes: string[]][];
const note = (b: Bands, score: number, k: number): string => { const r = b.find(([lo]) => score >= lo) ?? b[b.length - 1]!; return r[1][k % r[1].length]!; };

const PHRASES: Record<Outcome, [CharacterId, string][]> = {
  gloria: [['viejo', 'Mirá vos. Me voy a tener que callar todo el postre.'], ['abuela', 'Tu abuelo estaría orgulloso. Y celoso.'], ['caro', 'Jugoso, no crudo, tampoco a punto. Existía. Yo sabía que existía.'], ['tincho', 'La próxima traigo hielo de verdad. Te lo ganaste.'], ['ruben', 'No me des las gracias. Bueno, un poco.']],
  bien: [['viejo', 'Está bien. En esta casa, "está bien" es un montón.'], ['vieja', 'Muy rico, nene. La ensalada la guardo para mañana.'], ['tincho', 'Repetiría. De hecho, ya repetí.'], ['caro', 'Muy bien. Le saco medio punto para que vuelvas a invitar.']],
  floja: [['viejo', 'Se dejó comer. Ella puso más voluntad que vos.'], ['caro', 'Estuvo rico el pan.'], ['ruben', 'Con dos consejos míos más, salía. O no salía. Nunca se sabe.'], ['abuela', 'Yo me comí todo, corazón. A mí me enseñaron así.']],
  cruda: [['tincho', 'Un buen veterinario y esta vaca vuelve al campo.'], ['vieja', 'Te dije que no me mirara. Me miró toda la cena.'], ['viejo', 'Le faltó fuego. A la carne también.'], ['caro', 'Dije jugoso. Esto todavía tenía planes.']],
  despareja: [['viejo', 'Arrebatada afuera, cruda adentro. Las dos cosas juntas, hay que saber hacerlo.'], ['tincho', 'Dos asados en uno, y no comimos ninguno.'], ['caro', 'Por fuera, carbón. Por dentro, mugido. Al medio, un milímetro espectacular.']],
  quemada: [['tincho', 'Un aplauso para el delivery.'], ['abuela', 'A tu abuelo se le quemó uno igual en el setenta y ocho. Ya no es el único.'], ['viejo', 'El fuego lo prendiste bien. Lo demás hay que verlo.'], ['caro', 'El carbón va abajo de la carne. Abajo.']],
  incendio: [['vieja', 'Lo importante es que estamos todos. Contemos de nuevo.'], ['tincho', 'Vinimos por un vacío y vimos un incendio. Barato no fue.']],
  reseca: [['caro', 'Pasó el vino, pasó el agua, y el bocado sigue ahí.'], ['viejo', 'Jugo tuvo. Lo vi irse.'], ['tincho', 'La suela, bien. ¿El zapato lo traés después?']],
  pasada: [['vieja', 'Sin nada rojo. Por fin uno que me escucha.'], ['caro', 'Quedó como le gusta a tu mamá. Pensalo.'], ['viejo', 'Cinco minutos antes era un asado. Ahora es un recuerdo.'], ['caro', 'Jugoso, había pedido. Igual repetí, que conste.'], ['viejo', 'Se te pasó por mirar para otro lado. Está rica igual.']],
  salada: [['tincho', 'Muy rico el salar. ¿Había carne?'], ['vieja', 'Mañana los llevo a todos a tomarse la presión.'], ['primo', 'Me tomé toda la jarra. La otra también.']],
  sosa: [['abuela', 'Le faltaba sal. Lo dije desde la silla.'], ['viejo', 'La carne, bien. ¿La sal la estabas guardando para alguien?'], ['caro', 'Cocinado para un diez y condimentado para una clínica.']],
  palida: [['tincho', 'Estaba tibia de color. Un puchero con parrilla.'], ['viejo', 'La costra te la debo, dijo el asador.'], ['caro', 'De gusto, bien. De foto, no la subo.']],
  apurada: [['viejo', 'Diez minutos la tenías que dejar. Diez. El jugo quedó para la tabla.'], ['caro', 'La tabla, exquisita. Mojé el pan en la madera.']],
  tardia: [['tincho', 'Rico, eh. Como desayuno, un golazo.'], ['primo', 'Cuando empezó el asado yo iba a jardín.'], ['abuela', 'Muy rico, mi amor. ¿Qué día es?']],
};

const N_PUNTO: Record<'cruda' | 'jugosa' | 'punto' | 'cocida', string[]> = {
  cruda: ['El medio todavía no se enteró de que hubo fuego.', 'Cruda en el centro, y no poquito.'],
  jugosa: ['Quedó jugosa por dentro.', 'Roja en el medio, con jugo.'],
  punto: ['Quedó rosada en el medio.', 'A punto: rosada, sin sangre.'],
  cocida: ['Quedó cocida hasta el fondo.', 'Bien cocida, de punta a punta.'],
};
const TARGET = { jugoso: 1.55, punto: 2.45, cocido: 3.2 } as const, WANT = { jugoso: 'jugoso', punto: 'a punto', cocido: 'cocido' } as const;
const B_COSTRA: Bands = [[8.5, ['Dorada y crocante. Hubo pelea por la punta.', 'Costra de las que se escuchan.']], [6, ['Buen color, con algún claro.', 'Dorada, casi pareja.']], [3.5, ['Le faltó un golpe de brasa.', 'Color de promesa.']], [0, ['Pálida. Parece que la carne nunca vio el fuego.', 'De costra, ni noticias.']]];
const B_NEGRA: Bands = [[6, ['Dorada, con algún borde oscuro.', 'Un par de esquinas pasadas de rosca.']], [3, ['Hay partes negras. Se raspan, pero hay.', 'Un lado sí, el otro pidió perdón.']], [0, ['Eso no es costra, es revestimiento.', 'Negra. Se puede escribir en el pizarrón.']]];
const B_PAREJO: Bands = [[8.5, ['Igual de una punta a la otra.', 'Pareja de los dos lados. Eso no sale de casualidad.']], [6, ['Pareja, salvo la punta finita.', 'Casi toda del mismo punto.']], [3.5, ['Cada tajada, un mundo.', 'Un pedazo para cada gusto, sin querer.']], [0, ['Afuera una cosa, adentro otra.', 'Dos carnes distintas en el mismo corte.']]];
const B_JUGO: Bands = [[8.5, ['El pan hizo horas extras.', 'Jugo hasta en el mantel.']], [6, ['Con jugo. Se podría pedir más, pero no da.', 'Jugosa y sin quejas.']], [3.5, ['Pidió chimichurri.', 'Bajó con ayuda del vino.']], [0, ['Seca. El vino se acabó en dos bocados.', 'Más jugo tenía la tabla.']]];
const B_TIEMPO: Bands = [[8.5, ['Salió justo cuando la gente se sentaba.', 'Nadie llegó a tocar la ensalada.']], [6, ['Hubo tiempo para dos rondas de pan.', 'Un poco tarde, pero sin amotinados.']], [3.5, ['Se comieron el pan, la picada y la paciencia.', 'El Tincho llegó a marcar la pizzería.']], [0, ['El primo chico cumplió años esperando.', 'Se hizo de noche. Después, más de noche.']]];

export function outcome(m: MeatStats, x: VerdictExtra): Outcome { return build(m, x).kind; }
export function makeVerdict(stats: MeatStats, extra: VerdictExtra): Verdict { return build(stats, extra).v; }

/** One mark per kind of cut, weighted by how much of it there was. A lone piece of beef keeps its detailed verdict. */
export function makeFeast(cuts: Cut[], x: { target: VerdictExtra['target']; realSeconds: number; flares: number; hard: boolean; hurry?: number }): Verdict {
  const extra = (c: Cut): VerdictExtra => { const s = c.stats; return { ...x, flips: c.flips, rested: c.rested, coreMax: c.peak, evenness: 1 - clamp(Math.abs(s.brown[0] - s.brown[1]) * 1.3 + Math.abs(s.char[0] - s.char[1])) }; };
  const mark = (c: Cut) => { if (!c.cooked) return c.grilled > 20 ? { score: 2, note: 'Quedó en la parrilla. Nadie se animó a ir a buscarlo.', b: null } : { score: 1, note: 'Quedó sin cocinar. Para mañana, dijeron.', b: null }; if (!INFO[c.kind].beef) return { ...judge(c.kind, c.stats, c.peak, cuts.filter((q) => q.kind === c.kind).length > 1), b: null };
    const b = build({ ...c.stats, saltG: c.stats.saltG * 3.3 / Math.max(0.5, c.spec.massKg) }, /* a matambre is eaten well done: what would dry out a vacío is where it turns tender */ c.kind === 'matambre' ? { ...extra(c), target: 'cocido', coreMax: c.peak - 14 } : extra(c)), w = [...b.v.items].sort((p, q) => p.score - q.score)[0]!; const say = (t: string) => (INFO[c.kind].art === 'la' ? t : t.replace('Quedó jugosa', 'Quedó jugoso').replace('Roja en', 'Rojo en').replace('Quedó rosada', 'Quedó rosado').replace('A punto: rosada', 'A punto: rosado').replace('Quedó cocida', 'Quedó cocido').replace('Bien cocida', 'Bien cocido').replace('Cruda en', 'Crudo en').replace(/^Pálida/, 'Pálido').replace(/^Negra\b/, 'Negro').replace(/^Pareja/, 'Parejo').replace(/^Seca\b/, 'Seco').replace('Jugosa y', 'Jugoso y')); return { score: b.v.total, note: say(b.v.total >= 6.8 ? b.v.items[0]!.note : w.note), b }; };
  if (cuts.length === 1 && INFO[cuts[0]!.kind].beef) return build(cuts[0]!.stats, extra(cuts[0]!)).v;
  let W = 0, T = 0; const items: Verdict['items'] = [], beef: { w: number; k: Outcome }[] = []; let low: { score: number; c: Cut; k: Outcome | null } | null = null;
  for (const k of [...new Set(cuts.map((c) => c.kind))]) {
    const l = cuts.filter((c) => c.kind === k).map((c) => ({ c, ...mark(c) })), s = l.reduce((a, q) => a + q.score, 0) / l.length, w = Math.sqrt(l.reduce((a, q) => a + q.c.spec.massKg, 0)) + 0.35; W += w; T += w * s;
    items.push({ label: l.length > 1 ? INFO[k].many : cap(INFO[k].name), score: s, note: l.reduce((a, q) => (Math.abs(q.score - s) < Math.abs(a.score - s) ? q : a)).note }); for (const q of l) { if (q.b) beef.push({ w: q.c.spec.massKg, k: q.b.kind }); if (!low || q.score < low.score) low = { score: q.score, c: q.c, k: q.b?.kind ?? null }; }
  }
  const total = Math.round(clamp(T / W - (x.realSeconds * (x.hard ? 1.35 : 1) * (x.hurry ?? 1) > 1300 ? 1 : 0), 0, 10) * 10) / 10, main = beef.sort((a, b) => b.w - a.w)[0]?.k, kind: Outcome = total >= 8.2 ? 'gloria' : total >= 6.6 ? 'bien' : main && main !== 'gloria' && main !== 'bien' ? main : 'floja';
  const p = PHRASES[kind].filter(([, t]) => !t.startsWith('Jugoso') && !t.includes('vacío') && !t.startsWith('Sin nada rojo')), n = Math.floor(hash3(Math.round(total * 10), Math.round(x.realSeconds), cuts.length, 5) * 997), [who, phrase] = p[n % p.length]!;
  const tip = low && low.score < 7.5 ? lesson(low.c, low.k) : undefined;
  return { total, phrase, who: NAMES[who], applause: total >= 7.5, items: items.slice(0, 7), title: 'El asado del domingo', ...(tip ? { tip } : {}) };
}

/** One thing to do differently next time, for the piece that pulled the mark down most. The verdict says what happened; this says what to change. */
const LESSON: Partial<Record<Outcome, (o: string, n: string) => string>> = {
  incendio: () => 'si se prende la grasa, subí la parrilla (rueda o W) o corré la carne enseguida.',
  despareja: (o) => `da${o} vuelta una vez, cuando abajo ya tomó color: así queda parej${o === 'lo' ? 'o' : 'a'} de los dos lados.`,
  cruda: (o, n) => `a ${n} le faltó fuego. Antes de sacar${o}, apuntale: la etiqueta te dice cómo está adentro. O toca${o} con la mano (5).`,
  quemada: (o) => `cuando chisporrotea fuerte, subí la parrilla (rueda o W) y da${o} vuelta antes.`,
  reseca: (o) => `saca${o} apenas la etiqueta diga que está list${o === 'lo' ? 'o' : 'a'}: mientras descansa se sigue cocinando.`,
  pasada: (o) => `saca${o} apenas la etiqueta diga que está list${o === 'lo' ? 'o' : 'a'}: mientras descansa se sigue cocinando.`,
  salada: () => 'menos sal: una pasada de cada lado alcanza.',
  sosa: (o) => `salá antes de poner${o}: con la sal (3), mantené apretado sobre la carne.`,
  palida: () => 'armá más brasa abajo antes de empezar y bajá la parrilla (rueda o S) para que dore.',
  apurada: (o) => `deja${o} descansar un par de minutos en la tabla antes de cortar.`,
  tardia: () => 'arrancá el fuego antes y poné lo grande primero. El ×2 de arriba a la derecha ayuda a esperar.',
};
export const lesson = (c: Cut, k: Outcome | null): string | undefined => lesson0(c, k)?.replace(/\ba el\b/g, 'al');
function lesson0(c: Cut, k: Outcome | null): string | undefined {
  const o = lo(c.kind), n = the(c.kind);
  if (!c.cooked) return c.grilled > 20 ? `${n} quedó en la parrilla. Cuando la etiqueta diga que está, lleva${o} a la tabla, a la derecha.` : `${n} no llegó al fuego. Poné todo a tiempo: lo grande primero, lo chico tarda menos.`;
  if (k) return LESSON[k]?.(o, n);
  const s = c.stats, ch = Math.max(...s.char), br = Math.min(...s.brown);
  if (ch > 0.3) return `${n} se quemó: da${o} vuelta antes, o subí la parrilla (rueda o W).`;
  if (br < 0.3) return `${n} quedó sin color: más brasa abajo, o deja${o} un rato más de cada lado.`;
  return `a ${n} apuntale antes de sacar${o}: la etiqueta te dice cuándo está.`;
}

/** What happened between the knife and the plates. */
export interface Table { served: { name: string; score: number }[]; /** Pieces that slid off the board, and pieces that somebody ate before their time. */ lost: number; stolen: number; /** Raw kilos that reached the table, and what this many people eat. */ kg: number; need: number; }
const AFTER: Record<'poco' | 'pasto' | 'mesa', [CharacterId, string][]> = {
  poco: [['tincho', 'Rico lo poco que hubo. ¿Pedimos una pizza?'], ['vieja', 'La próxima avisá, que hago unos fideos.'], ['viejo', 'Me tocó un bocado. Buen bocado, eh. Uno.']],
  pasto: [['tincho', 'Lo mejor del asado se lo comió Pancho.'], ['viejo', 'La carne la hiciste bien. La caminata, no.'], ['abuela', 'Lo que cae al pasto se sopla, mi amor. Pero esto fue mucho pasto.']],
  mesa: [['caro', 'La carne estaba bien. A mí me tocó la de otro.'], ['ruben', 'Cocinaste bien y repartiste como un árbitro.'], ['viejo', 'Hay que preguntarle a cada uno qué quiere. Y después, dárselo.']],
};
/** The table has the last word: who got what they like, what fell on the way and whether there was enough. The closing line agrees with the final mark. */
export function settle(v: Verdict, t: Table): Verdict {
  const mesa = t.served.length ? t.served.reduce((a, q) => a + q.score, 0) / t.served.length : 0, ratio = t.need > 0 ? t.kg / t.need : 1, scarce = clamp((0.75 - ratio) / 0.75), empty = !t.served.length;
  let total = v.total * 0.6 + mesa * 0.4 - t.lost * 0.4 - t.stolen * 0.3 - 4.5 * scarce; if (empty) total = Math.min(total, 1.5); else total = Math.max(total, 1); /* something reached the plates: never a flat zero next to marks of 6 and 7 */ total = Math.round(clamp(total, 0, 10) * 10) / 10;
  const best = t.served.reduce((a, b) => (b.score > a.score ? b : a), t.served[0]!), worst = t.served.reduce((a, b) => (b.score < a.score ? b : a), t.served[0]!);
  const note = empty ? 'La tabla llegó vacía. Hubo ensalada, y silencio.' : t.lost ? 'Llegó la tabla, pero no toda. Pancho agradece.' : t.stolen ? `Faltó algo en la tabla. ${t.stolen > 1 ? 'Pancho y El Tincho no declaran.' : 'Nadie vio nada.'}` : worst.score < 5 ? (best.score < 5 ? 'Nadie recibió lo que había pedido.' : `${best.name}, feliz. ${worst.name}, no tanto.`) : mesa > 7.6 ? 'Cada uno recibió lo suyo. Eso no pasa nunca.' : 'Comieron todos y casi nadie cambió el plato.';
  const extra = scarce > 0.02 && !empty ? [{ label: 'Cantidad', score: Math.round(100 * (1 - scarce)) / 10, note: ratio < 0.35 ? 'Para tantos, una picada. Los demás comieron pan.' : 'Quedó corto: se repartió con cuchillo y con culpa.' }] : [];
  const tier = (x: number) => (x >= 8.2 ? 2 : x >= 6.6 ? 1 : 0), why = empty || t.lost * 0.4 > 4.5 * scarce && t.lost ? 'pasto' : scarce > 0.1 ? 'poco' : 'mesa', l = AFTER[why], [who, phrase] = l[Math.floor(hash3(Math.round(total * 10), t.served.length, t.lost, 9) * 997) % l.length]!, turned = tier(total) < tier(v.total) || empty || scarce > 0.4 || t.lost > 2;
  const tip = empty || t.lost ? 'para llevar la tabla, caminá despacio y mantenela derecha con el mouse: si se inclina, se cae lo de arriba.' : scarce > 0.1 ? 'comprá más carne en lo de Don Cacho: él calcula cuánto hace falta para cuántos.' : t.stolen ? 'cuando alguien anda cerca de la tabla, pegá una mirada (E): así no te comen nada antes de tiempo.' : worst.score < 5 && v.total >= 6 ? 'al servir, fijate qué pide cada uno y dale eso: elegís con 1, 2 y 3.' : v.tip;
  return { ...v, ...(tip ? { tip } : {}), total, applause: total >= 7.5, items: [...v.items.slice(0, 6 - extra.length), ...extra, { label: 'La mesa', score: Math.round(mesa * 10) / 10, note }], ...(turned ? { who: NAMES[who], phrase } : {}) };
}

function build(m: MeatStats, x: VerdictExtra): { v: Verdict; kind: Outcome } {
  const k = Math.floor(hash3(Math.round(m.coreC * 10), Math.round(m.saltG * 10), Math.round(x.realSeconds), x.flips + 11) * 997);
  const d0 = doneness(m), d = d0 > 2.2 ? d0 + 1.3 * smooth(62, 75, x.coreMax ?? m.coreC) : d0, off = d - TARGET[x.target], raw = rawness(m), burn = (m.charArea[0] + m.charArea[1]) / 2, worst = Math.max(...m.charArea);

  let punto = 10 - 5.2 * Math.max(0, Math.abs(off) - 0.4);
  if (raw > 0.12) punto = Math.min(punto, lerp(6, 0.5, smooth(0.12, 0.45, raw)));
  const side = (i: 0 | 1) => 10 * smooth(0.08, 0.50, m.brown[i]) * (1 - smooth(0.05, 0.5, m.charArea[i]));
  const costra = 0.5 * (side(0) + side(1)) * 0.55 + Math.min(side(0), side(1)) * 0.45;
  const parejo = 10 * clamp(x.evenness) * (raw > 0.15 && worst > 0.2 ? 0.4 : 1) - 1.5 * Math.abs(m.brown[0] - m.brown[1]);
  const even = Math.min(parejo, 10 * (1 - smooth(0.25, 0.7, raw)));   // raw all through is not "even"
  let jugo = 10 * smooth(0.42, 0.8, m.moisture) - 2.5 * smooth(1800, 3600, x.rested) - (x.rested < 240 ? 3 * (1 - x.rested / 240) : 0);
  if (raw > 0.3) jugo = Math.min(jugo, 5);
  const s = m.saltG, sal = s < 12 ? 10 * smooth(0.5, 12, s) : 10 * (1 - smooth(26, 56, s));
  const tiempo = 10 * (1 - smooth(420, 900, x.realSeconds * (x.hard ? 1.35 : 1) * (x.hurry ?? 1)));
  const sc = [punto, costra, even, jugo, sal, tiempo].map((v) => Math.round(clamp(v, 0, 10)));
  const W = [0.3, 0.2, 0.12, 0.18, 0.13, 0.07];
  let total = sc.reduce((a, v, i) => a + v * W[i]!, 0);
  // some things no average can forgive
  if (raw > 0.3) total = Math.min(total, 3.4); else if (raw > 0.16) total = Math.min(total, 5.4);
  if (burn > 0.45) total = Math.min(total, 2.8); else if (worst > 0.35) total = Math.min(total, 4.8);
  if (sc[4]! <= 2) total = Math.min(total, 5.9);
  if (sc[3]! <= 2) total = Math.min(total, 5);
  if (off > 0.95) total = Math.min(total, 7);
  if (sc[1]! <= 3) total = Math.min(total, 6.4);
  total = Math.min(total, lerp(5.8, 10, smooth(0.08, 0.42, Math.min(...m.brown))));       // a face that never coloured
  if (x.rested < 90) total = Math.min(total, 7.9);
  if (sc[5]! <= 2) total = Math.min(total - 1, 7.4);
  total = Math.round(clamp(total, 0, 10) * 10) / 10;

  const kind: Outcome =
    burn > 0.45 && x.flares >= 3 ? 'incendio' : raw > 0.16 && worst > 0.25 ? 'despareja' : raw > 0.16 ? 'cruda' : worst > 0.35 ? 'quemada'
      : m.moisture < 0.55 ? 'reseca' : sc[4]! <= 3 ? (s > 26 ? 'salada' : 'sosa') : off > 0.95 ? 'pasada' : sc[1]! <= 3 && burn < 0.08 ? 'palida'
        : x.rested < 90 ? 'apurada' : sc[5]! <= 2 ? 'tardia' : total >= 8.4 ? 'gloria' : total >= 6.8 ? 'bien' : 'floja';

  const cat = d < 1 || raw > 0.16 ? 'cruda' : d < 2 ? 'jugosa' : d < 3 ? 'punto' : 'cocida';
  const want = sc[0]! >= 8 ? (cat === 'cocida' && x.target !== 'cocido' ? '' : ' Como la pidieron.') : cat === 'cruda' ? '' : ` La querían ${WANT[x.target] === 'a punto' ? 'a punto' : WANT[x.target] === 'jugoso' ? 'jugosa' : 'cocida'}.`;
  const salN = sc[4]! >= 8 ? ['Ni una mano de más.', 'Justa. Nadie buscó el salero.'] : s < 12 ? (sc[4]! <= 3 ? ['Alguien preguntó si era una dieta.', 'La sal quedó en la bolsa.'] : ['Un poco tímida la mano.', 'Pasó el salero, pero poco.'])
    : sc[4]! <= 3 ? ['Se terminó el agua antes que la carne.', 'Con esto se cura un jamón.'] : ['Una mano de más. Se tomó agua.', 'Saladita. Pidió pan.'];
  const jugoN = x.rested < 90 && sc[3]! < 8 && raw <= 0.16 && m.moisture > 0.6 ? ['La cortaste sin descanso: el jugo quedó en la tabla.'] : raw > 0.3 ? ['Jugo tiene. Todo el que traía de la carnicería.'] : null;
  const oneSide = sc[1]! < 7 && worst < 0.14 && Math.max(...m.brown) > 0.35 && Math.min(...m.brown) < 0.2;
  const bC = burn > 0.08 || worst > 0.14 ? B_NEGRA : B_COSTRA;
  // "pasada" covers both well done (first two phrases) and merely past the target (the rest)
  const all = PHRASES[kind].filter(([, t]) => cat === 'jugosa' || !t.startsWith('Jugoso, no crudo')), p = kind === 'pasada' ? (cat === 'cocida' ? all.slice(0, 3) : all.slice(3)) : all, [who, phrase] = p[k % p.length]!;
  return {
    kind,
    v: {
      total, phrase, who: NAMES[who], applause: total >= 7.5 && (kind === 'gloria' || kind === 'bien'),
      items: [
        { label: 'Punto', score: sc[0]!, note: N_PUNTO[cat][k % 2]! + want },
        { label: 'Costra', score: sc[1]!, note: oneSide ? ['De un lado, dorada. Del otro, un susto.', 'Un lado conoció la brasa. Al otro le contaron.'][(k >> 1) % 2]! : note(bC, sc[1]!, k >> 1) },
        { label: 'Parejo', score: sc[2]!, note: note(B_PAREJO, sc[2]!, k >> 2) },
        { label: 'Jugosidad', score: sc[3]!, note: jugoN ? jugoN[0]! : note(B_JUGO, sc[3]!, k >> 3) },
        { label: 'Sal', score: sc[4]!, note: salN[(k >> 4) % 2]! },
        { label: 'Tiempo', score: sc[5]!, note: note(B_TIEMPO, sc[5]!, k >> 5) },
      ],
    },
  };
}
/** For the recording script. */
export const VERDICT_PHRASES: readonly { id: string; who: CharacterId; outcome: Outcome; text: string }[] =
  (Object.keys(PHRASES) as Outcome[]).flatMap((o) => PHRASES[o].map(([who, text], i) => ({ id: `${who}-veredicto-${o}-${i + 1}`, who, outcome: o, text })));
