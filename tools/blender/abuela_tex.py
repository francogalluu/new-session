"""La abuela's face texture from Rocketbox Female_Adult_01: hair greyed, skin aged (paler, deeper folds, spots, lines).

python tools/blender/abuela_tex.py <f001_head_color.tga in> <out.tga>   (and grey the opacity map: hair cards)
"""
import sys
from PIL import Image, ImageFilter, ImageDraw
import numpy as np
src, out = sys.argv[1], sys.argv[2]
c = np.asarray(Image.open(src).convert('RGB')).astype(float) / 255; h, w = c.shape[:2]
yy = np.linspace(0, 1, h)[:, None] * np.ones((1, w)); xx = np.ones((h, 1)) * np.linspace(0, 1, w)[None, :]
blur = lambda a, r: np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r))).astype(float) / 255
lum = lambda a: a @ [0.3, 0.59, 0.11]
# hair to grey
face = ((xx - 0.5) / 0.215) ** 2 + ((yy - 0.37) / 0.235) ** 2 < 1
ears = (((xx - 0.24) / 0.045) ** 2 + ((yy - 0.36) / 0.065) ** 2 < 1) | (((xx - 0.76) / 0.045) ** 2 + ((yy - 0.36) / 0.065) ** 2 < 1)
hair = ((yy < 0.295) & ~face) | ((yy < 0.40) & ((xx < 0.215) | (xx > 0.785)) & ~ears) | (((yy > 0.75) & (xx > 0.5) | (xx > 0.82) & (yy > 0.62)) & (c.max(-1) > 0.08))
m = blur(hair.astype(float), 8)[..., None]; g = np.clip(0.28 + lum(c)[..., None] * 0.9, 0, 1) * np.array([0.96, 0.955, 0.95]); c = c * (1 - m) + g * m
# skin: paler, folds deepened, spots, shadow under the eyes
fm = blur((((xx - 0.5) / 0.30) ** 2 + ((yy - 0.36) / 0.30) ** 2 < 1).astype(float), 20)[..., None]
L = lum(c); c = c + ((L - blur(L, 6)) * 2.6)[..., None] * fm
c = c * (1 - 0.25 * fm) + lum(c)[..., None] * 0.25 * fm
rng = np.random.default_rng(3); sp = np.clip((np.asarray(Image.fromarray((rng.random((h // 16, w // 16)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)).astype(float) / 255 - 0.78) * 4, 0, 1)[..., None] * fm
c = c * (1 - 0.10 * sp) * np.array([1, 0.96, 0.92]) ** sp
for ex in (0.415, 0.585): c = c * (1 - 0.22 * np.exp(-(((xx - ex) / 0.05) ** 2 + ((yy - 0.315) / 0.018) ** 2)))[..., None]
# lines: soft, wide grooves
Lm = Image.new('L', (w, h), 0); d = ImageDraw.Draw(Lm); P = lambda x, y: (x * w, y * h)
def curve(pts, wd, v): d.line([P(*p) for p in pts], fill=v, width=wd, joint='curve')
for s in (1, -1):
    X = lambda x: 0.5 + s * (x - 0.5)
    curve([(X(0.468), 0.342), (X(0.452), 0.368), (X(0.440), 0.396), (X(0.432), 0.424)], 16, 120)    # nasolabial, outward past the mouth
    curve([(X(0.446), 0.414), (X(0.440), 0.442), (X(0.436), 0.466)], 10, 80)                          # marionette
    for a in (-0.014, 0.0, 0.015): curve([(X(0.394), 0.284), (X(0.370), 0.284 + a * 1.6)], 5, 90)    # crow's feet
    curve([(X(0.400), 0.303), (X(0.430), 0.311), (X(0.458), 0.303)], 7, 80)                           # under-eye
for y in (0.200, 0.217, 0.234): curve([(0.42, y + 0.005), (0.47, y), (0.53, y), (0.58, y + 0.005)], 6, 70)
lm = np.asarray(Lm.filter(ImageFilter.GaussianBlur(4))).astype(float)[..., None] / 255
c = c * (1 - 0.62 * lm) * np.array([1, 0.94, 0.91]) ** lm
Image.fromarray((np.clip(c, 0, 1) * 255).astype(np.uint8)).save(out)
