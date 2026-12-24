import { VACIO, type CutSpec } from '../shared/vacio';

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
}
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
