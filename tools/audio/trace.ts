/** What the simulation really feeds the sound, recorded from the solver: node tools/audio/trace.mjs <out.json>. Slow sims are fast here: no browser, no picture. */
import { SimWorld } from '../../src/sim/world';
import { usualOrder } from '../../src/gameplay/cuts';
import type { SimEvent, SimPreset, Snapshot } from '../../src/shared/protocol';

/** One frame of what AudioEngine.update reads. */
export type Frame = Pick<Snapshot, 'flares' | 'rates' | 'bed' | 'grillH'> & { events: SimEvent[]; meats: { id: number; pose: Snapshot['pose']; rates: Snapshot['rates']; brown: [number, number]; char: [number, number] }[] };
const N = 6;                                                           // ticks per frame: ten a second
const pack = (s: Snapshot): Frame => ({ flares: s.flares, rates: s.rates, bed: s.bed, grillH: s.grillH, events: s.events, meats: s.meats.map((m) => ({ id: m.id, pose: m.pose, rates: m.rates, brown: [...m.stats.brown], char: [...m.stats.char] })) });
const run = (w: SimWorld, sec: number, out: Frame[], each?: (t: number) => void): void => { for (let i = 0; i < sec * 60; i += N) { each?.(i / 60); w.handle({ t: 'step', ticks: N }); const s = w.snapshot(); out.push(JSON.parse(JSON.stringify(pack(s))) as Frame); w.recycle(s); } };
const tend = (w: SimWorld): void => { for (const z of [-0.13, 0.11, -0.01]) for (let i = 0; i < 50; i++) w.handle({ t: 'rake', x: -0.93 + i * 0.016, z, dx: 0.016, dz: 0, width: 0.17 }); };

export function record(): Record<string, Frame[]> {
  const T: Record<string, Frame[]> = {};
  { /* a cold hearth: paper, sticks, five logs, a match; then the logs taking */ const w = new SimWorld(7, 'inicio', { lit: false, fuel: { logs: 10, wood: 'quebracho', paper: 4, kindling: 4, charcoalKg: 0 } }), o: Frame[] = (T.encendido = []);
    for (const t of ['paper', 'paper', 'kindling', 'kindling', 'log', 'log', 'log', 'log', 'log', 'match'] as const) w.handle({ t }); run(w, 90, o); }
  for (const p of ['crudo', 'mitad', 'listo', 'quemado', 'llamarada'] as SimPreset[]) run(new SimWorld(7, p), 20, (T[p] = []));
  { /* the usual order, all on the grill, turned once, fed once, then left to burn */ const pieces = usualOrder(7), w = new SimWorld(7, 'inicio', { pieces }), o: Frame[] = (T.asado = []); for (const m of pieces) { w.saltFace(0, m.id); w.saltFace(1, m.id); } tend(w);
    const at = pieces.map((p, i) => ({ id: p.id, x: -0.3 + (i % 4) * 0.22, z: i < 4 ? -0.12 : 0.14 })); let k = 0; for (const a of at) w.handle({ t: 'pose', id: a.id, pose: { x: a.x, z: a.z, yaw: 0, flipped: false, place: 'parrilla' } });
    run(w, 420, o, (t) => { if (t > 110 && k === 0) { k = 1; w.handle({ t: 'log' }); w.handle({ t: 'log' }); } if (t > 150 && k === 1) { k = 2; for (const a of at) w.handle({ t: 'pose', id: a.id, pose: { x: a.x, z: a.z, yaw: 0, flipped: true, place: 'parrilla' } }); tend(w); } }); }
  return T;
}
