/** TSL's generated typings fight strict generic code; the shader layer deliberately works on untyped nodes. */
import * as T from 'three/tsl';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;
const raw = T as N;
/** Explicit formula: native smoothstep is undefined when edge0 > edge1, and reversed ramps are used all over the shaders. */
const smoothstep = (a: N, b: N, x: N): N => { const t = raw.float(x).sub(a).div(raw.float(b).sub(a)).clamp(0, 1); return t.mul(t).mul(raw.float(3).sub(t.mul(2))); };
/** Number of the instance within its whole set: a set split into bunches (diet.ts) keeps one numbering, so no two bunches repeat the same random colours. */
const instanceIndex: N = raw.instanceIndex.add(raw.uniform(0, 'uint').onObjectUpdate(({ object }: N) => object.userData.first ?? 0));
export const tsl: N = { ...raw, smoothstep, instanceIndex };
