/** Every buffer of the library and one line per speaker, raw, for analyze.py. Pure synthesis: runs in Node, no browser. */
import { SHOTS } from '../../src/audio/engine';
import { build, KEYS } from '../../src/audio/library';
import { murmur, SPEAKERS, VOICE_SR } from '../../src/audio/voice';
import { Rng } from '../../src/shared/rng';
export interface Entry { key: string; sr: number; loop: boolean; ms: number; takes: Float32Array[]; }
export const all = (): Entry[] => [...KEYS.map((k) => ({ ...build(k), loop: !(k in SHOTS) })), ...Object.keys(SPEAKERS).map((w) => { const t0 = performance.now(), d = ['Pará, pará. Primero los choris, después la carne. Hay un orden.', '¿Y eso cuándo sale, che?'].map((t, i) => murmur(SPEAKERS[w]!, t, new Rng(3 + i))); return { key: `voz_${w}`, sr: VOICE_SR, loop: false, ms: (performance.now() - t0) / 2, takes: d }; })];
