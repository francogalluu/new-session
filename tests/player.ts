/** Plays whole runs without a screen: the real Game, Service, events, career and simulation, with a stage that draws nothing. For balance tables and "can it be finished" tests. */
import * as THREE from 'three/webgpu';
import type { View } from '../src/render/view';
import type { Hud, OrderInfo, Verdict } from '../src/ui/hud';
import { SimClient } from '../src/sim/client';
import { Game } from '../src/gameplay/game';
import { LEVELS, orderFor } from '../src/gameplay/career';
import { showOf } from '../src/gameplay/tables';
import { covered, type Cut } from '../src/gameplay/piece';
import { doneness, makeVerdict } from '../src/gameplay/dialogue/verdict';
import { INFO, isReady } from '../src/gameplay/cuts';
import type { Service } from '../src/gameplay/service';
import type { CutKind, FuelLoad, Piece } from '../src/shared/cuts';
import { clamp, Rng } from '../src/shared/rng';
import { ShopCore } from '../src/shop/talk';

/** Answers to anything: a node with a position, a number that can be written, a function that does nothing. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function ghost(own: Record<string, unknown> = {}): any {
  const o = new THREE.Object3D() as unknown as Record<string | symbol, unknown>, bag: Record<string | symbol, unknown> = { ...own };
  return new Proxy(function () { /* nothing */ }, { get: (_t, k) => { if (k in bag) return bag[k]; if (k === 'value') return 0; if (k === 'then') return undefined; if (k === Symbol.toPrimitive) return () => 0; if (k in o) return typeof o[k] === 'function' ? (o[k] as () => void).bind(o) : o[k]; return (bag[k] = ghost()); }, set: (_t, k, v) => { bag[k] = v; return true; }, has: () => true, apply: () => undefined });
}
export interface Report { said?: string[]; level: number; style: Style; total: number; seconds: number; events: string[]; lost: string[]; fell: number; hints: Map<string, number>; stuck: string[]; verdict: Verdict | null; pieces: number; kg: number; fireAt: number; cookedAt: number; }
export type Style = 'bueno' | 'descuidado' | 'lento';
const BIG: CutKind[] = ['vacio', 'tira', 'matambre'], NOM = (k: CutKind): string => (k === 'tira' ? 'tira' : INFO[k].name);
const SPOTS: [number, number][] = [[0.02, -0.14], [0.02, 0.10], [0.36, -0.10], [-0.26, -0.05], [0.30, 0.16], [-0.25, 0.2], [0.45, 0.05], [0.12, 0.2], [-0.35, 0.1], [0.4, 0.22]];

export async function play(level: number, style: Style, { seed = 7, shop = false, difficulty = 'normal', log = () => {} }: { seed?: number; shop?: boolean; difficulty?: 'facil' | 'normal' | 'dificil'; log?: (s: string) => void } = {}): Promise<Report> {
  const L = LEVELS[level - 1]!; let pieces: Piece[] = orderFor(L, seed), fuel: FuelLoad = { logs: 10, wood: 'quebracho', paper: 4, kindling: 4, charcoalKg: 0 };
  if (shop) { const c = new ShopCore(seed, undefined, L.budget, L.guests); c.open(); if (style === 'descuidado') { for (const id of ['corte', 'k:chorizo', 'n:2', 'si']) c.choose(id); } else c.choose('siempre'); const p = c.purchase(); pieces = p.pieces.length ? p.pieces : pieces; fuel = p.fuel; }
  const ready = showOf(L.id).opening === 'brasas', sim = await SimClient.create(seed, 'inicio', ready ? { pieces, ready: true, ...(shop ? { fuel } : {}) } : { pieces, lit: false, fuel })   /* as main.ts: some tables open with the embers made */, scene = new THREE.Scene(), ball = new THREE.Mesh(); ball.name = 'pelota'; scene.add(ball);
  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.05, 50), meats = new Map(pieces.map((p) => [p.id, ghost({ group: new THREE.Group() })]));
  const view = ghost({ camera, scene, meats, family: {}, mats: { noise: { tile: new THREE.Texture(), fine: new THREE.Texture() }, make: () => new THREE.MeshBasicMaterial() }, time: { value: 1 }, yard: ghost({ board: new THREE.Object3D(), tongArms: [new THREE.Object3D(), new THREE.Object3D()] }) }) as View;
  let hint = '', order: OrderInfo | null = null, verdict: Verdict | null = null; const hints = new Map<string, number>(), stuck: string[] = [];
  const said: string[] = [];
  const hud = ghost({ settings: { dificultad: difficulty, sensibilidad: 1, volumen: 1, calidad: 'baja' }, hint: (t: string | null) => { hint = t ?? ''; }, order: (o: OrderInfo | null) => { order = o; }, verdict: (v: Verdict) => { verdict = v; }, say: (l: { who: string; text: string }) => { said.push(`${l.who}: ${l.text}`); } }) as Hud;
  const game = new Game(view, sim, hud, seed, pieces, L); game.adopt(sim.latest, 'inicio'); game.start(); game.rig.snap(); const R = new Rng(seed * 3 + level), peek = game as unknown as { service: { state: Service['state']; lost: number; roll: { x: number }; pitch: { x: number } } | null; floorOf(c: Cut): number; events: typeof game.events; hover: Cut | null };
  /* twice the step, half the ticks: the same cooking for half the arithmetic */ const COARSE = 2; sim.send({ t: 'speed', scale: COARSE }); let real = 0; const run = async (sec: number, dt = 0.1): Promise<void> => { for (let i = Math.ceil(sec / dt); i > 0 && !verdict; i--) { const s = game.paused ? sim.latest : await sim.step(Math.max(1, Math.round(dt * 60 / COARSE))); game.update(dt, s, true); s.events = []; camera.updateMatrixWorld(); real += dt; if (hint) hints.set(hint, (hints.get(hint) ?? 0) + dt); } };
  const v = new THREE.Vector3(), aimAt = (x: number, y: number, z: number): void => { v.set(x, y, z).project(camera); game.aim(v.x, -v.y); }, on = (c: Cut): void => aimAt(c.sx.x, peek.floorOf(c) + c.rest.x + c.spec.thickness * 0.6, c.sz.x);
  const point = async (c: Cut, n = 4): Promise<void> => { for (let i = 0; i < n; i++) { on(c); await run(0.2); } on(c); }, look = async (w: 'brasas' | 'parrilla' | 'tabla'): Promise<void> => { if (game.view3 !== w) { game.setView(w); await run(0.9); } };
  const carry = async (c: Cut, x: number, z: number, to: 'parrilla' | 'tabla'): Promise<boolean> => { await look(to === 'parrilla' ? 'tabla' : 'parrilla'); game.setTool('pinza'); await point(c); game.press(); await run(0.3); if (game.held !== c) { game.release(); return false; } game.aim(to === 'parrilla' ? -0.8 : 0.94, 0.1); await run(1.2); for (let i = 0; i < 4; i++) { aimAt(x, to === 'parrilla' ? 1.07 : 1, z); await run(0.4); } game.release(); await run(0.4); return c.pose.place === to; };
  const rake = async (): Promise<void> => { const b0 = S().bed; game.setTool('pala'); await run(0.8); for (const z of [-0.2, -0.07, 0.06, 0.18]) { aimAt(-1, 0.82, z); await run(0.3); game.press(); for (const x of [-0.8, -0.6, -0.4, -0.2, 0, 0.2]) { aimAt(x, 0.82, z); await run(0.25); } game.release(); await run(0.1); } const b1 = S().bed; log(`   ${real.toFixed(0)}s pala: bajo ${b0.massUnderGrill.toFixed(2)} -> ${b1.massUnderGrill.toFixed(2)} de ${b1.massTotal.toFixed(2)}, leños ${S().fire.logs.length}`); }, S = () => sim.latest, salty = (c: Cut) => (c.saltedG * 3) / Math.max(0.4, c.spec.massKg) > 10;
  const FUEL = { D: 'diario', A: 'astillas', L: 'lenio', P: 'fosforo' } as const, idle = style === 'lento' ? 15 : 0;

  /* the fire, by what the hint says */
  await run(1); let last = '', same = 0; for (let i = 0; i < 500 && game.phase === 'previa'; i++) {
    if (hint !== last) log(`   ${real.toFixed(0)}s ${hint}`); same = hint === last ? same + 1 : 0; last = hint; if (same === 80) stuck.push(hint); if (idle && !same) await run(idle); const k = /\((D|A|L|P)\)/.exec(hint);
    if (k) { game.fuel(FUEL[k[1] as 'D']); await run(0.8); } else if (/sal \(3\)|salá la carne/.test(hint)) { if (style === 'descuidado') { if (/O arrancá directo/.test(hint)) break; await run(5); continue; } await look('tabla'); game.setTool('sal'); const c = game.cuts.find((q) => INFO[q.kind].salt && !salty(q) && !covered(q, game.cuts)); if (!c) { await run(1); continue; } await point(c, 2); game.press(); for (let j = 0; j < 30 && !salty(c); j++) await run(0.2); game.release(); await run(0.5); }
    else if (/pala \(2\)/.test(hint)) await rake(); else if (/pinza \(1\)/.test(hint)) break; else await run(3);
  }
  const fireAt = real; log(`fuego ${real.toFixed(0)}s: ${hint}`);
  if (style === 'descuidado') {
    for (const c of [...game.cuts]) for (let k = 0; k < 3; k++) if (await carry(c, ...SPOTS[(c.id + k * 3) % SPOTS.length]!, 'parrilla')) break;
    await run(200); for (let i = 0; i < 5; i++) { game.flipAll(); await run(80); } for (const c of [...game.cuts].filter((q) => q.pose.place === 'parrilla').slice(0, 12)) await carry(c, 1.1, 0.05, 'tabla');
  } else {
    let slot = 0, full = 0, seen = '', raked = -99; const t0 = real, LIMIT = style === 'lento' ? 3200 : 2400; for (let i = 0; i < 1500 && real - t0 < LIMIT; i++) {
      const s = S(), t = hint, grill = game.cuts.filter((c) => c.pose.place === 'parrilla'), raw = game.cuts.filter((c) => c.pose.place === 'tabla' && !c.cooked); if (!grill.length && !raw.length) break; if (i % 40 === 39) log(`${real.toFixed(0)}s bajo ${s.bed.massUnderGrill.toFixed(1)} suelta ${(s.bed.massLoose ?? 0).toFixed(1)} tot ${s.bed.massTotal.toFixed(1)} h ${game.grillH.toFixed(2)} | ${t} | ${game.cuts.map((c) => `${c.kind.slice(0, 3)}${c.pose.place[0]}${c.flips} ${c.stats.coreC.toFixed(0)} ${c.stats.brown.map((b) => b.toFixed(1))} ${c.stats.char.map((b) => b.toFixed(1))}`).join(' · ')}`);
      if (idle && t && t !== seen) { seen = t; await run(idle); continue; } const named = grill.filter((q) => t.toLowerCase().includes(NOM(q.kind))), hot = (a: Cut, b: Cut) => { const f = (q: Cut) => { const d = q.pose.flipped ? 1 : 0; return q.stats.char[d]! + q.stats.brown[d]!; }; return f(b) - f(a); }; let c: Cut | undefined;
      if (/Se va rodando/.test(t)) { c = named.sort((a, b) => b.sz.x - a.sz.x)[0]; if (c) { game.setTool('pinza'); await run(0.5); on(c); await run(0.1); on(c); game.press(); await run(0.3); aimAt(c.sx.x, 1.07, 0); await run(0.5); game.release(); await run(0.3); } continue; }
      if (/cerca de la tabla/.test(t) && peek.events?.active === 'manoteo') { await run(1.2); await look('tabla'); await run(1); continue; }
      if (/prendió la grasa/.test(t)) { game.crank(0.05); await run(3); if (!S().flares.some((f) => f.s > 0.3)) game.crank(-0.04); continue; }
      if (/a la derecha|saca(lo|la) ya/.test(t) && (c = named.sort((a, b) => b.peak - a.peak)[0])) { await carry(c, BIG.includes(c.kind) ? 1.02 : 1.44, 0.05, 'tabla'); continue; }
      if (/apretá C/.test(t)) { await look('tabla'); game.choripan(); await run(0.5); continue; }
      if (/apretá F|vuelta con F/.test(t) && (c = named.sort(hot)[0])) { await look('parrilla'); game.setTool('pinza'); await point(c, 3); game.flip(); await run(0.8); continue; }
      if (/bajá (un poco )?la parrilla/.test(t) && game.grillH > 0.13) { game.crank(-0.04); await run(4); continue; }
      const k = /\((D|A|L|P)\)/.exec(t); if (k) { game.fuel(FUEL[k[1] as 'D']); await run(4); continue; } if (/pala \(2\)/.test(t)) { await rake(); await look('parrilla'); game.setTool('pinza'); continue; }
      if (s.bed.massTotal < 2.2 && s.bed.logsBurning < 1 && !s.fire.logs.length) { game.fuel('lenio'); game.fuel('lenio'); await run(0.5); await look('parrilla'); continue; } if (s.bed.massUnderGrill < 1.9 && (s.bed.massLoose ?? 0) > 0.5 && real - raked > 25) { raked = real; await rake(); await look('parrilla'); game.setTool('pinza'); continue; }
      if (/sal \(3\) sobre/.test(t)) { const d = raw.find((q) => INFO[q.kind].salt && !salty(q) && !covered(q, raw)); if (d) { await look('tabla'); game.setTool('sal'); await point(d, 2); game.press(); for (let j = 0; j < 30 && !salty(d); j++) await run(0.2); game.release(); await run(0.4); continue; } }
      const free = raw.filter((q) => !covered(q, raw)), next = free.find((q) => BIG.includes(q.kind)) ?? (real - t0 > 70 || !grill.length ? free[0] : undefined); if (next && full < 3) { if (await carry(next, ...SPOTS[slot++ % SPOTS.length]!, 'parrilla')) full = 0; else full++; continue; }
      full = Math.max(0, full - 0.1); await look('parrilla'); await run(2);
    } if (real - t0 >= LIMIT) stuck.push('no terminó: ' + hint);
  }
  const cookedAt = real; log(`cocido ${real.toFixed(0)}s: ${game.cuts.map((c) => `${c.kind.slice(0, 3)}${c.pose.place[0]}${c.flips} ${c.peak.toFixed(0)} ${c.stats.brown.map((b) => b.toFixed(1))} ${c.stats.char.map((b) => b.toFixed(1))}`).join(' · ')}`); if (style !== 'descuidado') { await run(22); await look('tabla'); const c = game.cuts.find((q) => q.cooked && BIG.includes(q.kind)); if (c) { game.setTool('cuchillo'); await point(c, 3); game.cut(); await run(2.5); } }
  for (let i = 0; i < 4 && game.phase !== 'final'; i++) { game.askServe(); await run(0.8); } if ((game.phase as string) !== 'final') { stuck.push('no pudo servir: ' + hint); return { level, style, total: -1, seconds: real, events: [], lost: [], fell: 0, hints, stuck, verdict, pieces: pieces.length, kg: 0, fireAt, cookedAt }; }
  let mx = 0, my = 0; game.press(); for (let i = 0; i < 900 && peek.service!.state === 'lleva'; i++) { const q = peek.service!; if (style === 'descuidado') { mx = 0.9; my = 0.4; } else if (i % 3 === 0) { mx += (clamp(mx + q.roll.x * 5, -1, 1) - mx) * 0.7; my += (clamp(my + q.pitch.x * 5, -1, 1) - my) * 0.7; } game.aim(mx, my); await run(0.033, 0.033); } game.release();
  for (let i = 0; i < 200 && !verdict; i++) { const o = order as OrderInfo | null; if (o) { const a = o.text.toLowerCase(), want = ([[/chori/, 'chorizo'], [/costilla/, 'tira'], [/bland|suave/, 'molleja'], [/achura/, 'molleja'], [/jugoso/, 'jugos'], [/bien cocid/, 'cocid'], [/a punto/, 'a punto']] as [RegExp, string][]).filter(([r]) => r.test(a)).map((q) => q[1]), mark = (q: OrderInfo['options'][number]) => want.reduce((n, w) => n + ((q.label + ' ' + q.sub).toLowerCase().includes(w) ? 1 : 0), 0); game.serveTo((style === 'descuidado' ? o.options[R.int(o.options.length)]! : [...o.options].sort((x, y) => mark(y) - mark(x))[0]!).id); } await run(0.5); }
  for (const c of game.cuts) if (INFO[c.kind].beef) log(`   ${c.kind} pico ${c.peak.toFixed(0)} centro ${c.stats.coreC.toFixed(0)} punto ${doneness(c.stats).toFixed(2)} ${makeVerdict(c.stats, { target: L.target, realSeconds: real, flips: c.flips, flares: 0, rested: c.rested, evenness: 1, coreMax: c.peak, hurry: L.hurry }).items.map((i) => i.label + ' ' + i.score).join(' ')} descanso ${c.rested.toFixed(0)}`);
  if (!verdict) stuck.push('sin veredicto'); const V = verdict as Verdict | null, q = peek.service!; void isReady; sim.dispose(); return { said, level, style, total: V?.total ?? -1, seconds: Math.round(real), events: [...(game.events?.log ?? [])], lost: game.gone.map((c) => c.kind), fell: q.lost, hints, stuck, verdict: V, pieces: pieces.length, kg: pieces.reduce((a, p) => a + p.spec.massKg, 0), fireAt, cookedAt };
}
