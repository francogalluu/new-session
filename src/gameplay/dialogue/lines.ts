/**
 * Every line of milestone 1. Ids are permanent (they name the recordings), text is Rioplatense and meant to be said
 * aloud. Running jokes: la ensalada nobody eats, el setenta y ocho, "yo no digo nada", Tandil, el hielo del Tincho,
 * la pizzería, "¿ya está?", Pancho's slow approach.
 */
import type { Facts, Line, TriggerDef } from './types';

/** Physical thresholds, in one place so they can be matched to the solver's real ranges. */
export const TH = {
  fluxCold: 4000, fluxGoodLo: 5200, fluxGoodHi: 17000, fluxHot: 23000,     // W/m² at the grill plane
  grillLow: 0.165, grillHigh: 0.355,                                        // m
  brownPale: 0.16, brownNice: 0.42, charBurnt: 0.16, charSmell: 0.07,       // face means / charred area fraction
  saltNone: 1.5, saltLow: 7, saltHigh: 34,                                  // g on a 1.9 kg vacío
  coreRaw: 44, coreNear: 47, coreJug: 52, coreOk: 64, coreOver: 69, dry: 0.62,
  restShort: 90, restLong: 1500,                                            // simulated s
} as const;

const cooking = (f: Facts) => f.c.phase === 'cocinando' && f.onGrill;
const burnt = (s: { area: number }) => s.area > TH.charBurnt;
const early = (f: Facts) => f.c.phase === 'previa' || cooking(f);

export const TRIGGERS: TriggerDef[] = [
  /* urgent */
  { id: 'llama.nueva', desc: 'Se prende la grasa (llamarada)', prio: 3, cooldown: 14, when: (f) => f.flareT > 0 && f.flareT < 5 },
  { id: 'quema.abajo', desc: 'La cara de abajo se está quemando', prio: 3, cooldown: 22, max: 4, when: (f) => cooking(f) && (f.down.area > 0.34 || (f.down.area > TH.charSmell && f.charRise > 0.025)) },
  { id: 'vuelta.quemada', desc: 'Da vuelta la carne y está quemada', prio: 3, cooldown: 12, max: 4, when: (f) => f.count.flip! > 0 && f.sinceFlip < 5 && burnt(f.up) },
  /* reactions */
  { id: 'cortar.despareja', desc: 'Corta y está quemada por afuera y cruda por adentro', prio: 3, cooldown: 30, max: 1, when: (f) => f.c.phase === 'cortando' && f.raw > 0.12 && Math.max(f.up.area, f.down.area) > 0.2 },
  { id: 'cortar.salada', desc: 'Prueban y está salada', prio: 2, cooldown: 12, max: 2, when: (f) => (f.c.phase === 'cortando' || f.c.phase === 'final') && f.phaseT > 4 && f.salt > TH.saltHigh },
  { id: 'cortar.sosa', desc: 'Prueban y no tiene sal', prio: 2, cooldown: 12, max: 2, when: (f) => (f.c.phase === 'cortando' || f.c.phase === 'final') && f.phaseT > 4 && f.salt < TH.saltNone },
  { id: 'cortar.quemada', desc: 'Corta y está quemada por afuera', prio: 3, cooldown: 9, max: 2, when: (f) => f.c.phase === 'cortando' && Math.max(f.up.area, f.down.area) > 0.3 },
  { id: 'cortar.crudo', desc: 'Corta y está cruda en el medio', prio: 3, cooldown: 7, max: 3, when: (f) => f.c.phase === 'cortando' && f.raw > 0.16 },
  { id: 'reposo.salteado', desc: 'Corta sin dejar descansar', prio: 3, cooldown: 9, max: 2, when: (f) => f.c.phase === 'cortando' && f.rested < TH.restShort && f.moisture < 0.97 },
  { id: 'cortar.seco', desc: 'Corta y está pasada o seca', prio: 2, cooldown: 7, max: 3, when: (f) => f.c.phase === 'cortando' && f.raw < 0.05 && (f.moisture < TH.dry || f.corePeak > 67) },
  { id: 'cortar.jugoso', desc: 'Corta y está jugosa', prio: 2, cooldown: 7, max: 3, when: (f) => f.c.phase === 'cortando' && f.raw < 0.16 && f.moisture >= TH.dry && f.corePeak < 58 },
  { id: 'cortar.punto', desc: 'Corta y está a punto', prio: 2, cooldown: 7, max: 3, when: (f) => f.c.phase === 'cortando' && f.raw < 0.16 && f.moisture >= TH.dry && f.corePeak >= 58 && f.corePeak <= 67 },
  { id: 'volver', desc: 'Vuelve a poner la carne que ya había sacado', prio: 2, cooldown: 40, max: 2, when: (f) => cooking(f) && f.sincePlace < 7 && f.count.place! > 1 },
  { id: 'poner.frio', desc: 'Pone la carne sin brasa abajo', prio: 2, cooldown: 60, max: 2, when: (f) => cooking(f) && f.sincePlace < 7 && f.flux < TH.fluxCold },
  { id: 'poner.fuerte', desc: 'Pone la carne con fuego demasiado fuerte', prio: 2, cooldown: 60, max: 2, when: (f) => cooking(f) && f.sincePlace < 7 && f.flux > TH.fluxHot },
  { id: 'poner', desc: 'Pone el vacío en la parrilla', prio: 2, cooldown: 40, max: 2, when: (f) => cooking(f) && f.sincePlace < 9 && f.count.place! < 2 && f.flux >= TH.fluxCold },
  { id: 'vuelta.muchas', desc: 'Da vuelta la carne demasiadas veces', prio: 2, cooldown: 16, max: 4, when: (f) => f.sinceFlip < 4 && f.c.flips >= 4 },
  { id: 'vuelta.temprano', desc: 'La da vuelta apenas la puso', prio: 2, cooldown: 30, max: 2, when: (f) => cooking(f) && f.sinceFlip < 4 && f.cookT < 45 },
  { id: 'vuelta.linda', desc: 'Da vuelta y la costra es perfecta', prio: 2, cooldown: 14, max: 4, when: (f) => f.sinceFlip < 6 && f.up.brown > TH.brownNice && f.up.area < 0.07 },
  { id: 'vuelta.palida', desc: 'Da vuelta y está pálida', prio: 2, cooldown: 20, max: 3, when: (f) => f.sinceFlip < 5 && f.up.brown < TH.brownPale && f.up.area < 0.05 },
  { id: 'llama.repetida', desc: 'Tercera llamarada o más', prio: 3, cooldown: 26, max: 2, when: (f) => f.flares >= 3 && f.flareT > 0 && f.flareT < 6 },
  { id: 'llama.larga', desc: 'La llamarada no para', prio: 3, cooldown: 12, max: 3, when: (f) => f.flareT > 6 },
  { id: 'llama.fin', desc: 'Se apaga la llamarada', prio: 2, cooldown: 24, max: 3, when: (f) => f.flares > 0 && f.flareT === 0 && f.sinceFlare < 4 },
  { id: 'levantar.cruda', desc: 'Saca la carne y todavía está cruda', prio: 2, cooldown: 30, max: 2, when: (f) => f.c.phase === 'reposo' && f.phaseT < 9 && f.core < TH.coreRaw && f.cookT > 5 },
  { id: 'levantar.quemada', desc: 'Saca la carne quemada', prio: 2, cooldown: 30, max: 2, when: (f) => f.c.phase === 'reposo' && f.phaseT < 9 && Math.max(f.up.area, f.down.area) > 0.3 },
  { id: 'levantar.bien', desc: 'Saca la carne en buen punto', prio: 2, cooldown: 30, max: 2, when: (f) => f.c.phase === 'reposo' && f.phaseT < 9 && f.core >= TH.coreRaw && Math.max(f.up.area, f.down.area) <= 0.3 },
  { id: 'sal.mucha', desc: 'Se le va la mano con la sal', prio: 2, cooldown: 14, max: 3, when: (f) => f.salt > TH.saltHigh && f.sinceSalt < 6 },
  { id: 'sal.bien', desc: 'Sala bien', prio: 1, cooldown: 25, max: 2, when: (f) => f.sinceSalt < 5 && f.salt > TH.saltLow && f.salt < TH.saltHigh * 0.8 },
  { id: 'soplar.mucho', desc: 'Abanica sin parar', prio: 2, cooldown: 30, max: 2, when: (f) => f.recent('blow') >= 6 },
  { id: 'soplar', desc: 'Abanica las brasas', prio: 1, cooldown: 26, max: 3, when: (f) => f.acts.has('blow') },
  { id: 'pala.mucho', desc: 'Mueve las brasas sin parar', prio: 1, cooldown: 40, max: 2, when: (f) => f.recent('rake') >= 8 },
  { id: 'pala', desc: 'Mueve las brasas con la pala', prio: 1, cooldown: 34, max: 3, when: (f) => f.acts.has('rake') },
  { id: 'tronco', desc: 'Echa otro leño', prio: 2, cooldown: 24, max: 3, when: (f) => f.acts.has('log') },
  { id: 'mano.mucho', desc: 'Prueba con la mano por tercera vez', prio: 2, cooldown: 40, max: 2, when: (f) => f.acts.has('hand') && f.count.hand! >= 3 },
  { id: 'mano', desc: 'Pone la mano sobre la parrilla', prio: 2, cooldown: 22, max: 3, when: (f) => f.acts.has('hand') },
  { id: 'manija', desc: 'Sube y baja la parrilla sin parar', prio: 1, cooldown: 40, max: 2, when: (f) => f.recent('crank_up') >= 2 && f.recent('crank_down') >= 2 },
  /* state remarks */
  { id: 'sal.nada', desc: 'Lleva rato en la parrilla y no tiene sal', prio: 1, cooldown: 34, hold: 4, max: 3, when: (f) => cooking(f) && f.cookT > 32 && f.salt < TH.saltNone },
  { id: 'pasado', desc: 'Se está pasando de cocción', prio: 2, cooldown: 24, hold: 2, max: 4, when: (f) => cooking(f) && f.core > TH.coreOver },
  { id: 'seco', desc: 'La carne perdió casi todo el jugo', prio: 1, cooldown: 60, hold: 2, max: 1, when: (f) => cooking(f) && f.moisture < TH.dry },
  { id: 'punto.justo', desc: 'Está en su punto, hay que sacarla', prio: 2, cooldown: 22, hold: 2, max: 4, when: (f) => cooking(f) && f.core >= TH.coreJug && f.core < TH.coreOk },
  { id: 'punto.cerca', desc: 'Le falta poco', prio: 1, cooldown: 26, hold: 1, max: 3, when: (f) => cooking(f) && f.core >= TH.coreNear && f.core < TH.coreJug },
  { id: 'parrilla.baja', desc: 'La parrilla está demasiado baja', prio: 1, cooldown: 34, hold: 3, max: 3, when: (f) => cooking(f) && f.c.grillH < TH.grillLow },
  { id: 'parrilla.alta', desc: 'La parrilla está demasiado alta', prio: 1, cooldown: 34, hold: 3, max: 3, when: (f) => cooking(f) && f.c.grillH > TH.grillHigh },
  { id: 'brasas.mueren', desc: 'Se apagan las brasas con la carne puesta', prio: 1, cooldown: 26, hold: 5, max: 5, when: (f) => cooking(f) && f.sincePlace > 12 && f.flux < TH.fluxCold },
  { id: 'brasas.fuerte', desc: 'Demasiada brasa', prio: 1, cooldown: 30, hold: 4, max: 3, when: (f) => cooking(f) && f.flux > TH.fluxHot },
  { id: 'vuelta.nunca', desc: 'Lleva mucho sin darla vuelta', prio: 1, cooldown: 34, max: 4, when: (f) => cooking(f) && f.cookT > 215 && f.c.flips === 0 && f.down.brown > 0.72 },
  { id: 'palida', desc: 'Pasa el tiempo y la carne no toma color', prio: 1, cooldown: 34, hold: 3, max: 4, when: (f) => cooking(f) && f.cookT > 80 && f.sinceFlip > 70 && f.down.brown < TH.brownPale },
  { id: 'brasas.bien', desc: 'El fuego está parejo y bien', prio: 1, cooldown: 70, hold: 14, max: 3, when: (f) => cooking(f) && f.flareT === 0 && f.flux > TH.fluxGoodLo && f.flux < TH.fluxGoodHi && !burnt(f.up) && f.down.area < 0.04 && (f.cookT < 75 || f.down.brown > TH.brownPale || f.sinceFlip < 65) },
  { id: 'previa.brasas', desc: 'Antes de poner la carne, todavía no hay brasa', prio: 1, cooldown: 24, hold: 5, max: 4, when: (f) => f.c.phase === 'previa' && f.t > 16 && f.flux < TH.fluxCold },
  { id: 'previa.espera', desc: 'Hay brasa y no pone la carne', prio: 1, cooldown: 19, max: 5, when: (f) => f.c.phase === 'previa' && f.t > 34 && f.flux >= TH.fluxCold },
  { id: 'reposo.largo', desc: 'Dejó descansar la carne demasiado', prio: 1, cooldown: 25, max: 2, when: (f) => f.c.phase === 'reposo' && f.rested > TH.restLong },
  { id: 'espera', desc: 'El asador no hace nada hace rato', prio: 1, cooldown: 36, max: 4, when: (f) => cooking(f) && f.c.sinceAction > 28 },
  { id: 'espera.larga', desc: 'La familia tiene hambre, ya pasó mucho tiempo', prio: 1, cooldown: 30, max: 6, when: (f) => early(f) && f.t > 320 },
  { id: 'hambre', desc: 'El primo chico tiene hambre (cada dos minutos)', prio: 1, cooldown: 62, max: 5, when: (f) => (early(f) && f.t > 40) },
  { id: 'final.bien', desc: 'Todos comen y salió bien', prio: 2, cooldown: 4, max: 4, when: (f) => f.c.phase === 'final' && goodEnd(f) },
  { id: 'final.mal', desc: 'Todos comen y salió mal', prio: 2, cooldown: 4, max: 4, when: (f) => f.c.phase === 'final' && !goodEnd(f) },
  /* chatter, only when nothing else is going on */
  { id: 'reposo', desc: 'La carne descansa en la tabla', prio: 0, cooldown: 10, max: 7, when: (f) => f.c.phase === 'reposo' && f.phaseT > 5 },
  { id: 'previa.inicio', desc: 'Empieza la tarde, el fuego recién arranca', prio: 0, cooldown: 7, max: 5, when: (f) => f.c.phase === 'previa' && f.t > 2.5 },
  { id: 'charla', desc: 'Charla mientras la carne se hace', prio: 0, cooldown: 9, when: (f) => cooking(f) && f.sincePlace > 9 && f.flareT === 0 },
];

function goodEnd(f: Facts): boolean {
  return Math.max(f.up.area, f.down.area) < 0.22 && f.raw < 0.16 && f.moisture > TH.dry && f.corePeak < 69 && f.salt > TH.saltNone && f.salt < TH.saltHigh * 1.3;
}

const L: Line[] = [];
const add = (trigger: string, ...rows: [id: string, text: string, x?: Partial<Line>][]) => {
  for (const [id, text, x] of rows) L.push({ id, who: id.split('-')[0] as Line['who'], trigger, text, ...x });
};
/** Lines that only come out as somebody's answer. */
const ans = (...rows: [id: string, text: string, x?: Partial<Line>][]) => add('', ...rows);

/* ================================================================== la previa */
add('previa.inicio',
  ['viejo-eso-es-el-fuego', '¿Ese es el fuego? Ah. No, no. Preguntaba.'],
  ['vieja-hice-ensalada', 'Hice ensalada para todos. Ya sé que no la van a comer, pero la hice.'],
  ['tincho-traje-hielo', 'Perdón la hora. Traje hielo. Bueno, traía.', { then: 'caro-bolsa-de-agua' }],
  ['caro-jugoso-pero', 'El mío jugoso, pero no crudo. Pero tampoco a punto. Vos me entendés.', { replies: [
    { label: 'Clarísimo', mood: 1, then: 'caro-confio' }, { label: 'Ni un poco', mood: -1, then: 'caro-mirame-a-mi' }] }],
  ['ruben-te-voy-diciendo', 'Vos hacé tranquilo, que yo te voy diciendo.', { then: 'viejo-dios-nos-libre' }],
  ['abuela-las-mollejas', '¿Y las mollejas?', { then: 'vieja-hoy-hay-vacio' }],
  ['primo-ya-esta', '¿Ya está?', { then: 'abuela-todavia-no' }],
  ['pancho-se-sienta', '(Pancho se sienta mirando a la parrilla. Tiene toda la tarde.)'],
);
ans(
  ['caro-bolsa-de-agua', 'Trajiste una bolsa de agua, Tincho.'],
  ['caro-confio', 'Confío en vos. No sé por qué, pero confío.', { mood: 1 }],
  ['caro-mirame-a-mi', 'Cuando me veas la cara, te vas a dar cuenta.'],
  ['viejo-dios-nos-libre', 'Dios nos libre.'],
  ['vieja-hoy-hay-vacio', 'Hoy hay vacío, mamá.', { then: 'abuela-yo-pregunte' }],
  ['abuela-yo-pregunte', 'Yo pregunté, nomás.'],
  ['abuela-todavia-no', 'Todavía no la puso, corazón.'],
);
add('previa.brasas',
  ['viejo-ni-la-pava', 'Con eso no calentás ni la pava.'],
  ['ruben-con-la-llama', 'Ponela con la llama, así ganás tiempo.', { advice: 'mal', then: 'viejo-ganas-carbon' }],
  ['ruben-primero-brasa', 'Primero la brasa abajo, después la carne. Esa te la regalo.', { advice: 'bien' }],
  ['abuela-esperaba-sentado', 'Tu abuelo esperaba la brasa sentado. Una vez se durmió y comimos a las seis.'],
  ['caro-almorce-liviano', 'Yo almorcé una galletita de arroz por este asado. Te aviso.'],
);
ans(['viejo-ganas-carbon', 'Tiempo no sé. Carbón, seguro.']);
add('previa.espera',
  ['vieja-esta-mirandote', 'Nene, la carne está ahí, mirándote. Ponela.'],
  ['viejo-esa-brasa-esta', 'Esa brasa ya está. No se va a poner más linda.'],
  ['ruben-en-tandil-platos', 'En Tandil, a esta hora, ya están lavando los platos.'],
  ['tincho-pasamos-al-mate', '¿Arrancamos o vuelvo al mate? A mí me da lo mismo. Mentira, no me da lo mismo.'],
  ['primo-la-pongo-yo', '¿La pongo yo? Yo sé. La agarro y la pongo.'],
);

/* ================================================================== a la parrilla */
add('poner',
  ['viejo-manos-en-los-bolsillos', 'Ahí está. Ahora, las manos en los bolsillos.'],
  ['caro-ese-ruidito', 'Ay, ese ruidito. Ya te perdoné todo.', { mood: 1 }],
  ['primo-ahora-ya-esta', '¿Y ahora ya está?', { needs: 'primo-ya-esta' }],
  ['vieja-lavaste-las-manos', '¿Te lavaste las manos vos?', { replies: [
    { label: 'Sí, ma', mood: 1, then: 'vieja-con-jabon' }, { label: 'El fuego desinfecta', mood: -1, then: 'vieja-igual-que-tu-padre' }] }],
  ['pancho-se-acerca-uno', '(Pancho avanza una baldosa.)'],
);
ans(['vieja-con-jabon', '¿Con jabón?'], ['vieja-igual-que-tu-padre', 'Igual que tu padre. Igual.', { then: 'viejo-yo-que-hice' }], ['viejo-yo-que-hice', '¿Y yo qué hice?']);
add('volver',
  ['viejo-volvio-extranaba', 'Volvió. Extrañaba.'],
  ['tincho-quien-se-arrepintio', '¿Quién se arrepintió, la carne o vos?'],
);
add('poner.frio',
  ['viejo-no-hace-ruido', 'No hace ruido. Cuando no hace ruido, mala señal.'],
  ['caro-sala-de-espera', 'Eso no es una parrilla, es una sala de espera.'],
  ['tincho-a-tomar-sol', 'La pusiste a tomar sol.'],
  ['ruben-que-entre-en-confianza', 'Así, fría. Que la carne entre en confianza.', { advice: 'mal' }],
);
add('poner.fuerte',
  ['viejo-no-te-hizo-nada', 'Está muy fuerte. Subila un poco, que la carne no te hizo nada.'],
  ['vieja-se-arrebata', '¡Se te va a arrebatar, nene! ¡Se arrebata!'],
  ['ruben-que-selle', '¡Eso! ¡Bien fuerte, que selle! El jugo queda encerrado.', { advice: 'mal', then: 'viejo-encerrado-vos' }],
);
ans(['viejo-encerrado-vos', 'Encerrado tendrías que estar vos, Rubén.']);

/* ================================================================== la espera */
add('charla',
  ['viejo-no-digo-nada', 'Yo no digo nada.'],
  ['viejo-sigo-sin-decir', 'Sigo sin decir nada, ojo.', { needs: 'viejo-no-digo-nada' }],
  ['viejo-van-tres', 'Con esta van tres veces que no digo nada. Anotalo.', { needs: 'viejo-sigo-sin-decir' }],
  ['ruben-el-secreto', '¿Sabés cuál es el secreto? Después te digo.'],
  ['ruben-el-secreto-dos', 'El secreto es la paciencia. Y un cuñado en el frigorífico.', { needs: 'ruben-el-secreto' }],
  ['ruben-le-hablan', 'En Tandil, al vacío le hablan. Bajito, pero le hablan.', { then: 'caro-y-contesta' }],
  ['ruben-un-lado-o-el-otro', 'El vacío va primero del lado de la grasa. O del otro. Uno de los dos, seguro.', { when: (f) => f.cookT < 90 }],
  ['ruben-no-lo-pinches', 'No lo pinches, que se va el jugo. Pinza, siempre pinza.', { advice: 'bien' }],
  ['ruben-un-chorro-de-soda', 'Un chorrito de soda por arriba y queda como manteca.', { advice: 'mal' }],
  ['vieja-sin-nada-rojo', 'El mío bien cocido, sin nada rojo. Que no me mire.'],
  ['vieja-arrancar-ensalada', '¿Nadie quiere ir arrancando con la ensalada?', { needs: 'vieja-hice-ensalada', then: 'tincho-no-esperamos' }],
  ['vieja-ensalada-lechuga', 'La ensalada tiene palta, eh. Palta le puse.', { needs: 'vieja-arrancar-ensalada' }],
  ['vieja-abrigo', 'Está refrescando. Ponete algo. Al lado del fuego también se toma frío.'],
  ['abuela-setenta-y-ocho', 'A tu abuelo se le quemó uno en el setenta y ocho. No lo nombramos más.', { then: 'caro-al-asado-o' }],
  ['abuela-mollejas-no-hay', 'Mollejas no hay, me dijeron. No, está bien. Está bien.', { needs: 'abuela-las-mollejas' }],
  ['abuela-estas-comiendo', 'Vení que te veo la cara. ¿Vos estás comiendo?', { replies: [
    { label: 'En eso estoy, abuela', mood: 1, then: 'abuela-comes-parado' }, { label: 'Si sale esto, sí', mood: 0, then: 'abuela-va-a-salir' }] }],
  ['tincho-no-ayudo', 'Yo no ayudo para no molestar, eh.', { then: 'viejo-venis-barbaro' }],
  ['tincho-algo-para-picar', '¿Hay algo para picar? No para mí. Pregunto en general.'],
  ['tincho-fernet', '¿Fernet hay, o vamos a hacer como que no pasa nada?', { then: 'caro-con-que-hielo' }],
  ['caro-pantalon-elastico', 'Me vine con el pantalón de elástico. No me falles.'],
  ['caro-traje-el-postre', 'Yo traje el postre, así que puedo opinar. Tincho, vos no.'],
  ['caro-humo-en-el-pelo', 'Voy a tener olor a humo hasta el jueves. Más te vale.'],
  ['primo-minutos-de-verdad', '¿Cuánto falta, en minutos de verdad?', { replies: [
    { label: 'Cinco', mood: 1, then: 'primo-cinco-de-los-tuyos' }, { label: 'Cuando esté', mood: -1, then: 'primo-eso-no-es-un-numero' }] }],
  ['primo-siete-panes', 'Me comí siete panes y no me llené. Fue una prueba.'],
  ['primo-la-vaca', '¿La vaca tenía nombre?', { then: 'vieja-come-pan' }],
  ['tincho-que-epoca', '¿Se acuerdan cuando se prendió todo? Qué época.', { when: (f) => f.flares > 0 && f.sinceFlare > 30 }],
  ['vieja-el-delantal', 'Con la llamarada esa se me fue el alma al piso. Ya la levanté.', { when: (f) => f.flares > 0 && f.sinceFlare > 20 }],
  ['caro-te-estoy-defendiendo', 'Te estoy defendiendo en la mesa, eh. No me hagas quedar mal.', { when: (f) => f.mood.caro >= 2 }],
  ['caro-me-llevo-el-postre', 'No estoy enojada. Traje el postre y me lo puedo llevar, nada más.', { needs: 'caro-traje-el-postre', when: (f) => f.mood.caro <= -1 }],
  ['vieja-salio-a-mi', 'Mirá qué bien que va. Salió a mí.', { when: (f) => f.mood.vieja >= 1 && f.down.area < 0.05, then: 'viejo-en-que' }],
  ['viejo-las-vueltas-las-cuento', 'Las vueltas las voy contando, eh. Tranquilo.', { when: (f) => f.c.flips >= 3 }],
  ['pancho-suspira', '(Pancho suspira.)'],
  ['pancho-se-acerca-dos', '(Pancho avanza otra baldosa. Mira para otro lado.)', { needs: 'pancho-se-acerca-uno' }],
  ['pancho-se-acerca-tres', '(Pancho ya está al lado. Nadie lo vio llegar.)', { needs: 'pancho-se-acerca-dos' }],
);
ans(
  ['viejo-en-que', '¿En qué?'],
  ['caro-y-contesta', '¿Y qué les contesta?', { then: 'ruben-depende' }], ['ruben-depende', 'Depende del corte.'],
  ['tincho-no-esperamos', 'No, no, esperamos. No hay apuro.'],
  ['caro-al-asado-o', '¿Al asado o al abuelo?', { then: 'abuela-a-ninguno' }], ['abuela-a-ninguno', 'Un tiempo, a ninguno de los dos.'],
  ['abuela-comes-parado', 'Parado, comés. Eso no es comer.'], ['abuela-va-a-salir', 'Va a salir, mi amor. Y si no sale, hay milanesas.', { mood: 1 }],
  ['viejo-venis-barbaro', 'Venís bárbaro.'],
  ['caro-con-que-hielo', '¿Con qué hielo, Tincho? ¿Con qué hielo?', { needs: 'tincho-traje-hielo' }],
  ['primo-cinco-de-los-tuyos', '¿Cinco de los tuyos o cinco de los de la escuela?'], ['primo-eso-no-es-un-numero', 'Eso no es un número.'],
  ['vieja-come-pan', 'Comé pan, mi amor.'],
);
add('hambre',
  ['primo-y-ahora', '¿Y ahora?'],
  ['primo-ahora-si', 'Ahora sí. ¿Ahora sí?', { needs: 'primo-y-ahora' }],
  ['primo-no-pregunto-mas', 'No pregunto más. ¿Ya está?', { needs: 'primo-ahora-si' }],
  ['primo-pregunta-pancho', 'Dice Pancho que si ya está.', { needs: 'primo-no-pregunto-mas' }],
  ['primo-me-olvide', 'Me olvidé de qué era tener comida.', { needs: 'primo-pregunta-pancho' }],
);
add('espera',
  ['ruben-dormiste-o-tecnica', '¿Te dormiste o es técnica?'],
  ['viejo-asi-quieto', 'Así, quieto. El que menos toca, mejor cocina.', { when: (f) => f.flux > TH.fluxCold && f.down.area < TH.charSmell }],
  ['tincho-se-tildo', 'Se tildó. ¿Alguien sabe reiniciarlo?'],
  ['caro-miramos-el-humo', '¿El asador nos cuenta algo o miramos el humo?', { replies: [
    { label: 'Ya sale', mood: 0, then: 'caro-ya-sale-dijiste' }, { label: 'El humo es parte del show', mood: 1, then: 'caro-lindo-show' }] }],
);
ans(['caro-ya-sale-dijiste', '"Ya sale." Lo voy a anotar con la hora.', { mood: -1 }], ['caro-lindo-show', 'Lindo show. Me lloran los ojos de la emoción.']);
add('espera.larga',
  ['tincho-pedimos-pizza', '¿Falta mucho o vamos mirando pizzerías?', { replies: [
    { label: 'Ya sale', mood: 0, then: 'tincho-ese-ya-sale' }, { label: '¿Querés venir vos?', mood: 1, then: 'tincho-desde-aca-ayudo' }] }],
  ['tincho-pizzeria-cuarenta', 'La pizzería dice cuarenta minutos. Es una carrera, pero sin presión.', { needs: 'tincho-pedimos-pizza' }],
  ['caro-ensalada-otros-ojos', 'Estoy empezando a mirar la ensalada con otros ojos.', { needs: 'vieja-hice-ensalada', then: 'vieja-tiene-palta' }],
  ['vieja-empanadas', 'Les voy calentando unas empanadas, por las dudas.', { then: 'caro-habia-empanadas' }],
  ['abuela-ya-acostada', 'Yo a esta hora ya estoy acostada. Pero por vos hago el esfuerzo.'],
  ['ruben-lindo-dia', 'Hacía tiempo que no veía un asado de noche. Es otra cosa, eh.', { when: (f) => f.t > 520 }],
  ['viejo-me-crecio-la-barba', 'Me afeité para venir. Mirá cómo estoy.'],
);
ans(
  ['tincho-ese-ya-sale', 'Ese "ya sale" lo conozco. Es el que uso yo cuando todavía estoy en la ducha.'],
  ['tincho-desde-aca-ayudo', 'No, no. Yo desde acá te acompaño.'],
  ['vieja-tiene-palta', '¡Tiene palta!', { needs: 'vieja-ensalada-lechuga' }],
  ['caro-habia-empanadas', '¿Había empanadas? ¿Todo este tiempo había empanadas?'],
);

/* ================================================================== color */
add('palida',
  ['vieja-tomale-la-presion', 'Está pálida, pobre. ¿Le tomaste la presión?'],
  ['tincho-eso-es-hervido', 'Eso no es un asado, es un puchero con vista.'],
  ['viejo-le-falta-brasa', 'Le falta brasa abajo. No te lo digo, te lo describo.', { when: (f) => f.flux < TH.fluxGoodLo }],
  ['ruben-blanquita-es-sana', 'Blanquita está bien. El color es puro marketing.', { advice: 'mal' }],
  ['caro-es-un-filtro', '¿Le falta fuego o es un filtro?'],
);
add('quema.abajo',
  ['viejo-huele-a-quemado', 'Huele a quemado. Yo aviso.'],
  ['vieja-abajo-fijate', '¡Nene, abajo! ¡Fijate abajo!'],
  ['ruben-olor-normal', 'Ese olor es normal. Es la grasa, que se despide.', { advice: 'mal' }],
  ['ruben-dala-vuelta-ya', 'Dala vuelta ya. Haceme caso, aunque sea una vez en la vida.', { advice: 'bien', when: (f) => f.c.flips < 6 }],
  ['abuela-asi-olia', 'Así olía el patio en el setenta y ocho.', { needs: 'abuela-setenta-y-ocho' }],
  ['tincho-humo-de-que', '¿Ese humo es de asado o hay que llamar a alguien?'],
);
add('vuelta.linda',
  ['viejo-mira-vos', 'Mirá vos.', { mood: 1, then: 'caro-dijo-mira-vos' }],
  ['caro-la-vi-primero', 'Ese pedazo es mío. Ese. Lo vi primero.', { mood: 1 }],
  ['ruben-la-aprendio-de-mi', 'Esa costra la aprendió de mí.', { then: 'viejo-la-aprendio-solo' }],
  ['abuela-que-color', 'Ay, qué color. Como las de tu abuelo. Las buenas.', { mood: 1 }],
  ['tincho-sacale-una-foto', 'Sacale una foto ahora, por si después pasa algo.'],
  ['vieja-asi-me-gusta', 'Qué doradita, nene. Diez minutitos más y ya la como.'],
);
ans(['caro-dijo-mira-vos', '¿Escuchaste? Dijo "mirá vos". A mí en diez años me dijo "ajá".'], ['viejo-la-aprendio-solo', 'La aprendió a pesar tuyo.']);
add('vuelta.palida',
  ['viejo-antes-de-que-se-entere', 'La diste vuelta antes de que se enterara.'],
  ['tincho-cruda-con-experiencia', 'De ese lado sigue cruda, pero con experiencia.'],
  ['caro-para-disimular', '¿La diste vuelta para disimular?'],
  ['vieja-lo-termino-en-el-horno', 'Traé, nene, que la termino en el horno y no le decimos a nadie.'],
  ['ruben-tapala-con-diario', 'Tapala con un diario y agarra color sola.', { advice: 'mal', needs: 'ruben-en-tandil-platos' }],
);
add('vuelta.quemada',
  ['viejo-ese-lado-para-abajo', 'Bueno. Ya sabemos qué lado va para abajo en la fuente.'],
  ['vieja-se-raspa', 'Eso se raspa con un cuchillo y no se entera nadie.'],
  ['ruben-caramelizado', 'Quemado no está. Está caramelizado.', { advice: 'mal', then: 'caro-caramelo-negro' }],
  ['abuela-setenta-y-ocho-dos', 'Setenta y ocho.', { needs: 'abuela-setenta-y-ocho' }],
  ['tincho-carbon-proximo', 'Guardalo, que ya tenés el carbón para el próximo.'],
  ['caro-del-otro-lado', 'Yo como del otro lado. ¿Cómo viene el otro lado?'],
  ['primo-se-puede-dibujar', '¡Está negro! ¿Se puede dibujar con eso?'],
);
ans(['caro-caramelo-negro', '¿Vos de qué color comés los caramelos, Rubén?']);

/* ================================================================== dar vuelta */
add('vuelta.temprano',
  ['viejo-recien-la-pusiste', 'Recién la pusiste. Dejala que se siente.'],
  ['ruben-mas-vueltas', 'Eso, dale vueltas. Cuanto más gira, más se marea y más se ablanda.', { advice: 'mal' }],
  ['caro-dale-tiempo', 'Dale tiempo. Yo también tardo en agarrar color.'],
);
add('vuelta.muchas',
  ['viejo-no-es-un-panqueque', 'Es un vacío, no un panqueque.'],
  ['tincho-se-mareo', 'Ya está, se mareó. Ahora hay que esperar que se le pase.'],
  ['abuela-dejalo-quieto', 'Dejalo quieto, pobre animal. Ya pasó bastante.'],
  ['caro-buscando-la-etiqueta', '¿Lo estás cocinando o le buscás la etiqueta?'],
  ['primo-otra-otra', '¡Otra! ¡Otra! ¡Otra!'],
  ['viejo-tu-abuelo-daba-una', 'Una vuelta. Tu abuelo daba una. Y la pensaba.'],
);
add('vuelta.nunca',
  ['viejo-se-recibio', '¿La vas a dar vuelta o esperás que se reciba de ese lado?'],
  ['vieja-tiene-otro-lado', 'Nene, ¿y el otro lado? Porque tiene otro lado.'],
  ['ruben-el-calor-sube', 'No la des vuelta, el calor sube solo. Es física.', { advice: 'mal' }],
  ['ruben-ya-es-hora', 'Dala vuelta, que de abajo ya está pidiendo. Escuchala.', { advice: 'bien' }],
  ['tincho-primera-vez', 'Abajo hay otro lado, eh. Por si es tu primera vez.'],
);

/* ================================================================== sal */
add('sal.nada',
  ['viejo-sal-le-pusiste', '¿Sal le pusiste? Digo, porque estuve mirando.'],
  ['abuela-se-ve-de-aca', 'Le falta sal. No la probé. Se ve de acá.'],
  ['ruben-la-sal-al-final', 'La sal en la mesa, que cada uno se arregle.', { advice: 'mal' }],
  ['ruben-gruesa-y-ya', 'Sal gruesa. Ahora, no el martes.', { advice: 'bien' }],
  ['caro-salud-u-olvido', '¿Va sin sal por salud o por olvido?', { replies: [
    { label: 'Por salud', mood: 0, then: 'caro-salud-de-quien' }, { label: 'Me colgué', mood: 1, then: 'caro-aprecio-la-honestidad' }] }],
);
ans(['caro-salud-de-quien', '¿La salud de quién? Porque la mía depende de esa sal.'], ['caro-aprecio-la-honestidad', 'Te aprecio la honestidad. La sal está ahí, al lado tuyo.', { mood: 1 }]);
add('sal.bien',
  ['viejo-esa-mano', 'Esa mano está bien. Ahora guardala.', { mood: 1 }],
  ['vieja-como-llueve', 'Qué lindo cómo la tira. Parece que supiera.'],
  ['ruben-desde-arriba', 'Desde arriba, así, que caiga parejo. Muy bien. Me hace caso.', { advice: 'bien' }],
);
add('sal.mucha',
  ['vieja-la-presion', '¡La presión de tu padre, nene!', { then: 'viejo-mi-presion' }],
  ['caro-a-espana-en-barco', '¿La estás salando o la mandás a España en barco?'],
  ['viejo-curas-un-jamon', 'Con eso curás un jamón. Dos.'],
  ['tincho-necesitar-el-hielo', 'Ahora sí que vamos a extrañar el hielo.', { needs: 'tincho-traje-hielo' }],
  ['primo-parece-nieve', '¡Parece Bariloche!'],
);
ans(['viejo-mi-presion', 'Mi presión está perfecta. La que sube sos vos.']);

/* ================================================================== llamaradas */
add('llama.nueva',
  ['vieja-hay-fuego', '¡Fuego! ¡Hay fuego!', { cuts: true, then: 'viejo-es-un-asado' }],
  ['viejo-goteo-la-grasa', 'Goteó la grasa. Corré la brasa de ahí abajo.'],
  ['ruben-echale-agua', '¡Echale agua! ¡Echale agua!', { advice: 'mal', cuts: true, then: 'viejo-ni-se-te-ocurra' }],
  ['ruben-subi-la-parrilla', 'Subí la parrilla y se le pasa. En esta no fallo.', { advice: 'bien' }],
  ['primo-hacelo-de-nuevo', '¡Uh! ¡Hacelo de nuevo!'],
  ['tincho-todo-bajo-control', 'Tranquilos, está todo bajo... no, no está.'],
);
ans(['viejo-es-un-asado', 'Es un asado, Marta.'], ['viejo-ni-se-te-ocurra', 'Agua, no. Rubén, sentate.']);
add('llama.larga',
  ['vieja-llamo-a-los-bomberos', '¿Llamo a los bomberos o es parte de la receta?'],
  ['caro-traigo-la-guitarra', 'Eso ya es un fogón. ¿Traigo la guitarra?'],
  ['viejo-el-otro-costado', 'La brasa al costado. Al costado. Al otro costado.'],
  ['tincho-me-corri', 'Me corrí dos metros. No es por vos, es por las cejas.'],
);
add('llama.fin',
  ['viejo-nadie-vio-nada', 'Bueno. Acá nadie vio nada.'],
  ['tincho-manos-calientes', '¿Ya la apagaste? Justo que se me estaban calentando las manos.'],
  ['abuela-san-cayetano', 'Más chica es la vela que le prendo a San Cayetano.'],
);
add('llama.repetida',
  ['caro-es-a-proposito', 'Otra vez. ¿Es a propósito? ¿Hay función a las ocho también?'],
  ['viejo-a-la-proxima', 'Van tres. A la próxima, la pala la agarro yo.'],
  ['ruben-fuego-que-vuelve', 'Fuego que vuelve, fuego que quiere. Lo decía mi cuñado. Nunca supe qué quería decir.'],
);

/* ================================================================== brasas, parrilla, herramientas */
add('brasas.mueren',
  ['viejo-se-te-muere', 'Se te está muriendo el fuego. No quería ser yo el que lo dijera.'],
  ['viejo-trae-brasa', 'Traé brasa del costado, antes de que esto sea un velorio.'],
  ['ruben-calor-del-recuerdo', 'Dejala así, que la carne se termina con el envión.', { advice: 'mal' }],
  ['ruben-apantalla-y-arrima', 'Apantallá un poco y arrimale brasa nueva. Gratis, el consejo.', { advice: 'bien' }],
  ['abuela-tengo-frio', 'Me dio un poquito de frío. Y estoy al lado de la parrilla.'],
  ['tincho-mas-frio-que-el-hielo', 'Eso está más frío que el hielo que traje. Bueno, mala comparación.', { needs: 'tincho-traje-hielo' }],
);
add('brasas.fuerte',
  ['viejo-mucha-brasa-junta', 'Mucha brasa junta. Abrila un poco, que respire.'],
  ['caro-cejas-planchadas', 'Desde acá me estoy planchando el flequillo.'],
  ['ruben-mas-brasa', 'Más brasa. Nunca nadie se quejó de más brasa.', { advice: 'mal', then: 'viejo-la-carne-se-quejo' }],
);
ans(['viejo-la-carne-se-quejo', 'La carne, Rubén. La carne se quejó.']);
add('brasas.bien',
  ['viejo-ese-fuego-esta-bien', 'Ese fuego está bien.', { mood: 1, then: 'vieja-te-sentis-bien' }],
  ['abuela-parejito', 'Así, parejito. Así se hace.', { mood: 1 }],
  ['ruben-cuando-me-haces-caso', '¿Viste cuando me hacés caso?', { then: 'viejo-que-caso' }],
);
ans(['vieja-te-sentis-bien', '¿Te sentís bien, viejo?'], ['viejo-que-caso', '¿En qué te hizo caso?']);
add('parrilla.baja',
  ['viejo-cocinar-o-marcar', 'Está muy abajo. ¿La querés cocinar o la estás marcando, como al ganado?'],
  ['vieja-subila-un-poquito', 'Subila un poquito, nene, que la estás asustando.'],
  ['ruben-bajala-mas', 'Bajala más, que toque la brasa. Así comían los gauchos.', { advice: 'mal', then: 'caro-los-gauchos' }],
);
ans(['caro-los-gauchos', 'Los gauchos tenían treinta años y les faltaban los dientes, Rubén.']);
add('parrilla.alta',
  ['viejo-no-llega-ni-el-olor', 'Ahí arriba no le llega ni el olor.'],
  ['tincho-mejor-vista', 'Esa carne tiene mejor vista que nosotros.'],
  ['caro-en-el-altillo', '¿Por qué la guardaste en el altillo?'],
  ['ruben-bajala-dos-dedos', 'Bajala dos dedos. Dos dedos míos, no de los tuyos.', { advice: 'bien' }],
);
add('manija',
  ['viejo-no-es-calesita', 'Es una manija, no una calesita.'],
  ['tincho-estas-pescando', '¿Pica algo?'],
  ['primo-me-dejas', '¿Me dejás a mí? Un ratito. Dale. Dale. Dale.'],
);
add('soplar',
  ['vieja-ceniza-en-la-ensalada', '¡Despacio, que me llenás la ensalada de ceniza!', { needs: 'vieja-hice-ensalada', then: 'tincho-ahora-tiene-gusto' }],
  ['viejo-no-es-una-torta', 'Suave. Es brasa, no una torta de cumpleaños.'],
  ['ruben-secador-de-pelo', 'Con un secador de pelo es un minuto. Yo quemé dos así.', { advice: 'mal' }],
  ['caro-todo-para-este-lado', 'Divino. Toda la ceniza para este lado.'],
);
ans(['tincho-ahora-tiene-gusto', 'Déjelo, señora. Por ahí le da gusto.']);
add('soplar.mucho',
  ['abuela-estas-colorado', 'Sentate un ratito, que estás colorado vos.'],
  ['tincho-un-ventilador', '¿Alguien le alcanza un ventilador al muchacho?'],
);
add('pala',
  ['viejo-un-poco-cada-lado', 'Así. Un poco para cada lado, que en el medio siempre sobra.'],
  ['viejo-zona-tranquila', 'Dejá una parte fuerte y una tranquila. Siempre tené adónde escaparte.'],
  ['ruben-toda-al-centro', 'Toda al centro, una montaña. Que se note que hay fuego.', { advice: 'mal' }],
  ['caro-te-queda-la-pala', 'Te queda bien la pala. En la oficina no lo comentes.'],
);
add('pala.mucho',
  ['viejo-deja-de-peinarla', 'Dejá de peinarla.'],
  ['tincho-se-te-cayo-algo', '¿Se te cayó algo ahí abajo?'],
);
add('tronco',
  ['viejo-quebracho', 'Quebracho. Ese leño nos entierra a todos.'],
  ['tincho-vamos-para-largo', 'Ah. Vamos para largo, entonces.'],
  ['ruben-escucho-la-madera', 'Esa madera está húmeda. No la toqué, la escucho.', { advice: 'mal' }],
  ['ruben-ponelo-antes', 'Bien ahí. El leño se pone antes de que haga falta, no después.', { advice: 'bien' }],
);
add('mano',
  ['viejo-con-la-mano', 'Con la mano, como corresponde. Si contás hasta cinco, va bien.'],
  ['vieja-la-mano-el-lunes', '¡La mano, nene, que el lunes trabajás!'],
  ['ruben-yo-aguanto-veinte', 'Yo aguanto veinte segundos. No la siento desde el noventa y cuatro.'],
  ['primo-quema-mucho', '¿Quema? ¿Quema mucho? ¿Y ahora?'],
);
add('mano.mucho',
  ['tincho-midiendo-o-saludando', '¿Estás midiendo o saludando?'],
  ['caro-tambien-la-servimos', 'Una vez más y servimos la mano también.'],
);

/* ================================================================== el punto */
add('punto.cerca',
  ['viejo-tocala', 'Apretala. Si se hunde, le falta. Si rebota, sacala. Si grita, es tu dedo.'],
  ['caro-ya-casi', 'El mío es más o menos ahora. No, pará. Ahora. Casi ahora.', { needs: 'caro-jugoso-pero' }],
  ['ruben-le-falta-media-hora', 'A eso le falta media hora.', { advice: 'mal' }],
  ['ruben-falta-poquito', 'Falta poquito. No te vayas a ningún lado.', { advice: 'bien' }],
);
add('punto.justo',
  ['viejo-yo-la-sacaria', 'Yo la sacaría. Pero yo no digo nada.'],
  ['ruben-por-las-dudas', 'Dejala un rato más, por las dudas.', { advice: 'mal', then: 'viejo-nunca-le-hicimos-caso' }],
  ['ruben-sacala-ya', 'Sacala, sacala, sacala. Después me lo agradecés.', { advice: 'bien' }],
  ['abuela-huele-a-domingo', 'Qué olor a domingo.', { mood: 1 }],
  ['caro-te-aplaudo', 'Si la sacás ahora, te aplaudo. Si esperás, lo charlamos.'],
);
ans(['viejo-nunca-le-hicimos-caso', 'No le hagas caso, hijo. Nadie le hizo nunca y acá estamos.']);
add('pasado',
  ['vieja-ahora-si-me-gusta', 'Ahora sí. Así me gusta a mí.', { mood: 1, then: 'caro-peor-noticia' }],
  ['viejo-recocida', 'Cocida estaba hace rato. Ahora es ensañamiento.'],
  ['tincho-un-cinturon', 'Dos agujeritos más y tengo cinturón nuevo.'],
  ['ruben-se-ablanda-de-vuelta', 'Dejala, que después de dura se ablanda de vuelta.', { advice: 'mal' }],
  ['caro-ya-no-es-jugoso', 'El mío ya no es jugoso, ¿no? Decime la verdad, estoy sentada.'],
);
ans(['caro-peor-noticia', 'Es la peor noticia de la tarde.']);
add('seco', ['caro-todo-el-chimichurri', '¿Dónde está el chimichurri? No, traé el frasco.']);

/* ================================================================== afuera del fuego */
add('levantar.cruda',
  ['viejo-a-pasear', '¿La sacaste o la sacaste a pasear?'],
  ['vieja-ponela-de-nuevo', 'Ponela de nuevo, nene, que no pasó nada. La carne no tiene memoria.'],
  ['ruben-como-en-francia', 'En Francia la comen así.', { then: 'viejo-estamos-en-francia' }],
);
ans(['viejo-estamos-en-francia', '¿Vos ves la torre, Rubén?']);
add('levantar.quemada',
  ['vieja-estamos-todos', 'Bueno. Lo importante es que estamos todos.'],
  ['tincho-el-de-la-pizza', '¿Marco el número o esperamos un rato, por respeto?'],
);
add('levantar.bien',
  ['viejo-dejala-descansar', 'Ahora dejala descansar. No la toques. No la mires tanto.'],
  ['primo-dijo-que-ya-esta', '¡Ya está! ¿Ya está? ¡Ya está!'],
  ['pancho-se-para', '(Pancho se para. Es la primera vez en toda la tarde.)'],
);
add('reposo',
  ['ruben-si-no-hizo-nada', '¿Descansar de qué? Si estuvo toda la tarde acostada.', { advice: 'mal' }],
  ['ruben-si-la-cortas-ahora', 'Aguantá. Si la cortás ahora, el jugo se queda en la tabla.', { advice: 'bien', when: (f) => f.rested < 200 }],
  ['viejo-se-acomoda-el-jugo', 'Se está acomodando el jugo. No lo corras.', { when: (f) => f.rested < 300 }],
  ['caro-descansa-mas-que-yo', 'Esa carne ya descansó más que yo en todo el año.'],
  ['tincho-hacen-falta-platos', 'Voy trayendo los platos. Bueno, voy avisando que hacen falta platos.'],
  ['vieja-a-la-mesa', '¡A la mesa, que se enfría la ensalada!'],
  ['abuela-un-ratito-que-rinde', 'Dejala dormir un ratito. A la carne y a los chicos no se los despierta.'],
);
add('reposo.largo',
  ['vieja-se-enfria', 'Nene, ya descansó. Está fresca como una lechuga. Hablando de lechuga.'],
  ['tincho-le-traigo-una-manta', '¿Le traigo una frazada o la cortamos?'],
);
add('reposo.salteado',
  ['viejo-mira-el-jugo', 'No la dejaste descansar. ¿Ves el jugo? Era tuyo.'],
  ['caro-pan-por-la-madera', 'Hay más jugo en la tabla que en el vacío. ¿Se puede pasar el pan por la madera?'],
  ['tincho-yo-tampoco-podia', 'Hiciste bien. Yo tampoco podía más.'],
);

/* ================================================================== el corte */
add('cortar.crudo',
  ['vieja-me-esta-mirando', '¡Me está mirando! ¡Te dije que no me mirara!', { needs: 'vieja-sin-nada-rojo' }],
  ['tincho-un-buen-veterinario', 'Un buen veterinario y sale caminando.'],
  ['viejo-tiene-arreglo', 'Arreglo tenía. Antes del cuchillo, digo.'],
  ['caro-jugoso-dije', 'Jugoso, dije. No con planes para el fin de semana.', { needs: 'caro-jugoso-pero' }],
  ['primo-puaj-genial', '¡Está rosa! ¡Qué asco! ¿Me das?'],
);
add('cortar.jugoso',
  ['caro-exactamente-eso', 'Eso. Jugoso, no crudo, tampoco a punto. ¿Vieron que existía?', { needs: 'caro-jugoso-pero', mood: 2 }],
  ['viejo-que-no-se-te-suba', 'Muy bien. Que no se te suba a la cabeza.', { mood: 1 }],
  ['vieja-el-mio-un-ratito-mas', 'Qué lindo. ¿El mío me lo pasás un ratito más?'],
  ['abuela-cortame-finito', 'Cortame finito, que estreno dentadura.'],
  ['tincho-me-callo', 'Me callo la boca. Mirá lo que me hiciste hacer.', { mood: 1 }],
);
add('cortar.punto',
  ['viejo-te-lo-firmo', 'Rosado y parejo. Te lo firmo.', { mood: 1 }],
  ['ruben-merito-de-los-dos', 'Esto es mérito de los dos.', { then: 'viejo-de-que-dos' }],
  ['primo-la-punta', '¡La punta es mía! ¡Yo pedí la punta!'],
  ['abuela-ay-que-ternura', 'Se corta sola. Miren. Se corta sola.', { mood: 1 }],
);
ans(['viejo-de-que-dos', '¿Qué dos, Rubén?']);
add('cortar.seco',
  ['tincho-traigo-la-moladora', '¿Seguís vos o traigo la moladora?'],
  ['caro-con-vino-baja', 'Con vino baja. Con bastante vino, baja.'],
  ['vieja-sin-nada-rojo-perfecto', 'Sin nada rojo. Perfecto. ¿Por qué ponen esa cara?', { mood: 1 }],
  ['viejo-hay-que-masticar', 'Se mastica. Tenemos toda la noche.'],
);
add('cortar.despareja',
  ['viejo-ruben-a-los-veinte', 'Arrebatada por afuera y cruda por adentro. Igual que Rubén a los veinte.', { then: 'ruben-que-epoca-linda' }],
  ['tincho-dos-asados', 'Hiciste dos asados en uno. Afuera el de mañana, adentro el de ayer.'],
);
ans(['ruben-que-epoca-linda', 'Qué lindos veinte.']);
add('cortar.salada',
  ['primo-tengo-sed', 'Tengo sed.'],
  ['caro-la-jarra', 'Muy rico. ¿Me pasás el agua? No, la jarra.'],
  ['viejo-en-mar-del-plata', 'Cerrás los ojos y estás en Mar del Plata. Adentro del agua.'],
);
add('cortar.sosa',
  ['viejo-pasame-la-sal', 'Pasame la sal. No, la bolsa.'],
  ['abuela-yo-avise-la-sal', 'Yo dije que le faltaba sal. Yo lo dije.', { needs: 'abuela-se-ve-de-aca' }],
  ['tincho-comida-de-clinica', 'Está rico. Tiene un dejo a internación.'],
);
add('cortar.quemada',
  ['viejo-pelala', 'Pelala como una naranja, que adentro hay un vacío.'],
  ['ruben-por-fuera-nomas', 'Por afuera nomás. Eso le da carácter.'],
);

/* ================================================================== la mesa */
add('final.bien',
  ['vieja-quien-quiere-ensalada', '¿Quién quiere ensalada?', { needs: 'vieja-hice-ensalada', then: 'pancho-silencio' }],
  ['tincho-cancelo-la-pizza', 'Hola, sí, la de los cuarenta minutos. Cancelala.', { needs: 'tincho-pizzeria-cuarenta' }],
  ['viejo-perdi-la-cuenta', 'De las vueltas perdí la cuenta. Pero está rico.', { when: (f) => f.c.flips >= 5 }],
  ['viejo-el-domingo-que-viene', 'El domingo que viene cocinás vos.'],
  ['abuela-faltaron-mollejas', 'Riquísimo. Faltaron las mollejas, pero riquísimo.', { needs: 'abuela-las-mollejas' }],
  ['ruben-no-lo-digo-por-mi', 'Yo le fui diciendo. No lo digo por mí.', { needs: 'ruben-te-voy-diciendo' }],
  ['primo-hay-postre', '¿Hay postre?'],
);
add('final.mal',
  ['tincho-confirmo-la-pizza', 'Hola, sí. Confirmada. Y que sean dos.', { needs: 'tincho-pizzeria-cuarenta' }],
  ['vieja-ensalada-hay', 'Ensalada hay. Digo, por si a alguien le interesa ahora.', { needs: 'vieja-hice-ensalada' }],
  ['viejo-venis-y-miras', 'El domingo que viene venís y mirás. Se aprende mirando.'],
  ['abuela-comi-peores', 'Comí peores. En el setenta y ocho.', { needs: 'abuela-setenta-y-ocho' }],
  ['caro-el-postre-traje', 'Menos mal que traje el postre.', { needs: 'caro-traje-el-postre' }],
  ['pancho-ni-pancho', '(Pancho huele su pedazo. Lo piensa.)'],
);
ans(['pancho-silencio', '(Silencio. Pasa un auto.)']);

/* ================================================================== each table its own (career level ids in `table`) */
const S = { table: ['suegro'] } as const, PB = { table: ['pibes'] } as const, AB = { table: ['abuela'] } as const, TR = { table: ['treinta'] } as const;
add('previa.inicio',
  ['suegro-en-casa-carbon', 'En casa uso carbón. Pero bueno, cada casa es un mundo.', S],
  ['suegro-cuadro', '¿Y vos de qué cuadro sos?', { ...S, replies: [{ label: 'Del mismo que usted', mood: 1, then: 'suegro-no-sabes-cual' }, { label: 'De ninguno', mood: -1, then: 'suegro-de-ninguno' }] }],
  ['caro-papa-no-empieces', 'Papá, no empieces con el fuego. Dejalo.', { ...S, then: 'suegro-no-dije-nada' }],
  ['tincho-el-fuego-te-lo-debo', 'El fuego te lo regalé. El hielo te lo debo.', PB],
  ['caro-gritan-gol', '¿Escuchaste? Gritaron. No sé de quién, pero gritaron.', PB],
  ['abuela-a-mi-edad', 'A mi edad uno no espera el asado. El asado lo espera a uno.', AB],
  ['ruben-mis-brasas', 'Fijate esas brasas. Parejitas. Eso es oficio, querido.', AB],
  ['ruben-treinta-sillas', 'Conté treinta sillas y diecinueve platos. Alguien come parado.', TR],
  ['vieja-treinta-ensaladas', 'Traje ensalada para treinta. No se va a comer, pero está.', TR],
);
ans(
  ['suegro-no-sabes-cual', 'No sabés cuál es el mío. Pero me gusta la actitud.', S],
  ['suegro-de-ninguno', 'De ninguno. Mm. Bueno, ya habrá tiempo.', S],
  ['suegro-no-dije-nada', 'No dije nada. Miro, nomás. Mirar es gratis.', S],
);
add('previa.brasas',
  ['suegro-primera-brasa', 'El fuego se ve en la primera brasa. Te lo digo por si te sirve.', S],
);
add('previa.espera',
  ['suegro-y-la-carne', 'Hay brasa. ¿La carne la estás esperando o te está esperando?', S],
);
add('poner',
  ['suegro-del-lado-del-hueso', 'Del lado del hueso primero. Ah, lo hiciste. Bien.', S],
);
add('vuelta.muchas',
  ['suegro-panqueque', 'La carne se da vuelta una vez. Una. Como las decisiones.', S],
);
add('vuelta.linda',
  ['suegro-esa-costra', 'Esa costra. Mm. Esa costra está bien.', { ...S, mood: 1 }],
);
add('llama.nueva',
  ['suegro-fuego-no-llama', 'Con fuego se cocina. Con llama se quema. No es lo mismo.', S],
);
add('sal.mucha',
  ['suegro-presion', 'Con esa sal me subís la presión. Y ya la tengo alta por otros motivos.', S],
);
add('espera',
  ['suegro-ni-se-mueve', 'No hacer nada también es una técnica. No es la mía, pero es una técnica.', S],
);
add('charla',
  ['suegro-la-caro-de-chica', 'La Caro de chica quería ser veterinaria. Por eso el perro le cae bien. A vos todavía no sé.', S],
  ['caro-papa-es-bueno', 'Papá es bueno, eh. Lo que pasa es que sonríe por dentro.', S],
  ['suegro-en-mi-epoca', 'En mi época el novio traía el vino. Veo que trajo el fuego. Bueno.', S],
  ['vieja-hector-quiere-pan', 'Héctor, ¿un pancito? Mi hijo lo hace todo, pero el pan lo compro yo.', S],
  ['tincho-chori-mio', 'Yo los choris los cuido. Los cuido de cerca. Muy de cerca.', PB],
  ['ruben-con-los-pibes', 'Cuando yo tenía su edad hacía asados para cuarenta. Bueno, para doce. Bueno, para mí.', PB],
  ['abuela-cuando-me-case', 'Cuando me casé, tu abuelo hizo un asado para doscientos. Llovió. Comimos igual.', AB],
  ['abuela-pastillas', 'Me tomé las pastillas para poder comer molleja. Que valga la pena.', AB],
  ['tincho-quien-es-ese', '¿Quién es el de la camisa naranja? Dice que es primo. ¿Primo de quién?', TR],
  ['abuela-va-a-llover', 'Yo dije que iba a llover. Nadie me escucha, pero lo dije.', TR],
);
add('hambre',
  ['caro-papa-tiene-hambre', 'Papá no lo dice, pero tiene hambre. Se le nota en el bigote. No tiene bigote, pero se le nota.', S],
  ['tincho-los-de-adentro', 'Los de adentro preguntan si falta. Les dije que sí. No les dije cuánto.', PB],
  ['abuela-ya-son-las', '¿Qué hora es? No me digas. Ya sé que es tarde.', AB],
);
add('punto.justo',
  ['suegro-sacala-ya', 'Ahora. No dentro de un rato: ahora.', S],
);
add('final.bien',
  ['suegro-te-paso-a-buscar', 'El domingo que viene te paso a buscar. Lo hacemos en casa. Vos prendés.', S],
  ['caro-te-lo-dije', 'Te lo dije, papá. Te lo dije.', S],
  ['tincho-los-de-adentro-salen', 'Salieron todos los de adentro. Ni el partido les importa ya.', PB],
  ['abuela-feliz-cumple', 'Ochenta y ocho, y este es de los tres mejores. No te digo cuál puesto.', AB],
);
add('final.mal',
  ['suegro-hablamos-en-casa', 'Bueno. Esto lo hablamos en casa. Con la Caro.', S],
  ['abuela-igual-te-quiero', 'Igual te quiero, mi amor. El asado es lo de menos. Mentira, pero te quiero.', AB],
);

/* more of each table's own, so the second Sunday does not sound like the first */
const F = { table: ['familia'] } as const;
add('previa.inicio',
  ['viejo-primer-asado', 'Primer asado en serio, ¿eh? Tranquilo. Yo el primero lo quemé y tu madre igual se casó conmigo.', F],
);
add('poner',
  ['vieja-ya-esta-puesta', 'Ahí va. Ya la vi en la parrilla, ya estoy tranquila. Bueno, más o menos.', F],
  ['tincho-ese-ruido', 'Ahí entró. Ese ruido es el mejor tema del verano.', PB],
  ['abuela-con-ganas', 'Así, con ganas. Tu abuelo la tiraba así. Bueno, más fuerte.', AB],
  ['ruben-para-treinta-entrada', 'Para treinta, eso es la entrada. Vos sabés, ¿no?', TR],
);
add('vuelta.linda',
  ['viejo-vuelta-setenta-y-ocho', 'Esa vuelta es mía. Del setenta y ocho. Te la presto.', { ...F, mood: 1 }],
);
add('vuelta.muchas',
  ['caro-coreografia', '¿Es asado o es una coreografía?', PB],
);
add('vuelta.temprano',
  ['abuela-sus-tiempos', 'No la apures, nene. La carne es como yo: tiene sus tiempos.', AB],
);
add('llama.nueva',
  ['tincho-parte-del-show', '¡Fuego! Tranqui, tranqui. Es parte del show. ¿Es parte del show?', PB],
  ['abuela-ay-dios', 'Ay, Dios. Ay, no, está bien. Ay, Dios.', AB],
  ['ruben-desde-la-ruta', 'Con esa llama te ven desde la ruta. Vienen diez más.', TR],
);
add('sal.bien',
  ['abuela-sal-de-familia', 'Sal justa. Eso no se enseña. Eso viene de familia.', { ...AB, mood: 1 }],
);
add('espera',
  ['primo-puedo-hacer-yo', 'Si vos no hacés nada, ¿puedo hacer yo algo?', F],
  ['tincho-pongo-musica', 'Che, ¿pongo música o el silencio es parte de la técnica?', PB],
  ['abuela-me-duermo', 'Yo me puedo quedar dormida, eh. Avisame cuando esté.', AB],
  ['tincho-vienen-a-saludar', 'Llegaron cuatro más. Dicen que vienen a saludar. Traen plato.', TR],
);
add('espera.larga',
  ['vieja-nadie-quiere-ensalada', 'Ya repartí todo el pan. Lo que queda es la ensalada. Nadie quiere la ensalada.', TR],
);
add('hambre',
  ['tincho-servilleta', 'Pancho ya se comió una servilleta. Te aviso para que tengas una idea.', PB],
  ['primo-nene-que-no-conozco', 'Un nene que no conozco me preguntó si ya está. Le dije que le pregunte a Pancho.', TR],
);
add('punto.cerca',
  ['caro-huele-a-que-esta', 'Ya huele a que está. ¿Está? Huele a que está.', PB],
  ['vieja-mama-no-te-levantes', 'Mamá, ya casi. Mamá, no te levantes. Mamá.', AB],
);
add('final.bien',
  ['vieja-foto-a-tu-tia', 'Lo hizo mi hijo. El asado lo hizo mi hijo. Le mando foto a tu tía.', F],
  ['viejo-treinta-no-pense', 'Treinta. Te juro que no pensé que llegabas. Treinta.', TR],
);
add('final.mal',
  ['viejo-al-tercero', 'El primero mío salió así. El segundo también. Al tercero ya te sale.', F],
  ['tincho-los-choris-estaban', 'No pasa nada. Los choris estaban. Los choris siempre están.', PB],
  ['caro-nadie-se-acuerda', 'Lo bueno de treinta es que nadie se acuerda quién lo hizo.', TR],
);

/* the reactions every table hears most (the shovel, a log, a flare dying, the heat): more of them, so the third Sunday still surprises */
add('pala',
  ['tincho-pala-golf', 'Con la pala tenés swing. Para el golf no, pero tenés.'],
  ['ruben-pala-arquitecto', 'Eso. Acomodá la brasa como si fuera tu casa. Bueno, mejor que tu casa.'],
  ['vieja-pala-mantel', 'Con cuidado con la pala, nene, que salta una brasa y me quema el mantel.'],
  ['primo-pala-despues', '¿Me prestás la pala después? Un ratito. Para ver.'],
);
add('tronco',
  ['caro-tronco-chimenea', 'Otro leño. Esto termina siendo una chimenea con carne.'],
  ['ruben-tronco-a-tiempo', 'Leño a tiempo. Se ve que alguien te enseñó. Yo, digo.'],
  ['tincho-tronco-calefaccion', 'Echale nomás, que con este fresco el fuego es calefacción.'],
  ['abuela-tronco-abuelo', 'Tu abuelo ponía el leño y se quedaba mirándolo como a un hijo.'],
);
add('llama.fin',
  ['caro-llama-fin-aplauso', 'Se apagó. ¿Aplaudimos o hacemos como que no pasó?'],
  ['tincho-llama-fin-cejas', 'Se apagó. Fijate si tenés las dos cejas.'],
  ['vieja-llama-fin-respiro', 'Ay, ya está. Ya respiro. Seguí, seguí.'],
);
add('llama.larga',
  ['caro-llama-larga-nombre', 'Si la llama dura un poco más, le ponemos nombre.'],
);
add('brasas.bien',
  ['ruben-brasa-alfombra', 'Esa brasa está pareja como alfombra de hotel.'],
  ['caro-brasa-calorcito', 'Qué calorcito lindo da. Me quedo acá. No me pidas que ayude.'],
  ['viejo-brasa-foto', 'Así se ve una brasa. Sacale una foto, que no siempre sale.'],
);
add('brasas.fuerte',
  ['tincho-brasa-sol', 'Eso no es brasa, es el sol. Te va a broncear la tira.'],
  ['caro-brasa-cara', 'Me arde la cara desde la mesa. Eso no es normal.'],
  ['ruben-brasa-fundicion', 'Te sobra brasa. Mandala al costado, que esto no es una fundición.'],
);
add('levantar.bien',
  ['tincho-levantar-honores', 'Eso, a la tabla. Se va con honores.'],
  ['vieja-levantar-color', 'Qué lindo color. Mirá, mirá qué color.'],
  ['caro-levantar-foto', 'Esa la saco en foto. Para el recuerdo y para las pruebas.'],
);
add('soplar',
  ['tincho-soplar-dj', 'Dale con el abanico. Parecés DJ de cumbia.'],
  ['caro-soplar-ceniza', 'Me voló ceniza al vaso. Ahora es fernet con carácter.'],
  ['ruben-soplar-huracan', 'Un poquito, nomás. La brasa quiere aire, no un huracán.'],
);
add('parrilla.baja',
  ['tincho-parrilla-baja-entera', 'Está tan abajo que la carne se va a enterar de todo.'],
  ['ruben-parrilla-baja-martir', 'Subila un diente. La carne no es mártir.'],
);
add('parrilla.alta',
  ['tincho-parrilla-alta-tele', 'Desde ahí arriba la carne ve el fuego por televisión.'],
  ['ruben-parrilla-alta-manana', 'Bajala un poco, que así la comemos mañana.'],
);
add('poner',
  ['caro-poner-empezo', 'Ahora sí. Ahora empezó el domingo.'],
);
add('punto.cerca',
  ['tincho-punto-pancho', 'Ya casi. Lo sé porque Pancho se paró.'],
  ['ruben-punto-cachito', 'Le falta un cachito. Un cachito es un cachito, no media hora.'],
);

/* ================================================================== what is really on the grill */
const has = (k: string) => ({ when: (f: Facts) => f.has(k) });
add('charla',
  ['primo-el-mas-grande', 'El chorizo más grande es mío. Lo marqué con la mirada.', has('chorizo')],
  ['tincho-me-miran', 'Esos chorizos me están mirando. Y yo los miro a ellos. Es mutuo.', has('chorizo')],
  ['viejo-morcilla-velorio', 'La morcilla, despacito. Si revienta es un velorio.', has('morcilla')],
  ['abuela-mollejas-crocantes', 'Las mollejas, crocantes. Si no cruje, no es molleja: es una excusa.', has('molleja')],
  ['caro-provoleta-ruidito', 'Avisame cuando la provoleta haga el ruidito. Ese ruidito es mi momento.', has('provoleta')],
  ['viejo-bife-mio', 'El bife con hueso es mío. Lo dije en el setenta y ocho y lo sostengo.', has('bife')],
  ['vieja-matambre-abuela', 'El matambre lo hacía tu abuela. Con la pala, despacito. Acordate.', has('matambre')],
  ['ruben-tira-hueso', 'La tira, primero del lado del hueso. Siempre. El hueso es el plato.', { ...has('tira'), advice: 'bien' }],
  ['suegro-bife-grueso', 'Un bife de tres dedos. Mm. Eso no lo trae cualquiera.', { ...has('bife'), table: ['suegro'] }],
);
add('previa.inicio',
  ['tincho-cuantos-choris', '¿Cuántos chorizos hay? No pregunto por nada. Pregunto por mí.', has('chorizo')],
  ['abuela-trajiste-mollejas', '¿Trajiste mollejas? Ay, sí. Te quiero más que ayer.', has('molleja')],
);
add('final.bien',
  ['suegro-con-lena', 'Con leña, ¿eh? Mirá vos. Capaz el carbón está sobrevalorado.', { needs: 'suegro-en-casa-carbon', table: ['suegro'] }],
  ['primo-te-dije-el-grande', 'Me tocó el más grande. Te dije que lo había marcado.', { needs: 'primo-el-mas-grande' }],
);
add('final.mal',
  ['viejo-velorio-morcilla', 'Por lo menos la morcilla no reventó. Algo es algo.', { needs: 'viejo-morcilla-velorio' }],
);

export const LINES: readonly Line[] = L;
export const LINE_BY_ID: ReadonlyMap<string, Line> = new Map(L.map((l) => [l.id, l]));
