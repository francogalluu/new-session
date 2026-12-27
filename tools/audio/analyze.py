"""python3 analyze.py <dir> [filter ...]: loudness table + spectrogram PNG per WAV, cue audibility, and checks on the raw buffers in <dir>/lib.
Everything here is measured from the samples; it says nothing about how the game sounds to a person.
LUFS after ITU-R BS.1770-4 (K-weighting, 400 ms blocks, gates at -70 and -10 LU); true peak from 4x oversampling."""
import sys, os, glob, json, numpy as np
SR = 48000
dB = lambda x: 20 * np.log10(np.maximum(x, 1e-9))
def load(p):
    b = np.frombuffer(open(p, 'rb').read()[44:], np.uint8).reshape(-1, 3).astype(np.int32)
    v = b[:, 0] | b[:, 1] << 8 | b[:, 2] << 16
    return (np.where(v & 0x800000, v - 0x1000000, v) / 8388608.0).reshape(-1, 2)
def H(f, b, a):                                                         # biquad response at f
    z = np.exp(-2j * np.pi * f / SR); return (b[0] + b[1] * z + b[2] * z * z) / (1 + a[0] * z + a[1] * z * z)
def filt(x, *stages):
    n = len(x) + 8192; f = np.fft.rfftfreq(n, 1 / SR); h = 1
    for s in stages: h = h * s(f)
    return np.fft.irfft(np.fft.rfft(x, n, axis=0) * (h[:, None] if x.ndim > 1 else h), n, axis=0)[:len(x)]
K1 = lambda f: H(f, (1.53512485958697, -2.69169618940638, 1.19839281085285), (-1.69065929318241, 0.73248077421585))
K2 = lambda f: H(f, (1, -2, 1), (-1.99004745483398, 0.99007225036621))
# a laptop's speakers: fourth order fall below 280 Hz, gentle loss above 12 kHz
LAPTOP = lambda f: (f / 280) ** 4 / np.sqrt(1 + (f / 280) ** 8) / np.sqrt(1 + (f / 14000) ** 4)
def loud(x):                                                            # integrated, loudest 400 ms, in LUFS
    y = filt(x, K1, K2); c = np.concatenate([[[0, 0]], np.cumsum(y ** 2, 0)]); n, hop = int(.4 * SR), int(.1 * SR); i = np.arange(0, max(1, len(x) - n + 1), hop)
    P = ((c[np.minimum(i + n, len(x))] - c[i]) / n).sum(1) + 1e-12; L = -0.691 + 10 * np.log10(P); g = P[L > -70]
    if not len(g): return -99., L.max()
    g2 = P[(L > -70) & (L > -0.691 + 10 * np.log10(g.mean()) - 10)]; return -0.691 + 10 * np.log10(g2.mean()), L.max()
def tpeak(x):
    n = len(x); X = np.fft.rfft(x, axis=0); Y = np.zeros((2 * n + 1, x.shape[1]), complex); Y[:len(X)] = X; return dB(np.abs(np.fft.irfft(Y, 4 * n, axis=0) * 4).max())
def stft(x, n, hop):
    w = np.hanning(n); k = max(1, (len(x) - n) // hop + 1); x = np.pad(x, (0, max(0, n - len(x))))
    return np.abs(np.fft.rfft(x[np.arange(n)[None] + hop * np.arange(k)[:, None]] * w, axis=1)) / (n / 4)
def spec(x, path, n=512, hop=None, fmax=16000, W=1400, Hh=520, floor=-100, top=-25):
    from PIL import Image, ImageDraw
    hop = hop or max(24, len(x) // W); S = dB(stft(x, n, hop)).T
    S = S[:int(fmax / SR * n)][::-1]; S = np.clip((S - floor) / (top - floor), 0, 1)
    c = np.stack([np.clip(1.6 * S, 0, 1), np.clip(2 * S - .7, 0, 1), np.clip(.55 * np.sin(S * 3.1) + 2.5 * (S - .75).clip(0), 0, 1)], -1)
    im = Image.fromarray((c * 255).astype(np.uint8)).resize((W, Hh), Image.BILINEAR); d = ImageDraw.Draw(im); T = len(x) / SR
    for f in range(2000, fmax, 2000): y = Hh - Hh * f / fmax; d.line((0, y, 8, y), fill='white'); d.text((10, y - 6), f'{f//1000}k', fill='white')
    for i in range(1, 10): d.line((W * i / 10, Hh - 8, W * i / 10, Hh), fill='white'); d.text((W * i / 10 + 3, Hh - 14), f'{T*i/10:.2f}s', fill='white')
    im.save(path)
def repeat(x):                                                          # strongest repetition of the 10 ms envelope in four bands, at lags of 1.5 s and more
    S = stft(x, 1024, 480); f = np.fft.rfftfreq(1024, 1 / SR); best = (0, 0)
    e = np.stack([np.log(S[:, (f >= a) & (f < b)].sum(1) + 1e-7) for a, b in ((300, 1500), (1500, 4000), (4000, 8000), (8000, 14000))]); e = e - e.mean(1, keepdims=True); m = e.shape[1]
    F = np.fft.rfft(e, 2 * m, axis=1); r = np.fft.irfft(np.abs(F) ** 2, axis=1)[:, :m].sum(0); r = r / r[0] * m / np.maximum(1, m - np.arange(m)); lag = slice(150, int(m * .7)); i = np.argmax(r[lag]); return r[lag][i], (i + 150) / 100
OCT = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
def main(out, flt):
    print(f"{'scene':19}{'LUFS-I':>7}{'max M':>7}{'TP':>7}{'crest':>6}{'corr':>6}{'knee%':>7}{'DC':>9}{'laptop':>8}{'rep':>6}{'lag':>6} | octave bands, dB re the loudest: " + ' '.join(f'{int(f):>5}' for f in OCT))
    X = {}
    for p in sorted(glob.glob(out + '/*.wav')):
        name = os.path.basename(p)[:-4]; x = X[name] = load(p)
        if flt and not any(f in name for f in flt): continue
        m = x.mean(1); I, M = loud(x); LI, LM = loud(filt(x, LAPTOP)); tp = tpeak(x); r = np.sqrt((x ** 2).mean()); q = x - x.mean(0); cor = (q[:, 0] * q[:, 1]).mean() / (q[:, 0].std() * q[:, 1].std() + 1e-12)
        P = (stft(m, 4096, 2048) ** 2).mean(0); f = np.fft.rfftfreq(4096, 1 / SR); E = 10 * np.log10(np.array([P[(f >= c / 2 ** .5) & (f < c * 2 ** .5)].sum() for c in OCT]) + 1e-14); rp, lag = repeat(m) if len(m) > 11 * SR else (0, 0)
        print(f"{name:19}{I:7.1f}{M:7.1f}{tp:7.1f}{dB(np.abs(x).max() / r):6.1f}{cor:6.2f}{100 * (np.abs(x) > .5).any(1).mean():7.2f}{np.abs(x.mean(0)).max():9.6f}{LM if name.startswith(('tiro', 'pista')) else LI:8.1f}{rp:6.2f}{lag:6.1f} | {'':34}" + ' '.join(f'{v:5.0f}' for v in E - E.max()))
        spec(m, f'{out}/{name}.png', n=1024 if len(m) > 6 * SR else 512)
    # A cue is heard when, in some band, it stands over what else sounds there. Third octaves from 300 Hz (laptop), 80 ms windows.
    beds = [b for b in ('asado_lleno', 'asado_llamas', 'asado_tranquilo') if os.path.exists(f'{out}/{b}.wav')]; cues = [n for n in X if n.startswith('pista_')]
    if beds and cues and (not flt or any('pista' in f for f in flt)):
        c3 = 300 * 2 ** (np.arange(17) / 3); f = np.fft.rfftfreq(4096, 1 / SR); band = lambda x: np.stack([10 * np.log10((stft(filt(x, LAPTOP), 4096, 1024) ** 2)[:, (f >= c / 2 ** (1 / 6)) & (f < c * 2 ** (1 / 6))].sum(1) + 1e-14) for c in c3])
        B = {b: np.median(sum(10 ** (band(X[b][:, s]) / 10) for s in (0, 1)), 1) for b in beds}; print('\nhow far each cue stands over the full mix, laptop speakers: best third-octave band, dB (bands over by 6 dB or more). Under 3 dB = lost')
        print(f"{'':18}" + ''.join(f'{b:>18}' for b in beds) + '   ms over by 6 dB')
        for n in cues:
            C = sum(10 ** (band(X[n][:, s]) / 10) for s in (0, 1)); row = f'{n[6:]:18}'
            for b in beds: d = 10 * np.log10(C.max(1) / B[b]); row += f'{d.max():9.1f} ({(d >= 6).sum():2d} b)  '
            over = (10 * np.log10(C / B[beds[0]][:, None]) >= 6).any(0).sum() * 1024 / SR * 1000; print(row + f'{over:8.0f}')
    if 'asado_lleno' in X and 'voces' in X:
        v, a = loud(X['voces'])[0], loud(X['ambiente'])[0] if 'ambiente' in X else -99; print(f"\nvoices {v:.1f} LUFS, backyard {a:.1f}: {v - a:+.1f} LU")
    if os.path.exists(out + '/lib/lib.json') and (not flt or 'lib' in flt): library(out + '/lib')
def box(x, w): c = np.concatenate([[0], np.cumsum(x)]); a = np.clip(np.arange(len(x)) - w // 2, 0, None); return np.maximum(0, c[np.minimum(a + w, len(x))] - c[a]) / w
def library(d):
    print(f"\n{'buffer':12}{'takes':>6}{'sec':>6}{'kB':>6}{'ms':>6}{'peak':>6}{'first':>8}{'last':>8}{'DC':>9}{'centroid':>9}{'t-20dB':>8}{'tonal':>7}{'twins':>7}  seam (percentile of the loop's own roughness)")
    for k in json.load(open(d + '/lib.json')):
        T = [np.fromfile(f"{d}/{k['key']}_{i}.f32", np.float32).astype(float) for i in range(k['n'])]; sr = k['sr']; x = T[0]; n = len(x)
        S = np.abs(np.fft.rfft(x * np.hanning(n))) ** 2; f = np.fft.rfftfreq(n, 1 / sr); cen = (S * f).sum() / S.sum(); w = max(1, int(.004 * sr)); e = np.sqrt(box(x * x, w)); late = np.nonzero(e > e.max() * .1)[0][-1] / sr
        s = np.sort(S)[::-1]; tonal = s[:max(1, len(s) // 500)].sum() / s.sum()                              # share of the energy in the strongest 0.2% of the bins: 1 = pure tone
        env = [np.sqrt(box(t * t, 4 * w)[::w]) for t in T]; tw = max([np.corrcoef(a[:min(len(a), len(b))], b[:min(len(a), len(b))])[0, 1] for i, a in enumerate(env) for b in env[i + 1:]], default=0)
        seam = ''
        if k['loop'] and k['key'] != 'patio' and k['n'] == 1 and not k['key'].startswith('radio'): d2 = np.abs(np.roll(x, -1) - 2 * x + np.roll(x, 1)); q = max(d2[0], d2[-1]); seam = f'{100 * (d2 < q).mean():5.1f}'
        print(f"{k['key']:12}{k['n']:6d}{n / sr:6.2f}{sum(map(len, T)) * 4 / 1024:6.0f}{k['ms']:6.0f}{max(np.abs(t).max() for t in T):6.2f}{max(abs(t[0]) for t in T):8.4f}{max(abs(t[-1]) for t in T):8.4f}{abs(x.mean()):9.6f}{cen:9.0f}{late:8.2f}{tonal:7.2f}{tw:7.2f}  {seam}")
if __name__ == '__main__': main(sys.argv[1], sys.argv[2:])
