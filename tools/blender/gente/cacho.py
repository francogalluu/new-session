"""Don Cacho, 60: the butcher. Grey beard, thick forearms, white short sleeves, white cotton apron with old washed-out stains, white cap."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _hombres import *

TONE = col(196, 140, 112)

def shape(m, J, c):
    p = m.co; W = m.weight; zp = J['Pelvis'][2]; w = 1 - np.clip(W('arm', 'Arm', 'Hand', 'Finger', 'Head', 'Neck', 'Calf', 'Foot', 'Toe', 'Thigh', 'Clavicle'), 0, 1); w[m.verts('g_head')] = 0; r = p[:, :2] - np.array([0, J['Spine'][1]]); f = np.clip(-unit(r)[:, 1], -1, 1); z = p[:, 2]
    a = w * smooth(zp - .10, zp + .10, z) * smooth(zp + .42, zp + .20, z); p[:, 1] -= .060 * a * smooth(-.3, .95, f); p[:, 0] *= 1 + .09 * a
    for s in 'LR':      # a man who has carried half beeves
        A, B = J[f'{s} Forearm'], J[f'{s} Hand']; ax = (B - A) / np.linalg.norm(B - A); q = p - A; t = q @ ax; rad = q - t[:, None] * ax; L = np.linalg.norm(B - A); k = W(f'{s} Forearm') * smooth(-.02, .06, t) * smooth(L, L * .45, t); p += rad * (.13 * k)[:, None]

def pre(o, J): strip(o, J, 'Medical_Male_05', lambda c: c[2] < -.055, .035, .105, shell=True)      # the lead collar of the X-ray apron this started as

def head_tex(c):
    L, P, J = c.L, c.P, c.J; e = (J['LEye'] + J['REye']) / 2; inner = boxmask([(0, .58), (.36, .58), (.36, 1), (0, 1)], .001); base = L.copy(); lip = boxmask(mirror([(.5, .390)] + K(290, 432, 240, 456, 290, 484) + [(.5, .4215)]), .003)
    chroma = np.hypot(L[..., 1], L[..., 2]); beardz = boxmask(mirror([(.5, .43)] + K(200, 470, 150, 380, 20, 250, -20, 330, 20, 560, 200, 680) + [(.5, .56)]), .02); beard = beardz * smooth(.075, .045, blur(chroma, 5)); hair = smooth(.55, .42, blur(L[..., 0], 6)) * (1 - boxmask(mirror(K(333, 60, 130, 60, 60, 200, 60, 640, 333, 700)), .012)) * (1 - inner); hair = np.maximum(hair, smooth(.060, .035, blur(chroma, 8)) * (P[..., 2] > e[2] - .07) * (np.abs(P[..., 0]) > .055) * (1 - inner))
    m = (1 - inner) * (1 - hair) * (1 - .85 * beard); ref = boxmask(K(120, 260, 550, 260, 520, 330, 150, 330), .01); L = c.L = skintone(L, m * (1 - lip * .6), TONE, ref, .42, 1.1); weather(L, P, J, m * (1 - lip), .85, 17, 1.5, .8); L[..., 0] -= .03 * lip; L[..., 1] += .006 * lip
    L[:] = L + (np.stack([np.clip(L[..., 0], 0, .80), L[..., 1] * .5, L[..., 2] * .6], -1) - L) * np.maximum(hair, beard)[..., None]; c.hair = hair; c.beard = beard
    eyes(L, col(66, 44, 28), white=(.83, .008, .018)); h = wrinkle([('m', *K(128, 212, 100, 200, 66, 174)), ('m', *K(126, 224, 95, 226, 56, 222)), ('m', *K(130, 238, 104, 254, 70, 274)), ('m', *K(260, 250, 214, 272, 156, 264)), K(170, 60, 333, 46, 500, 62), K(150, 92, 333, 78, 520, 95)], 9, .5); c.L[..., 0] += .05 * h * m
    c.N = addnormal(c.N, h, 2.6); c.N = addnormal(c.N, (noise(P, 900, 2, 2) * (1 - hair)).astype('f4'), .7); c.G = np.where(inner > .5, c.G, 38 + c.G * .55 + 28 * ball(P, J['MNose'] + [0, -.012, -.01], .02) - 34 * np.maximum(hair, beard))

def body_tex(c):
    L, P, J = c.L, c.P, c.J; l, a, b = L[..., 0], L[..., 1], L[..., 2]; arm = c.arm_w; skin = smooth(.35, .6, blur(smooth(.012, .030, a) * smooth(.40, .5, l), 5)) * smooth(.3, .5, arm); blue = smooth(-.055, -.085, b); green = (1 - blue) * smooth(-.03, -.06, a); trim = blue * smooth(.50, .40, blur(l, 3)); ap = blue * (1 - trim)
    hp = lambda w: np.clip(l - mblur(l, w.astype('f4'), 40), -.10, .05); f = cloth(c.N, 1.); n1 = noise(P, 11, 5, 3) - .5
    sh = np.array([.905, -.002, -.004]) + np.stack([1.0 * hp(green) + f + .02 * n1, 0 * l, 0 * l], -1); a1 = np.array([.915, .001, .014]) + np.stack([1.1 * hp(ap) + f + .03 * n1, 0 * l, .006 * n1], -1); t1 = np.array([.860, .001, .014]) + np.stack([.7 * hp(trim) + f, 0 * l, 0 * l], -1)
    # washed-out stains where he wipes his hands and leans on the counter
    zc = J['Pelvis'][2] + .13; front = smooth(-.02, -.10, P[..., 1] - J['Spine'][1]); q = noise(P, 26, 9, 4); zone = front * np.exp(-((P[..., 2] - zc) / .17) ** 2) * np.exp(-((np.abs(P[..., 0]) - .07) / .085) ** 2); st = smooth(.56, .70, q) * zone; ring = smooth(.05, .0, np.abs(q - .57)) * zone; dots = spots(P, 34, .10, 4, .10, .26) * front * smooth(zc + .32, zc + .1, P[..., 2])
    k = (.42 * st + .18 * ring + .40 * dots)[..., None]; bl = np.array([.63, .070, .040]); a1 = a1 + (bl - a1) * k; t1 = t1 + (bl - t1) * k * .6
    pants = np.array(col(66, 70, 82)) + np.stack([1.1 * hp(green) + f, 0 * l, 0 * l], -1); leg = smooth(J['Pelvis'][2] + .02, J['Pelvis'][2] - .02, P[..., 2]); sh = sh + (pants - sh) * leg[..., None]
    out = L.copy(); dark = (l < .20) & (skin < .5); out[dark] = [.80, 0, .01]
    for w, x in ((green, sh), (blue, a1), (trim, t1)): out = out + (x - out) * w[..., None]
    sk = skintone(L, skin, TONE + np.array([-.012, .006, .004]), (skin * (c.hand_w < .5) + .3 * skin).astype('f4'), .42, 1.1); A = arms(c, sk, skin, .8, 35, hair=(.42, .006, .014), count=3000); c.L = (out * (1 - skin[..., None]) + A * skin[..., None]).astype('f4'); th = noise(P, 1000, 1, 1) - .5
    c.G = np.where(skin > .5, 28 + c.G * .8, 14 + 10 * noise(P, 600, 2, 1)); c.N = addnormal(c.N, (th * (1 - skin)).astype('f4'), .7); c.N = addnormal(c.N, (noise(P, 420, 6, 2) * skin).astype('f4'), .9)

def hair(c, T):
    def down(p, n): x = p[:, 0:1]; return np.concatenate([np.sign(x) * .25 + 0 * x, 0 * x - .15, -np.ones_like(x)], 1)
    T.plant(420, at(smooth(.5, .9, c.beard)), down, lambda p: .0110 + 0 * p[:, 0], width=.0046, lift=16, droop=.35, face=.25, sink=.0008, segs=1)

def hat(c):
    """A white cotton cap: a straight band low on the forehead and a soft crown gathered into it."""
    o, J, m = c.o, c.J, Mesh(c.o); bv = headmesh(m); e = Vector(((J['LEye'] + J['REye']) / 2).tolist()); up = Vector((-.02, .20, 1)).normalized(); fwd = Vector((0, -1, 0)); fwd = (fwd - up * fwd.dot(up)).normalized(); C = e + Vector((0, .088, .050)); n = 60
    r0, left = ring(bv, C, up, fwd, n, .000, .0066); U, F, Lf = (np.array(x) for x in (up, fwd, left)); a = 2 * np.pi * np.arange(n) / n; way = np.cos(a)[:, None] * F + np.sin(a)[:, None] * Lf; c0 = r0.mean(0); rad = np.linalg.norm(r0 - c0, axis=1); gat = .0016 * np.sin(17 * a) + .0010 * np.sin(29 * a + 1)
    rows = [c0 + way * (rad - .003)[:, None] + U * .001, c0 + way * rad[:, None], c0 + way * (rad + .0016)[:, None] + U * .018, c0 + way * (rad + .0010)[:, None] + U * .042]
    for k, h, g in ((.995, .044, 0), (1.03, .052, 1), (1.04, .062, 1), (.99, .073, 1), (.87, .083, .8), (.68, .090, .6), (.45, .094, .4), (.22, .096, .2), (.0, .096, 0)): rows.append(c0 + way * (rad * k + gat * g)[:, None] + U * (h + g * (.003 * np.sin(3 * a + 5 * k) + .002 * np.sin(7 * a + 9 * k)) - .010 * g * (np.cos(a + 2.3)))[:, None])
    co, tri, uv = lathe(rows, np.linspace(0, 1, len(rows))); vn = shade_normals(co, tri); cen = c0 + U * .04
    if ((co - cen) * vn).sum(1).mean() < 0: tri = tri[:, ::-1]; vn = -vn
    W = 256; g = np.random.default_rng(1).random((W, W)).astype('f4'); t = nd.gaussian_filter(g, (.5, 1.5), mode='wrap'); t = (t - t.mean()) / t.std(); mo = nd.gaussian_filter(g, 20, mode='wrap'); mo = (mo - mo.mean()) / mo.std(); Lb = np.repeat(np.repeat(np.array([.905, .000, .010], 'f4')[None, None], W, 0), W, 1); Lb[..., 0] += .012 * t + .014 * mo; y = np.linspace(1, 0, W)[:, None]; Lb[..., 0] -= .10 * smooth(.02, .0, np.abs(y - .29)) + .03 * smooth(.012, .0, np.abs(y - .04))
    mat = material('g_gorro', c.tmp, Image.fromarray(rgb(Lb)), Image.fromarray(addnormal(np.full((W, W, 3), (128, 128, 255), 'u1'), t * .4 + mo * 2, .3)), rough=.92); uncover(o, lambda v: (v - C).dot(up) > .004 and (v - C).length < .25); add_part(o, 'gorro', co, tri, uv, onhead(o, len(co)), vn, mat)

R = hombre(dict(id='cacho', body='Medical_Male_05', head='Male_Adult_05', drop=('stetoskop', 'tools', 'helmet', 'protection', 'equipment'), seed=8, face={'AU_12_LipCornerPuller': .45, 'AU_06_CheekRaiser': .35, 'AU_01_InnerBrowRaiser': .20}, shape=shape, pre=pre, refine=[('g_head', .014, .7), ('g_body', .06, .5)], head_tex=head_tex, body_tex=body_tex, hair=hair, hat=hat,
    tones=[[.62, .003, .012]] * 4 + [[.74, .002, .010]] * 4 + [[.55, .004, .012]] * 2))
