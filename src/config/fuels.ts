import type { FuelLoad } from '../shared/cuts';

/** Fuel data: how a log becomes embers and how an ember burns. SI units, simulated seconds. */
export interface FuelSpec {
  name: string;
  log: { massKg: number; moisture: number; charYield: number; ignitionS: number; flameS: number; dropS: number };
  ember: {
    density: number;        // kg/m³ of the glowing charcoal
    heatValue: number;      // J/kg that stays as sensible/radiant heat (the rest leaves with the plume as CO + hot gas)
    burnRate: number;       // kg/(m² s) of ember surface at full oxygen, hot and ash-free
    specificHeat: number;   // J/(kg K)
    emissivity: number;
    ashMask: number;        // fraction of the emission hidden by a full ash coat
    ashGrowth: number;      // ash coat growth per kg/m² of burnt carbon
    rMin: number; rMax: number;
  };
  sparkiness: number;       // 0..1, how much it pops
  smoke: number;            // smoke of a healthy fire, 1 = dry quebracho
  hiss: number;             // water spitting out of the ends, events per second and log while it dries
}
export const QUEBRACHO: FuelSpec = {
  name: 'Quebracho colorado',
  log: { massKg: 5.0, moisture: 0.12, charYield: 0.28, ignitionS: 110, flameS: 1000, dropS: 520 },
  ember: {
    density: 470, heatValue: 19e6, burnRate: 1.35e-3, specificHeat: 1050, emissivity: 0.92, ashMask: 0.86,
    ashGrowth: 1.6, rMin: 0.009, rMax: 0.024,
  },
  sparkiness: 0.35, smoke: 1, hiss: 0,
};

/** Bought firewood, split and ready for a small basket: catches and falls apart sooner than the thick logs of a fire already going. */
export const WOODS: Record<FuelLoad['wood'], FuelSpec> = {
  quebracho: { ...QUEBRACHO, log: { massKg: 4.2, moisture: 0.12, charYield: 0.30, ignitionS: 90, flameS: 430, dropS: 170 } },
  comun: {
    name: 'Leña común', log: { massKg: 3.4, moisture: 0.16, charYield: 0.19, ignitionS: 70, flameS: 300, dropS: 120 },
    ember: { ...QUEBRACHO.ember, density: 330, burnRate: 1.55e-3, rMax: 0.021 }, sparkiness: 0.55, smoke: 1.4, hiss: 0,
  },
  humeda: {
    name: 'Leña húmeda', log: { massKg: 5.0, moisture: 0.40, charYield: 0.13, ignitionS: 330, flameS: 620, dropS: 230 },
    ember: { ...QUEBRACHO.ember, density: 360, burnRate: 1.35e-3, rMax: 0.019 }, sparkiness: 0.75, smoke: 4, hiss: 0.10,
  },
};
/** Newspaper, sticks and charcoal: what it takes to get the logs going. Simulated seconds; heat in the units a log needs 1 of to catch. */
export const KINDLING = {
  paperS: 80, sticksS: 250,             // burning time of one load
  sticksNeed: 34,                       // seconds of full paper flame that light the sticks
  logNeed: 95,                          // seconds of full stick flame that light one dry log
  coalNeed: 150, coalSpreadS: 260,      // the same for charcoal, and how fast the glow spreads through it
  ballsPerLoad: 2, handfulsPerLoad: 2,  // messages that fill the basket
} as const;
export const DEFAULT_FUEL: FuelLoad = { logs: 8, wood: 'quebracho', paper: 4, kindling: 4, charcoalKg: 0 };
