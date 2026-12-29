/**
 * Keeps a phone smooth by itself: watches how long frames take and moves the size of the picture (and, at the bottom, how much is drawn).
 * Two traps it has to avoid. A phone in low-power mode is held at 30 frames a second by the system, and a slow processor does not care about pixels:
 * in both, a smaller picture gains nothing, so after trying it gives the pixels back and settles for that pace. And a size that proved too much is not tried again soon.
 */
export interface Change { scale: number; /** 0 everything, 1 the cheap extras go (smoke at a third, shadows refreshed less often). */ lean: 0 | 1 }
const WINDOW = 45, SLOW = 21, FAST = 15.5, SETTLE = 20, /** Very slow frames are judged by the clock, or it would take a minute to react. */ WINDOW_MS = 1500, SETTLE_MS = 700;
export class Pace {
  lean: 0 | 1 = 0; private n = 0; private sum = 0; private skip = SETTLE; private wait = SETTLE_MS; private long = 0; private good = 0; private ok = SLOW; private from: { scale: number; ms: number }[] = []; private roof = Infinity; private roofLeft = 0; private raised = false;
  constructor(public scale: number, readonly min: number, readonly max: number) { this.scale = Math.min(max, Math.max(min, scale)); }
  /** One frame took `ms` between pictures. Returns what to change, if anything. */
  frame(ms: number): Change | null {
    if (ms > 250) { if (++this.long < 3) { this.rest(); return null; } } else this.long = 0;   // one or two: back from another app, or something loaded. In a row: this phone really is that slow
    if (this.skip > 0 && this.wait > 0) { this.skip--; this.wait -= ms; return null; }                 // the frames just after a change pay for the new buffers
    this.sum += ms; if (++this.n < WINDOW && (this.sum < WINDOW_MS || this.n < 4)) return null; const avg = this.sum / this.n; this.n = this.sum = 0; if (this.roofLeft > 0 && --this.roofLeft === 0) this.roof = Infinity;
    if (avg > this.ok) {
      this.good = 0; if (this.raised) { this.roof = this.scale; this.roofLeft = 80; } this.raised = false;
      const first = this.from[0]; this.from.push({ scale: this.scale, ms: avg });
      // two smaller pictures later it is no faster: it was never the pixels
      if (first && this.from.length >= 3 && avg > first.ms * 0.92) { this.ok = Math.max(SLOW, avg * 1.2); this.from = []; if (!this.lean) { this.lean = 1; return this.set(first.scale); } return this.set(first.scale); }
      if (this.scale > this.min + 1e-3) return this.set(this.scale * (avg > 40 ? 0.75 : 0.86));
      if (!this.lean) { this.lean = 1; return this.set(this.scale); }
      this.ok = avg * 1.2; this.from = []; return null;               // nothing left to give
    }
    this.from = []; if (avg < SLOW) this.ok = Math.min(this.ok, Math.max(SLOW, avg * 1.2));
    this.good = avg < FAST || (avg < 17.4 && this.ok <= SLOW) ? this.good + 1 : 0; this.raised = false;
    if (this.good >= 8 && this.scale < this.max && this.scale * 1.12 < this.roof) { this.good = 0; this.raised = true; return this.set(this.scale * 1.12); }
    return null;
  }
  /** Forget the running average: a new scene, or back from a pause. */
  rest(): void { this.n = this.sum = 0; this.skip = SETTLE; this.wait = SETTLE_MS; }
  private set(s: number): Change { this.scale = Math.min(this.max, Math.max(this.min, s)); this.rest(); return { scale: this.scale, lean: this.lean }; }
}
/** Pixels drawn per CSS pixel on a screen of w by h: where to start, and the least and the most it may go. */
export function sizes(w: number, h: number, dpr: number, last?: number | null): { start: number; min: number; max: number } {
  const a = Math.max(1, w * h), max = Math.min(Math.max(1, dpr), 2, Math.sqrt(1.3e6 / a)), min = Math.min(max, Math.max(0.5, Math.sqrt(0.13e6 / a)));
  return { min, max, start: Math.min(max, Math.max(min, last && Number.isFinite(last) ? last : Math.sqrt(0.5e6 / a))) };
}
