/// <reference lib="webworker" />
import type { FromWorker, Snapshot, ToWorker } from '../shared/protocol';
import { SimWorld } from './world';

/** Private addition to the protocol: the client returns the buffers of snapshots nobody reads any more. */
export type RecycleMsg = { t: 'recycle'; snap: Snapshot };
const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: FromWorker, transfer: Transferable[] = []) => scope.postMessage(m, transfer);
let world: SimWorld | null = null;

const buffersOf = (s: Snapshot): ArrayBuffer[] => [s.embers.buffer, s.heat.buffer, s.skinA.buffer, s.skinB.buffer, s.gridFlux.buffer] as ArrayBuffer[];

scope.onmessage = (e: MessageEvent<ToWorker | RecycleMsg>) => {
  const m = e.data;
  if (m.t === 'init') { world = new SimWorld(m.seed, m.preset ?? 'inicio'); post({ t: 'ready' }); return; }
  if (!world) return;
  if (m.t === 'recycle') { world.recycle(m.snap); return; }
  world.handle(m);
  if (m.t === 'step') { const s = world.snapshot(); post(s, buffersOf(s)); }
  else if (m.t === 'voxels') { const v = world.vox(); post(v, [v.maxTemp.buffer, v.temp.buffer, v.juice.buffer] as ArrayBuffer[]); }
};
// Private hello: the module has loaded and runs, so the client need not suspect a blocked worker while a preset cooks.
scope.postMessage({ t: 'boot' });
