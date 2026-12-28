/** Decides who talks and when, from what the simulation is really doing. No DOM, no clocks: feed it facts, get lines. */
import { HEAT_H, HEAT_W } from '../../shared/protocol';
import { FIREBOX, GRILL } from '../../config/layout';
import { Rng } from '../../shared/rng';
import { LINES, LINE_BY_ID, TRIGGERS } from './lines';
import { NAMES, rawness, readMs, type CharacterId, type DialogueCtx, type Facts, type Line, type SayLine, type TriggerDef } from './types';
export type { DialogueCtx, SayLine } from './types';

const CAST = Object.keys(NAMES) as CharacterId[];
/** Seconds of silence each priority waits after the previous line. */
const REST: Record<0 | 1 | 2 | 3, [number, number]> = { 3: [0.3, 0.6], 2: [1.4, 2.6], 1: [6, 10.5], 0: [9, 15] };
/** How the table takes things. */
const TRIGGER_MOOD: Record<string, Partial<Record<CharacterId, number>>> = {
  'vuelta.linda': { caro: 1, vieja: 1, viejo: 1, tincho: 1 }, 'vuelta.quemada': { caro: -1, viejo: -1, abuela: -1 }, 'llama.larga': { vieja: -1 }, 'sal.mucha': { vieja: -1 },
  'espera.larga': { tincho: -1, primo: -1, caro: -0.5 }, 'cortar.jugoso': { caro: 1, viejo: 1 }, 'cortar.punto': { viejo: 1, abuela: 1 }, 'cortar.crudo': { vieja: -1 }, 'cortar.seco': { caro: -1, vieja: 1 },
};
const byTrigger = new Map<string, Line[]>();
for (const l of LINES) if (l.trigger) (byTrigger.get(l.trigger) ?? byTrigger.set(l.trigger, []).get(l.trigger)!).push(l);

const VACIO_LINE = /vac[ií]o/i;
/** The lines heard lately, kept between games (and between visits, where the browser keeps them). Oldest drop out. */
const Heard = (() => {
  const KEY = 'asador.oidas', MAX = 160; let mem: string[] = [];
  const ls = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };
  try { const v = JSON.parse(ls()?.getItem(KEY) ?? '[]') as unknown; if (Array.isArray(v)) mem = v.filter((x): x is string => typeof x === 'string').slice(-MAX); } catch { /* a bad note is no note */ }
  return {
    read: (): readonly string[] => mem,
    add: (id: string): void => { mem = [...mem.filter((x) => x !== id), id].slice(-MAX); try { ls()?.setItem(KEY, JSON.stringify(mem)); } catch { /* full or private: memory only */ } },
  };
})();

export class DialogueDirector {
  private rng: Rng;
  private said = new Set<string>();
  private fired = new Map<string, { at: number; n: number }>();
  private held = new Map<string, number>();
  private t = 0; private phaseT = 0; private phase = ''; private cookT = 0; private started = false;
  private sinceFlip = 1e9; private sinceSalt = 1e9; private sincePlace = 1e9;
  private flareT = 0; private flareQuiet = 9; private flares = 0; private sinceFlare = 1e9;
  private areaLag = 0; private corePeak = 0; private lastFace: 0 | 1 = 1; private lastSalt = 0; private lastPlace = 'tabla'; private lastFlips = 0;
  private log: { a: string; t: number }[] = []; private lastAct = new Map<string, number>(); private count: Record<string, number> = {};
  private _mood = Object.fromEntries(CAST.map((c) => [c, 0])) as Record<CharacterId, number>;
  // who is talking
  private cur: Line | null = null; private curPrio = 0; private left = 0; private spoke = 0;
  private silence = 0; private need: Record<0 | 1 | 2 | 3, number> = { 3: 0, 2: 1, 1: 3, 0: 3 };
  private follow: string | null = null; private lastWho: CharacterId | null = null;

  /** `here`: who came to this table; `table`: its level id. Nobody absent speaks or is answered for. */
  constructor(seed: number, private here: ReadonlySet<CharacterId> = new Set(CAST), private table = 'familia') { this.rng = new Rng(seed ^ 0x5a17); this.heard = new Set(Heard.read()); }
  /** What the player heard over the last Sundays: picked last, so the second asado does not sound like the first. */
  private heard: ReadonlySet<string>;

  /** -3 (fed up) .. +3 (delighted). */
  mood(who: CharacterId): number { return this._mood[who]; }

  /** Call every frame or a few times per second while the game is not paused. dt = real seconds since the previous call. */
  update(ctx: DialogueCtx, dt: number): SayLine | null {
    dt = Math.max(0, Math.min(2, dt));
    const f = this.derive(ctx, dt);
    for (const tr of TRIGGERS) if (tr.hold) this.held.set(tr.id, tr.when(f) ? (this.held.get(tr.id) ?? 0) + dt : 0);

    if (this.cur) {
      this.left -= dt; this.spoke += dt;
      const next = this.follow ? LINE_BY_ID.get(this.follow) : undefined;
      // somebody cuts in: a scripted heckle, or the fire has priority over the conversation
      if (next && this.cur.cuts && this.left < 0.5) { this.follow = null; if (this.usable(next, f)) return this.emit(next, this.curPrio, true); }
      if (this.curPrio < 3 && this.spoke > 0.9 && this.left > 0.8) {
        const u = this.choose(f, 3);
        if (u) { this.follow = null; return this.emit(u.line, u.tr.prio, true, u.tr); }
      }
      if (this.left > 0) return null;
      this.cur = null; this.silence = 0;
    }
    this.silence += dt;
    if (this.follow) {
      if (this.silence < 0.35) return null;
      const n = LINE_BY_ID.get(this.follow); this.follow = null;
      if (n && this.usable(n, f)) return this.emit(n, this.curPrio, false);
    }
    const c = this.choose(f, 0);
    return c ? this.emit(c.line, c.tr.prio, false, c.tr) : null;
  }

  /** The player picked an answer (id from SayLine.replies). Returns the comeback, if any. */
  reply(id: string): SayLine | null {
    const [lineId, i] = id.split('#') as [string, string | undefined], l = LINE_BY_ID.get(lineId), r = l?.replies?.[Number(i ?? -1)];
    if (!l || !r) return null;
    this.bump(l.who, r.mood);
    this.count.reply = (this.count.reply ?? 0) + 1;
    const n = LINE_BY_ID.get(r.then);
    if (this.cur === l) { this.cur = null; this.silence = 0; }
    return n && !this.said.has(n.id) ? this.emit(n, 1, false) : null;
  }

  private bump(who: CharacterId, d: number): void { this._mood[who] = Math.max(-3, Math.min(3, this._mood[who] + d)); }

  private derive(ctx: DialogueCtx, dt: number): Facts {
    const { snap } = ctx, m = snap.meat, up = ctx.upFace, dn = (1 - up) as 0 | 1, place = snap.pose.place, onGrill = place === 'parrilla';
    this.t += dt;
    if (ctx.phase !== this.phase) { this.phase = ctx.phase; this.phaseT = 0; } else this.phaseT += dt;
    if (!this.started) { this.started = true; this.cookT = onGrill ? ctx.placedAt ?? 0 : 0; this.lastSalt = m.saltG; this.lastFlips = ctx.flips; this.lastFace = up; this.areaLag = m.charArea[dn]; this.lastPlace = place; }
    if (onGrill) this.cookT += dt;
    this.sinceFlip += dt; this.sinceSalt += dt; this.sincePlace += dt; this.sinceFlare += dt;

    const acts = [...ctx.actions];
    // the state is the truth even if the gameplay forgets to report an action
    if (ctx.flips > this.lastFlips && !acts.includes('flip')) acts.push('flip');
    const landed = onGrill && this.lastPlace === 'tabla';
    if (landed && !acts.includes('place')) acts.push('place');
    this.lastFlips = ctx.flips; if (place !== 'aire') this.lastPlace = place;
    for (const a of acts) {
      // the game reports continuous gestures (raking, fanning, wheel clicks) many times per second: one entry per gesture
      if (a === 'place' && !landed) continue;                  // sliding it along the grill is not putting it back
      if (a !== 'flip' && this.t - (this.lastAct.get(a) ?? -9) < 1.2) { this.lastAct.set(a, a === 'hand' ? this.t : this.lastAct.get(a)!); continue; }
      this.lastAct.set(a, this.t);
      this.log.push({ a, t: this.t }); this.count[a] = (this.count[a] ?? 0) + 1;
    }
    while (this.log.length && this.log[0]!.t < this.t - 20) this.log.shift();
    if (acts.includes('flip')) this.sinceFlip = 0;
    if (landed) this.sincePlace = 0;
    if (m.saltG > this.lastSalt + 0.05) { this.sinceSalt = 0; this.lastSalt = m.saltG; }

    this.corePeak = Math.max(this.corePeak, m.coreC);
    if (up !== this.lastFace) { this.lastFace = up; this.areaLag = m.charArea[dn]; }
    this.areaLag += (m.charArea[dn] - this.areaLag) * Math.min(1, dt / 6);

    if (snap.flares.some((q) => q.s > 0.15)) {
      if (this.flareT === 0) this.flares++;
      this.flareT += dt; this.flareQuiet = 0;
    } else if (this.flareT > 0 && (this.flareQuiet += dt) > 1.2) { this.flareT = 0; this.sinceFlare = 0; }

    const face = (i: 0 | 1) => ({ brown: m.brown[i], char: m.char[i], area: m.charArea[i] });
    const recentSet = new Set<string>(); for (const q of this.log) if (q.t > this.t - 3) recentSet.add(q.a);
    return {
      c: ctx, acts: recentSet, t: this.t, phaseT: this.phaseT, cookT: this.cookT, onGrill, up: face(up), down: face(dn), charRise: Math.max(0, m.charArea[dn] - this.areaLag),
      core: m.coreC, moisture: m.moisture, salt: m.saltG, corePeak: this.corePeak, raw: rawness({ fracRaw: m.fracRaw, coreC: this.corePeak }), rested: m.restedS, flux: meanFlux(ctx), sinceFlip: this.sinceFlip, sinceSalt: this.sinceSalt, sincePlace: this.sincePlace,
      flareT: this.flareT, flares: this.flares, sinceFlare: this.sinceFlare, count: this.count,
      recent: (a) => this.log.reduce((n, q) => n + (q.a === a ? 1 : 0), 0), said: (id) => this.said.has(id), mood: this._mood, has: (k) => (ctx.kinds ?? ['vacio']).includes(k),
    };
  }

  private usable(l: Line, f: Facts): boolean {
    // a line about the vacío only when the vacío is what they are looking at
    if (VACIO_LINE.test(l.text) && (f.c.main ?? 'vacio') !== 'vacio') return false;
    return this.here.has(l.who) && (!l.table || l.table.includes(this.table)) && !this.said.has(l.id) && (!l.needs || this.said.has(l.needs)) && (!l.not || !this.said.has(l.not)) && (!l.when || l.when(f)) && !(l.replies && f.flareT > 0);
  }

  private choose(f: Facts, minPrio: number): { tr: TriggerDef; line: Line } | null {
    let best: { tr: TriggerDef; line: Line; s: number } | null = null;
    for (const tr of TRIGGERS) {
      if (tr.prio < minPrio || (best && tr.prio < best.tr.prio)) continue;
      if (!this.cur && this.silence < this.need[tr.prio]) continue;
      const h = this.fired.get(tr.id);
      if (h && (this.t - h.at < tr.cooldown || (tr.max !== undefined && h.n >= tr.max))) continue;
      if (tr.hold ? (this.held.get(tr.id) ?? 0) < tr.hold : !tr.when(f)) continue;
      const pool = (byTrigger.get(tr.id) ?? []).filter((l) => this.usable(l, f));
      if (!pool.length) continue;
      // callbacks first, then what only this table says; not the same voice twice in a row
      const score = (l: Line) => this.rng.next() + (l.needs ? 0.55 : 0) + (l.when ? 0.25 : 0) + (l.table ? 0.5 : 0) - (this.heard.has(l.id) ? 0.7 : 0) - (l.who === this.lastWho ? 0.8 : 0) - (l.who === 'pancho' ? 0.25 : 0);
      let line = pool[0]!, ls = -9;
      for (const l of pool) { const q = score(l); if (q > ls) { ls = q; line = l; } }
      const s = this.rng.next() * 0.6 - (h ? h.n * 0.35 : 0) + (tr.id === 'charla' ? -0.1 : 0);
      if (!best || tr.prio > best.tr.prio || s > best.s) best = { tr, line, s };
    }
    return best;
  }

  private emit(l: Line, prio: 0 | 1 | 2 | 3 | number, interrupt: boolean, tr?: TriggerDef): SayLine {
    this.said.add(l.id); Heard.add(l.id);
    if (tr) {
      const h = this.fired.get(tr.id); this.fired.set(tr.id, { at: this.t, n: (h?.n ?? 0) + 1 });
      const mm = TRIGGER_MOOD[tr.id]; if (mm) for (const k in mm) this.bump(k as CharacterId, mm[k as CharacterId]!);
    }
    if (l.mood) this.bump(l.who, l.mood);
    const ms = readMs(l.text) + (l.replies ? 5500 : 0);
    this.cur = l; this.curPrio = prio; this.left = ms / 1000; this.spoke = 0; this.silence = 0; this.lastWho = l.who; this.follow = l.then && this.here.has(LINE_BY_ID.get(l.then)?.who ?? 'pancho') ? l.then : null;
    for (const k of [0, 1, 2, 3] as const) this.need[k] = this.rng.range(REST[k][0], REST[k][1]);
    const out: SayLine = { id: l.id, character: l.who, who: NAMES[l.who], text: l.text, ms };
    if (l.replies) out.replies = l.replies.map((r, i) => ({ id: `${l.id}#${i}`, label: r.label }));
    if (interrupt) out.interrupt = true;
    return out;
  }
}

/** Mean flux at the grill plane under the meat, or under the middle of the grill while it is still empty. */
function meanFlux({ snap }: DialogueCtx): number {
  const on = snap.pose.place === 'parrilla', cx = on ? snap.pose.x : (GRILL.x0 + GRILL.x1) / 2, cz = on ? snap.pose.z : 0, rx = 0.17, rz = 0.1;
  let s = 0, n = 0;
  for (let j = 0; j < HEAT_H; j++) {
    const z = FIREBOX.z0 + ((j + 0.5) / HEAT_H) * (FIREBOX.z1 - FIREBOX.z0); if (Math.abs(z - cz) > rz) continue;
    for (let i = 0; i < HEAT_W; i++) {
      const x = FIREBOX.x0 + ((i + 0.5) / HEAT_W) * (FIREBOX.x1 - FIREBOX.x0); if (Math.abs(x - cx) > rx) continue;
      s += snap.gridFlux[j * HEAT_W + i] ?? 0; n++;
    }
  }
  return n ? s / n : 0;
}
