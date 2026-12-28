import type { CharacterId } from '../../gameplay/dialogue/types';
import { FACE, type Face } from './head';
import { CHILD, MAN, WOMAN, type Bottom, type Build, type Top } from './figure';
import type { Hair } from './hair';
import type { HandShape } from './hand';
import type { V } from './sdf';
import { SEATS, TABLE, seatYaw } from '../../config/layout';

/** Who sits where, and what each one looks like. Plates come from SEATS (config/layout.ts); a body sits behind its plate. */
export type PersonId = Exclude<CharacterId, 'pancho'>;
export type Pattern = 'liso' | 'cuadros' | 'rayas' | 'jean' | 'flores' | 'delantal' | 'tejido' | 'camiseta';
export interface Cloth { a: V; b: V; pat: Pattern; patB?: Pattern; }
/** A hand at rest. `at` is the wrist, or the middle of the glass when shape is 'vaso'. 'plato': axes at the plate, z from the guest to the table's middle, x to the guest's left, y from the ground. 'cuerpo': the guest's own axes. */
export interface HandRest { at: V; space: 'plato' | 'cuerpo'; fingers: V; back: V; shape: HandShape; pole: V; }
export interface Person {
  id: PersonId; back: number; shift?: number; turn: number; chair?: [number, number, number]; stand?: [number, number, number];   // metres behind the plate, sideways, twist of the whole body; chair offset and twist
  headScale: number; skin: V; build: Omit<Build, 'wrists' | 'poles'>; face: Face; hair: Hair; iris: V;
  top: Top; topCloth: Cloth; over?: 'saco' | 'delantal'; bottom: Bottom; bottomCloth: Cloth; shoe: V;
  hands: [HandRest, HandRest]; holds: 'mate' | 'vino' | 'fernet' | 'pan' | 'nada'; glasses?: boolean; boina?: V;
  energy: number;   // how much this person moves and gestures
}
const F = (o: Partial<Face>): Face => ({ ...FACE, ...o });
const T = TABLE.y;
const rest = (x: number, y: number, z: number, side: 1 | -1, o: Partial<HandRest> = {}): HandRest => ({ at: [x, T + y, z], space: 'plato', fingers: [-side * 0.45, -0.12, 0.88], back: [side * 0.25, 1, 0.1], shape: 'suelta', pole: [side * 0.55, -0.75, -0.55], ...o });
/** A glass standing on the table in the right hand. */
const glass = (x: number, z: number, o: Partial<HandRest> = {}): HandRest => rest(x, 0.052, z, -1, { shape: 'vaso', fingers: [0.35, 0.02, 0.92], back: [-0.90, 0.28, 0.30], pole: [-0.55, -0.75, -0.45], ...o });

export const CAST: Person[] = [
  // La vieja: 58, runs the table. Dyed bob, blouse with rolled sleeves, striped apron. Never sits: she stands behind the viejo and the boy, and her place across the table stays empty.
  { id: 'vieja', back: 0.42, turn: -0.10, chair: [0, -0.10, 0.22], stand: [-0.26, -1.04, 0.16], headScale: 0.922, skin: [0.460, 0.300, 0.225], iris: [0.10, 0.052, 0.022],
    build: { scale: 0.925, rows: WOMAN, sit: false, lean: 0.10, stoop: 0.012, shoulder: 0.150, arm: 0.94, leg: 1.02, hand: 0.90, bust: 0.75, belly: 0.25 },
    face: F({ wide: 0.985, long: 0.955, jaw: -0.005, fat: 0.46, age: 0.66, fem: 1, noseL: 0.92, noseW: 0.98, lips: 0.92, mouthW: 0.0240, brow: 0.35, browArch: 0.75, browThick: 0.62, browY: 0.0015, smile: 0.62, neck: 0.049, ears: 0.9, open: 1.0 }),
    hair: { style: 'melena', recede: 0, thick: 0.017, colour: [0.085, 0.034, 0.016], second: [0.215, 0.098, 0.042], mix: 0.42, strands: 520, strandL: 0.045, seed: 3 },
    top: { grow: 0.010, sleeve: 1.28, hem: -0.10, folds: 1.0, neck: 0.462, neckV: 0.075, seed: 5 }, topCloth: { a: [0.52, 0.50, 0.44], b: [0.12, 0.20, 0.30], pat: 'liso', patB: 'delantal' }, over: 'delantal',
    bottom: { kind: 'pollera', end: 1.7, grow: 0.012, folds: 1, seed: 6 }, bottomCloth: { a: [0.030, 0.038, 0.062], b: [0.62, 0.57, 0.47], pat: 'liso', patB: 'delantal' }, shoe: [0.045, 0.025, 0.018],
    hands: [rest(0.225, 0.075, -0.135, 1, { fingers: [-0.12, -0.45, 0.88], back: [0.35, 0.85, 0.35], pole: [0.75, -0.3, -0.6] }), { at: [-0.200, 0.975, -0.025], space: 'cuerpo', fingers: [0.18, -0.55, 0.80], back: [-0.92, 0.05, 0.25], shape: 'suelta', pole: [-0.92, 0.05, -0.40] }], holds: 'nada', energy: 1 },
  // El viejo: 64, says nothing and says it often. Beret, grey moustache, checked shirt, gaucho trousers, the mate always his.
  { id: 'viejo', back: 0.40, turn: -0.10, headScale: 0.965, skin: [0.340, 0.190, 0.125], iris: [0.075, 0.045, 0.025],
    build: { scale: 1.0, rows: MAN, sit: true, lean: -0.02, stoop: 0.020, shoulder: 0.176, arm: 0.98, leg: 0.98, hand: 1.02, belly: 0.35 },
    face: F({ wide: 0.985, long: 1.03, jaw: 0.001, chin: 0.002, fat: 0.22, age: 0.78, noseL: 1.16, noseW: 1.08, hump: 0.8, lips: 0.80, mouthW: 0.0252, brow: 1.3, browArch: 0.15, browThick: 1.25, browY: -0.001, smile: 0.28, neck: 0.055, ears: 1.10, open: 0.80, tilt: -0.02 }),
    hair: { style: 'corto', recede: 0.018, thick: 0.007, colour: [0.250, 0.235, 0.215], second: [0.52, 0.50, 0.47], mix: 0.5, moustache: 1.02, strands: 260, strandL: 0.016, seed: 11 },
    top: { grow: 0.012, sleeve: 1.42, hem: -0.05, folds: 1.05, neck: 0.480, neckV: 0.060, seed: 15 }, topCloth: { a: [0.50, 0.47, 0.41], b: [0.055, 0.105, 0.150], pat: 'cuadros' },
    bottom: { kind: 'pantalon', end: 2, grow: 0.010, folds: 1.2, seed: 16, bag: 1 }, bottomCloth: { a: [0.150, 0.125, 0.085], b: [0.1, 0.08, 0.06], pat: 'liso' }, shoe: [0.055, 0.028, 0.016],
    hands: [rest(0.200, 0.019, -0.080, 1), glass(-0.215, -0.040)], holds: 'mate', boina: [0.016, 0.017, 0.022], energy: 0.55 },
  // El tío Rubén: 57, expert in everything. Bald, black moustache, belly, football shirt of no club at all.
  { id: 'ruben', back: 0.42, turn: 0.10, headScale: 0.999, skin: [0.420, 0.240, 0.170], iris: [0.060, 0.034, 0.018],
    build: { scale: 1.02, rows: MAN, sit: true, lean: -0.10, stoop: 0.014, shoulder: 0.186, arm: 1.16, leg: 1.12, hand: 1.08, belly: 1.05 },
    face: F({ wide: 1.055, long: 0.985, jaw: 0.006, chin: -0.001, fat: 0.92, age: 0.62, noseL: 1.04, noseW: 1.28, hump: 0.1, lips: 0.95, mouthW: 0.0262, brow: 1.0, browArch: 0.35, browThick: 1.35, smile: 0.60, neck: 0.064, ears: 1.05, open: 0.86, tilt: 0.0 }),
    hair: { style: 'herradura', recede: 0.04, thick: 0.0045, colour: [0.045, 0.038, 0.033], second: [0.26, 0.245, 0.225], mix: 0.50, moustache: 1.28, strands: 240, strandL: 0.014, seed: 23 },
    top: { grow: 0.013, sleeve: 0.86, hem: -0.06, folds: 0.95, neck: 0.482, neckV: 0.030, seed: 25 }, topCloth: { a: [0.012, 0.115, 0.125], b: [0.60, 0.34, 0.055], pat: 'camiseta' },
    bottom: { kind: 'pantalon', end: 0.92, grow: 0.012, folds: 1, seed: 26 }, bottomCloth: { a: [0.21, 0.18, 0.13], b: [0.1, 0.1, 0.1], pat: 'liso' }, shoe: [0.10, 0.055, 0.030],
    hands: [rest(0.215, 0.019, -0.060, 1), glass(-0.215, -0.050)], holds: 'vino', energy: 1.25 },
  // Don Héctor, el suegro (only at his own table, in Rubén's chair at the head): a clone of Rubén's place and hands; the scanned avatar (models/people/suegro.glb) is what shows.: 57, expert in everything. Bald, black moustache, belly, football shirt of no club at all.
  { id: 'suegro', back: 0.42, turn: 0.10, headScale: 0.999, skin: [0.420, 0.240, 0.170], iris: [0.060, 0.034, 0.018],
    build: { scale: 1.02, rows: MAN, sit: true, lean: -0.10, stoop: 0.014, shoulder: 0.186, arm: 1.16, leg: 1.12, hand: 1.08, belly: 1.05 },
    face: F({ wide: 1.055, long: 0.985, jaw: 0.006, chin: -0.001, fat: 0.92, age: 0.62, noseL: 1.04, noseW: 1.28, hump: 0.1, lips: 0.95, mouthW: 0.0262, brow: 1.0, browArch: 0.35, browThick: 1.35, smile: 0.60, neck: 0.064, ears: 1.05, open: 0.86, tilt: 0.0 }),
    hair: { style: 'herradura', recede: 0.04, thick: 0.0045, colour: [0.045, 0.038, 0.033], second: [0.26, 0.245, 0.225], mix: 0.50, moustache: 1.28, strands: 240, strandL: 0.014, seed: 23 },
    top: { grow: 0.013, sleeve: 0.86, hem: -0.06, folds: 0.95, neck: 0.482, neckV: 0.030, seed: 25 }, topCloth: { a: [0.012, 0.115, 0.125], b: [0.60, 0.34, 0.055], pat: 'camiseta' },
    bottom: { kind: 'pantalon', end: 0.92, grow: 0.012, folds: 1, seed: 26 }, bottomCloth: { a: [0.21, 0.18, 0.13], b: [0.1, 0.1, 0.1], pat: 'liso' }, shoe: [0.10, 0.055, 0.030],
    hands: [rest(0.215, 0.019, -0.060, 1), glass(-0.215, -0.050)], holds: 'vino', energy: 1.25 },
  // La abuela: 84. Small, white bun, thin glasses, lilac cardigan over a print dress.
  { id: 'abuela', back: 0.40, turn: -0.12, headScale: 0.893, skin: [0.520, 0.360, 0.290], iris: [0.085, 0.095, 0.085],
    build: { scale: 0.850, rows: WOMAN, sit: true, lean: 0.12, stoop: 0.045, shoulder: 0.142, arm: 0.86, leg: 0.95, hand: 0.90, bust: 0.55, belly: 0.45 },
    face: F({ wide: 0.965, long: 0.965, jaw: 0.0, fat: 0.42, age: 1, fem: 1, noseL: 1.08, noseW: 1.06, lips: 0.66, mouthW: 0.0236, brow: 0.45, browArch: 0.55, browThick: 0.50, smile: 0.68, neck: 0.046, ears: 1.08, open: 0.80, tilt: -0.05 }),
    hair: { style: 'rodete', recede: 0.004, thick: 0.013, colour: [0.60, 0.585, 0.555], second: [0.78, 0.765, 0.735], mix: 0.5, strands: 380, strandL: 0.030, seed: 31 },
    top: { grow: 0.013, sleeve: 1.93, hem: -0.06, folds: 0.95, neck: 0.480, neckV: 0.050, seed: 35 }, topCloth: { a: [0.075, 0.070, 0.135], b: [0.330, 0.225, 0.370], pat: 'flores', patB: 'tejido' }, over: 'saco',
    bottom: { kind: 'pollera', end: 1.75, grow: 0.010, folds: 0.9, seed: 36 }, bottomCloth: { a: [0.075, 0.070, 0.135], b: [0.1, 0.1, 0.1], pat: 'flores' }, shoe: [0.030, 0.026, 0.026],
    hands: [rest(0.115, 0.052, -0.130, 1, { fingers: [-0.88, -0.12, 0.40] }), rest(-0.110, 0.019, -0.110, -1, { fingers: [0.90, -0.05, 0.35] })], holds: 'nada', glasses: true, energy: 0.45 },
  // El Tincho: 30, brought ice, arrived water. Dark quiff, full beard, plain T-shirt, jeans, a glass in his hand, standing.
  { id: 'tincho', back: 0.45, shift: -0.12, turn: 0.55, chair: [0, 0, 0.35], headScale: 0.965, skin: [0.360, 0.215, 0.150], iris: [0.095, 0.060, 0.026],
    build: { scale: 1.035, rows: MAN, sit: true, lean: -0.04, stoop: 0.008, shoulder: 0.183, arm: 1.02, leg: 0.96, hand: 1.03 },
    face: F({ wide: 0.985, long: 1.01, jaw: 0.002, chin: 0.003, fat: 0.18, age: 0.32, noseL: 1.02, noseW: 1.0, hump: 0.35, lips: 1.05, mouthW: 0.0250, brow: 1.05, browArch: 0.30, browThick: 1.20, smile: 0.55, neck: 0.055, ears: 1.0, open: 0.98 }),
    hair: { style: 'jopo', recede: 0.002, thick: 0.017, colour: [0.026, 0.017, 0.011], second: [0.060, 0.036, 0.020], mix: 0.35, beard: 0.0085, moustache: 0.86, strands: 620, strandL: 0.034, seed: 41 },
    top: { grow: 0.011, sleeve: 0.62, hem: -0.13, folds: 1, neck: 0.484, neckV: 0.028, seed: 45 }, topCloth: { a: [0.335, 0.100, 0.052], b: [0.1, 0.1, 0.1], pat: 'liso' },
    bottom: { kind: 'pantalon', end: 2, grow: 0.007, folds: 1, seed: 46 }, bottomCloth: { a: [0.040, 0.062, 0.110], b: [0.15, 0.20, 0.28], pat: 'jean' }, shoe: [0.50, 0.48, 0.44],
    hands: [{ at: [0.165, 0.625, 0.235], space: 'cuerpo', fingers: [-0.25, -0.28, 0.92], back: [0.25, 0.95, 0.25], shape: 'suelta', pole: [0.75, -0.25, -0.6] }, glass(-0.175, -0.070)], holds: 'fernet', energy: 1.1 },
  // La Caro: 27, counts minutes. Long chestnut hair over one shoulder, sleeveless vermilion dress. Sits across from the cook.
  { id: 'caro', back: 0.37, turn: -0.14, headScale: 0.912, skin: [0.500, 0.320, 0.235], iris: [0.110, 0.085, 0.034],
    build: { scale: 0.945, rows: WOMAN, sit: true, lean: 0.05, stoop: 0.004, shoulder: 0.143, arm: 0.80, leg: 0.90, hand: 0.86, bust: 0.62 },
    face: F({ wide: 0.945, long: 0.950, jaw: -0.008, chin: -0.002, fat: 0.42, age: 0.24, fem: 1, noseL: 0.90, noseW: 0.88, tipUp: 0.5, lips: 1.22, mouthW: 0.0244, brow: 0.15, browArch: 0.62, browThick: 0.74, browY: 0.0015, smile: 0.58, neck: 0.045, ears: 0.9, open: 1.12, tilt: 0.09 }),
    hair: { style: 'largo', recede: 0, thick: 0.014, colour: [0.052, 0.024, 0.012], second: [0.150, 0.074, 0.032], mix: 0.40, strands: 900, strandL: 0.085, seed: 53, curl: 0.006 },
    top: { grow: 0.004, sleeve: 0, hem: -0.05, folds: 0.55, neck: 0.425, neckV: 0.085, tight: 0.3, seed: 55 }, topCloth: { a: [0.480, 0.058, 0.030], b: [0.1, 0.1, 0.1], pat: 'liso' },
    bottom: { kind: 'pollera', end: 1.25, grow: 0.008, folds: 0.9, seed: 56 }, bottomCloth: { a: [0.480, 0.058, 0.030], b: [0.1, 0.1, 0.1], pat: 'liso' }, shoe: [0.24, 0.13, 0.07],
    hands: [rest(0.185, 0.019, -0.100, 1), rest(-0.195, 0.019, -0.060, -1, { fingers: [0.25, -0.12, 0.95] })], holds: 'nada', energy: 1 },
  // El primo chico: 9, seven breads and still hungry. Mop of hair, striped T-shirt, sits across from the cook, eyes on the grill.
  { id: 'primo', back: 0.34, turn: -0.10, headScale: 0.893, skin: [0.490, 0.310, 0.235], iris: [0.105, 0.062, 0.026],
    build: { scale: 0.735, rows: CHILD, sit: true, lean: 0.06, stoop: 0.006, shoulder: 0.148, arm: 0.82, leg: 0.80, hand: 0.76 },
    face: F({ wide: 0.975, long: 0.840, jaw: -0.009, chin: -0.006, fat: 0.44, age: 0.0, fem: 0.6, kid: 1, noseL: 0.76, noseW: 0.94, tipUp: 0.9, lips: 0.95, mouthW: 0.0215, brow: 0.0, browArch: 0.40, browThick: 0.72, browY: 0.0020, smile: 0.62, neck: 0.040, ears: 1.02, open: 1.22, tilt: 0.05 }),
    hair: { style: 'flequillo', recede: 0, thick: 0.014, colour: [0.110, 0.056, 0.026], second: [0.235, 0.135, 0.062], mix: 0.42, strands: 640, strandL: 0.036, seed: 61 },
    top: { grow: 0.012, sleeve: 0.72, hem: -0.08, folds: 1, neck: 0.484, neckV: 0.022, seed: 65 }, topCloth: { a: [0.56, 0.54, 0.48], b: [0.030, 0.060, 0.150], pat: 'rayas' },
    bottom: { kind: 'pantalon', end: 0.90, grow: 0.012, folds: 1, seed: 66 }, bottomCloth: { a: [0.035, 0.045, 0.075], b: [0.1, 0.1, 0.1], pat: 'jean' }, shoe: [0.42, 0.06, 0.05],
    hands: [rest(0.150, 0.019, -0.110, 1), rest(-0.175, 0.019, -0.090, -1, { shape: 'vaso', fingers: [0.25, -0.05, 0.96], back: [-0.70, 0.65, 0.0], pole: [-0.7, -0.5, -0.5] })], holds: 'pan', energy: 1.5 },
];

/** Body of a guest in table axes: x, z, yaw (0 faces +z). */
export function bodyPlace(c: Person): [number, number, number] { if (c.stand) return [...c.stand]; const p = SEATS[c.id]!, y = seatYaw(p), s = Math.sin(y), k = Math.cos(y), u = c.shift ?? 0; return [p[0] - s * c.back + k * u, p[1] - k * c.back - s * u, y + c.turn]; }
/** From plate axes to the guest's own axes, for points and for directions. */
export function plateToBody(c: Person, v: V, point: boolean): V { const s = Math.sin(-c.turn), k = Math.cos(-c.turn), x = v[0] - (point ? c.shift ?? 0 : 0), z = v[2] + (point ? c.back : 0); return [x * k + z * s, v[1], z * k - x * s]; }
/** Chairs for the garden, in table axes: x, z, rotation (0 = back rest toward +z). */
export const CHAIRS: [number, number, number][] = CAST.filter((c) => c.id !== 'suegro').map(   /* the suegro takes Rubén's chair */(c) => { const p = SEATS[c.id]!, y = seatYaw(p), s = Math.sin(y), k = Math.cos(y), [ox, oz, a] = c.chair ?? [0, 0, 0], u = (c.shift ?? 0) + ox, w = -c.back + oz; return [p[0] + s * w + k * u, p[1] + k * w - s * u, y + Math.PI + a]; });
