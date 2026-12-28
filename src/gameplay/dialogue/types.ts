/** Dialogue data model. Lines are data; triggers read real simulation state; the director only decides who gets to talk. */
import type { Snapshot } from '../../shared/protocol';

export type Tool = 'pinza' | 'pala' | 'sal' | 'abanico' | 'mano' | 'cuchillo';
export type Phase = 'previa' | 'cocinando' | 'reposo' | 'cortando' | 'final';
export type CharacterId = 'vieja' | 'viejo' | 'ruben' | 'abuela' | 'tincho' | 'caro' | 'primo' | 'pancho' | 'suegro';
export const NAMES: Record<CharacterId, string> = {
  vieja: 'La vieja', viejo: 'El viejo', ruben: 'El tío Rubén', abuela: 'La abuela', tincho: 'El Tincho', caro: 'La Caro', primo: 'El primo chico', pancho: 'Pancho', suegro: 'Don Héctor',
};

export interface DialogueCtx {
  snap: Snapshot;
  phase: Phase;
  sinceAction: number;       // real seconds since the player last did something
  flips: number;
  tool: Tool;
  upFace: 0 | 1;             // face the player can see
  grillH: number;            // m above the firebox floor
  placedAt: number | null;   // real seconds the meat has spent on the grill, null if never placed
  actions: string[];         // done since the last update
  kinds?: readonly string[]; // every piece of this run, by cut
  main?: string;             // the cut the family talks about (the biggest)
}

export interface SayReply { id: string; label: string }
/** Structurally accepted by Hud.say(). */
export interface SayLine { id: string; character: CharacterId; who: string; text: string; ms: number; replies?: SayReply[]; interrupt?: boolean }

/** Everything a trigger or a line may look at. Derived once per update by the director. */
export interface Facts {
  c: DialogueCtx;
  acts: ReadonlySet<string>;
  t: number;                 // real s since the run began
  phaseT: number;            // real s in the current phase
  cookT: number;             // real s on the grill, 0 if never placed
  onGrill: boolean;
  up: { brown: number; char: number; area: number };
  down: { brown: number; char: number; area: number };
  charRise: number;          // growth of the hidden face's charred area over the last ~8 s
  core: number; corePeak: number; moisture: number; salt: number; raw: number; rested: number;
  flux: number;              // mean W/m² under the meat (or under the grill centre before placing it)
  sinceFlip: number; sinceSalt: number; sincePlace: number;
  flareT: number;            // s the current flare-up has been going, 0 if none
  flares: number;            // flare-up episodes so far
  sinceFlare: number;        // s since the last one died
  count: Record<string, number>;      // totals per action
  recent: (a: string) => number;      // how many times in the last 20 s
  said: (id: string) => boolean;
  mood: Record<CharacterId, number>;  // -3 fed up .. +3 delighted
  has: (kind: string) => boolean;     // is there one of these on this Sunday
}

export interface TriggerDef {
  id: string;
  desc: string;              // Spanish, printed in the recording script
  prio: 0 | 1 | 2 | 3;       // 0 chatter, 1 remark, 2 reaction, 3 urgent (may interrupt)
  cooldown: number;          // real s before it may speak again
  hold?: number;             // s the condition must stay true first
  max?: number;              // lines per run
  when: (f: Facts) => boolean;
}
export interface ReplyDef { label: string; mood: number; then: string }  // then = id of the answer line
export interface Line {
  id: string;                // stable: names the recording /voices/<character>/<id>.mp3
  who: CharacterId;
  trigger: string;           // trigger id; '' = only reachable through then/replies
  text: string;
  when?: (f: Facts) => boolean;
  needs?: string;            // only after this line has been said (callback)
  not?: string;              // never after this line
  then?: string;             // someone answers right away
  cuts?: boolean;            // the answer steps on this line's toes
  replies?: ReplyDef[];
  mood?: number;             // effect on the speaker's own mood
  advice?: 'bien' | 'mal';   // tío Rubén: is he right?
  table?: readonly string[]; // only at these tables (career level ids)
}

/**
 * Fraction of the piece a person would call raw. fracRaw counts everything that never reached 54 °C, and a proper
 * "jugoso" heart sits right below that (measured on the solver: 0.31 when the core peaks at 54 °C, 0.46 at 46 °C), so
 * a warm core or a small fraction forgives it.
 */
const unit = (x: number) => Math.max(0, Math.min(1, x));
export const rawness = (m: { fracRaw: number; coreC: number }): number => m.fracRaw * Math.min(1 - unit((m.coreC - 45) / 7), unit((m.fracRaw - 0.33) / 0.12));

/** Comfortable reading/speaking time. */
export const readMs = (text: string): number => Math.max(1700, Math.min(6500, 1000 + text.length * 52));
