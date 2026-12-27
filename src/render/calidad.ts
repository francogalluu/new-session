/** Automatic picture quality: what to start with on this machine, and what to give up or win back while playing. Pure decisions, no graphics in here: main.ts carries them out. */
export type Preset = 'baja' | 'media' | 'alta';
export type Choice = Preset | 'auto';
export interface Hardware { /** Name of the graphics card as the browser gives it, '' if it does not. */ gpu: string; mobile: boolean; /** Logical processor cores; 0 if unknown. */ cores: number; /** GB as the browser rounds them; 0 if unknown. */ memory: number; }

/** Pictures drawn by the processor, without a graphics card. */
export const isSoftware = (gpu: string): boolean => /swiftshader|llvmpipe|softpipe|lavapipe|basic render|software/i.test(gpu);
/** "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)" -> "NVIDIA GeForce RTX 3060" */
export function cleanGpu(raw: string): string {
  let s = raw.trim(); const m = /^ANGLE \((.*)\)$/.exec(s); if (m) { const p = m[1]!.split(/,\s*(?![^()]*\))/); s = (p.length > 1 ? p[1]! : p[0]!); }
  return s.replace(/^ANGLE Metal Renderer:\s*/i, '').replace(/\s*\(0x[0-9a-f]+\)/gi, '').replace(/\s+(Direct3D|OpenGL|Vulkan|vs_|ps_|D3D).*$/i, '').replace(/\((TM|R)\)/gi, '').replace(/\s+/g, ' ').trim();
}

/** First preset for a machine nobody has measured yet. Errs on the light side: starting smooth and ugly beats starting pretty and stuck, and the game can always be told otherwise. */
export function firstPreset(h: Hardware): { preset: Preset; why: string } {
  const g = h.gpu.toLowerCase();
  if (isSoftware(g)) return { preset: 'baja', why: 'sin placa de video' };
  if (h.mobile || /adreno|mali|powervr|apple a\d|videocore|tegra/.test(g)) return { preset: 'baja', why: 'teléfono o tableta' };
  if (h.cores && h.cores <= 2 || h.memory && h.memory <= 2) return { preset: 'baja', why: 'máquina justa' };
  if (/rtx\s*(a?\d{4})|rtx pro|radeon rx (6[6-9]|7[6-9]|9)\d\d|arc.*[ab][57]\d\d|apple m\d+ (pro|max|ultra)/.test(g)) return { preset: 'alta', why: 'placa potente' };
  if (/gtx (9[6-8]0|10[6-8]0|16\d\d)|geforce|quadro|radeon (rx|pro)|apple m\d|arc|iris.*xe/.test(g)) return { preset: 'media', why: 'placa intermedia' };
  if (/intel|uhd|\bhd graphics|iris|radeon.*(graphics|vega)|vega \d+\b|amd.*graphics/.test(g)) return { preset: 'baja', why: 'placa integrada' };
  return { preset: 'media', why: 'placa desconocida' };
}

export interface State { /** Pixels drawn per CSS pixel. */ scale: number; /** How many costly effects are off, 0 = none. */ level: number; }
export interface Limits { min: number; max: number; /** Highest `level` there is. */ levels: number; /** Below this, effects go before more sharpness does. */ comfy?: number; }
export type Verdict = { do: 'nada' } | { do: 'cambiar'; state: State } | { do: 'ofrecer' };

const WAIT = 3000, WINDOW = 1500, SLOW = 20.5, TRY = 15000;
/**
 * Watches how long frames take and decides, one step at a time.
 * Down: after two slow windows in a row (median above 20.5 ms, less than 49 a second). Sharpness first, effects next, sharpness again to the floor, then it says so and offers the lower preset.
 * Up: only after a long smooth stretch, and if the step up turns out slow it goes back and waits twice as long before trying again, so it does not see-saw.
 * A display or a processor that caps the rate would make every step useless: when the whole way down changes nothing, it is all given back and it stops.
 */
export class Governor {
  private t = -WAIT; private win: number[] = []; private sum = 0; private slow = 0; private good = 0; private wait = TRY; private trial: State | null = null; private trialT = 0; private offered = false; private capped = false;
  private from: { state: State; ms: number } | null = null; private owed = false;
  constructor(public state: State, private lim: Limits) {}
  /** Call after loading, coming back to the tab, changing scene or leaving a menu: what follows is judged from scratch after a pause. */
  reset(): void { this.t = -WAIT; this.win = []; this.sum = 0; this.slow = 0; }
  /** The preset or its limits changed. */
  retune(state: State, lim: Limits): void { this.state = state; this.lim = lim; this.wait = TRY; this.trial = null; this.good = 0; this.offered = this.capped = false; this.from = null; this.owed = false; this.reset(); }
  /** One drawn frame that took `ms` since the previous one. */
  frame(ms: number): Verdict {
    const none: Verdict = { do: 'nada' }; if (!(ms > 0)) return none; if (ms > 400) { this.reset(); return none; }   /* a hidden tab, a sleeping laptop, a dialog */
    this.t += ms; if (this.t < 0) return none; this.win.push(ms); this.sum += ms; if (this.sum < WINDOW || this.win.length < 8) return none;
    const w = this.win.sort((a, b) => a - b), mid = w[w.length >> 1]!, tail = w[Math.floor(w.length * 0.9)]!; this.win = []; const span = this.sum; this.sum = 0;
    if (this.trial) { this.trialT += span; if (mid > SLOW) { const back = this.trial; this.trial = null; this.wait = Math.min(300000, this.wait * 2); this.good = 0; return this.go(back); } if (this.trialT > 6000) this.trial = null; }
    if (this.owed) { this.owed = false; return this.offer(); }
    if (mid > SLOW) {
      this.good = 0; if (++this.slow < 2 || this.capped) return none; this.slow = 0;
      const d = this.down(); if (d) { this.from ??= { state: this.state, ms: mid }; return this.go(d); }
      // at the bottom. If the whole way down bought nothing, the picture was never the problem: hand it back. At a steady 25 to 37 a second that is a cap (battery saver), and there is nothing to offer either
      const f = this.from; this.from = null; if (f && mid > f.ms * 0.95) { this.capped = true; if (mid < 27 || mid > 40) this.owed = true; return this.go(f.state); }
      return this.offer();
    }
    this.slow = 0; this.from = null; if (tail > SLOW * 1.25) { this.good = 0; return none; }
    this.good += span; if (this.good < this.wait || this.trial) return none; const u = this.up(); if (!u) return none; this.good = 0; this.trial = this.state; this.trialT = 0; return this.go(u);
  }
  private offer(): Verdict { if (this.offered) return { do: 'nada' }; this.offered = true; return { do: 'ofrecer' }; }
  private go(s: State): Verdict { this.state = s; this.t = -600; this.win = []; this.sum = 0; this.slow = 0; return { do: 'cambiar', state: s }; }
  private get comfy(): number { return Math.max(this.lim.min, this.lim.comfy ?? this.lim.max * 0.72); }
  private down(): State | null {
    const { scale, level } = this.state, { min, levels } = this.lim, c = this.comfy; if (scale > c + 0.01) return { scale: Math.max(c, scale * 0.85), level };
    if (level < levels) return { scale, level: level + 1 }; return scale > min + 0.01 ? { scale: Math.max(min, scale * 0.85), level } : null;
  }
  private up(): State | null {
    const { scale, level } = this.state, c = this.comfy; const more = (to: number): number => (scale / 0.85 > to * 0.97 ? to : scale / 0.85); if (scale < c - 0.01) return { scale: more(c), level }; if (level > 0) return { scale, level: level - 1 };
    return scale < this.lim.max - 0.001 ? { scale: more(this.lim.max), level } : null;
  }
}
