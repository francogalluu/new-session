import type { CutKind } from '../shared/cuts';
type C = [number, number, number];
/** Linear-light colour ladder of each cut, raw to burnt. `M` = lean, `F` = fat; 0/1 = dark and light end of the texture. */
export interface Look {
  rawM0: C; rawM1: C; rawF0: C; rawF1: C; sil: C;        // raw lean, raw fat, silver skin
  greyM0: C; greyM1: C; greyF0: C; greyF1: C;            // cooked through, before browning
  b1M: C; b2M: C; b1F: C; b2F: C;                        // browned, mahogany
  casing: number;                                        // 0..1 taut shiny skin (sausages)
  bone: number;                                          // 1 = ribs show at the sawn sides and through the membrane
  relief: number;                                        // how much the surface lumps move, 1 = vacío
  inside: [C, C, C, C, C];                               // cut face: raw, jugoso, a punto, cocido, passed
  insideFat: C;
}
const beef = {
  rawM0: [0.078, 0.0040, 0.0075], rawM1: [0.230, 0.022, 0.028], rawF0: [0.36, 0.25, 0.165], rawF1: [0.57, 0.45, 0.315], /* deeper purple-red lean; fat ivory to cream (more yellow with fatHue), as in the scans, not orange */ sil: [0.56, 0.30, 0.29],
  greyM0: [0.155, 0.080, 0.048], greyM1: [0.29, 0.170, 0.108], greyF0: [0.36, 0.225, 0.105], greyF1: [0.54, 0.395, 0.225],
  b1M: [0.120, 0.044, 0.019], b2M: [0.046, 0.0130, 0.0045], b1F: [0.175, 0.064, 0.016], b2F: [0.078, 0.024, 0.0062],
  casing: 0, bone: 0, relief: 1,
  inside: [[0.30, 0.020, 0.022], [0.41, 0.045, 0.034], [0.39, 0.070, 0.052], [0.33, 0.092, 0.066], [0.24, 0.115, 0.076]], insideFat: [0.66, 0.50, 0.36],
} satisfies Look;
export const LOOKS: Record<CutKind, Look> = {
  vacio: beef,
  tira: { ...beef, rawM0: [0.100, 0.005, 0.008], rawM1: [0.275, 0.028, 0.030], bone: 1, relief: 0.45 },
  matambre: { ...beef, rawM0: [0.115, 0.011, 0.013], rawM1: [0.300, 0.045, 0.043], relief: 0.5 },
  // rib eye cut across the grain: a brighter cherry red than the flank, flat sawn faces, the fat a cleaner ivory
  bife: { ...beef, rawM0: [0.105, 0.006, 0.009], rawM1: [0.300, 0.030, 0.033], rawF0: [0.40, 0.29, 0.20], rawF1: [0.62, 0.50, 0.37], relief: 0.32 },
  // fresh criollo pork-and-beef sausage: pink-orange mince, white fat, translucent casing
  chorizo: {
    ...beef, rawM0: [0.150, 0.030, 0.024], rawM1: [0.350, 0.090, 0.066], rawF0: [0.55, 0.32, 0.22], rawF1: [0.74, 0.55, 0.41],
    greyM0: [0.260, 0.105, 0.045], greyM1: [0.40, 0.200, 0.095], greyF0: [0.44, 0.255, 0.115], greyF1: [0.56, 0.37, 0.18],
    b1M: [0.250, 0.070, 0.016], b2M: [0.075, 0.018, 0.0055], b1F: [0.36, 0.125, 0.026], b2F: [0.130, 0.036, 0.0090], casing: 1, relief: 0.10,
    inside: [[0.42, 0.070, 0.048], [0.45, 0.115, 0.070], [0.45, 0.155, 0.090], [0.40, 0.170, 0.098], [0.30, 0.140, 0.080]], insideFat: [0.70, 0.50, 0.33],
  },
  morcilla: {
    ...beef, rawM0: [0.0100, 0.0040, 0.0050], rawM1: [0.034, 0.0120, 0.0120], rawF0: [0.060, 0.030, 0.026], rawF1: [0.135, 0.080, 0.066],
    greyM0: [0.0095, 0.0044, 0.0040], greyM1: [0.030, 0.0125, 0.0095], greyF0: [0.055, 0.028, 0.019], greyF1: [0.110, 0.062, 0.040],
    b1M: [0.0180, 0.0070, 0.0040], b2M: [0.0085, 0.0036, 0.0025], b1F: [0.046, 0.019, 0.0090], b2F: [0.0180, 0.0070, 0.0040], casing: 1, relief: 0.10,
    inside: [[0.030, 0.0085, 0.0090], [0.028, 0.0085, 0.0080], [0.026, 0.0085, 0.0070], [0.024, 0.0080, 0.0062], [0.018, 0.0070, 0.0055]], insideFat: [0.55, 0.40, 0.31],
  },
  // sweetbread: pale rosy grey, turns gold
  molleja: {
    ...beef, rawM0: [0.40, 0.150, 0.120], rawM1: [0.64, 0.360, 0.290], rawF0: [0.60, 0.42, 0.31], rawF1: [0.76, 0.62, 0.48], sil: [0.62, 0.40, 0.33],
    greyM0: [0.36, 0.235, 0.140], greyM1: [0.52, 0.370, 0.230], greyF0: [0.42, 0.265, 0.115], greyF1: [0.56, 0.39, 0.19],
    b1M: [0.34, 0.135, 0.030], b2M: [0.105, 0.032, 0.0085], b1F: [0.38, 0.155, 0.032], b2F: [0.145, 0.046, 0.0105], relief: 1.0,
    inside: [[0.60, 0.36, 0.29], [0.60, 0.40, 0.31], [0.58, 0.42, 0.32], [0.54, 0.40, 0.29], [0.42, 0.30, 0.20]], insideFat: [0.70, 0.55, 0.42],
  },
  provoleta: {
    ...beef, rawM0: [0.68, 0.49, 0.205], rawM1: [0.80, 0.62, 0.300], rawF0: [0.72, 0.53, 0.235], rawF1: [0.82, 0.65, 0.330], sil: [0.05, 0.075, 0.018],
    greyM0: [0.72, 0.49, 0.150], greyM1: [0.82, 0.60, 0.230], greyF0: [0.74, 0.52, 0.170], greyF1: [0.84, 0.63, 0.250],
    b1M: [0.50, 0.205, 0.032], b2M: [0.145, 0.040, 0.0085], b1F: [0.52, 0.215, 0.034], b2F: [0.160, 0.046, 0.0095], relief: 0.05,
    inside: [[0.78, 0.60, 0.28], [0.80, 0.60, 0.26], [0.82, 0.60, 0.24], [0.82, 0.58, 0.21], [0.70, 0.44, 0.13]], insideFat: [0.82, 0.64, 0.32],
  },
};
