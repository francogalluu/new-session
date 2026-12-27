import { TYPICAL, type CutKind, type CutSpec } from '../shared/cuts';
import { VACIO } from '../shared/vacio';
import { clamp } from '../shared/rng';

/** Thermophysical and kinetic data of a cut. SI units, °C, simulated seconds. */
export interface CutThermal {
  spec: CutSpec;
  startC: number;                       // temperature out of the fridge and tempered
  muscle: { alpha: number; rhoC: number };
  fat: { alpha: number; rhoC: number };
  grainRatio: number;                   // conductivity along the fibre (u) / across it
  waterKgM3: number;                    // free water in raw muscle
  skinHeatCap: number;                  // J/(m² K) of the surface film cell
  crustK: number;                       // W/(m K) of dried crust
  waterFilm: number;                    // kg/m² initially available at the surface
  waterSupply: number;                  // kg/(m² s) fed by juicy muscle to an uncrusted surface
  frontShare: number;                   // share of the crust heat flow spent on boiling at the receding front
  brown: { refC: number; rate: number; Ea: number; onsetC: number };   // 1/s at refC, J/mol
  char: { refC: number; rate: number; widthC: number; onsetC: number };
  saltGPerM2: number;                   // salt load that reads as 1.0 in the skin map
  // ---- everything below is neutral when omitted
  bone?: { alpha: number; rhoC: number };
  precookedC?: number;                  // already cooked through at this temperature before it was bought (morcilla)
  juiceLoss?: number;                   // how easily it gives up its juice, 1 = the reference vacío
  shrinkK?: number;                     // lateral contraction when cooked through
  curlK?: number;                       // bending, m
  bulge?: number;                       // real area of a round face over its flat projection, as the heat sees it
  tender?: { onsetC: number; fullC: number; tauS: number };   // softening kinetics if not those of flank collagen
  casing?: Casing; dish?: Dish; melt?: Melt;
}
/** A sausage skin holds juice and fat back until steam bursts it. */
export interface Casing {
  leak: number;                         // share of the pushed-out juice and fat that still gets through a whole casing
  ventS: number;                        // time constant with which steam seeps out
  holdKgM2: number;                     // steam load an intact casing withstands
  charWeak: number;                     // strength lost when completely charred
}
/** Small cast-iron dish: touches the whole lower face and evens out the heat. */
export interface Dish { heatCap: number; hFood: number; absorb: number; hBar: number; }   // J/(m² K), W/(m² K), 0..1, W/(m² K)
export interface Melt { fromC: number; toC: number; tauS: number; }                       // melting runs from fromC, at full speed (1/tauS) above toC
export const VACIO_THERMAL: CutThermal = {
  spec: VACIO,
  startC: 18,
  muscle: { alpha: 1.3e-7, rhoC: 3.7e6 },
  fat: { alpha: 0.9e-7, rhoC: 2.1e6 },
  grainRatio: 1.12,
  waterKgM3: 760,
  skinHeatCap: 2600,
  crustK: 0.10,
  waterFilm: 0.08,
  waterSupply: 0.65e-3,
  frontShare: 0.33,
  brown: { refC: 146, rate: 1 / 1300, Ea: 100e3, onsetC: 120 },
  char: { refC: 250, rate: 1 / 420, widthC: 13, onsetC: 225 },
  saltGPerM2: 260,
};

const V = VACIO_THERMAL;
/** A casing is a thin, nearly dry collagen film frying in the fat that sweats under it: it browns at the temperatures a wet muscle surface only steams at. */
const CASED_BROWN = { ...V.brown, rate: V.brown.rate * 3.6, refC: 112, onsetC: 96 };
const CASED = { waterFilm: 0.028, waterSupply: 0.16e-3, skinHeatCap: 2200, frontShare: 0.24, grainRatio: 1, curlK: 0, bulge: 1.25, saltGPerM2: 160 } as const;
const BY_KIND: Record<CutKind, Omit<CutThermal, 'spec'>> = {
  vacio: V,
  tira: { ...V, brown: { ...V.brown, rate: V.brown.rate * 1.45 }, bone: { alpha: 2.3e-7, rhoC: 2.9e6 }, waterKgM3: 730, shrinkK: 0.12, curlK: 0.005 },
  matambre: { ...V, waterFilm: 0.07, shrinkK: 0.20, curlK: 0.013 },
  // rib eye: marbled, juicy, cooks a little faster on its fat; the rib is a poor conductor that soaks heat, so the meat along it stays rarer
  bife: { ...V, fat: { alpha: 0.95e-7, rhoC: 2.2e6 }, bone: { alpha: 0.95e-7, rhoC: 2.9e6 }, grainRatio: 1.0, waterKgM3: 740, juiceLoss: 0.9, shrinkK: 0.10, curlK: 0.004 },
  chorizo: {
    ...V, ...CASED, brown: CASED_BROWN, muscle: { alpha: 1.3e-7, rhoC: 3.4e6 }, waterKgM3: 600, shrinkK: 0.07,
    casing: { leak: 0.14, ventS: 70, holdKgM2: 0.10, charWeak: 0.75 },
  },
  morcilla: {
    ...V, ...CASED, brown: CASED_BROWN, muscle: { alpha: 1.35e-7, rhoC: 3.5e6 }, waterKgM3: 640, shrinkK: 0.03, precookedC: 74, juiceLoss: 0.8,
    casing: { leak: 0.08, ventS: 70, holdKgM2: 0.07, charWeak: 0.8 },
  },
  molleja: { ...V, muscle: { alpha: 1.3e-7, rhoC: 3.6e6 }, grainRatio: 1, waterKgM3: 780, waterFilm: 0.10, shrinkK: 0.14, curlK: 0.002, juiceLoss: 0.85, tender: { onsetC: 58, fullC: 82, tauS: 1500 }, saltGPerM2: 200 },
  provoleta: {
    ...V, startC: 14, muscle: { alpha: 1.15e-7, rhoC: 3.0e6 }, fat: { alpha: 1.0e-7, rhoC: 2.3e6 }, grainRatio: 1, waterKgM3: 430, waterFilm: 0.02, waterSupply: 0.25e-3, juiceLoss: 0.5, shrinkK: 0, curlK: 0,
    brown: { refC: 138, rate: 1 / 130, Ea: 95e3, onsetC: 118 }, dish: { heatCap: 15500, hFood: 260, absorb: 0.88, hBar: 35 }, melt: { fromC: 58, toC: 80, tauS: 420 },
  },
};

/** Thermal data of one bought piece: its kind, plus what its freshness and marbling change. The reference vacío gives VACIO_THERMAL itself. */
export function thermalOf(spec: CutSpec): CutThermal {
  const b = BY_KIND[spec.kind];
  // a piece that has been lying around weeps more; a marbled one stays juicier
  const loss = (b.juiceLoss ?? 1) * (1 + 0.30 * (1 - clamp(spec.freshness))) * (1 - 0.35 * clamp(spec.marbling - TYPICAL[spec.kind].marbling, -0.4, 0.4));
  return { ...b, spec, juiceLoss: loss, waterFilm: b.waterFilm * (1 + 0.5 * (1 - clamp(spec.freshness))) };
}
