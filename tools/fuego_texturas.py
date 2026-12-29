"""Firewood and charcoal maps for the game, from Poly Haven textures (CC0) and noise made here.
python3 tools/fuego_texturas.py <dir with the Poly Haven 1k jpgs>
  needs: pine_bark_diff_1k.jpg, pine_bark_nor_gl_1k.jpg, rough_wood_diff_1k.jpg, rough_wood_nor_gl_1k.jpg
Writes public/models/fuego/lenas.webp, lenas_n.webp (atlas of six split logs, laid out as src/render/logscans.ts reads it:
cell k at x = (k % 2) * 512, y = floor(k / 2) * 341; rows 0-212 the side unwrapped round the log, grain along x; below, two 128 px end pictures)
and carbon.webp, carbon_n.webp (a seamless tile of alligatored char: R tone, G crack, B shelter; normal xy + z), made from noise alone.
"""
import sys, os, numpy as np
from PIL import Image, ImageFilter

D = sys.argv[1]; O = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public/models/fuego')
rng = np.random.default_rng(7)
f32 = lambda im: np.asarray(im, np.float32) / 255
img = lambda a: Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8))
def load(n, rot=False):
    a, nm = Image.open(f'{D}/{n}_diff_1k.jpg').convert('RGB'), Image.open(f'{D}/{n}_nor_gl_1k.jpg').convert('RGB')
    if rot: a, nm = a.rotate(90, expand=True), nm.rotate(90, expand=True)
    a, nm = f32(a), f32(nm)
    if rot: nm = np.stack([1 - nm[..., 1], nm[..., 0], nm[..., 2]], -1)   # a quarter turn swaps the slopes
    return a, nm
bark, barkN = load('pine_bark')
wood, woodN = load('rough_wood', rot=True)   # its cracks and fibres run along the log
# split faces of quebracho and algarrobo: the grey weathered wood turned red-brown, darker in the cracks
lum = wood.mean(2, keepdims=True); wood = np.clip(lum * np.array([1.30, 0.93, 0.72]) * 0.92, 0, 1)
bark = np.clip(bark * np.array([0.92, 0.86, 0.84]), 0, 1)

def hollow(a):   # 1 open, lower in the cracks: darker than its surroundings
    L = Image.fromarray((a.mean(2) * 255).astype(np.uint8)); B = f32(L.filter(ImageFilter.GaussianBlur(4))); return np.clip(1 - (B - f32(L)) * 4, 0, 1)
CW, CH, SH, CP = 512, 341, 212, 128
A = np.zeros((1024, 1024, 3), np.float32); N = np.zeros((1024, 1024, 3), np.float32); N[..., :2] = 0.5; N[..., 2] = 1
for k in range(6):
    x0, y0 = (k % 2) * CW, (k // 2) * CH
    ox, oy = rng.integers(0, 1024 - CW), rng.integers(0, 1024 - SH)
    W, WN = wood[oy:oy + SH, ox:ox + CW], woodN[oy:oy + SH, ox:ox + CW]
    bx, by = rng.integers(0, 1024 - CW), rng.integers(0, 1024 - SH)
    Bk, BkN = bark[by:by + SH, bx:bx + CW], barkN[by:by + SH, bx:bx + CW]
    # the bark covers one stretch round the log (the outside of the round it was split from), the rest is split wood
    v = np.arange(SH)[:, None] / SH; c0, w = rng.uniform(0, 1), rng.uniform(0.28, 0.45)
    d = np.abs(((v - c0 + 0.5) % 1) - 0.5)                      # distance round the log to the middle of the bark
    wav = 0.012 * np.sin(np.arange(CW)[None, :] / CW * 6.283 * rng.uniform(2, 4) + rng.uniform(0, 6))
    m = np.clip((w / 2 - d + wav) / 0.01, 0, 1)[..., None]
    sap = np.exp(-((d - w / 2 - wav) / 0.012) ** 2)[..., None] * (1 - m) * 0.55   # the pale ring of sapwood just under the bark
    side = Bk * m + W * (1 - m); side = side * (1 - sap) + np.array([0.86, 0.72, 0.55]) * sap
    A[y0:y0 + SH, x0:x0 + CW] = side; N[y0:y0 + SH, x0:x0 + CW, :2] = (BkN * m + WN * (1 - m))[..., :2]; N[y0:y0 + SH, x0:x0 + CW, 2] = hollow(side)
    # end pictures: growth rings round an off-centre heart, checks running out of it, the wood's own grain for texture
    yy, xx = np.mgrid[0:CP, 0:CP] / CP - 0.5; hx, hy = rng.uniform(-0.15, 0.15, 2); r = np.hypot(xx - hx, yy - hy); a = np.arctan2(yy - hy, xx - hx)
    ring = 0.5 + 0.5 * np.sin(r * rng.uniform(70, 95) + 0.6 * np.sin(a * 3 + rng.uniform(0, 6)))
    checks = sum(np.exp(-((np.angle(np.exp(1j * (a - t))) * r * 60) ** 2)) * (r < rng.uniform(0.25, 0.45)) for t in rng.uniform(-3.14, 3.14, rng.integers(2, 5)))
    heart = np.clip(1 - r / 0.32, 0, 1)
    tone = np.array([0.66, 0.40, 0.27]) * (0.82 + 0.18 * ring[..., None]) * (1 - 0.25 * heart[..., None]) + np.array([0.12, 0.05, 0.02]) * heart[..., None]
    tex = wood[:CP, :CP].mean(2, keepdims=True); endp = np.clip(tone * (0.75 + 0.5 * tex) * (1 - 0.7 * np.clip(checks, 0, 1)[..., None]), 0, 1)
    for e in range(2):
        A[y0 + SH:y0 + SH + CP, x0 + e * CP:x0 + (e + 1) * CP] = endp if e == 0 else endp[:, ::-1]
        N[y0 + SH:y0 + SH + CP, x0 + e * CP:x0 + (e + 1) * CP, 2] = 1 - 0.8 * np.clip(checks, 0, 1)
    A[y0 + SH:y0 + CH, x0 + 2 * CP:x0 + CW] = endp.mean((0, 1))   # unused corner: the end's own colour, so filtering never bleeds grey
img(A).save(f'{O}/lenas.webp', 'WEBP', quality=82, method=6); img(N).save(f'{O}/lenas_n.webp', 'WEBP', quality=80, method=6)

S = 1024
def tnoise(f, sd):   # smooth noise (bicubic from a coarse grid; close enough to tiling at this scale)
    g = np.random.default_rng(sd).random((f, f)).astype(np.float32); im = Image.fromarray((g * 255).astype(np.uint8)).resize((S, S), Image.BICUBIC); return f32(im)
# alligatored char: Worley cells stretched across the grain, cracks where two cells meet, tiling at 1024
S = 1024; gx, gy = 40, 20   # tall blocks: the long cracks run one way, as on a burnt log
P = rng.random((gy, gx, 2)); yy, xx = np.mgrid[0:S, 0:S].astype(np.float32); u, v = xx / S * gx, yy / S * gy
cu, cv = np.floor(u).astype(int), np.floor(v).astype(int); d1 = np.full((S, S), 9.0, np.float32); d2 = d1.copy()
for dy in (-1, 0, 1):
    for dx in (-1, 0, 1):
        jx, jy = (cu + dx) % gx, (cv + dy) % gy; p = P[jy, jx]
        ddx = (cu + dx + p[..., 0] - u) * 1.0; ddy = (cv + dy + p[..., 1] - v) * 0.5   # stretched cells
        dd = np.hypot(ddx, ddy); lo = dd < d1; d2 = np.where(lo, d1, np.minimum(d2, dd)); d1 = np.where(lo, dd, d1)
edge = d2 - d1; crack = np.clip(1 - edge / 0.10, 0, 1) ** 1.3
open_ = np.clip((tnoise(24, 6) - 0.25) * 1.8, 0.25, 1); crack = crack * open_   # some cracks gape, some are hairlines
tone = np.clip(0.55 + 0.25 * (tnoise(16, 3) - 0.5) + 0.15 * (tnoise(64, 4) - 0.5) - 0.5 * crack, 0, 1)
shelter = f32(Image.fromarray((crack * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3))) * 1.2
img(np.stack([tone, crack, np.clip(shelter, 0, 1)], -1)).save(f'{O}/carbon.webp', 'WEBP', quality=84, method=6)
h = np.clip(edge * 6, 0, 1) * 0.8 + 0.2 * tnoise(96, 5); sx, sy = np.roll(h, -1, 1) - np.roll(h, 1, 1), np.roll(h, -1, 0) - np.roll(h, 1, 0)
n = np.stack([-sx * 4, -sy * 4, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=2, keepdims=True)
img(n * 0.5 + 0.5).save(f'{O}/carbon_n.webp', 'WEBP', quality=84, method=6)
print('lenas, lenas_n, carbon, carbon_n written to', O)
