import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Rng } from '../src/shared/rng';
import type { Snapshot, SimEvent } from '../src/shared/protocol';
import { build, KEYS, Library } from '../src/audio/library';
import { murmur, phones, SPEAKERS, VOICE_SR } from '../src/audio/voice';
import { AudioEngine, fader, MAX_VOICES, SHOTS } from '../src/audio/engine';

/** A Web Audio stand-in: nodes remember what they are joined to, time moves by hand. */
class Param { value = 0; to: number[] = []; setTargetAtTime(v: number) { this.value = v; this.to.push(v); return this; } setValueAtTime(v: number) { this.value = v; return this; } cancelScheduledValues() { return this; } linearRampToValueAtTime(v: number) { this.value = v; return this; } }
class Buf { length: number; numberOfChannels: number; sampleRate: number; constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) { this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate; } get duration() { return this.length / this.sampleRate; } copyToChannel() { /* samples are not looked at */ } }
class Ctx {
  sampleRate = 48000; currentTime = 0; state = 'running'; destination = {}; started: { buffer: Buf; at: number; end: number; loop: boolean; stop: number; onended: (() => void) | null; done?: boolean }[] = []; joined = 0;
  listener = Object.fromEntries(['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ'].map((k) => [k, new Param()]));
  private node(extra: Record<string, unknown> = {}) { let on = 0; const o: Record<string, unknown> = { connect: (n: unknown) => { on++; this.joined++; return n; }, disconnect: () => { this.joined -= on; on = 0; }, ...extra }; for (const k of ['gain', 'frequency', 'Q', 'threshold', 'knee', 'ratio', 'attack', 'release', 'positionX', 'positionY', 'positionZ']) o[k] = new Param(); return o; }
  createGain = () => this.node(); createBiquadFilter = this.createGain; createDynamicsCompressor = this.createGain; createWaveShaper = this.createGain; createConvolver = this.createGain; createPanner = this.createGain; createChannelSplitter = this.createGain; createChannelMerger = this.createGain;
  createBufferSource = () => { const s = this.node({ playbackRate: new Param(), loop: false, onended: null, buffer: null }) as never as Ctx['started'][0] & { start: (t: number) => void; playbackRate: Param; stop: (t: number) => void | number }; s.start = (t = 0) => { s.at = t; s.end = s.loop ? Infinity : Math.max(t, this.currentTime) + s.buffer.duration / (s.playbackRate.value || 1); this.started.push(s as never); }; (s as { stop: unknown }).stop = (t: number) => { s.end = Math.min(s.end, t); }; return s; };
  advance(t: number) { this.currentTime = t; for (const s of this.started) if (!s.done && s.end <= t) { s.done = true; s.onended?.(); } }
}
const stats = (b0 = 0, b1 = 0, c0 = 0, c1 = 0, melt = 0) => ({ brown: [b0, b1], char: [c0, c1], melt }) as unknown as Snapshot['meat'];
const frame = (tick: number, o: { sizzle?: number; events?: SimEvent[]; meat?: Snapshot['meat']; flipped?: boolean; mass?: number; logs?: number } = {}): Snapshot => {
  const pose = { x: 0, z: 0, yaw: 0, flipped: o.flipped ?? false, place: 'parrilla' as const }, rates = { evap: 0.4, drip: 0.5, smoke: 0, sizzle: o.sizzle ?? 0.6 };
  return { t: 'snap', tick, simTime: tick / 10, flares: [], events: o.events ?? [], pose, grillH: 0.24, rates, bed: { massUnderGrill: o.mass ?? 3, massTotal: o.mass ?? 4, meanTempC: 620, logsBurning: o.logs ?? 1, flame: 0.4 }, meats: [{ id: 0, pose, rates, stats: o.meat ?? stats(), skinA: null, skinB: null }] } as unknown as Snapshot;
};
let lib: Library; beforeAll(() => { vi.stubGlobal('AudioBuffer', Buf); lib = new Library(); });
const rig = () => { const ctx = new Ctx(), e = new AudioEngine(ctx as unknown as BaseAudioContext, lib), count = (k: Parameters<Library['get']>[0]) => ctx.started.filter((s) => (lib.get(k) as unknown[]).includes(s.buffer)).length; return { ctx, e, count, run: (sec: number, f: (i: number) => Snapshot, from = 0) => { for (let i = 0; i < sec * 60; i++) { ctx.advance((from + i) / 60); e.update(f(from + i), ctx.currentTime); } } }; };

describe('sound library', () => {
  it('makes every sound the same twice, finite, without DC and with quiet ends', () => {
    for (const k of KEYS) {
      const a = build(k), loop = !(k in SHOTS);
      for (const t of a.takes) { let s = 0, m = 0; for (const v of t) { s += v; m = Math.max(m, Math.abs(v)); } expect(Number.isFinite(s), k).toBe(true); expect(m, k).toBeGreaterThan(0.01); if (loop) continue; expect(m, k).toBeLessThanOrEqual(0.91); expect(Math.abs(s / t.length), `${k} DC`).toBeLessThan(0.004); expect(Math.abs(t[0]!) + Math.abs(t[t.length - 1]!), `${k} ends`).toBeLessThan(0.01); }
    }
    const a = build('gota'), b = build('gota'); expect(a.takes[3]).toEqual(b.takes[3]); expect(a.takes[0]).not.toEqual(a.takes[1]);
  }, 60000);
});
describe('voices', () => {
  it('reads Spanish the River Plate way', () => {
    const w = (t: string) => phones(t).map((p) => p.c).join('');
    expect(w('Che, ¿qué llevás?')).toBe('%e,ke$ebas'); expect(w('guiso')).toBe('giso'); expect(w('hacer')).toBe('aser'); expect(w('gente')).toBe('jente'); expect(w('hoy')).toBe('oi'); expect(phones('ñandú').find((p) => p.stress)?.c).toBe('u');
    expect(phones('a'.repeat(60)).length).toBe(18); expect(phones('...').length).toBe(0);
  });
  it('gives every speaker a line of sane length and level; a question ends higher than a statement', () => {
    for (const [k, v] of Object.entries(SPEAKERS)) { const d = murmur(v, 'Mirá qué lindo está quedando eso.', new Rng(2)), sec = d.length / VOICE_SR; expect(sec, k).toBeGreaterThan(1); expect(sec, k).toBeLessThan(4.5); let m = 0; for (const x of d) m = Math.max(m, Math.abs(x)); expect(m, k).toBeLessThan(0.75); expect(m, k).toBeGreaterThan(0.2); expect(Math.abs(d[d.length - 1]!)).toBeLessThan(0.01); }
    // pitch of the last vowel by autocorrelation
    const pitch = (t: string) => { const d = murmur(SPEAKERS.ruben!, t, new Rng(4)), e = d.length - 5200, s = d.slice(e - 2400, e); let best = 0, at = 0; for (let l = 90; l < 320; l++) { let c = 0; for (let i = l; i < s.length; i++) c += s[i]! * s[i - l]!; if (c > best) { best = c; at = l; } } return VOICE_SR / at; };
    expect(pitch('Mamá mamá mamá?')).toBeGreaterThan(pitch('Mamá mamá mamá.') * 1.12); expect(murmur(SPEAKERS.ruben!, '...', new Rng(1)).length).toBe(0);
  });
});
describe('what the player is told', () => {
  it('the crust lets go once per face, and only while the other side is pale', () => {
    const { run, count } = rig(); run(2, (i) => frame(i, { meat: stats(Math.min(0.5, i / 100)) })); expect(count('costra')).toBe(1); run(2, (i) => frame(i, { meat: stats(0.5) }), 120); expect(count('costra')).toBe(1); run(2, (i) => frame(i, { flipped: true, meat: stats(0.5, 0.45) }), 240); expect(count('costra')).toBe(1);
  });
  it('cheese is not told to turn over', () => { const { run, count } = rig(); run(2, (i) => frame(i, { meat: stats(Math.min(0.5, i / 100), 0, 0, 0, 0.3) })); expect(count('costra')).toBe(0); });
  it('a face going black cracks once and brings up the burning loop; a piece already black when first seen does not', () => {
    const a = rig(); a.run(4, (i) => frame(i, { meat: stats(0.8, 0.8, Math.min(0.5, i / 400)) })); expect(a.count('quemado')).toBe(1); const b = rig(); b.run(3, (i) => frame(i, { meat: stats(0.9, 0.9, 0.7, 0.7) })); expect(b.count('quemado')).toBe(0);
  });
  it('dying coals are announced again and again, but not a hearth that was never lit', () => {
    const a = rig(); a.run(1, (i) => frame(i)); a.run(40, (i) => frame(i, { mass: 0.5, logs: 0 }), 60); expect(a.count('apagar')).toBeGreaterThanOrEqual(2); expect(a.count('apagar')).toBeLessThanOrEqual(4); const b = rig(); b.run(5, (i) => frame(i, { mass: 0.2, logs: 0 })); expect(b.count('apagar')).toBe(0);
  });
});
describe('voices alive', () => {
  const drip = (r: Rng): SimEvent => ({ type: 'drip', x: 0, y: 0.8, z: 0, s: r.next() });
  it('eighty drops a second become a handful of drops at uneven times', () => {
    const { ctx, run } = rig(), r = new Rng(3); run(10, (i) => frame(i, { events: i % 3 ? [drip(r)] : [drip(r), drip(r)] })); const at = ctx.started.filter((s) => (lib.get('gota') as unknown[]).includes(s.buffer)).map((s) => s.at), gap = at.slice(1).map((t, i) => t - at[i]!), m = gap.reduce((a, b) => a + b, 0) / gap.length;
    expect(at.length / 10).toBeGreaterThan(3); expect(at.length / 10).toBeLessThan(9); expect(Math.sqrt(gap.reduce((a, g) => a + (g - m) ** 2, 0) / gap.length) / m).toBeGreaterThan(0.4);
  });
  it('never more than the limit, warnings are not taken away, and every node is let go', () => {
    const { ctx, e, run, count } = rig(), idle = ctx.joined, r = new Rng(8); run(6, (i) => frame(i, { events: ['pop', 'spark', 'drip', 'collapse'].map((type) => ({ type, x: 0, y: 1, z: 0, s: r.next() }) as SimEvent) })); expect(e.voiceCount).toBeLessThanOrEqual(MAX_VOICES); e.play('tapa'); expect(count('tapa')).toBe(1);
    ctx.advance(60); expect(e.voiceCount).toBe(0); expect(ctx.joined).toBeLessThanOrEqual(idle + 40);   // the birds and the radio already scheduled
  });
  it('nothing piles up while muted', () => { const { ctx, e } = rig(); e.setMuted(true); const n = ctx.started.length; for (let i = 0; i < 20; i++) e.play('leno'); e.mumble('ruben', 'Hola, che.'); e.update(frame(1, { events: [{ type: 'pop', x: 0, y: 1, z: 0, s: 1 }] }), 0); expect(ctx.started.length).toBe(n); });
  it('a new line cuts the one before', () => { const { ctx, e } = rig(); e.mumble('ruben', 'En mi época esto se devolvía.'); const a = ctx.started[ctx.started.length - 1]!; ctx.advance(0.5); e.mumble('caro', 'Bueno.'); expect(a.end).toBeLessThan(0.8); });
});
it('volume runs from silence to full, half way a little under half as loud', () => { expect(fader(0)).toBe(0); expect(fader(1)).toBe(1); expect(20 * Math.log10(fader(0.5))).toBeCloseTo(-12, 0); });
