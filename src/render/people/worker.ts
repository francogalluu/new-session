import { CAST } from './cast';
import { MATS, buildPerson } from './build';
import { buildDog } from './dog';

/** Builds bodies away from the main thread, so the loading bar keeps moving. */
onmessage = (e: MessageEvent<{ who: number; q: number; base: number }>): void => {
  const { who, q, base } = e.data, parts = who < 0 ? buildDog(q, base) : buildPerson(CAST[who]!, q, base), buf: ArrayBuffer[] = [];
  for (const m of MATS) for (const a of Object.values(parts[m])) buf.push(a.buffer as ArrayBuffer);
  (postMessage as (m: unknown, t: Transferable[]) => void)({ who, parts }, buf);
};
