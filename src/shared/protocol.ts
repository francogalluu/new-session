/** Messages between the main thread and the simulation worker. The ONLY coupling between sim and render/gameplay/audio. */
export const EMBER_STRIDE = 8;                 // x, y, z, radius, tempC, ash(0..1), air(0..1 oxygen boost), id/seed(0..1)
export const HEAT_W = 32, HEAT_H = 14;         // radiosity grid over FIREBOX (x by z), W/m² leaving the bed upward
export const SKIN_W = 176, SKIN_H = 100;       // per-face surface maps over the (u,v) rectangle of the cut
export const VOX_X = 60, VOX_Y = 34, VOX_Z = 14; // thermal voxels (u, v, w)

export type MeatPlace = 'tabla' | 'parrilla' | 'aire';
export interface MeatPose { x: number; z: number; yaw: number; flipped: boolean; place: MeatPlace; }
// flipped=false -> lean face (w=0) down. flipped=true -> fat face (w=1) down. Mapping for the un-flipped cut:
// local x = (u-0.5)*length, local z = (v-0.5)*width, then rotate by yaw around y, then translate by x,z.
// Flipping rotates 180° around local x, so local z = -(v-0.5)*width.

export type ToWorker =
  | { t: 'init'; seed: number; preset?: SimPreset }
  | { t: 'step'; ticks: number }                                    // advance n fixed ticks of 1/60 s, answers with one 'snap'
  | { t: 'speed'; scale: number }                                   // 1 or 2 (multiplies TIME_SCALE)
  | { t: 'grill'; h: number }                                       // bar-top height above the firebox floor (m)
  | { t: 'pose'; pose: MeatPose }
  | { t: 'salt'; u: number; v: number; face: 0 | 1; amount: number } // grams sprinkled around (u,v)
  | { t: 'rake'; x: number; z: number; dx: number; dz: number; width: number } // shovel blade pushed from (x,z) by (dx,dz)
  | { t: 'blow'; x: number; z: number; strength: number }            // fanning the bed around x,z
  | { t: 'log' }                                                    // throw one more quebracho log in the brasero
  | { t: 'voxels' }                                                 // request a 'vox' answer
  | { t: 'preset'; preset: SimPreset };

/** Debug states. The sim must reach them by actually running the solver fast, not by painting values. */
export type SimPreset = 'inicio' | 'crudo' | 'mitad' | 'listo' | 'quemado' | 'llamarada';

export type SimEvent = {
  type: 'drip' | 'pop' | 'flare' | 'flareOut' | 'spark' | 'sear' | 'collapse';
  x: number; y: number; z: number; s: number;    // s = strength 0..1
};
export interface Flare { x: number; z: number; s: number; }          // s = intensity 0..1

export interface MeatStats {
  coreC: number;               // temperature at the coldest interior region
  surfC: [number, number];     // mean surface temperature face 0 / 1
  brown: [number, number];     // mean browning 0..1
  char: [number, number];      // mean charring 0..1
  charArea: [number, number];  // fraction of the face with char > 0.5
  moisture: number;            // remaining juice fraction 0..1 (1 = raw)
  fatLeft: number;             // unrendered fat fraction 0..1
  shrink: number;              // lateral scale, 1 raw -> ~0.82 well done
  plump: number;               // thickness scale
  curl: number;                // metres of rim lift relative to the centre, + = rim up in world space
  collagen: number;            // 1 raw -> 0 fully softened
  fracRaw: number; fracJugoso: number; fracPunto: number; fracCocido: number; // volume fractions by MAX temp reached
  saltG: number; restedS: number;
}

export interface Snapshot {
  t: 'snap';
  tick: number; simTime: number;
  embers: Float32Array;        // count * EMBER_STRIDE
  emberCount: number;
  heat: Float32Array;          // HEAT_W*HEAT_H
  /** RGBA8, SKIN_W x (SKIN_H*2); rows 0..SKIN_H-1 = face 0 (w=0), rest = face 1. */
  skinA: Uint8Array;           // R=MAX surface temp ever reached (0..255 -> 0..510 °C), G=wetness, B=browning, A=char
  skinB: Uint8Array;           // R=rendered/liquid fat, G=bubbling activity, B=max contact dose (grill marks), A=salt
  flares: Flare[];
  events: SimEvent[];
  meat: MeatStats;
  pose: MeatPose; grillH: number;
  bed: { massUnderGrill: number; massTotal: number; meanTempC: number; logsBurning: number; flame: number }; // flame 0..1 of the brasero
  rates: { evap: number; drip: number; smoke: number; sizzle: number }; // normalised 0..1
  /** Radiant + convective flux at the grill plane per HEAT_W column/row, W/m²; what a hand would feel. */
  gridFlux: Float32Array;      // HEAT_W*HEAT_H
}
export interface VoxAnswer { t: 'vox'; maxTemp: Uint8Array; temp: Uint8Array; juice: Uint8Array; } // VOX_X*VOX_Y*VOX_Z each, index x + X*(y + Y*z); °C clipped to 0..255; juice 0..255
export type FromWorker = { t: 'ready' } | Snapshot | VoxAnswer;
