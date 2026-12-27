import { doJob, type Job } from './jobs';
onmessage = (e: MessageEvent<Job>): void => { const d = doJob(e.data), own = ArrayBuffer.isView(d) ? [d.buffer] : Object.values(d).map((a: Float32Array<ArrayBuffer>) => a.buffer); (postMessage as (m: unknown, t: Transferable[]) => void)(d, own); };
