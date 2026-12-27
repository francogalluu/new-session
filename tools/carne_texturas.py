"""Seamless, de-lit detail patches for the meat shader (src/render/meatscans.ts), cut from top-down renders of the photo-scans.
1. For each scan named below:  python tools/blender/scan_ortho.py <scan>.glb <ortho dir>/<first 4 of its id>_top 1536   (8e2a4923 at 2048)
   The scans (CC BY 4.0, authors in docs/ASSETS.md) are not in the repo.
2. python -I tools/carne_texturas.py <ortho dir>/ public/models/carne/      (needs numpy and Pillow; prints each patch's linear mean for meatscans.ts)
Each patch: a crop of clean surface, divided by its own heavy blur (baked light and colour drift go, local detail stays), made seamless one axis
at a time, saved as 1K sRGB JPEG plus a 512 normal map built from the scan's height and the photo's fine luminance."""
import numpy as np, sys, json
from PIL import Image
O = sys.argv[1]; OUT = sys.argv[2]
def load(k): 
    c = np.asarray(Image.open(O + k + '_top_col.png').convert('RGBA')).astype(np.float32) / 255
    h = np.asarray(Image.open(O + k + '_top_hgt.png').convert('RGBA')).astype(np.float32)[..., 0] / 255
    return c, h
def s2l(x): return np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4)
def l2s(x): x = np.clip(x, 0, 1); return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)
def box(a, r, axis):
    r = max(1, int(r)); n = a.shape[axis]; pad = [(0, 0)] * a.ndim; pad[axis] = (r + 1, r); p = np.pad(a, pad, mode='wrap'); c = np.cumsum(p, axis=axis)
    hi = np.take(c, range(2 * r + 1, 2 * r + 1 + n), axis=axis); lo = np.take(c, range(0, n), axis=axis); return (hi - lo) / (2 * r + 1)
def blur(a, s):
    r = int(s * 0.9) + 1
    for _ in range(3): a = box(box(a, r, 0), r, 1)
    return a
def tile(a, seed, feather=0.30):
    """Seamless, one axis at a time: the copy rolled by half shows near the borders, the original in the middle, joined along a noisy band."""
    H, W = a.shape[:2]; rng = np.random.default_rng(seed)
    for ax, n in ((1, W), (0, H)):
        y, x = np.mgrid[0:H, 0:W]; t = (x if ax == 1 else y) / (n - 1); d = np.minimum(t, 1 - t)
        z = blur(rng.random((H, W)).astype(np.float32), max(H, W) / 30); z = (z - z.mean()) / (z.std() + 1e-6) * 0.05
        w = np.clip((d + z - 0.08) / feather, 0, 1); w = w * w * (3 - 2 * w); w = w[..., None] if a.ndim == 3 else w
        a = a * w + np.roll(a, n // 2, ax) * (1 - w)
    return a
def normal(h, k):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    n = np.stack([-gx, gy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True); return n * 0.5 + 0.5
def make(name, src, boxx, size, sig, hk, lumk, seed, flat=1.0, chroma=1.0, out_px=1024):
    c, h = load(src); x0, y0, x1, y1 = boxx; c = c[y0:y1, x0:x1]; h = h[y0:y1, x0:x1]; assert c[..., 3].min() > 0.5, (name, c[..., 3].min())
    lin = s2l(c[..., :3]); Y = lin @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    s = max(lin.shape[:2]) * sig
    low = blur(lin, s); dl = lin / np.maximum(low, 1e-4) * lin.reshape(-1, 3).mean(0)  # baked light and colour drift gone, local detail kept
    dl = lin * (1 - flat) + dl * flat
    m = dl.reshape(-1, 3).mean(0); Yd = dl @ np.array([0.2126, 0.7152, 0.0722], np.float32); dl = Yd[..., None] / Yd.mean() * m * (1 - chroma) + dl * chroma
    hh = (h - blur(h, s)) * hk + (np.log(np.maximum(Yd, 1e-4)) - np.log(np.maximum(blur(Yd, s * 0.25), 1e-4))) * lumk
    T = tile(np.concatenate([dl, hh[..., None]], -1), seed)
    img = Image.fromarray((l2s(T[..., :3]) * 255 + 0.5).astype(np.uint8)); asp = T.shape[1] / T.shape[0]
    px = (out_px, max(64, int(round(out_px / asp / 64)) * 64)) if asp >= 1 else (max(64, int(round(out_px * asp / 64)) * 64), out_px)
    img.resize(px, Image.LANCZOS).save(OUT + name + '.jpg', quality=86, optimize=True)
    hs = T[..., 3]; hs = (hs - hs.mean()) / (hs.std() + 1e-6)
    hr = np.asarray(Image.fromarray(hs.astype(np.float32)).resize((px[0] // 2, px[1] // 2), Image.BILINEAR))
    Image.fromarray((normal(hr, 0.35) * 255 + 0.5).astype(np.uint8)).save(OUT + name + '_n.jpg', quality=90, optimize=True)
    mean = s2l(np.asarray(Image.open(OUT + name + '.jpg')).astype(np.float32) / 255).reshape(-1, 3).mean(0)
    return name, [round(float(v), 4) for v in mean], px
R = {}
for args in [
    ('fibra', '55a5', (760, 230, 1250, 500), 0, 0.16, 6.0, 0.45, 1),
    ('membrana', '55a5', (200, 430, 1120, 690), 0, 0.16, 6.0, 0.35, 2),
    ('grasa', '55a5', (420, 990, 940, 1160), 0, 0.2, 5.0, 0.6, 3),
    ('marmol', '8e2a', (340, 330, 1040, 800), 0, 0.2, 4.0, 0.35, 4),
    ('costra', 'd072', (420, 640, 790, 1040), 0, 0.22, 8.0, 0.55, 5),
    ('rodaja', 'ba32', (90, 725, 460, 855), 0, 0.25, 2.0, 0.3, 6),
]:
    name, src, b, _, sig, hk, lumk, seed = args; n, m, px = make(name, src, b, None, sig, hk, lumk, seed); R[n] = {'mean': m, 'px': px}; print(n, m, px)
json.dump(R, open(OUT + 'means.json', 'w'), indent=1)
