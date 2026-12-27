import * as THREE from 'three/webgpu';

/** log2 range of the brightness half; tools/optimizar.py writes with the same two numbers. */
const LO = -8, HI = 6;
/**
 * A photographed sky as an equirectangular HDR texture, from a WebP twice as tall as the picture: on top each pixel's colour over its own brightest channel
 * (square root), below the logarithm of that channel. A twentieth of the .hdr it comes from, and what it lights is the same within about 2%.
 */
export async function loadSky(url: string): Promise<THREE.DataTexture> {
  const img = await new THREE.ImageLoader().loadAsync(import.meta.env.BASE_URL + url), w = img.width, h = img.height / 2, cv = document.createElement('canvas'); cv.width = w; cv.height = h * 2;
  const g = cv.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0); const s = g.getImageData(0, 0, w, h * 2).data, d = new Uint16Array(w * h * 4), half = THREE.DataUtils.toHalfFloat, one = half(1), below = w * h * 4;
  const sq = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2), ex = Float32Array.from({ length: 256 }, (_, i) => 2 ** (LO + (HI - LO) * (i / 255)));
  for (let i = 0; i < below; i += 4) { const m = ex[s[below + i]!]!; d[i] = half(sq[s[i]!]! * m); d[i + 1] = half(sq[s[i + 1]!]! * m); d[i + 2] = half(sq[s[i + 2]!]! * m); d[i + 3] = one; }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.LinearFilter, THREE.LinearFilter); t.flipY = true; t.needsUpdate = true; return t;
}
