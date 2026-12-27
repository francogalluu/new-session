import { fbm3, smooth } from '../shared/rng';
import { fatAt, fatCapAt, outline, ribAxis, type CutSpec } from '../shared/cuts';

/** Per-face raster of a cut's own fields: R fat-cap cover, G face fat (marbling, mince), B silver skin, A closeness to a rib axis (1 = on it). Pure numbers: the crew's workers compute it ahead. */
export const FIELD_W = 384, FIELD_H = 220;
export function fieldData(c: CutSpec): Uint8Array<ArrayBuffer> {
  const w = FIELD_W, h = FIELD_H;
  const d = new Uint8Array(w * h * 2 * 4);
  for (let f = 0; f < 2; f++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + 0.5) / w, v = (y + 0.5) / h, q = (x + (y + f * h) * w) * 4, o = outline(c, u, v);
    if (o < -0.35) continue;
    const cap = f ? fatCapAt(c, u, v) : 0;
    d[q] = Math.min(255, (cap / Math.max(1e-5, c.fatCap)) * 200); d[q + 1] = fatAt(c, u, v, f ? 0.985 : 0.03) * (f && cap > 0 ? 0.12 + 0.88 * smooth(0.35, 0.95, cap / Math.max(1e-5, c.fatCap)) : 1) * 255;   /* a thin film of fat lets the lean show through */ d[q + 3] = c.bones ? Math.max(0, 1 - Math.abs(ribAxis(c, u).d) / 0.02) * 255 : 0;
    d[q + 2] = f ? 0 : Math.max(0, Math.min(1, (fbm3(u * 2.6 + 5, v * 2.1, 9.1, 4, c.seed + 81) - 0.44) * 6)) * 255;
  }
  return d;
}
