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
}
export const QUEBRACHO: FuelSpec = {
  name: 'Quebracho colorado',
  log: { massKg: 5.0, moisture: 0.12, charYield: 0.28, ignitionS: 110, flameS: 1000, dropS: 520 },
  ember: {
    density: 470, heatValue: 19e6, burnRate: 1.35e-3, specificHeat: 1050, emissivity: 0.92, ashMask: 0.86,
    ashGrowth: 1.6, rMin: 0.009, rMax: 0.024,
  },
  sparkiness: 0.35,
};
