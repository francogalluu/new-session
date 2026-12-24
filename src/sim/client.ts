import type { FromWorker, SimPreset, Snapshot, ToWorker, VoxAnswer } from '../shared/protocol';
import { SimWorld, type Setup } from './world';
import { buffersOf } from './buffers';

/** Snapshots older than this many are given back to the worker; their arrays become empty (detached). */
const KEEP = 4;
/** Time a worker gets to load its module (cooking a preset afterwards may take as long as it needs). */
const BOOT_TIMEOUT_MS = 10000;

/**
 * Main-thread handle of the simulation. Runs it in a module worker, or on the main thread when workers cannot start.
 * A snapshot's arrays stay valid while it is one of the last 4 received; copy what you need for longer.
 */
export class SimClient {
  latest!: Snapshot;
  /** 'worker' or 'main' (fallback). */
  readonly mode: 'worker' | 'main';
  private snaps: ((s: Snapshot) => void)[] = [];
  private voxes: ((v: VoxAnswer) => void)[] = [];
  private old: Snapshot[] = [];
  private disposed = false;
  /** Called once if the worker breaks after start-up. */
  onFail: ((why: string) => void) | null = null;

  private constructor(private worker: Worker | null, private world: SimWorld | null) {
    this.mode = worker ? 'worker' : 'main';
    if (worker) worker.onmessage = (e: MessageEvent<FromWorker>) => this.receive(e.data);
    if (worker) worker.onerror = worker.onmessageerror = (e: Event) => { this.onFail?.((e as ErrorEvent).message ?? e.type); };
  }

  /** `setup`: pieces, fuel and whether the fire is already going; the same fields as the 'init' message. */
  static async create(seed: number, preset?: SimPreset, setup: Setup = {}): Promise<SimClient> {
    const w = await startWorker(seed, preset, setup);
    const c = w ? new SimClient(w, null) : new SimClient(null, new SimWorld(seed, preset ?? 'inicio', setup));
    await c.step(0);                                          // so that `latest` always exists
    return c;
  }

  send(msg: ToWorker): void {
    if (this.disposed) return;
    if (this.worker) this.worker.postMessage(msg);
    else if (this.world) {
      this.world.handle(msg);
      if (msg.t === 'step') this.receive(this.world.snapshot()); else if (msg.t === 'voxels') this.receive(this.world.vox(msg.id));
    }
  }
  /** Advances the world and resolves with the resulting snapshot. Answers arrive in order. */
  step(ticks: number): Promise<Snapshot> { return new Promise(r => { this.snaps.push(r); this.send({ t: 'step', ticks }); }); }
  vox(id?: number): Promise<VoxAnswer> { return new Promise(r => { this.voxes.push(r); this.send({ t: 'voxels', id }); }); }
  dispose(): void { this.disposed = true; this.worker?.terminate(); this.worker = null; this.world = null; this.snaps.length = this.voxes.length = this.old.length = 0; }

  private receive(m: FromWorker): void {
    if (m.t === 'vox') { this.voxes.shift()?.(m); return; }
    if (m.t !== 'snap') return;
    this.latest = m; this.old.push(m);
    if (this.old.length > KEEP) {
      const s = this.old.shift()!;
      if (this.world) this.world.recycle(s);
      else this.worker?.postMessage({ t: 'recycle', snap: s }, buffersOf(s));
    }
    this.snaps.shift()?.(m);
  }
}

/** Resolves with a worker that has answered 'ready', or null if module workers are not available here. */
function startWorker(seed: number, preset: SimPreset | undefined, setup: Setup): Promise<Worker | null> {
  return new Promise(resolve => {
    let w: Worker;
    try { w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); } catch { resolve(null); return; }
    const end = (ok: boolean) => { clearTimeout(timer); w.onmessage = w.onerror = w.onmessageerror = null; if (!ok) w.terminate(); resolve(ok ? w : null); };
    const timer = setTimeout(() => end(false), BOOT_TIMEOUT_MS);
    w.onmessage = (e: MessageEvent<FromWorker | { t: 'boot' }>) => { if (e.data.t === 'boot') clearTimeout(timer); else if (e.data.t === 'ready') end(true); };
    w.onerror = e => { e.preventDefault?.(); end(false); };
    w.onmessageerror = () => end(false);
    try { w.postMessage({ t: 'init', seed, preset, ...setup } satisfies ToWorker); } catch { end(false); }
  });
}
