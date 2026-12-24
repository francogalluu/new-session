import { vi } from 'vitest';
import type { MeatPose } from '../src/shared/protocol';
import { PRESET_POSE, SimWorld } from '../src/sim/world';

/** These suites cook for real, tick by tick; the box may be busy. */
export const slow = () => vi.setConfig({ testTimeout: 120000, hookTimeout: 180000 });
export const pose = (flipped: boolean, place: MeatPose['place'] = 'parrilla'): MeatPose => ({ ...PRESET_POSE, flipped, place });
/** Ticks in m real minutes at 1x. */
export const minutes = (m: number) => Math.round(m * 3600);
export const cook = (h: number, flipped = false, seed = 1) => {
  const w = new SimWorld(seed); w.saltFace(0); w.saltFace(1); w.handle({ t: 'grill', h }); w.handle({ t: 'pose', pose: pose(flipped) }); return w;
};
/** Three shovel strokes from the brasero to under the meat, as a player would do. */
export const tend = (w: SimWorld) => { for (const z of [-0.13, 0.11, -0.01]) for (let i = 0; i < 50; i++) w.handle({ t: 'rake', x: -0.93 + i * 0.016, z, dx: 0.016, dz: 0, width: 0.17 }); };
