"""Yard textures for the game out of the Poly Haven originals: python tools/patio_texturas.py <dir with originals> <dir with leaf cards> <sky 4k .hdr>
Writes public/models/patio/*.webp. Walls and lawn 1024 px (colour + normal), leaf atlases 1024 px, sky dome 4096 x 1024 (upper half, sun at u = 0.5, stored as sqrt(x / (1 + x)))."""
import sys, os, numpy as np
from PIL import Image
T, C, SKY = sys.argv[1:4]; O = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public/models/patio')
def put(im, n, q): p = f'{O}/{n}.webp'; im.save(p, 'WEBP', quality=q, method=6, alpha_quality=80); print(n, os.path.getsize(p) // 1000, 'kB')
def tex(i, n, f=None, q=74):
    a = Image.open(f'{T}/{i}_Diffuse.jpg').convert('RGB').resize((1024, 1024), Image.LANCZOS)
    if f: a = Image.fromarray(np.clip(f(np.asarray(a, np.float32) / 255) * 255, 0, 255).astype(np.uint8))
    put(a, n, q); put(Image.open(f'{T}/{i}_nor_gl.jpg').convert('RGB').resize((1024, 1024), Image.LANCZOS), n + '_n', 40 if n == 'pasto' else 62)
def brick(a):   # pale ribbed blocks -> fired clay hollow bricks, the cement joints and ring beam stay grey
    l = a.mean(2, keepdims=True); k = np.clip((a[..., :1] - a[..., 2:] - 0.07) / 0.09, 0, 1); clay = l * np.array([1.58, 0.96, 0.70]); return a * (1 - k) + clay * k
tex('damaged_plaster', 'pared'); tex('rough_plaster_broken', 'revoque'); tex('ribbed_block_wall', 'hueco', brick); tex('leafy_grass', 'pasto', q=66); tex('clay_roof_tiles_02', 'tejas', q=62)
for n in ('ligustro', 'arbol', 'calle', 'hiedra'): put(Image.open(f'{C}/{n}_c.png'), n, 76); (put(Image.open(f'{C}/{n}_n.png').convert('RGB').resize((768, 768), Image.LANCZOS), n + '_n', 55) if n in ('ligustro', 'arbol') else None)
b = np.frombuffer(open(SKY, 'rb').read(), np.uint8); s = b.tobytes(); i = s.index(b'\n\n') + 2; j = s.index(b'\n', i); t = s[i:j].split(); H, W = int(t[1]), int(t[3]); p = j + 1; R = np.zeros((H // 2, W, 4), np.uint8)
for y in range(H // 2):
    p += 4
    for c in range(4):
        x = 0
        while x < W:
            n = int(b[p]); p += 1
            if n > 128: R[y, x:x + n - 128, c] = b[p]; p += 1; x += n - 128
            else: R[y, x:x + n, c] = b[p:p + n]; p += n; x += n
a = R[..., :3] * np.ldexp(1.0, R[..., 3].astype(int) - 136)[..., None]; l = a.mean(2); y, x = np.unravel_index(l.argmax(), l.shape); print('sun u', x / W, 'elevation', 90 - 180 * (y + .5) / H, 'median', np.median(a, axis=(0, 1)))
a = np.roll(a, W // 2 - x, axis=1); a = a / np.median(a.mean(2)) * 0.5; e = np.sqrt(a / (1 + a)); put(Image.fromarray((e * 255 + 0.5).astype(np.uint8)), 'cielo', 90)
