"""El primo chico, 9: mop of dark hair that nobody combed, striped T-shirt, shorts."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _hombres import *

TONE = col(198, 146, 114); NAVY, CREAM = col(38, 58, 92), col(230, 224, 208)
BROW = mirror(K(300, 172, 262, 156, 215, 146, 150, 160, 118, 184, 150, 176, 200, 168, 290, 184))

def pre(o, J): strip(o, J, 'Male_Child_02', lambda c: c[0] < .36 and c[1] < .045, .035, .056)

def shape(m, J, c):
    # a boy's build: big head on a short thin neck, narrow shoulders, small hands
    for s, k in (('L', 1), ('R', -1)): x = np.sign(J[s + ' UpperArm'][0]); resize(c, m, s + ' UpperArm', 1, (-.014 * x, 0, -.002)); resize(c, m, s + ' Hand', .86)
    resize(c, m, 'Neck', .94); resize(c, m, 'Head', 1.19, (0, 0, -.012))

def head_tex(c):
    L, P, J = c.L, c.P, c.J; inner = boxmask([(0, .58), (.36, .58), (.36, 1), (0, 1)], .001); base = L.copy(); hair = smooth(.50, .36, blur(L[..., 0], 4)) * (1 - boxmask(mirror(K(333, 90, 150, 100, 90, 200, 60, 300, 60, 640, 333, 700)), .012)) * (1 - inner); hair = np.maximum(hair, smooth(.42, .34, blur(L[..., 0], 3)) * (P[..., 2] > (J['LEye'][2] + .035)) * (1 - inner)); m = (1 - inner) * (1 - hair) * smooth(.22, .36, L[..., 0]); ref = boxmask(K(120, 260, 550, 260, 520, 360, 150, 360), .01); lip = boxmask(mirror([(.5, .390)] + K(290, 432, 236, 456, 290, 484) + [(.5, .4215)]), .003)
    L = c.L = skintone(L, m * (1 - lip * .6), TONE, ref, .45, .9); weather(L, P, J, m * (1 - lip), .0, 7, .9, .6); f = spots(P, 240, .22, 3) * (ball(P, J['MNose'], .03) + ball(P, J['LCheek'], .028) + ball(P, J['RCheek'], .028)) * m; L += np.array([-.045, .010, .018]) * f[..., None]; L[..., 0] -= .03 * lip; L[..., 1] += .014 * lip
    d = base[..., 0] - blur(base[..., 0], 12); L[:] = L + (np.stack([np.clip(.27 + 1.0 * d, .12, .5), .012 + 0 * d, .022 + 0 * d], -1) - L) * hair[..., None]; c.hair = hair; eyes(L, col(60, 38, 24)); c.G = np.where(inner > .5, c.G, 36 + c.G * .5 - 30 * hair)

def body_tex(c):
    L, P, J = c.L, c.P, c.J; z = P[..., 2]; arm = c.arm_w; Y, X = np.mgrid[0:S, 0:S].astype('f4') / S; red = smooth(.055, .085, blur(L[..., 1], 3)); torso = boxmask([(.31, .0), (.69, .0), (.69, .92), (.31, .92)], .0005); tee = np.maximum(torso, red * (arm > .2)); knee = J['L Calf'][2]; foot = z < J['L Foot'][2] + .035; shorts = (z > knee - .01) * (1 - tee) * (arm < .3) * (L[..., 1] < .02)
    shoe = foot & (L[..., 1] < .012); skin = np.clip((1 - tee) * (1 - shorts) * (1 - shoe), 0, 1); f = cloth(c.N, 1.); hi = np.clip(L[..., 0] - blur(L[..., 0], 40), -.05, .05) * (1 - boxmask([(.40, .52), (.60, .52), (.60, .76), (.40, .76)], .01))
    zz = z + .006 * np.sin(P[..., 0] * 40) * 0; per = .036; s = np.abs(((np.where(arm > .3, (P[..., 0] * np.sign(P[..., 0])) * 1.1, zz) / per) % 1) - .5); st = smooth(.30, .32, s)[..., None]; cl = CREAM * (1 - st) + NAVY * st; th = noise(P, 900, 3, 2) - .5; cl = cl + np.stack([f + .6 * hi + .02 * th + .02 * (noise(P, 14, 5, 2) - .5), 0 * f, 0 * f], -1); neckh = (np.hypot((X - .5), (Y - .49)) < .075) & (L[..., 1] < .055); cl[neckh] = NAVY
    sh = np.array(col(120, 112, 92)) + np.stack([1.2 * (L[..., 0] - blur(L[..., 0], 60)) + f, 0 * f, 0 * f], -1); out = np.where((tee > .5)[..., None], cl, np.where((shorts > .5)[..., None], sh, np.where(shoe[..., None], L * [1.2, 1, 1] + [.18, .0, .0], L)))
    B = L.copy(); B[..., 0] = TONE[0] + np.clip((L[..., 0] - mblur(L[..., 0], (skin > .5).astype('f4'), 40)) * .7, -.07, .05); B[..., 1] = TONE[1]; B[..., 2] = TONE[2]; A = arms(c, B, skin, .0, 5, hair=(.45, .010, .02), count=300)
    c.L = (out * (1 - skin[..., None]) + A * skin[..., None]).astype('f4'); c.G = np.where(skin > .5, 26 + c.G * .5, 16 + 10 * noise(P, 600, 2, 1)); c.N = addnormal(c.N, (th * (1 - skin)).astype('f4'), .6)

def hair(c, T):
    ce = (c.J['LEye'] + c.J['REye']) / 2 + np.array([0, .080, .045])
    def comb(p, n): x = p[:, 0:1]; z = p[:, 2:3] - ce[2]; f = smooth(-.02, -.08, p[:, 1:2] - ce[1]); return np.concatenate([np.sign(x + .02) * .45 + .7 * np.sin(p[:, 1:2] * 70 + 9 * x), .6 - 1.9 * f, -.35 - .9 * (z < .02) - .3 * f], 1)
    T.plant(950, at(c.hair), comb, lambda p: .040 - .016 * (p[:, 2] < ce[2]), width=.0140, lift=19, droop=.42, face=.55, sink=.0015, segs=2)
    T.plant(60, lambda uv, p: at(boxmask(BROW, .002))(uv, p) * (np.abs(p[:, 0]) > .012), browway, lambda p: .0070 + 0 * p[:, 0], width=.0018, lift=8, droop=.05, face=.1, sink=.0005, tiles=range(6), segs=1)

R = hombre(dict(pre=pre, id='primo', shape=shape, body='Male_Child_02', head='Male_Child_01', seed=9, face={'AU_12_LipCornerPuller': .60, 'AU_06_CheekRaiser': .35, 'AU_01_InnerBrowRaiser': .25}, neckfit=dict(out=.7, fall=.9, step=.017, close=1), refine=[('g_head', .013, .7), ('g_body', .055, .5)], head_tex=head_tex, body_tex=body_tex, hair=hair,
    tones=[[.25, .010, .020]] * 6 + [[.33, .016, .032]] * 3 + [[.19, .006, .012]]))
