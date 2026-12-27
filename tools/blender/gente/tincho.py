"""El Tincho, 30: dark messy hair, full short beard, plain olive-grey T-shirt, jeans."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _hombres import *

TONE = col(196, 146, 116); TEE = col(98, 104, 88)
BEARD = mirror([(.5, .4300)] + K(262, 470, 215, 462, 205, 425, 170, 405, 110, 330, 50, 220, 14, 190, 4, 330, 30, 460, 100, 580, 210, 660) + [(.5, .520)])
MOU = mirror([(.5, .3660)] + K(300, 384, 258, 398, 222, 432, 212, 466, 230, 470, 252, 446, 282, 430) + [(.5, .3860)])
BROW = mirror(K(300, 168, 262, 150, 215, 138, 150, 154, 112, 180, 150, 172, 200, 164, 290, 184))

def pre(o, J):
    strip(o, J, 'Male_Adult_16', bareskin, .09, .12)
    # his own hair cards go: planted tufts replace them, the lashes stay
    me = o.data; oi = [m.name for m in me.materials].index('g_opacity'); bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == oi and not (f.calc_center_median().z < J['LEye'][2] + .012 and f.calc_center_median().y < J['LEye'][1] + .015)], context='FACES'); bm.to_mesh(me); bm.free()

def head_tex(c):
    L, P, J = c.L, c.P, c.J; e = (J['LEye'] + J['REye']) / 2; inner = boxmask([(0, .58), (.36, .58), (.36, 1), (0, 1)], .001); base = L.copy(); face = boxmask(mirror(K(333, 60, 130, 60, 60, 150, 20, 240, 0, 400, 60, 560, 333, 640)), .012)
    hair = smooth(.50, .36, blur(L[..., 0], 4)) * (1 - boxmask(mirror(K(333, 90, 150, 100, 90, 200, 60, 300, 60, 640, 333, 700)), .012)) * (1 - inner); m = (1 - inner) * (1 - hair) * smooth(.22, .36, L[..., 0]); ref = boxmask(K(120, 260, 550, 260, 520, 360, 150, 360), .01); lip = boxmask(mirror([(.5, .390)] + K(290, 432, 236, 456, 290, 484) + [(.5, .4215)]), .003)
    L = c.L = skintone(L, m * (1 - lip * .6), TONE, ref, .45, 1.0); weather(L, P, J, m * (1 - lip), .22, 7, .9, .9); L[..., 0] -= .04 * lip; L[..., 1] += .010 * lip
    d = base[..., 0] - blur(base[..., 0], 12); st = noise(P * [1, 1, .3], 1100, 8, 2) - .5; b = np.maximum(boxmask(BEARD, .010), boxmask(MOU, .005)) * (1 - inner); sh = boxmask(BEARD, .035)
    L[:] = L + (np.stack([.27 + .34 * st + .4 * d, .012 + 0 * d, .022 + 0 * d], -1) - L) * (b * np.clip(.90 + .7 * st, 0, .98) * (1 - lip))[..., None]; L[..., 0] -= .03 * sh * m; c.hair = hair
    br = boxmask(BROW, .004); L[:] = L + (np.stack([.36 + 1.2 * d, .010 + 0 * d, .020 + 0 * d], -1) - L) * (br * smooth(.02, -.03, d + .5 * (L[..., 0] - .62)) * .8)[..., None]; L[:] = L + (L * [1, .5, .55] - L) * hair[..., None]; L[..., 0] = np.where(hair > .3, np.minimum(L[..., 0], .22 + .75 * L[..., 0]), L[..., 0])
    eyes(L, col(58, 36, 22)); c.N = addnormal(c.N, (noise(P, 1400, 2, 1) * (1 - hair)).astype('f4'), .4); c.N = addnormal(c.N, (st * b).astype('f4'), 1.0); c.G = np.where(inner > .5, c.G, 34 + c.G * .55 + 24 * ball(P, J['MNose'] + [0, -.012, -.01], .02) - 34 * np.maximum(hair * .4, b))

def body_tex(c):
    L, P, J = c.L, c.P, c.J; Y, X = np.mgrid[0:S, 0:S].astype('f4') / S; arm = c.arm_w; watch = boxmask([(.75, .81), (1, .81), (1, .855), (.75, .855)], .004); blue = smooth(.012, -.012, blur(L[..., 1], 3)); skin = np.clip(np.maximum(smooth(.018, .034, blur(L[..., 1], 5)), watch) * smooth(.30, .5, arm), 0, 1); w = 1 - watch
    if watch.max() > 0: L = np.where((watch > .02)[..., None], mblur(L, (w * (skin > .5)).astype('f4'), 60), L)
    torso = boxmask([(.325, .0), (.675, .0), (.675, .87), (.325, .87)], .0005); tee = np.maximum(torso, (arm > .25) * (1 - skin)); lo = L[..., 0]; pr = boxmask([(.42, .52), (.58, .52), (.58, .74), (.42, .74)], .012); hi = np.clip(lo - blur(lo, 45), -.05, .05) * (1 - pr)
    th = noise(np.stack([X * 4, Y * .8, 0 * X], -1), 340, 1, 1) - .5; cl = np.repeat(np.repeat(TEE[None, None], S, 0), S, 1); cl[..., 0] += cloth(c.N, 1.0) + .7 * hi + .030 * th + .030 * (noise(P, 14, 5, 2) - .5); ins = (lo < .24) & (torso > .5) & (np.hypot(X - .5, (Y - .48) * 1.3) < .05); cl[ins] = TEE * .7
    hem = torso * smooth(.86, .87, Y) + torso * smooth(.09, .08, Y); out = np.where((tee > .5)[..., None], cl, L); sk = skintone(L, skin, TONE + np.array([-.006, .002, .004]), (skin * (c.hand_w < .5) + .3 * skin).astype('f4'), .42, 1.0); A = arms(c, sk, skin, .15, 25, hair=(.20, .010, .018), count=2600)
    c.L = (out * (1 - skin[..., None]) + A * skin[..., None]).astype('f4'); c.G = np.where(skin > .5, 26 + c.G * .8, 16 + 10 * noise(P, 600, 2, 1)); c.N = addnormal(c.N, (th * (1 - skin)).astype('f4'), .6); c.N = addnormal(c.N, (noise(P, 420, 6, 2) * skin).astype('f4'), .6)

def hair(c, T):
    ce = (c.J['LEye'] + c.J['REye']) / 2 + np.array([0, .085, .05])
    def comb(p, n): x = p[:, 0:1]; z = p[:, 2:3] - ce[2]; f = smooth(-.02, -.09, p[:, 1:2] - ce[1]); return np.concatenate([np.sign(x) * .35 + .5 * np.sin(p[:, 1:2] * 60), .8 - 1.9 * f * (z > .03), -.35 - .9 * (z < .02) + .5 * f], 1)
    T.plant(1000, lambda uv, p: at(c.hair)(uv, p) * (p[:, 2] > c.J['Neck'][2] + .07), comb, lambda p: .034 - .014 * (p[:, 2] < ce[2]), width=.0135, lift=17, droop=.30, face=.55, sink=.0015, segs=2)
    def down(p, n): x = p[:, 0:1]; return np.concatenate([np.sign(x) * .25 + 0 * x, 0 * x - .15, -np.ones_like(x)], 1)
    def way(p, n): x = p[:, 0:1]; return np.concatenate([np.sign(x) * np.clip(np.abs(x) / .020, .10, 1.0), 0 * x, -np.ones_like(x) * .9], 1)
    T.plant(900, at(boxmask(BEARD, .006)), down, lambda p: .0080 + 0 * p[:, 0], width=.0042, lift=16, droop=.35, face=.25, sink=.0008, segs=1, tiles=range(8))
    T.plant(220, at(boxmask(MOU, .003)), way, lambda p: .0090 + 0 * p[:, 0], width=.0040, lift=20, droop=.4, face=.25, sink=.0007, segs=1, tiles=range(8))
    T.plant(70, lambda uv, p: at(boxmask(BROW, .002))(uv, p) * (np.abs(p[:, 0]) > .013), browway, lambda p: .0085 + 0 * p[:, 0], width=.0020, lift=8, droop=.05, face=.1, sink=.0005, tiles=range(6), segs=1)

R = hombre(dict(pre=pre, id='tincho', body='Male_Adult_16', head='Medical_Male_01', drop=('stetoskop',), seed=5, face={'AU_12_LipCornerPuller': .45, 'AU_06_CheekRaiser': .30, 'AU_01_InnerBrowRaiser': .10}, refine=[('g_head', .014, .7), ('g_body', .06, .5)], head_tex=head_tex, body_tex=body_tex, hair=hair,
    tones=[[.21, .010, .018]] * 6 + [[.28, .014, .026]] * 3 + [[.17, .006, .012]]))
