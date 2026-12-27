import * as THREE from 'three/webgpu';

/**
 * Detail cut from real photo-scans of meat (CC BY 4.0, authors in docs/ASSETS.md), made by tools/carne_texturas.py:
 * top-down renders of each scan, a patch of the surface, its baked light and colour drift divided out, made seamless.
 * The shader does not paint with them: it multiplies its own colour ladder (raw to charred, driven by the solver) by how each texel differs from the patch's mean.
 */
export type ScanId = 'fibra' | 'membrana' | 'grasa' | 'marmol' | 'costra' | 'rodaja';
export interface Scan { c: THREE.Texture; n: THREE.Texture; mean: THREE.Vector3; tile: THREE.Vector2 }
export type MeatScans = Record<ScanId, Scan>;

/** Linear mean colour of each patch (after JPEG) and the real size one repeat covers, in metres. */
const INFO: Record<ScanId, { mean: [number, number, number]; tile: [number, number] }> = {
  fibra: { mean: [0.5307, 0.1552, 0.1196], tile: [0.15, 0.084] },     // lean muscle with its grain and a little silver skin (55a5a5af)
  membrana: { mean: [0.5457, 0.2958, 0.287], tile: [0.16, 0.050] },   // silver skin over grained muscle (55a5a5af)
  grasa: { mean: [0.4549, 0.312, 0.2626], tile: [0.10, 0.031] },      // fat with streaks of lean (55a5a5af)
  marmol: { mean: [0.373, 0.0449, 0.0933], tile: [0.085, 0.058] },    // marbled lean cut across the grain (8e2a4923)
  costra: { mean: [0.1341, 0.0731, 0.037], tile: [0.094, 0.10] },     // grilled crust (d072bd20)
  rodaja: { mean: [0.2949, 0.1079, 0.0859], tile: [0.108, 0.040] },   // inside of a sliced, cooked steak (ba324110)
};
const IDS = Object.keys(INFO) as ScanId[];

const flat = (r: number, g: number, b: number, srgb: boolean): THREE.Texture => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; return t; };
const toSrgb = (x: number): number => Math.round(255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055));
/** Stand-ins with no detail (each the mean of its patch, a flat normal): pages that never load the scans still get the plain colour ladder. */
const neutral = (): MeatScans => Object.fromEntries(IDS.map((k) => { const i = INFO[k]; return [k, { c: flat(toSrgb(i.mean[0]), toSrgb(i.mean[1]), toSrgb(i.mean[2]), true), n: flat(128, 128, 255, false), mean: new THREE.Vector3(...i.mean), tile: new THREE.Vector2(...i.tile) }]; })) as MeatScans;

let loaded: MeatScans | null = null, stand: MeatScans | null = null, pending: Promise<MeatScans> | null = null;
const img = (url: string, srgb: boolean): Promise<THREE.Texture> => new Promise((ok, fail) => new THREE.TextureLoader().load(url, (t) => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true; ok(t); }, undefined, fail));

/** Fetch the patches (about 0.7 MB). Call before the first MeatView of a scene; failure leaves the neutral stand-ins. */
export function loadMeatScans(): Promise<MeatScans> {
  if (loaded) return Promise.resolve(loaded);
  const base = `${import.meta.env.BASE_URL}models/carne/`;
  return (pending ??= Promise.all(IDS.map(async (k) => { const [c, n] = await Promise.all([img(`${base}${k}.jpg`, true), img(`${base}${k}_n.jpg`, false)]); return [k, { c, n, mean: new THREE.Vector3(...INFO[k].mean), tile: new THREE.Vector2(...INFO[k].tile) }] as const; }))
    .then((l) => (loaded = Object.fromEntries(l) as MeatScans)).catch((e) => { console.warn('meat scans', e); return (loaded = neutral()); }));
}
/** What the shaders use: the scans if they have arrived, otherwise the neutral stand-ins. */
export function meatScans(): MeatScans { return loaded ?? (stand ??= neutral()); }
