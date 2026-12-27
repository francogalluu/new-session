"""Packs the frames of humo.cpp into one grey webp: python3 -I humo_atlas.py columna|bocanada in.raw out.webp
Left block: sqrt of optical depth, 8 x 8 frames. Right column: light from the right, from the left (half size).
Bottom strip, quarter size: drift of the gas x, y (128 = still), light from above. Prints the scales that src/vfx/smoke.ts needs."""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
shot, src, dst = sys.argv[1:4]; b = np.fromfile(src, np.float32); n, W, H, C = np.frombuffer(b[:4].tobytes(), np.int32); a = b[4:].reshape(n, H, W, C).copy(); N = 64
if n > N:  # loop: the tail melts into the frames that came before the start
    k = n - N; o = a[k:k + N].copy()
    for i in range(k):
        w = (i + 1) / (k + 1); w = w * w * (3 - 2 * w); p, q = a[n - k + i], a[i]; tp, tq = p[..., :1] * (1 - w), q[..., :1] * w; m = o[N - k + i]; m[..., 1:] = (p[..., 1:] * tp + q[..., 1:] * tq) / (tp + tq + 1e-9); m[..., 0] = (tp + tq)[..., 0]
    a = o
ss = lambda e0, e1, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - e0) / (e1 - e0), 0, 1))
x, y = np.meshgrid((np.arange(W) + .5) / W, 1 - (np.arange(H) + .5) / H); u = np.minimum(x, 1 - x)
if shot == 'columna': win = ss(.01, .20, u) * ss(0.004, .05, y) * ss(.985, .62, y)
else: r = np.hypot(x - .5, y - .5) * 2; win = ss(.97, .74, r)
t = a[..., 0] * win; top = float(np.percentile(t[t > 1e-5], 99.93)); d = np.sqrt(np.clip(t / top, 0, 1))
light = a[..., 1:4]; light[a[..., 0] < 2e-5] = 1; wt = t[..., None] + 1e-6   # light and drift bleed outwards from the smoke, so half-size texels at its edge stay right
L = np.stack([np.stack([gaussian_filter(light[f, ..., c] * wt[f, ..., 0], 1.2) / gaussian_filter(wt[f, ..., 0], 1.2) for c in range(3)], -1) for f in range(N)])
mv = a[..., 4:6]; V = np.stack([np.stack([gaussian_filter(mv[f, ..., c] * wt[f, ..., 0], 3) / gaussian_filter(wt[f, ..., 0], 3) for c in range(2)], -1) for f in range(N)]); mm = float(np.percentile(np.abs(V[t > top * .02]), 99.7)); V = np.clip(V / mm, -1, 1)
sheet = lambda f: np.concatenate([np.concatenate([f[r * 8 + c] for c in range(8)], 1) for r in range(8)], 0)
half = lambda s, k: s.reshape(s.shape[0] // k, k, s.shape[1] // k, k).mean((1, 3))
S = sheet(d); h, w = S.shape; out = np.zeros((h + h // 4, w + w // 2), np.float32); out[:h, :w] = S
for c in range(2): out[c * (h // 2):(c + 1) * (h // 2), w:] = half(sheet(L[..., c]), 2)
for c, s in enumerate((half(sheet(V[..., 0]), 4) * .4980 + .50196, half(sheet(V[..., 1]), 4) * .4980 + .50196, half(sheet(L[..., 2]), 4))): out[h:, c * (w // 4):(c + 1) * (w // 4)] = s
q = int(sys.argv[4]) if len(sys.argv) > 4 else 74
Image.fromarray(np.uint8(np.clip(out * 255 + .5, 0, 255))).save(dst, quality=q, method=6)
import os; print(shot, 'hoja', w, h, 'imagen', out.shape[::-1], 'tau', round(top, 5), 'deriva', round(mm, 5), os.path.getsize(dst) // 1024, 'KB')
