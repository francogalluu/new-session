/** Gameplay-level tuning shared by every module. */
export const TIME_SCALE = 10;        // simulated seconds per real second at 1x
export const SIM_HZ = 60;
export const DONENESS = { jugoso: 54, aPunto: 62, cocido: 70 } as const;  // core °C
export const AMBIENT_C = 24;
