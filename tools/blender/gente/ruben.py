"""Ruben, 57: the uncle. Bald, black moustache, belly, shirt of a club that does not exist."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _hombres import *

TONE = col(184, 124, 96)
PET, MUS, NAVY = col(26, 74, 92), col(206, 152, 44), col(30, 34, 46)
MOU = mirror([(.5, .3655)] + K(290, 384, 250, 400, 222, 430, 210, 468, 226, 474, 246, 452, 275, 432) + [(.5, .3885)])

BROW = mirror(K(308, 172, 270, 150, 215, 138, 150, 154, 112, 186, 150, 172, 200, 164, 300, 186))

def shape(m, J, c):
    # belly: grows out of the shirt below the ribs, hangs a little, and the hem falls from it
    p = m.co; w = 1 - np.clip(m.weight('arm', 'Arm', 'Hand', 'Finger', 'Head', 'Neck', 'Calf', 'Foot', 'Toe'), 0, 1); w[m.verts('g_head')] = 0; w *= 1 - smooth(.6, 1, m.weight('Clavicle')); zp = J['Pelvis'][2]; ax = np.array([0, J['Spine'][1]]); r = p[:, :2] - ax; f = np.clip(-unit(r)[:, 1], -1, 1); z = p[:, 2]; top = smooth(zp + .43, zp + .13, z); low = smooth(zp - .30, zp - .02, z)
    a = w * top * low; front = smooth(-.35, .95, f); p[:, 1] -= .150 * a * front ** 1.3; p[:, 0] *= 1 + .22 * a * (1 - .5 * np.abs(f)); p[:, 1] += .018 * a * smooth(.0, -1, f)
    # soft chest and thicker neck
    p[:, 1] -= .016 * w * smooth(zp + .24, zp + .34, z) * smooth(zp + .48, zp + .38, z) * front
    h = m.verts('g_head') & (z < J['Head'][2]); k = smooth(J['Head'][2] + .0, J['Neck'][2] + .02, z) * h; p[:, 0] *= 1 + .07 * k; p[:, 1] -= .008 * k * (p[:, 1] < J['Neck'][1])

def pre(o, J):
    strip(o, J, 'Sports_Male_02', bareskin, .09, .075)

def head_tex(c):
    L, P, J = c.L, c.P, c.J; hair = smooth(.60, .44, blur(L[..., 0], 5)) * (1 - boxmask([(.33, .19), (.67, .19), (.67, .53), (.33, .53)], .01)); mou = boxmask(MOU, .004); inner = boxmask([(0, .58), (.36, .58), (.36, 1), (0, 1)], .001); edge = J['LEye'][2] + .062 + .040 * smooth(-.02, .10, P[..., 1] - J['LEye'][1] - .06) + .022 * (noise(P, 45, 6, 3) - .5); bare = smooth(-.020, .020, P[..., 2] - edge + .030 * (noise(P * [1, 1, .18], 420, 12, 2) - .5)); L = c.L = L + (TONE + np.stack([-.02 + .5 * (L[..., 0] - blur(L[..., 0], 12)), .003 + 0 * hair, .004 + 0 * hair], -1) - L) * (bare * hair * .93)[..., None]; hair = hair * (1 - bare); m = (1 - hair) * (1 - inner) * smooth(.30, .42, L[..., 0]); ref = boxmask(K(120, 260, 550, 260, 520, 360, 150, 360), .01)
    brow = boxmask(BROW, .004); lip = boxmask(mirror([(.5, .388)] + K(290, 430, 240, 456, 290, 486) + [(.5, .4215)]), .003)
    base = L.copy(); L = skintone(L, m * (1 - lip * .6), TONE, ref, .40, 1.05); c.L = L; weather(L, P, J, m * (1 - mou) * (1 - lip), .72, 3, 1.35, 1.2)
    L[..., 0] -= .050 * lip; L[..., 1] += .006 * lip
    # hair, brows and moustache to near black with the odd grey one
    d = base[..., 0] - blur(base[..., 0], 14); dark = np.clip(smooth(.66, .50, base[..., 0]) + .5, 0, 1)
    def ink(w, l, k, g=.0): t = np.stack([l + d * k, np.full_like(d, .006), np.full_like(d, .012)], -1); gr = smooth(.62, .74, noise(P * [1, 1, .25], 900, 8, 2)) * g; t[..., 0] += .22 * gr; L[:] = L + (t - L) * w[..., None]
    L[:] = L + (np.stack([.30 + (base[..., 0] - blur(base[..., 0], 40)) * 1.1 + .10 * smooth(.45, .75, noise(P * [1, 1, .4], 60, 8, 2)) * smooth(J['Head'][2] + .10, J['Head'][2] + .0, P[..., 2]), np.full_like(d, .007), np.full_like(d, .014)], -1) - L) * (hair * .85)[..., None]; ink(mou * smooth(.74, .62, base[..., 0]) * .85, .27, .7, .3); ink(brow * smooth(.05, -.04, base[..., 0] - blur(base[..., 0], 26)) * .6, .30, .7)
    beard = boxmask(mirror([(.5, .43)] + K(200, 480, 150, 380, 20, 300, 5, 420, 60, 540, 200, 640) + [(.5, .515)]), .02) * m; L += np.array([-.035, -.010, -.014]) * (beard * (.6 + .8 * noise(P, 1100, 4, 1)))[..., None]
    eyes(L, col(62, 38, 24)); h = wrinkle([('m', *K(128, 212, 100, 200, 72, 180)), ('m', *K(126, 224, 95, 226, 60, 222)), ('m', *K(130, 238, 104, 252, 76, 268)), ('m', *K(262, 250, 215, 270, 160, 262)), K(170, 60, 333, 46, 500, 62), K(150, 92, 333, 78, 520, 95), K(200, 120, 333, 108, 470, 122), ('m', *K(258, 330, 222, 372, 196, 430, 192, 480))], 8, 1.)
    c.L[..., 0] += .05 * h * m; c.N = addnormal(c.N, h, 2.6); n = noise(P, 1300, 2, 1); c.N = addnormal(c.N, (n * (1 - hair)).astype('f4'), .5); sc = smooth(J['LEye'][2] + .03, J['LEye'][2] + .08, P[..., 2]) * (1 - hair)
    c.G = np.where(inner > .5, c.G, 40 + c.G * .55 + 38 * sc + 30 * ball(P, J['MNose'] + [0, -.012, -.01], .02) - 45 * hair - 30 * mou)

def crest(L):
    im = Image.new('RGBA', (180, 220)); d = ImageDraw.Draw(im); s = lambda k: [(90 + (x - 90) * k, 105 + (y - 105) * k) for x, y in [(14, 14), (166, 14), (166, 110), (150, 158), (90, 206), (30, 158), (14, 110)]]
    d.polygon(s(1), fill=(236, 226, 200, 255)); d.polygon(s(.88), fill=(26, 70, 88, 255)); d.polygon([(90, 26), (140, 26), (40, 150), (26, 118), (26, 100)], fill=(206, 152, 44, 255)); d.ellipse((66, 84, 114, 132), fill=(236, 226, 200, 255)); d.ellipse((74, 92, 106, 124), fill=(26, 70, 88, 255))
    im = im.resize((74, 90), Image.LANCZOS); a = np.asarray(im, 'f4'); y, x = 1140, 1060; q = L[y:y + 90, x:x + 74]; w = a[..., 3:] / 255; q[:] = q * (1 - w) + lab(a[..., :3]) * w

def br_front(P, J): return (P[..., 1] < J['Spine1'][1] - .06) & (np.abs(P[..., 2] - J['Spine2'][2]) < .08)

def body_tex(c):
    L, P, J = c.L, c.P, c.J; x, z = P[..., 0], P[..., 2]; skin = smooth(.035, .05, L[..., 1]) * smooth(.40, .5, L[..., 0]) * smooth(.12, .10, L[..., 1]); skin = smooth(.35, .6, blur(skin, 7)); sleeve = c.arm_w; red = smooth(.12, .15, L[..., 1]); ref = c.arm_w > .5
    f = cloth(c.N, 1.); uv_t = boxmask([(.34, .06), (.66, .06), (.70, .30), (.70, .60), (.68, .86), (.32, .86), (.30, .60), (.30, .30)], .002); Y, X = np.mgrid[0:S, 0:S].astype('f4') / S
    skin = skin * (1 - (uv_t > .5) * (sleeve < .5)); ang = np.arctan2(x, -(P[..., 1] - J['Spine1'][1])) * .150
    # shirt: broad stripes hang with the cloth; sleeves plain with a mustard cuff
    fr = (uv_t > .5) & br_front(P, J); kx = ((X[fr] - .5) * x[fr]).sum() / (x[fr] ** 2).sum(); hi_ = smooth(J['Spine2'][2] + .02, J['Spine2'][2] + .10, z); XX = (X - .5) * (1 - hi_) + kx * x * hi_; s = np.abs(((XX / .040 + .5) % 2) - 1); st = smooth(.47, .53, s)[..., None]; cl = PET * (1 - st) + MUS * st; yoke = smooth(J['Neck'][2] - .075, J['Neck'][2] - .071, z - .10 * np.abs(x)); plain = np.maximum(np.maximum(smooth(.25, .35, sleeve + 0 * x), smooth(.175, .185, np.abs(x)) * smooth(J['Spine2'][2] + .05, J['Spine2'][2] + .09, z)), yoke)[..., None]; cl = cl * (1 - plain) + PET * plain; trim = (red * (np.abs(z - J['Neck'][2]) < .14) * (np.abs(x) < .10))
    neckring = red * smooth(.036, .030, np.abs(np.hypot((X - .5) / 1.2, Y - .478) - .012) - .012); cuff = red * smooth(.30, .5, sleeve) * smooth(.21, .23, np.abs(x)); k = np.maximum(np.clip(neckring, 0, 1), cuff)[..., None]; cl = cl * (1 - k) + MUS * k
    cl = cl + np.stack([f + .018 * (noise(P, 900, 3, 2) - .5) + .03 * (noise(P, 14, 5, 2) - .5), 0 * f, 0 * f], -1); leg = smooth(J['Pelvis'][2] - .06, J['Pelvis'][2] - .10, z) * (1 - uv_t); sh = NAVY + np.stack([f * .8, 0 * f, 0 * f], -1); foot = z < .5
    out = np.where((uv_t > .5)[..., None] | (sleeve > .3)[..., None], cl, np.where(foot[..., None], L * [1, .3, .3], sh)); crest(out); inside = (L[..., 0] < .1) & (np.hypot(X - .5, Y - .478) < .04); out[inside] = PET * .85
    sk = skintone(L, skin, TONE + np.array([-.008, .002, .004]), ref.astype('f4'), .40, 1.0); m = skin; A = arms(c, sk, m, .7, 5); out = out * (1 - m[..., None]) + A * m[..., None]
    c.L = out.astype('f4'); c.G = np.where(m > .5, 26 + c.G * .8, 34 + 20 * noise(P, 600, 2, 1)); c.N = addnormal(c.N, noise(P, 900, 7, 1) * (1 - m), .5)

def hair(c, T):
    def way(p, n): x = p[:, 0:1]; return np.concatenate([np.sign(x) * np.clip(np.abs(x) / .018, .12, 1.1), 0 * x, -np.ones_like(x) * .85], 1)
    T.plant(120, lambda uv, p: at(boxmask(BROW, .002))(uv, p) * (np.abs(p[:, 0]) > .013), browway, lambda p: .0078 + 0 * p[:, 0], width=.0024, lift=11, droop=.05, face=.1, sink=.0005, tiles=range(6), segs=1)
    T.plant(360, at(boxmask(MOU, .003)), way, lambda p: .0145 - .10 * np.abs(np.abs(p[:, 0]) - .015), width=.0042, lift=20, droop=.45, face=.3, sink=.0008)

R = hombre(dict(pre=pre, id='ruben', body='Sports_Male_02', head='Medical_Male_03', drop=('stetoskop',), seed=4, face={'AU_12_LipCornerPuller': .42, 'AU_06_CheekRaiser': .35, 'AU_01_InnerBrowRaiser': .12, 'AU_41_LidDroop': .12}, shape=shape,
    refine=[('g_head', .013, .8), ('g_body', .055, .6)], head_tex=head_tex, body_tex=body_tex, hair=hair, tones=[[.27, .008, .016]] * 5 + [[.34, .009, .020]] * 3 + [[.58, .002, .012]] * 2))
