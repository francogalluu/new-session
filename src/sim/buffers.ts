import type { Snapshot } from '../shared/protocol';

/** Every array of a snapshot, for transfer between the threads. */
export function buffersOf(s: Snapshot): ArrayBuffer[] {
  const b = [s.embers.buffer, s.heat.buffer, s.skinA.buffer, s.skinB.buffer, s.gridFlux.buffer];
  for (const m of s.meats) { if (m.skinA) b.push(m.skinA.buffer); if (m.skinB) b.push(m.skinB.buffer); }
  return b as ArrayBuffer[];
}
