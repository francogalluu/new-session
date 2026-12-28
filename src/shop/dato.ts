/**
 * Don Cacho knows who is coming on Sunday (the barrio talks) and gives one tip for that table. Following it shows on the
 * grill (what is on it) and in the verdict (a line of its own and a few tenths). Ignoring it costs nothing.
 */
import type { Purchase } from './types';

export interface Dato { /** Said when you walk in, and again if you ask. */ say: string; again: string; /** Read at the verdict. */ label: string; met: (p: Purchase) => boolean }
const n = (p: Purchase, k: string): number => p.pieces.filter((x) => x.spec.kind === k).length;
const kg = (p: Purchase, k: string): number => p.pieces.filter((x) => x.spec.kind === k).reduce((s, x) => s + x.spec.massKg, 0);
export const DATOS: Record<string, Dato> = {
  familia: { say: 'Domingo en familia, ¿no? Llevate un vacío de kilo y medio para arriba. Con eso la vieja te perdona hasta la ensalada.', again: 'Ya te dije: vacío, kilo y medio para arriba.', label: 'Un vacío grande, como dijo Don Cacho', met: (p) => kg(p, 'vacio') >= 1.4 },
  pibes: { say: '¿Vienen los pibes? Chorizos, seis por lo menos. Los pibes viven de choripán; la carne es para la foto.', again: 'Seis chorizos, mínimo. Los pibes no perdonan.', label: 'Choris para todos, como dijo Don Cacho', met: (p) => n(p, 'chorizo') >= 6 },
  suegro: { say: 'Me contaron que viene el suegro. Un dato: un bife grueso, de tres dedos. El que trae un bife así sabe lo que hace, o lo parece.', again: 'Bife grueso, tres dedos. Pedímelo y te lo corto en la sierra.', label: 'El bife grueso del dato de Don Cacho', met: (p) => p.pieces.some((x) => x.spec.kind === 'bife' && x.spec.thickness >= 0.042) },
  abuela: { say: 'Cumple de la abuela. Dos mollejas, que la señora viene acá desde antes que yo naciera y siempre lleva mollejas.', again: 'Dos mollejas para la abuela. No te hagas el distraído.', label: 'Las mollejas de la abuela, como dijo Don Cacho', met: (p) => n(p, 'molleja') >= 2 },
  treinta: { say: '¿Treinta? Llevate carbón además de la leña. Brasa para treinta no sale de un par de troncos.', again: 'Carbón, querido. Para treinta, carbón.', label: 'El carbón para treinta, como dijo Don Cacho', met: (p) => p.fuel.charcoalKg > 0 },
};
export const datoOf = (table: string | undefined): Dato | null => (table ? DATOS[table] ?? null : null);
