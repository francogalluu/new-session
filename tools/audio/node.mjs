// Bundles a TypeScript file of this folder in memory and imports it in Node.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
export const here = dirname(fileURLToPath(import.meta.url));
export async function load(name) { const { rolldown } = await import('rolldown'), file = join(mkdtempSync(join(tmpdir(), 'audio-')), 'm.mjs'); writeFileSync(file, (await (await rolldown({ input: join(here, name), logLevel: 'silent' })).generate({ format: 'esm', codeSplitting: false })).output[0].code); return import(file); }
/**
 * Web Audio for Node (npm node-web-audio-api). Its setTargetAtTime blows up for a block whenever one such event follows another (checked in 0.21, 1.0 and 2.1),
 * so targets are gathered here and handed over as short linear ramps just before rendering.
 */
export function engineForNode(W) {
  const P = W.AudioParam.prototype, all = new Map(), of = (p) => { let q = all.get(p); if (!q) all.set(p, (q = { v0: p.value, ev: [] })); return q; };
  const setAt = P.setValueAtTime, ramp = P.linearRampToValueAtTime;
  P.setTargetAtTime = function (v, t, tau) { of(this).ev.push({ v, t, tau }); return this; }; P.setValueAtTime = function (v, t) { of(this).ev.push({ v, t, tau: 0 }); return this; }; P.cancelScheduledValues = function (t) { const q = of(this); q.ev = q.ev.filter((e) => e.t < t); return this; };
  const O = W.OfflineAudioContext, go = O.prototype.startRendering;
  O.prototype.startRendering = function () {
    const end = this.length / this.sampleRate;
    for (const [p, q] of all) {
      let x = q.v0; const ev = q.ev.sort((a, b) => a.t - b.t); let last = 0; setAt.call(p, x, 0);
      ev.forEach((e, i) => {
        const to = Math.min(end, ev[i + 1]?.t ?? end), t0 = Math.max(e.t, last); if (t0 >= end) return; if (!e.tau) { x = e.v; setAt.call(p, x, t0); last = t0; return; }
        const x0 = x, h = Math.max(0.0027, e.tau / 4), far = Math.abs(e.v - x0); if (far < 1e-7) { x = e.v; return; } setAt.call(p, x0, t0); last = t0;
        for (let t = t0; t < to && Math.abs(e.v - x) > far * 5e-4;) { t = Math.min(to, t + h); x = e.v + (x0 - e.v) * Math.exp(-(t - e.t) / e.tau); ramp.call(p, x, t); last = t; }
      });
    }
    all.clear(); return go.call(this);
  };
  return W;
}
