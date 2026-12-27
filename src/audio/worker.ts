/// <reference lib="webworker" />
/** Synthesises the whole sound library off the page's thread, one sound per message, in the order they are needed. */
import { build, KEYS } from './library';
const scope = self as unknown as DedicatedWorkerGlobalScope;
for (const k of KEYS) { const r = build(k); scope.postMessage(r, r.takes.map((t) => t.buffer as ArrayBuffer)); }
