"""La abuela, 84: head of Female_Adult_02 re-sculpted and re-painted old, body of Medical_Female_01 as a loose printed blouse.
Wrinkle detail: photographic, from MakeHuman's old_lightskinned_female_diffuse (CC0), carried over with a landmark warp; plus drawn furrows."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(globals().get('__file__', '') or 'tools/blender/gente/abuela.py')))
from _mujeres import *
HEAD, BODY = f'{RB}/Adults/Female_Adult_02', f'{RB}/Professions/Medical_Female_01'
S = 2048; CX = 1023; sym = lambda x, y: [(CX + x, y), (CX - x, y)]
SKIN = lab(np.array([[[0.735, 0.560, 0.455]]], np.float32))[0, 0]            # pale olive, a little sallow
C = {}                                                                  # shared between maps

def warp():
    """MakeHuman face photo detail in this head's uv: returns (log detail, chroma detail, coverage)."""
    if 'warp' in C: return C['warp']
    m = arr(Image.open(f'{MH}/old_lightskinned_female_diffuse.png').rotate(-90, expand=True)); mc = 988
    L = [(0, 1570, 0, 300), (0, 1625, 0, 410), (0, 1662, 0, 500), (0, 1717, 0, 572), (0, 1760, 0, 642), (0, 1786, 0, 702), (0, 1808, 0, 750), (0, 1843, 0, 802), (0, 1862, 0, 829), (0, 1886, 0, 869), (0, 1929, 0, 935), (0, 1972, 0, 1010), (0, 2030, 0, 1130),
         (17, 1798, 34, 727), (33, 1790, 72, 718), (35, 1862, 88, 829), (47, 1720, 76, 585), (86, 1717, 203, 588), (68, 1706, 138, 552), (70, 1726, 138, 616), (70, 1683, 140, 500), (112, 1692, 232, 528), (72, 1768, 140, 690), (150, 1700, 330, 560), (160, 1780, 330, 740), (150, 1860, 280, 860), (150, 1930, 330, 985), (230, 1740, 420, 700), (281, 1735, 478, 745), (283, 1800, 530, 890), (90, 1600, 200, 370), (170, 1640, 300, 470), (120, 1990, 260, 1090), (290, 1880, 560, 1000)]
    a, b = [], []
    for mx, my, rx, ry in L:
        for q in ((1, -1) if mx else (1,)): a.append((mc + q * mx, my)); b.append((CX + q * rx, ry))
    st = 8; yy, xx = np.mgrid[0:S, 0:S][:, ::st, ::st]; f = RBFInterpolator(np.array(b) / S, np.array(a, float), smoothing=1e-6, kernel='thin_plate_spline'); g = f(np.stack([xx.ravel(), yy.ravel()], 1) / S).reshape(xx.shape + (2,)); up = lambda z: np.asarray(Image.fromarray(z.astype(np.float32)).resize((S, S), Image.BICUBIC)); gx, gy = up(g[..., 0]), up(g[..., 1])
        # not from the photo: hair stubble, painted eyes, lips, the map's outer rim
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32); dx = np.abs(xx - mc); ok = np.ones((S, S), np.float32); ok *= smooth(1580, 1612, yy) * (1 - smooth(185, 215, dx) * (1 - smooth(1745, 1775, yy))) * (1 - smooth(232, 262, dx)) * (1 - smooth(1945, 1985, yy + dx * 0.25))
    ok *= 1 - 0.75 * np.exp(-(((dx - 75) / 38) ** 2 + ((yy - 1683) / 11) ** 2) ** 2); ok *= smooth(1.0, 1.5, np.hypot((dx - 68) / 34, (yy - 1712) / 16)) * smooth(1.0, 1.35, np.hypot(dx / 44, (yy - 1863) / 24)) * smooth(1.0, 1.3, np.hypot((dx - 17) / 15, (yy - 1798) / 11))
    lm = np.log(np.maximum(lum(m), 0.05)); w = (ok > 0.9).astype(np.float32); hp = lm - mblur(lm, w, 22); ch = lab(m)[..., 1:]; w2 = w * (np.hypot((dx - 75) / 46, (yy - 1690) / 24) > 1); chp = (ch - mblur(ch, w2, 30)) * gf(w2, 4)[..., None]
    s = lambda z: map_coordinates(z, [gy, gx], order=1, mode='nearest'); C['warp'] = (s(hp), np.dstack([s(chp[..., 0]), s(chp[..., 1])]), s(ok) * ((gx > 600) & (gx < 1370) & (gy > 1500) & (gy < 2046))); return C['warp']

def below(x, y):
    """Under the lower edge of the chest skin in the map: teeth, eye, hair swatches."""
    d = np.abs(x - 940); return (y > np.where(d < 500, 1650 - d * 0.62, 1340 - (d - 500) * 0.23)) & (y > 1200) & ~((x > 1300) & (y < 1330))
def regions(c):
    """Masks on the original colour map: hair (0..1), bare skin (0..1)."""
    if 'hair' in C: return C['hair'], C['skin']
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32); dx = np.abs(xx - CX); L = gf(lum(c), 3)
    face = np.hypot(dx / 330, (yy - 640) / 400) < 1; ears = np.hypot((dx - 520) / 105, (yy - 730) / 185) < 1; 
    core = ~(np.hypot(dx / 285, (yy - 690) / 350) < 1) & ~ears; l0 = lum(c); sk = mblur(l0, ((L > 0.42) & (yy < 1300) & (yy > 230)).astype(np.float32), 45); matte = np.clip((sk * 0.93 - l0) / np.maximum(sk * 0.93 - 0.20, 0.1), 0, 1); matte = np.maximum(matte, 1 - smooth(0.22, 0.34, gf(l0, 6)))
    ear2 = np.hypot((dx - 512) / 72, (yy - 745) / 158) < 1; core = core | (ears & ~ear2 & (yy < 760)); hair = np.where(core & (yy < 1010 + 50 * (dx > 440)), matte, 0); hair[(yy < 215)] = 1; hair[(yy > 1640) & (xx > 1000)] = 1
    hair = gf(hair.astype(np.float32), 0.6); inside = (xx < 740) & below(xx, yy); C['inside'] = inside; hair[inside & (xx < 480)] = 0; C['hair'], C['skin'] = hair, (1 - hair) * ~inside; return C['hair'], C['skin']

def furrows():
    """Height of the drawn wrinkles (negative = groove), px units, and the darkening they carry."""
    if 'fur' in C: return C['fur']
    r = np.random.default_rng(5); big, mid, fine = [], [], []; J = lambda p, s=3: [(x + r.normal() * s, y + r.normal() * s) for x, y in p]
    for q in (1, -1):
        X = lambda x: CX + q * x
        # nasolabial, marionette, tear trough, bag, crow's feet, lid fold
        big += [(J([(X(74), 700), (X(100), 745), (X(128), 790), (X(146), 838), (X(150), 872)]), 11, 0.95), (J([(X(100), 838), (X(116), 875), (X(122), 915), (X(118), 950)]), 9, 0.75), (J([(X(72), 602), (X(96), 640), (X(140), 668), (X(190), 662)], 2), 7, 0.65), (J([(X(82), 610), (X(120), 640), (X(165), 645), (X(205), 622)], 2), 5, 0.55), (J([(X(80), 556), (X(110), 532), (X(155), 526), (X(205), 548), (X(232), 580)], 2), 6, 0.8)]
        for k in range(9): a = -0.75 + k * 0.20 + r.normal() * 0.05; l = 60 + r.random() * 65; x0, y0 = 216 + r.random() * 8, 584 + k * 4 - 14; mid.append((J([(X(x0), y0), (X(x0 + l * 0.5 * np.cos(a)), y0 + l * 0.5 * np.sin(a) + 3), (X(x0 + l * np.cos(a * 1.15)), y0 + l * np.sin(a * 1.15) + 9)], 2), 3 + 2.5 * r.random(), 0.45 + 0.3 * r.random()))
        # cheek: long soft folds running down and back, crossed by finer ones
        for k in range(13): x0 = 165 + k * 19 + r.normal() * 8; y0 = 690 + r.random() * 70 + k * 3; h = 95 + r.random() * 95; b = 26 + r.normal() * 16; mid.append((J([(X(x0), y0), (X(x0 + b), y0 + h * 0.5), (X(x0 + b * 0.5), y0 + h)], 4), 2.5 + 2 * r.random(), 0.22 + 0.25 * r.random()))
        for k in range(26): x0 = 150 + r.random() * 240; y0 = 670 + r.random() * 250; l = 35 + r.random() * 60; a = 0.5 + r.normal() * 0.35; fine.append((J([(X(x0), y0), (X(x0 + l * 0.5 * np.cos(a)), y0 + l * 0.5 * np.sin(a) - 4), (X(x0 + l * np.cos(a)), y0 + l * np.sin(a))], 2), 2, 0.25 + 0.2 * r.random()))
        # under the eye, fine and crossed
        for k in range(12): x0 = 78 + r.random() * 30; y0 = 618 + k * 6; fine.append((J([(X(x0), y0), (X(x0 + 55), y0 + 12), (X(x0 + 120), y0 - 2 + r.normal() * 5)], 2), 2, 0.35))
        for k in range(10): x0 = 92 + k * 12; fine.append((J([(X(x0), 622), (X(x0 + 8), 650), (X(x0 + 20), 690)], 2), 2, 0.22))
        # neck: bands and rings; in front of the ear
        for k in range(3): x0 = 40 + k * 62; big.append((J([(X(x0), 1040), (X(x0 + 14 + 5 * k), 1130), (X(x0 + 16 + 10 * k), 1230)], 5), 14, 0.10))
        for k in range(4): mid.append((J([(X(412 + k * 11), 640 + k * 14), (X(418 + k * 9), 740), (X(410 + k * 8), 830)], 3), 3.5, 0.4))
        # chest: fan from the notch
        for k in range(9): fine.append((J([(X(8 + k * 12), 1330), (X(16 + k * 22), 1420), (X(24 + k * 34), 1520)], 4), 3, 0.32))
        # chin
        for k in range(5): fine.append((J([(X(18 + k * 14), 900 + k * 3), (X(24 + k * 15), 930), (X(20 + k * 12), 960)], 4), 3, 0.35))
        for k in range(3): mid.append((J([(X(22 + k * 5), 505 - k * 4), (X(15 + k * 4), 535), (X(12 + k * 4), 560)][:2 + (k < 2)], 2), 4, 0.45 - 0.12 * k))
    for k, y in enumerate((348, 378, 402, 430, 455, 474)):      # forehead: broken, wavy, not parallel
        x = -205 + r.random() * 30
        while x < 190: l = 90 + r.random() * 190; e = min(x + l, 205); f = lambda t: y + 0.0007 * t * t * (1 - k * 0.12) + r.normal() * 4 - 10 * np.sin(t / 60 + k); (big if k in (1, 3) else mid).append(([(CX + x, f(x)), (CX + x + (e - x) * 0.33, f(x + (e - x) * 0.33)), (CX + x + (e - x) * 0.66, f(x + (e - x) * 0.66)), (CX + e, f(e))], 4 + 2.5 * r.random(), 0.42 + 0.3 * r.random())); x = e + 6 + r.random() * 26
    for k in range(13):                                     # neck rings: short, broken, wandering
        y = 1025 + r.random() * 210; x = -300 + r.random() * 420; l = 90 + r.random() * 200; q = lambda t: y + 14 - 34 * (t / 330) ** 2 + r.normal() * 5; (big if k % 3 == 0 else mid).append(([(CX + x, q(x)), (CX + x + l * 0.5, q(x + l * 0.5)), (CX + x + l, q(x + l))], 6 if k % 3 == 0 else 3.5, 0.26 if k % 3 == 0 else 0.32))
    for k in range(21):                                     # lip lines, up and down
        x = -88 + k * 8.8 + r.normal() * 2; mid.append((J([(CX + x * 1.02, 806 + abs(x) * 0.10), (CX + x * 1.08, 786), (CX + x * 1.14, 768 - r.random() * 14)], 1.5), 2.4, 0.30 + 0.35 * r.random()))
        if k % 2: mid.append((J([(CX + x, 862 - abs(x) * 0.18), (CX + x * 1.03, 878), (CX + x * 1.06, 894 + r.random() * 6)], 1.5), 2.4, 0.30))
    b, m, f = lines((S, S), big, 3.2), lines((S, S), mid, 1.8), lines((S, S), fine, 1.3)
    C['fur'] = (b, m, f); return C['fur']

def hairwhite(c, hair, seed=2):
    """The dark hair photo turned white-grey: strand detail kept, root shade and a few darker locks left in."""
    L = np.log(lum(c) + 0.02); n = lambda k: (lambda d: np.clip(d / (np.sqrt(gf(d * d, 40)) + 0.03), -2.6, 2.6))(L - gf(L, k)); g = 0.735 + 0.050 * n(3) + 0.055 * n(12) + 0.030 * n(40) + 0.07 * (noise((S, S), 110, 7, 2) - 0.5); w = noise((S, S), 60, 11, 2)
    ear = np.exp(-(((np.mgrid[0:S, 0:S][1] - CX) ** 2) ** 0.5 - 600) ** 2 / 160 ** 2) * smooth(700, 960, np.mgrid[0:S, 0:S][0]); g = np.clip(g - 0.10 * ear, 0.34, 0.95); return np.stack([g, g * 0.985, g * (0.955 - 0.035 * w)], -1).astype(np.float32)

def head_color(c):
    hair, skin = regions(c); yy, xx = np.mgrid[0:S, 0:S].astype(np.float32); dx = np.abs(xx - CX)
    # the necklace line, painted lashes and brows go
    neckl = lines((S, S), [([(CX - q * a, y) for a, y in ((1005, 1158), (800, 1185), (600, 1245), (400, 1320), (200, 1385), (90, 1400), (0, 1402))], 30, 1.0) for q in (1, -1)], 2) > 0.12
    brow = lines((S, S), [([(CX + q * a, y) for a, y in ((22, 515), (60, 502), (120, 494), (175, 500), (238, 528))], 34, 1.0) for q in (1, -1)], 5); liner = np.clip(1 - np.abs(np.hypot((dx - 137) / 72, (yy - 583) / 38) - 1.0) / 0.42, 0, 1); liner = smooth(0.0, 0.6, liner)
    base = c.copy(); base[neckl] = mblur(c, (~neckl & (skin > 0.5)).astype(np.float32), 12)[neckl]
    ok = (skin > 0.9).astype(np.float32) * (brow < 0.05) * (liner < 0.05); base = mix(base, mblur(base, ok, 22) + (c - blur(c, 5)) * 0.15, np.clip(brow * 1.6, 0, 1)); hole = np.hypot((dx - 137) / 66, (yy - 583) / 30) < 1
    lidc = mblur(base, ok, 26) * np.array([0.97, 0.90, 0.87], np.float32); base = mix(base, lidc, liner * 0.95 * ~(np.hypot((dx - 137) / 56, (yy - 583) / 22) < 1))
    lips = smooth(0.2, 0.9, 1.25 - np.hypot(dx / 92, (yy - 833) / 38)) * (skin > 0.5)
    # flatten the studio shading a little, then shift the tone
    low = mblur(base, (skin > 0.5).astype(np.float32), 90); base = np.where((skin > 0.05)[..., None], base * (1 - 0.45 * skin[..., None]) + 0.45 * skin[..., None] * base / np.maximum(low, 0.05) * stats_rgb(low, skin), base)
    a = retone(base, skin, (SKIN, np.array([0.030, 0.010, 0.012])), 0.0); L = lab(a)
    # uneven old skin: red at nose, cheeks, ears; yellow elsewhere; blotches
    n1, n2, n3 = noise((S, S), 60, 21, 3), noise((S, S), 130, 22, 2), noise((S, S), 16, 23, 2); red = np.exp(-((dx - 215) / 95) ** 2 - ((yy - 700) / 80) ** 2) * 0.9 + np.exp(-(dx / 60) ** 2 - ((yy - 705) / 45) ** 2) + 0.7 * np.exp(-((dx - 530) / 90) ** 2 - ((yy - 740) / 160) ** 2) + 0.35 * np.exp(-(dx / 60) ** 2 - ((yy - 940) / 40) ** 2) + 0.6 * smooth(1240, 1400, yy) * np.exp(-(dx / 170) ** 2)
    L[..., 0] += (n1 - 0.5) * 0.055 + (n3 - 0.5) * 0.022; L[..., 1] += 0.016 * red * (0.5 + n1) + (n2 - 0.5) * 0.018 + (n3 - 0.5) * 0.010; L[..., 2] += (n1 - 0.5) * 0.012
    hp, chp, ok = warp(); b, m, f = furrows(); net = cells((S, S), 13, 4) * 0.6 + cells((S, S), 7, 5) * 0.4; net = 1 - np.clip(net * 2.2, 0, 1); area = skin * (1 - lips)
    L[..., 1:] += chp * (1.5 * ok * area)[..., None]
    k = np.exp((hp * 1.75 * ok) * area); dark = np.clip(0.30 * b + 0.26 * m + 0.17 * f, 0, 0.6) * skin + 0.045 * net * area * (0.4 + n1); col = unlab(L) * k[..., None]; col = col * (1 - dark)[..., None] ** np.array([0.80, 1.05, 1.15])
    # age spots, moles: uneven edges, mostly temples, forehead sides, cheeks
    r = np.random.default_rng(12); spots = np.zeros((S, S), np.float32); jx, jy = (noise((S, S), 7, 31) - 0.5) * 9, (noise((S, S), 7, 32) - 0.5) * 9
    for i in range(58):
        x = r.choice([-1, 1]) * (140 + abs(r.normal()) * 170); y = r.choice([r.normal(430, 70), r.normal(700, 110), r.normal(1250, 120)], p=[0.45, 0.4, 0.15]); q = 3 + r.gamma(1.5, 3.0); x0, x1, y0, y1 = int(CX + x - 50), int(CX + x + 50), int(y - 50), int(y + 50)
        if x0 < 0 or x1 >= S or y0 < 0 or y1 >= S: continue
        w = np.s_[y0:y1, x0:x1]; e = np.hypot((xx[w] + jx[w] - CX - x) / q, (yy[w] + jy[w] - y) / (q * (0.6 + 0.5 * r.random()))); spots[w] = np.maximum(spots[w], (1 - smooth(0.35, 1.45, e)) * (0.16 + 0.34 * r.random()))
    spots = gf(spots, 1.6); col = col * (1 - spots * area * 0.9)[..., None] ** np.array([0.55, 0.80, 0.95])
    # lips: thin, pale mauve; rims of the lids red; shade in the sockets
    lp = unlab(np.dstack([lab(a)[..., 0] * 0.0 + 0.575 + (lum(c) - blur(lum(c), 14)) * 0.9, np.full((S, S), 0.052), np.full((S, S), 0.028)])); col = mix(col, lp, lips * 0.62); col *= (1 - 0.30 * lips * np.clip(m, 0, 1))[..., None]
    sock = np.exp(-(((dx - 128) / 88) ** 2 + ((yy - 590) / 62) ** 2) ** 1.5) * skin; col = col * (1 - 0.10 * sock)[..., None] ** np.array([0.9, 1.08, 1.05]); rim = np.exp(-((np.hypot((dx - 137) / 60, (yy - 583) / 27) - 1) / 0.16) ** 2) * skin; col = mix(col, np.array([0.70, 0.45, 0.39], np.float32) * np.ones_like(col), rim * 0.40)
    # brows: few, pale, uneven hairs
    r = np.random.default_rng(8); hs = []
    for q in (1, -1):
        for i in range(60): t = r.random() ** 1.2; x = 26 + 195 * t; y = 512 - 26 * np.sin(np.pi * min(1, t * 1.05) * 0.62) + 34 * max(0, t - 0.6) + r.normal() * 7; l = 16 + r.random() * 14; an = -0.75 + 0.95 * t + r.normal() * 0.18; hs.append(([(CX + q * x, y), (CX + q * (x + l * 0.5 * np.cos(an)), y + l * 0.5 * np.sin(an)), (CX + q * (x + l * np.cos(an * 0.8)), y + l * np.sin(an * 0.8) + 1)], 2.2, 0.75))
    bh = lines((S, S), hs, 0.7); col = mix(col * (1 - 0.10 * np.clip(gf(bh, 5) * 2, 0, 1))[..., None], np.array([0.72, 0.68, 0.63], np.float32) * np.ones_like(col), np.clip(bh, 0, 1) * 0.72)
    # white hair; scalp shows a little through at the hairline
    H = hairwhite(c, hair); edge = np.clip(gf(skin, 26) * 1.5, 0, 0.55) * (yy < 1000); H = mix(H, col * 0.0 + H * np.array([0.98, 0.90, 0.84], np.float32), edge); col = mix(col, H, hair)
    # eyes: the white a bit yellow, a pale ring round the brown
    ex, ey = 536, 1911; e = np.hypot(xx - ex, yy - ey); ring = np.exp(-((e - 39) / 5) ** 2); eye = (e < 95) & C['inside'] | (e < 95); out = np.where(C['inside'][..., None], c, col); w = (e < 95) & (e > 44); out[w] = out[w] * np.array([0.98, 0.93, 0.85]); out = mix(out, np.array([0.56, 0.53, 0.50], np.float32) * np.ones_like(out), ring * 0.40 * (e < 60)); teeth = C['inside'] & (xx < 300) & (yy > 1380) & (lum(c) > 0.45); out[teeth] = out[teeth] * np.array([0.93, 0.86, 0.72])
    out = out.astype(np.float32); q = (skin > 0.9) & (lips < 0.1) & (sock < 0.1) & (yy > 300) & (yy < 1300); C['tone'] = stats(out, q); C['headcol'] = out; return out
def stats_rgb(low, m): return low[m > 0.6].mean(0)

def head_height():
    hp, _, ok = warp(); b, m, f = furrows(); skin = C['skin']; net = np.clip((cells((S, S), 13, 4) * 0.6 + cells((S, S), 7, 5) * 0.4) * 2.2, 0, 1); yy, xx = np.mgrid[0:S, 0:S]; lips = smooth(0.2, 0.9, 1.25 - np.hypot((xx - CX) / 92, (yy - 833) / 38)); return (gf(hp, 1.2) * 14 * ok - 5.0 * b - 3.2 * m - 1.6 * f + 0.55 * net * (1 - lips)) * skin

def tex(name, im):
    if name == 'head_color': return img(C['headcol'] if 'headcol' in C else head_color(arr(im)))
    if name == 'head_normal': return img(addnormal(arr(im), head_height(), 0.55))
    if name == 'head_specular':
        a = arr(im); s = C['skin']; b, m, f = furrows(); return img(np.where(C['inside'][..., None], a, a * (1 - 0.18 * s - 0.35 * np.clip(b + m, 0, 1) * s - 0.25 * C['hair'])[..., None]))
    if name == 'opacity_color': return hairmap()
    if name == 'body_color': return img(body_color(arr(im)))
    if name == 'body_normal': return img(body_normal(arr(im)))
    if name == 'body_specular': a = arr(im); cloth = body_masks(None)[1]; return img(mix(a * 0.85, a * 0 + 0.10, cloth))

# ---------------------------------------------------------------- body: skin of the arms, printed blouse, light trousers
def body_masks(c):
    if 'bm' in C: return C['bm']
    L = lab(c); sat = np.hypot(L[..., 1], L[..., 2]); hue = L[..., 1]; skin = ((hue > 0.012) & (sat > 0.045)).astype(np.float32); skin = (gf(skin, 4) > 0.5).astype(np.float32); yy, xx = np.mgrid[0:S, 0:S]
    arm = (((xx < 700) | (xx > 1350)) & (yy < 1080)); skin *= (arm | ((np.abs(xx - 1022) < 80) & (yy > 880) & (yy < 1040))); C['bm'] = (gf(skin, 1.2), 1 - gf(skin, 1.2)); return C['bm']
def flowers(seed=4):
    """A small dense print on cream (sprigs in muted lilac, blue and sage), as an RGBA layer over the cloth."""
    r = np.random.default_rng(seed); ss = 3; im = Image.new('RGBA', (S * ss // 2, S * ss // 2), (0, 0, 0, 0)); d = ImageDraw.Draw(im); g = 30; q0 = ss / 2; blob = lambda x, y, a, l, w, col: d.polygon([(x + np.cos(a) * l * np.cos(t) - np.sin(a) * w * np.sin(t), y + np.sin(a) * l * np.cos(t) + np.cos(a) * w * np.sin(t)) for t in np.linspace(0, 6.28, 11)], fill=col)
    pal = [(128, 114, 158), (104, 124, 160), (160, 124, 146), (120, 118, 150)]; jit = lambda c, k: tuple(int(np.clip(v + r.normal() * k, 0, 255)) for v in c)
    for j in range(S // g + 1):
        for i in range(S // g + 1):
            x, y = (i + 0.5 * (j % 2) + r.normal() * 0.16) * g * q0, (j + r.normal() * 0.16) * g * q0; k = r.random(); R = (7.5 if k < 0.55 else 4.6) * q0 * (0.85 + 0.35 * r.random()); a0 = r.random() * 6.28; col = pal[r.integers(4)]
            d.line([(x, y), (x + np.cos(a0 + 0.5) * R * 1.6, y + np.sin(a0 + 0.5) * R * 1.6)], fill=(124, 140, 112, 190), width=max(1, int(q0)))
            for q in range(1 + r.integers(3)): a = a0 + 0.5 + q * 2.0 + r.normal() * 0.3; blob(x + np.cos(a) * R * 1.35, y + np.sin(a) * R * 1.35, a, R * 0.55, R * 0.20, jit((126, 144, 116), 9) + (205,))
            if k < 0.55:
                for q in range(5): a = a0 + q * 1.2566 + r.normal() * 0.12; l = R * (0.42 + 0.1 * r.random()); blob(x + np.cos(a) * R * 0.5, y + np.sin(a) * R * 0.5, a, l, l * 0.72, jit(col, 11) + (215,))
                blob(x, y, 0, R * 0.17, R * 0.17, (214, 190, 126, 230))
            else: blob(x, y, a0, R * 0.62, R * 0.45, jit(col, 12) + (205,))
    return np.asarray(im.resize((S, S), Image.LANCZOS)).astype(np.float32) / 255
def body_color(c):
    skin, cloth = body_masks(c); yy, xx = np.mgrid[0:S, 0:S]; L = lum(c); torso = (xx > 560) & (xx < 1480) & (yy < 1930) & ~((yy < 600) & ((xx < 690) | (xx > 1355))); shoes = (yy < 590) & (xx > 230) & (xx < 1810) & ((xx < 690) | (xx > 1355)); legs = (yy > 1160) & ((xx < 625) | (xx > 1430)); torso &= ~legs
    # folds without the hard photo light; the blue vest under the opening becomes the same cloth
    blue = ((lab(c)[..., 2] < -0.004) | (L < 0.25)) & torso & (np.abs(xx - 1022) < 130) & (yy > 760) | (yy > 1660) & torso & (L < 0.35); keepl = cloth * ~blue * (L > 0.3); v = np.where(blue, 0, L); v = v / np.maximum(mblur(L, np.maximum(keepl, 1e-3), 70), 0.1); v = np.where(blue, 0.97 + (L - gf(L, 8)) * 1.5, v); v = np.clip(1 + (v - 1) * 0.85, 0.45, 1.25); weave = 1 + 0.035 * (noise((S, S), 2.2, 41) - 0.5) * 2
    F = flowers(); cream = np.array([0.900, 0.880, 0.840], np.float32); fab = cream * (1 - F[..., 3:]) + F[..., :3] * F[..., 3:]; fab = fab * (v * weave)[..., None] ** np.array([1.0, 1.03, 1.0]); out = c * 0.9
    out = np.where(torso[..., None], fab, out); t = np.array([0.530, 0.500, 0.470], np.float32) * (v * weave)[..., None]; out = np.where(legs[..., None], t, out); out = np.where(shoes[..., None], np.array([0.36, 0.26, 0.20], np.float32) * np.clip(L * 1.35, 0, 1.3)[..., None], out)
    # arms and hands: her own tone, thin old skin
    tone() ; a = retone(c, skin, (C['tone'][0], np.array([0.034, 0.010, 0.012])), 0.8); Lb = lab(a); n1, n2, n3 = noise((S, S), 60, 51, 3), noise((S, S), 22, 52, 2), noise((S, S), 7, 53, 2); Lb[..., 0] += (n1 - 0.5) * 0.05 + (n2 - 0.5) * 0.03 + (n3 - 0.5) * 0.025; Lb[..., 1] += (n1 - 0.5) * 0.014 + (n2 - 0.5) * 0.010; d = lum(c) - gf(lum(c), 9); Lb[..., 0] += d * 0.55
    vein, _ = arms(); Lb[..., 0] -= 0.045 * vein; Lb[..., 1] -= 0.020 * vein; Lb[..., 2] -= 0.022 * vein; a = unlab(Lb); r = np.random.default_rng(6); sp = np.zeros((S, S), np.float32); jx, jy = (noise((S, S), 9, 61) - 0.5) * 14, (noise((S, S), 9, 62) - 0.5) * 14
    for i in range(330):
        x, y = r.integers(50, S - 50), r.integers(50, 1080); q = 2.5 + r.gamma(1.5, 2.6); w = np.s_[y - 50:y + 50, x - 50:x + 50]; e = np.hypot((xx[w] + jx[w] - x) / q, (yy[w] + jy[w] - y) / (q * (0.6 + 0.5 * r.random()))); sp[w] = np.maximum(sp[w], (1 - smooth(0.35, 1.45, e)) * (0.16 + 0.36 * r.random()))
    a = a * (1 - gf(sp, 1.6) * 0.8)[..., None] ** np.array([0.55, 0.80, 0.95]); return mix(out.astype(np.float32), a.astype(np.float32), skin)
def tone():
    if 'tone' not in C: head_color(arr(Image.open(glob.glob(f'{HEAD}/Textures/*_head_color.tga')[0])))
def arms():
    """Veins on the forearms and backs of the hands (0..1), and the skin's height."""
    if 'arm' in C: return C['arm']
    r = np.random.default_rng(15); P = []
    for q in (0, 1):
        X = (lambda x: S - 1 - x) if q else (lambda x: x)
        for k in range(9):
            x, y = 20 + r.random() * 60, 640 + r.random() * 340; p = [(X(x), y)]; ln = 260 + r.random() * 260
            for s in range(5): x += ln / 5; y += r.normal() * 22; p.append((X(x), y))
            P.append((p, 5 + 4 * r.random(), 0.45 + 0.4 * r.random()))
    v = lines((S, S), P, 2.5); C['arm'] = (v, 3.0 * v + 1.4 * np.clip(cells((S, S), 11, 71) * 2.2, 0, 1)); return C['arm']
def body_normal(n):
    skin, _ = body_masks(None); _, h = arms(); return mix(n, addnormal(n, h, 0.45), skin)

# ---------------------------------------------------------------- hair
RECT = {}
def hairmap():
    rng = np.random.default_rng(3); W = 1024; K = []; y = 8
    for name, h, n, wave, r0, r1, wd, rag in (('mecha', 110, 120, 10, 0.55, 0.80, 2.4, 0.45), ('mecha2', 110, 85, 14, 0.5, 0.95, 2.2, 0.6), ('pelusa', 120, 26, 24, 0.5, 1.0, 2.0, 0.7), ('pelusa2', 120, 17, 34, 0.35, 1.05, 2.0, 0.6), ('raya', 90, 170, 5, 0.9, 0.95, 2.4, 0.25), ('rala', 100, 46, 8, 0.9, 1.0, 2.0, 0.75), ('suelto', 90, 5, 26, 0.3, 0.9, 2.0, 0.4)):
        K.append(((8, y, W - 8, y + h), n, wave, r0, r1, wd, rag)); RECT[name] = (8 / W, y / W, (W - 8) / W, (y + h) / W); y += h + 14
    rgb, al = strands((W, W), K, rng, (0.80, 0.785, 0.755), 0.13); rgb = fill(rgb, al < 0.35); return rgba(rgb, np.clip(al * 1.25, 0, 1))

# ---------------------------------------------------------------- sculpting
def head_mesh(o, arm):
    me = o.data; expression(o, HEAD, {'AU_12_LipCornerPuller': 0.46, 'AU_06_CheekRaiser': 0.30, 'AU_43_L_EyeClosed': 0.13, 'AU_43_R_EyeClosed': 0.13, 'AK_40_MouthRollLower': 0.42, 'AK_41_MouthRollUpper': 0.50, 'AU_01_InnerBrowRaiser': 0.30}); at = At(me, 'head')
    fu = faceuv(me); hm = matfaces(me, 'head'); inside = (fu[:, 0] < 740) & below(fu[:, 0], fu[:, 1])
    # off: ponytail, its tie, pearls and earrings; every hair card (new ones are made below)
    P = co(me); ctr = np.array([P[list(p.vertices)].mean(0) for p in me.polygons]); tail = hm & (below(fu[:, 0], fu[:, 1]) & (ctr[:, 1] > 0.06) | (ctr[:, 1] > 0.150)); pearls = hm & (fu[:, 0] > 240) & (fu[:, 0] < 440) & (fu[:, 1] > 1340) & (fu[:, 1] < 1620)
    dropfaces(o, tail | pearls | matfaces(me, 'opacity')); fu = faceuv(me); hm = matfaces(me, 'head'); inside = (fu[:, 0] < 740) & below(fu[:, 0], fu[:, 1]); dx = np.abs(fu[:, 0] - CX)
    refine(o, hm & ~inside & (((dx < 600) & (fu[:, 1] > 300) & (fu[:, 1] < 1230)))); u = vertuv(me, 'head'); u = np.nan_to_num(u, nan=-1); P = co(me); ins = (u[:, 0] < 740) & (u[:, 0] > 330) & (u[:, 1] > 1600) | (u[:, 0] < 0); freshnormals(o); N = vnormals(me); k = Clay(P, N, ~ins); dxu = np.abs(u[:, 0] - CX)
    g = lambda x, y: np.array(at(CX + x, y)); cm = 0.01
    # bone shows, fat has slid down
    k.push(g(320, 470), 0.021, (-0.0065, 0.002, 0)); k.push(g(300, 560), 0.014, (-0.002, 0.002, 0))                        # temples
    k.push(g(135, 528), (0.017, 0.012, 0.0075), (0, 0.0045, 0)); k.push(g(80, 560), 0.008, (0, 0.0035, 0))                 # orbit above the lid
    k.push(g(215, 520), (0.014, 0.02, 0.010), (0.0005, -0.0015, -0.0050)); k.push(g(190, 545), 0.008, (0, -0.0012, -0.0030))  # outer brow falls onto the lid
    k.push(g(135, 640), (0.013, 0.012, 0.0045), (0, -0.0022, -0.0008)); k.groove([g(74, 606), g(105, 662), g(150, 684), g(205, 668)], 0.0036, -0.0024)   # bag and its trough
    k.push(g(270, 640), 0.013, (0.0022, -0.0012, 0)); k.push(g(245, 765), 0.017, (-0.0060, 0.0050, 0))                      # cheekbone, hollow under it
    k.push(g(195, 905), 0.013, (0.0030, -0.0030, -0.0060)); k.push(g(280, 960), 0.013, (0.0020, 0.0, -0.0060)); k.push(g(118, 930), 0.007, (-0.0010, 0.0032, 0))   # jowl, notch before the chin
    k.push(g(165, 760), 0.010, (0.0010, -0.0036, -0.0020)); k.groove([g(74, 698), g(104, 748), g(132, 800), g(146, 850)], 0.0036, -0.0034); k.groove([g(100, 842), g(114, 884), g(112, 930)], 0.0032, -0.0024)   # nasolabial, marionette
    k.push(g(0, 822), (0.024, 0.02, 0.011), (0, 0.0030, 0), False); k.push(g(0, 945), 0.011, (0, -0.0030, 0.0020), False); k.groove([g(-60, 893), g(0, 886), g(60, 893)], 0.004, -0.002, False)   # mouth falls in, chin comes up
    k.push(g(0, 700), (0.012, 0.02, 0.011), (0, -0.0012, -0.0044), False); k.push(g(72, 715), 0.006, (0.0012, 0, -0.0016)); k.push(g(0, 625), 0.007, (0, -0.0022, 0), False)   # nose longer, bridge
    ear = np.array([0.071, 0.045, 1.588]); k.scale(ear, (0.016, 0.026, 0.040), (1.05, 1.10, 1.20)); k.push(g(535, 880), 0.010, (0.001, 0, -0.0050))
    # neck: thin, cords, loose skin under the chin
    ax = np.array([0, 0.022]); z = k.P[:, 2]; t = smooth(1.538, 1.495, z) * smooth(1.40, 1.455, z) * ~ins * (k.P[:, 1] < 0.09); q = 1 - 0.13 * t; k.P[:, 0] *= q; k.P[:, 1] = ax[1] + 0.012 * t * 0 + (k.P[:, 1] - ax[1]) * (1 - 0.10 * t)
    k.push(g(0, 1040), (0.012, 0.016, 0.016), (0, -0.0050, -0.0050), False); k.groove([g(48, 1050), g(62, 1150), g(48, 1290)], 0.0042, 0.0042); k.groove([g(0, 1090), g(0, 1190), g(0, 1300)], 0.0060, -0.0030, False); k.groove([g(150, 1060), g(130, 1170), g(80, 1300)], 0.0060, 0.0030)
    t = smooth(1.585, 1.525, k.P[:, 2]) * smooth(1.47, 1.505, k.P[:, 2]) * ~ins * (k.P[:, 1] < 0.03); k.P[:, 0] *= 1 - 0.055 * t      # narrower jaw
    setco(me, k.P); skirt(o, 1.475); freshnormals(o)

def mesh(o, arm, parts):
    tmp = tempfile.gettempdir(); cards(o, arm); glasses(o, arm); limbs(o, arm)
    fu = faceuv(o.data); f = matfaces(o.data, 'g_body') & (fu[:, 0] > 560) & (fu[:, 0] < 1480); v = np.zeros(len(o.data.vertices), bool); v[np.concatenate([list(p.vertices) for p, h in zip(o.data.polygons, f) if h])] = True; P = co(o.data); easeweights(o, v & (P[:, 2] < 1.06) & (P[:, 2] > 0.70), 14)

def cards(o, arm):
    from mathutils.bvhtree import BVHTree; from mathutils import Vector
    me = o.data; hm = matfaces(me, 'g_head'); P = co(me); bv = BVHTree.FromPolygons([tuple(p) for p in P], [tuple(p.vertices) for p, h in zip(me.polygons, hm) if h]); H = bone(arm, 'Head'); eye = (bone(arm, 'LEye') + bone(arm, 'REye')) / 2; c = np.array([0, eye[1] + 0.085, eye[2] + 0.035]); B = Build(); w = {'Bip01 Head': 1.0}; r = np.random.default_rng(9)
    def surf(d): d = np.asarray(d, float); d /= np.linalg.norm(d); h = bv.ray_cast(Vector(c + d * 0.3), Vector(-d), 0.4); return (np.array(h[0]), np.array(h[1])) if h[0] is not None else (c + d * 0.09, d)
    pin = np.array([0, eye[1] + 0.185, eye[2] + 0.012]); hmap = hairmap()      # where the bun sits (fills RECT)
    # thin combed locks close to the scalp, only to break the cap's outline
    for i in range(9):
        th = -1.0 + 2.0 * (i + 0.5) / 9 + r.normal() * 0.03; d0 = np.array([np.sin(th), -np.cos(th) * 0.35, 0.62 + 0.45 * np.cos(th)]); p0, _ = surf(d0); ps = []; lift = 0.0006 + 0.0010 * r.random()
        for t in np.linspace(0, 1, 9): d = (p0 - c) * (1 - t) + (pin - c) * t; q, n = surf(d); ps.append(q + n * (0.0004 + lift * np.sin(np.pi * t)))
        B.card(ps, np.cross(ps[1] - ps[0], ps[0] - c), 0.024 + 0.010 * r.random(), RECT[['suelto', 'pelusa2'][i % 2]], w, cup=0.0, cols=3)
    # the bun: hair wound round itself, a flattened ball with spiral grooves, seated on the head
    pin, _ = surf(np.array([0, 1.0, 0.10])); ax = np.array([0, 0.95, 0.31]); ax /= np.linalg.norm(ax); u = np.array([1.0, 0, 0]); v = np.cross(ax, u); nr, na = 15, 30; P = np.zeros((nr, na, 3)); U = np.zeros((nr, na + 1, 2))
    for i in range(nr):
        ph = np.pi * (0.02 + 0.80 * i / (nr - 1))                        # from the outer pole down to the scalp
        for j in range(na + 1):
            a = 2 * np.pi * j / na; turn = a * 1.0 + ph * 2.6; groove = abs(np.sin(turn * 1.5 / 1.0)) ** 0.5 if 0 else 0.5 + 0.5 * np.cos(3 * a + ph * 5.0); rad = 0.036 * (0.90 + 0.13 * groove ** 0.6 * np.sin(ph) + 0.02 * np.sin(2 * a + 1)); q = pin + ax * (0.008 + rad * 0.74 * np.cos(ph)) + (u * np.cos(a) * 1.08 + v * np.sin(a) * 0.96) * rad * np.sin(ph)
            if j < na: P[i, j] = q
            U[i, j] = ((1130 + 700 * ((3 * a / 6.2832 + ph * 0.8) % 1.0 if 0 else j / na)) / S, 1 - (1690 + 230 * i / (nr - 1)) / S)
    B.grid(P[:, ::-1], U[:, ::-1], w, 'g_head', closed=True)
    for i in range(16):
        a = r.random() * 6.283; rr = 0.026 + 0.010 * r.random(); f = lambda t: pin + ax * (0.014 + 0.012 * np.sin(1 + t * 2)) + (u * np.cos(a + t * 1.1) + v * np.sin(a + t * 1.1)) * (rr + 0.010 + 0.007 * t); ps = [f(t) for t in np.linspace(0, 1, 6)]; out = ps[0] - pin; B.card(ps, np.cross(ps[1] - ps[0], out), 0.016, RECT[['suelto', 'pelusa', 'suelto'][i % 3]], w)
    # loose wisps: temples, nape, crown
    for i in range(30):
        zone = i % 3; sd = 1 if i % 2 else -1
        if zone == 0: d = np.array([sd * (0.80 + 0.1 * r.random()), -0.52 - 0.2 * r.random(), 0.30 + 0.35 * r.random()]); fl = np.array([sd * 0.25, 0.75, -0.55 + 0.6 * r.random()]); ln = 0.028 + 0.025 * r.random()
        elif zone == 1: d = np.array([sd * (0.15 + 0.7 * r.random()), 0.75, -0.55 - 0.25 * r.random()]); fl = np.array([sd * 0.3, 0.15, -0.7 + 0.5 * r.random()]); ln = 0.03 + 0.02 * r.random()
        else: d = np.array([sd * r.random() * 0.8, -0.65 + 1.1 * r.random(), 1.0]); fl = np.array([sd * 0.2 * r.random(), 1.0, 0.22]); ln = 0.035 + 0.03 * r.random()
        p, n = surf(d); fl = fl - n * (fl @ n) * 0.7; fl /= np.linalg.norm(fl); ps = [p + fl * ln * t + n * (0.001 + (0.004 + 0.007 * r.random()) * t ** 1.3) + np.array([0, 0, -0.010]) * t ** 2 for t in np.linspace(0, 1, 6)]; B.card(ps, np.cross(fl, n), 0.022, RECT[['suelto', 'pelusa2', 'suelto'][i % 3]], w)
    B.into(o, {m.name: m for m in bpy.data.materials}); combed(o, c)

def glasses(o, arm):
    """Thin gold-steel frame: two soft rectangles, bridge, pads, side pieces to the ears."""
    L, R = bone(arm, 'LEye'), bone(arm, 'REye'); f = (L + R) / 2; B = Build(); w = {'Bip01 Head': 1.0}; y0 = f[1] - 0.030; z0 = f[2] - 0.008; c = abs(L[0]) + 0.0015
    for s in (1, -1):
        ring = []
        for a in np.linspace(0, 2 * np.pi, 40, endpoint=False): ca, sa = np.cos(a), np.sin(a); e = 2 / 2.6; x = 0.0245 * np.sign(ca) * abs(ca) ** e; z = 0.0178 * np.sign(sa) * abs(sa) ** e * (1.0 if sa > 0 else 1.05); ring.append((s * (c + x), y0 + 0.16 * (abs(c + x)) ** 2 * 10 - 0.10 * z + 0.0005, z0 + z))
        B.tube(ring, 0.00085, w, 'g_lentes', 6, up=(0, -1, 0), closedpath=True); x1 = c + 0.0245; yb = y0 + 1.6 * x1 ** 2
        B.tube([(s * (x1 - 0.001), yb, z0 + 0.007), (s * (x1 + 0.006), yb + 0.003, z0 + 0.008), (s * (x1 + 0.0135), yb + 0.020, z0 + 0.0085), (s * 0.0735, f[1] + 0.045, z0 + 0.010), (s * 0.0755, f[1] + 0.078, z0 + 0.008), (s * 0.0745, f[1] + 0.093, z0 - 0.008), (s * 0.072, f[1] + 0.100, z0 - 0.026)], [0.0012, 0.0013, 0.0011, 0.0010, 0.0014, 0.0017, 0.0015], w, 'g_lentes', 6)
        B.tube([(s * (c - 0.0235), y0 + 0.0015, z0 - 0.002), (s * (c - 0.0245), y0 + 0.006, z0 - 0.004), (s * (c - 0.0225), y0 + 0.010, z0 - 0.008)], [0.0006, 0.0006, 0.0022], w, 'g_lentes', 5)
    B.tube([(-(c - 0.0243), y0 + 0.0008, z0 + 0.003), (-0.004, y0 - 0.002, z0 + 0.0068), (0.004, y0 - 0.002, z0 + 0.0068), (c - 0.0243, y0 + 0.0008, z0 + 0.003)], 0.0009, w, 'g_lentes', 6); B.into(o, {'g_lentes': plain('g_lentes', (0.42, 0.33, 0.20), 0.32, 1.0)})

def limbs(o, arm):
    """Thin arms and old hands: flesh drawn in toward the bones, joints left as they are."""
    me = o.data; P = co(me); W = weights(o); bones = [(b.name, np.array(b.head_local), np.array(b.tail_local)) for b in arm.data.bones]; by = {n: (h, t) for n, h, t in bones}; ch = lambda s, n: np.array(arm.data.bones[f'Bip01 {s} {n}'].head_local); D = np.zeros_like(P); hm = matfaces(me, 'g_body'); vb = np.zeros(len(P), bool); vb[np.concatenate([list(p.vertices) for p, h in zip(me.polygons, hm) if h])] = True
    for s in 'LR':
        seg = {'UpperArm': ('Forearm', 0.90), 'Forearm': ('Hand', 0.84), 'Hand': ('Finger2', 0.95)}
        for f in range(5): seg[f'Finger{f}'] = (f'Finger{f}1', 0.84); seg[f'Finger{f}1'] = (f'Finger{f}2', 0.84)
        for b, (e, k) in seg.items():
            a, c = ch(s, b), ch(s, e); d = c - a; L = np.linalg.norm(d); d /= L; n = f'Bip01 {s} {b}'; ix = np.array([i for i, w in enumerate(W) if w.get(n, 0) > 0.02 and vb[i]]); wt = np.array([W[i][n] for i in ix]); q = P[ix] - a; t = q @ d; rad = q - t[:, None] * d; u = np.clip(t / L, 0, 1); m = np.sin(np.pi * u) ** 0.7 if 'Finger' in b else 1.0; D[ix] += rad * ((k - 1) * wt * m)[:, None]
    setco(me, P + D)

R = {'body': BODY, 'head': HEAD, 'tex': tex, 'head_mesh': head_mesh, 'mesh': mesh, 'q': 74, 'px': {'head': 1024, 'body': 1024, 'opacity': 1024, 'normal': 1024, 'body_normal': 512}}
