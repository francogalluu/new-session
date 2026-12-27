import * as THREE from 'three/webgpu';
import { FINE_N, NOISE_IDS, TILE_N, VOL_N, noiseData } from './noisedata';
import { work } from './crew';

/** Tileable noise volumes/planes, computed once on the CPU and sampled everywhere instead of per-pixel noise math. */
export interface NoiseSet { vol: THREE.Data3DTexture; tile: THREE.DataTexture; fine: THREE.DataTexture; }
type Data = Uint16Array<ArrayBuffer> | Uint8Array<ArrayBuffer>;

function textures(vd: Data, td: Data, fd: Data): NoiseSet {
  const vol = new THREE.Data3DTexture(vd, VOL_N, VOL_N, VOL_N);
  vol.format = THREE.RGBAFormat; vol.type = THREE.HalfFloatType;
  vol.wrapS = vol.wrapT = vol.wrapR = THREE.RepeatWrapping; vol.minFilter = vol.magFilter = THREE.LinearFilter;
  vol.unpackAlignment = 1; vol.needsUpdate = true;
  const tile = new THREE.DataTexture(td, TILE_N, TILE_N, THREE.RGBAFormat, THREE.HalfFloatType), fine = new THREE.DataTexture(fd, FINE_N, FINE_N, THREE.RGBAFormat);
  for (const t of [tile, fine]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; }
  return { vol, tile, fine };
}
/** On this thread, all at once (tests and debug pages). */
export const makeNoise = (): NoiseSet => textures(noiseData('vol'), noiseData('tile'), noiseData('fine'));
/** The same, by the crew's workers. */
export async function loadNoise(): Promise<NoiseSet> { const [v, t, f] = await Promise.all(NOISE_IDS.map((id) => work({ k: 'noise', id }))); return textures(v as Data, t as Data, f as Data); }
