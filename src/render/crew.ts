import { doJob, type Job, type JobData } from './jobs';

/** Up to three workers sharing one queue. They go home when the queue has been empty for a while; what no worker can do is done here, a piece at a time. */
const MAX = Math.max(1, Math.min(3, (globalThis.navigator?.hardwareConcurrency || 2) - 1)), queue: { job: Job; ok: (d: JobData) => void }[] = [];
let alive = 0, broken = typeof Worker === 'undefined'; const idle: Worker[] = [];
function hand(w: Worker): void {
  const t = queue.shift(); if (!t) { idle.push(w); setTimeout(() => { const i = idle.indexOf(w); if (i >= 0) { idle.splice(i, 1); w.terminate(); alive--; } }, 4000); return; }
  const lost = (): void => { clearTimeout(timer); w.terminate(); alive--; broken = true; t.ok(doJob(t.job)); here(); }, timer = setTimeout(lost, 30000);
  w.onmessage = (e: MessageEvent<JobData>) => { clearTimeout(timer); t.ok(e.data); hand(w); }; w.onerror = (e) => { e.preventDefault?.(); lost(); }; w.onmessageerror = lost; w.postMessage(t.job);
}
let busy = false; function here(): void { if (busy) return; busy = true; const step = (): void => { const t = queue.shift(); if (!t) { busy = false; return; } t.ok(doJob(t.job)); setTimeout(step, 0); }; setTimeout(step, 0); }
export function work(job: Job): Promise<JobData> {
  return new Promise((ok) => {
    queue.push({ job, ok }); if (broken) { here(); return; } const w = idle.pop(); if (w) { hand(w); return; }
    if (alive < MAX) try { const n = new Worker(new URL('./crewworker.ts', import.meta.url), { type: 'module' }); alive++; hand(n); } catch { broken = true; here(); }
  });
}

/** Results waiting to be picked up, by job. */
const ready = new Map<string, JobData>();
/** Has a job done ahead of time; take() then finds it. */
export async function ahead(jobs: Job[]): Promise<void> { if (ready.size > 60) ready.clear(); await Promise.all(jobs.map(async (j) => { const k = JSON.stringify(j); if (!ready.has(k)) ready.set(k, await work(j)); })); }
/** The result of a job: the one done ahead, handed over once, or worked out on the spot. */
export function take(job: Job): JobData { const k = JSON.stringify(job), d = ready.get(k); if (!d) return doJob(job); ready.delete(k); return d; }
