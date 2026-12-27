"""La Caro, 27: long chestnut hair, coral T-shirt, jeans. One avatar whole, repainted."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _hombres import *

TONE = col(208, 158, 130); TEE = col(214, 104, 84)

def head_tex(c):
    L, P, J = c.L, c.P, c.J; inner = boxmask([(0, .58), (.36, .58), (.36, 1), (0, 1)], .001); base = L.copy(); face = boxmask([(.355, .16), (.645, .14), (.66, .30), (.70, .46), (.96, .50), (.98, .62), (.60, .82), (.40, .82), (.02, .62), (.04, .50), (.25, .46), (.33, .30)], .004); low = L[..., 0]
    hair = np.clip((1 - face) + face * smooth(.46, .34, blur(low, 3)) * (np.hypot((np.mgrid[0:S, 0:S][1] / S - .5) / .115, (np.mgrid[0:S, 0:S][0] / S - .33) / .13) > 1), 0, 1) * (1 - inner); m = (1 - inner) * (1 - hair) * smooth(.22, .36, low); ref = boxmask([(.42, .30), (.58, .30), (.57, .36), (.43, .36)], .01); lip = smooth(.058, .075, blur(L[..., 1], 3)) * boxmask([(.44, .375), (.56, .375), (.56, .435), (.44, .435)], .005)
    L = c.L = skintone(L, m * (1 - lip * .7), TONE, ref, .45, 1.0); weather(L, P, J, m * (1 - lip), .08, 7, .9, .7); L[..., 0] -= .05 * lip; L[..., 1] += .022 * lip
    f = spots(P, 260, .14, 3) * (ball(P, J['MNose'], .03) + ball(P, J['LCheek'], .025) + ball(P, J['RCheek'], .025)) * m; L += np.array([-.03, .006, .012]) * f[..., None]
    d = base[..., 0] - blur(base[..., 0], 14); L[:] = L + (np.stack([np.clip(.355 + 1.15 * d + .04 * (noise(P * [1, 1, .15], 160, 4, 2) - .5) * 2, .14, .62), .030 + .10 * np.maximum(d, 0), .046 + .16 * np.maximum(d, 0)], -1) - L) * hair[..., None]; c.hair = hair; eyes(L, col(82, 52, 28)); c.G = np.where(inner > .5, c.G, 40 + c.G * .5 - 26 * hair + 30 * lip)

def own(im):
    a = np.asarray(im, 'f4'); L = lab(a[..., :3]); d = L[..., 0] - mblur(L[..., 0], (a[..., 3] > 128).astype('f4'), 14); dark = L[..., 0] < .12; L = np.stack([np.where(dark, .30, np.clip(.36 + 1.1 * d, .14, .62)), .030 + 0 * d, .048 + 0 * d], -1); lash = np.zeros_like(d); lash[int(.62 * a.shape[0]):, int(.63 * a.shape[1]):int(.86 * a.shape[1])] = 1; L = np.where(lash[..., None] > 0, [.14, .005, .01], L); return Image.fromarray(np.dstack([rgb(L.astype('f4')), np.maximum(a[..., 3], 3).astype('u1')]), 'RGBA')

def body_tex(c):
    L, P, J = c.L, c.P, c.J; arm = c.arm_w; ch = np.hypot(L[..., 1], L[..., 2]); warm = smooth(.030, .045, blur(L[..., 2] + L[..., 1] * .5, 5)); up = P[..., 2] > J['Pelvis'][2] + .10; skin = warm * np.maximum(smooth(.3, .5, arm), up * 1.) * smooth(.30, .42, blur(L[..., 0], 4)); hw = c.hand_w; wr = np.linalg.norm(P - J['L Hand'], axis=-1); wr2 = np.linalg.norm(P - J['R Hand'], axis=-1); near = np.minimum(wr, wr2) < .075; skin = np.where(near & (hw < 2), np.maximum(skin, smooth(.0, .3, hw + arm)), skin)
    good = (skin > .8) & (ch > .035) & (L[..., 0] > .45); L = np.where(((skin > .3) & ~good)[..., None], mblur(L, good.astype('f4'), 22), L); shirt = (np.maximum(np.maximum(up, arm > .2), (P[..., 2] > J['Pelvis'][2] - .02) * (np.abs(L[..., 2]) < .022) * (L[..., 1] > -.012)) * (1 - skin)); lo = L[..., 0]; pr = boxmask([(.38, .50), (.62, .50), (.62, .74), (.38, .74)], .015); hi = np.clip(lo - blur(lo, 40), -.06, .05) * (1 - .9 * pr); th = noise(P, 1000, 1, 1) - .5
    cl = np.repeat(np.repeat(TEE[None, None], S, 0), S, 1); cl[..., 0] += cloth(c.N, 1.0) * (1 - pr) + .9 * hi + .02 * th + .02 * (noise(P, 14, 5, 2) - .5); out = np.where((shirt > .5)[..., None], cl, L); belt = (P[..., 2] > J['Pelvis'][2] + .02) & (P[..., 2] < J['Pelvis'][2] + .11) & (arm < .1)
    ref = (skin * (c.hand_w < .5) + .2 * skin).astype('f4'); sk = skintone(L, skin, TONE + np.array([-.006, .002, .004]), ref, .42, 1.0); A = arms(c, sk, skin, .05, 25, hair=(.45, .010, .02), count=250); c.L = (out * (1 - skin[..., None]) + A * skin[..., None]).astype('f4'); c.G = np.where(skin > .5, 30 + c.G * .7, 16 + 10 * noise(P, 600, 2, 1)); c.N = (c.N * (1 - pr[..., None]) + blur(c.N.astype('f4'), 9) * pr[..., None]).astype('u1'); c.N = addnormal(c.N, (th * (1 - skin)).astype('f4'), .5)

def hair(c, T):
    ce = (c.J['LEye'] + c.J['REye']) / 2 + np.array([0, .085, .04])
    def comb(p, n): x = p[:, 0:1]; z = p[:, 2:3] - ce[2]; return np.concatenate([np.sign(x) * (.9 * smooth(.02, .06, z) + .1), .25 + 0 * x, -1.0 + .5 * smooth(.03, .08, z)], 1)
    T.plant(210, lambda uv, p: at(smooth(.6, .95, c.hair))(uv, p) * (p[:, 2] > ce[2] - .10) * (p[:, 2] < ce[2] + .052), comb, lambda p: .075 + 0 * p[:, 0], width=.0130, lift=1.5, droop=.10, face=.35, sink=.0012, segs=3)

R = hombre(dict(id='caro', body='Female_Adult_08', head='Female_Adult_08', neck=False, own=own, seed=12, face={'AU_12_LipCornerPuller': .70, 'AU_06_CheekRaiser': .45, 'AU_01_InnerBrowRaiser': .15}, refine=[('g_head', .014, .6), ('g_body', .06, .5)], head_tex=head_tex, body_tex=body_tex, hair=hair,
    tones=[[.36, .028, .045]] * 5 + [[.43, .032, .055]] * 3 + [[.28, .020, .032]] * 2))
