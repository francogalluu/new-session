"""python3 analyze.py <dir> [filter ...]: level table + spectrogram PNG per WAV."""
import sys, os, glob, numpy as np
from PIL import Image, ImageDraw
def load(p):
    b = np.frombuffer(open(p, 'rb').read()[44:], np.uint8).reshape(-1, 3).astype(np.int32)
    v = b[:, 0] | b[:, 1] << 8 | b[:, 2] << 16
    return (np.where(v & 0x800000, v - 0x1000000, v) / 8388608.0).reshape(-1, 2)
SR = 48000
dB = lambda x: 20 * np.log10(np.maximum(x, 1e-9))
def stft(x, n, hop):
    w = np.hanning(n); k = max(1, (len(x) - n) // hop + 1)
    idx = np.arange(n)[None] + hop * np.arange(k)[:, None]
    return np.abs(np.fft.rfft(x[idx] * w, axis=1)) / (n / 4)
def spec(x, path, t0=0.0, n=512, hop=None, fmax=16000, W=1400, H=520, floor=-105, top=-35):
    hop = hop or max(24, len(x) // W); S = dB(stft(x, n, hop)).T
    S = S[:int(fmax / SR * n)][::-1]; S = np.clip((S - floor) / (top - floor), 0, 1)
    c = np.stack([np.clip(1.6 * S, 0, 1), np.clip(2 * S - .7, 0, 1), np.clip(.55 * np.sin(S * 3.1) + 2.5 * (S - .75).clip(0), 0, 1)], -1)
    im = Image.fromarray((c * 255).astype(np.uint8)).resize((W, H), Image.BILINEAR); d = ImageDraw.Draw(im)
    for f in range(2000, fmax, 2000): y = H - H * f / fmax; d.line((0, y, 8, y), fill='white'); d.text((10, y - 6), f'{f//1000}k', fill='white')
    T = len(x) / SR
    for i in range(1, 10): d.line((W * i / 10, H - 8, W * i / 10, H), fill='white'); d.text((W * i / 10 + 3, H - 14), f'{t0 + T*i/10:.2f}s', fill='white')
    im.save(path)
out = sys.argv[1]; flt = sys.argv[2:]
print(f"{'scene':18}{'peak':>7}{'rms':>7}{'p95rms':>8}{'crest':>7}{'centr':>7}{'on/s':>6}{'kurt':>7}{'DC':>8} | <250 250-1k 1-3k 3-6k 6-12k >12k (dB rel)")
for p in sorted(glob.glob(out + '/*.wav')):
    name = os.path.basename(p)[:-4]
    if flt and not any(f in name for f in flt): continue
    x = load(p); m = x.mean(1); pk = np.abs(x).max(); r = np.sqrt((x ** 2).mean())
    fr = x[:len(x) // 4800 * 4800].reshape(-1, 4800, 2); fr = np.sqrt((fr ** 2).mean((1, 2)))
    P = (stft(m, 2048, 1024) ** 2).mean(0); f = np.fft.rfftfreq(2048, 1 / SR); cen = (P * f).sum() / P.sum()
    edges = [20, 250, 1000, 3000, 6000, 12000, 24000]; E = [10 * np.log10(P[(f >= a) & (f < b)].sum() / P.sum() + 1e-9) for a, b in zip(edges, edges[1:])]
    # onsets: high-passed 2 ms energy rising > 6 dB over the local mean
    h = np.diff(m); e = np.sqrt((h[:len(h) // 48 * 48].reshape(-1, 48) ** 2).mean(1)) + 1e-9
    loc = np.convolve(e, np.ones(41) / 41, 'same'); on = ((e[1:-1] > 1.8 * loc[1:-1]) & (e[1:-1] > e[:-2]) & (e[1:-1] >= e[2:])).sum() / (len(m) / SR)
    k = ((h - h.mean()) ** 4).mean() / h.var() ** 2
    print(f"{name:18}{dB(pk):7.1f}{dB(r):7.1f}{dB(np.percentile(fr,95)):8.1f}{dB(pk/r):7.1f}{cen:7.0f}{on:6.0f}{k:7.1f}{abs(x.mean(0)).max():8.5f} | " + ' '.join(f'{v:6.1f}' for v in E))
    spec(m, f'{out}/{name}.png', n=1024 if len(m) > 6 * SR else 512)
    if 'chirrido' in name or name in ('apoyar_cruda', 'llamas'):
        a = 3 * SR; spec(m[a:a + SR // 4], f'{out}/{name}_zoom.png', 3, n=192, hop=12, fmax=18000)
