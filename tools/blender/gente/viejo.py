"""El Viejo, 64: silent, black felt boina, grey moustache, light checked shirt with the sleeves rolled up."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _hombres import *

TONE = col(184, 130, 102)
MOU = mirror([(.5, .3650)] + K(300, 378, 262, 388, 230, 408, 205, 440, 208, 470, 226, 474, 246, 456, 280, 444) + [(.5, .3960)])
BROW = mirror(K(296, 160, 262, 142, 215, 128, 150, 140, 112, 165, 124, 176, 180, 158, 250, 170, 290, 178))

def shape(m, J, c):
    p = m.co; w = 1 - np.clip(m.weight('arm', 'Arm', 'Hand', 'Finger', 'Head', 'Neck', 'Calf', 'Foot', 'Toe', 'Thigh'), 0, 1); w[m.verts('g_head')] = 0; zp = J['Pelvis'][2]; r = p[:, :2] - np.array([0, J['Spine'][1]]); f = np.clip(-unit(r)[:, 1], -1, 1); z = p[:, 2]; a = w * smooth(zp + .42, zp + .14, z) * smooth(zp - .25, zp, z)
    p[:, 1] -= .040 * a * smooth(-.3, .95, f); p[:, 0] *= 1 + .06 * a
    # an older face: cheeks a little hollow, more fold beside the mouth
    h = m.verts('g_head'); e = (J['LEye'] + J['REye']) / 2
    for s in (-1, 1): d = np.exp(-(((p - (e + np.array([s * .046, .012, -.062]))) / [.016, .02, .022]) ** 2).sum(1)) * h; p[:, 0] -= s * .0035 * d; p[:, 1] += .002 * d

def head_tex(c):
    L, P, J = c.L, c.P, c.J; e = (J['LEye'] + J['REye']) / 2; inner = boxmask([(0, .58), (.36, .58), (.36, 1), (0, 1)], .001); face = boxmask(mirror(K(333, 20, 60, 30, 20, 200, 0, 400, 60, 560, 333, 640)), .02); back = P[..., 1] - e[1] + .010 * (noise(P * [1, 1, .3], 260, 3, 2) - .5); hair = smooth(.040, .062, back + .25 * np.minimum(0, P[..., 2] - e[2] - .02)) * smooth(e[2] - .060, e[2] - .012, P[..., 2] + .35 * np.minimum(0, .075 - back)); ear = smooth(.069, .076, np.abs(P[..., 0])) * (np.abs(P[..., 2] - e[2] + .012) < .045); hair = hair * (1 - ear)
    m = (1 - inner) * smooth(.30, .42, L[..., 0]); ref = boxmask(K(120, 260, 550, 260, 520, 360, 150, 360), .01); lip = boxmask(mirror([(.5, .397)] + K(290, 450, 220, 458, 290, 480) + [(.5, .4225)]), .003); base = L.copy()
    L = c.L = skintone(L, m * (1 - lip * .6) * (1 - .35 * hair), TONE, ref, .42, 1.12); weather(L, P, J, m * (1 - lip) * (1 - .7 * hair), .95, 11, 1.1, 1.5)
    L[..., 0] -= .045 * lip; L[..., 1] += .004 * lip; d = base[..., 0] - blur(base[..., 0], 12)
    # close-cropped grey sides: short strokes, darker toward the nape
    st = noise(P * [1, 1, .22], 1000, 8, 2) - .5; g = np.stack([.60 - .10 * smooth(e[2] + .02, e[2] - .07, P[..., 2]) + .42 * st + .9 * d, np.full_like(d, .006), np.full_like(d, .016)], -1); L[:] = L + (g - L) * (hair * .80)[..., None]
    br = boxmask(BROW, .004); L[:] = L + (np.stack([.46 + d, .008 + 0 * d, .018 + 0 * d], -1) - L) * (br * smooth(.05, -.03, base[..., 0] - blur(base[..., 0], 26)) * .6)[..., None]; mo = boxmask(MOU, .004); c.hair = hair; L[:] = L + (np.stack([.52 + .30 * st, .008 + 0 * d, .016 + 0 * d], -1) - L) * (mo * .62)[..., None]
    beard = boxmask(mirror([(.5, .43)] + K(200, 480, 150, 390, 40, 300, 5, 420, 60, 540, 200, 640) + [(.5, .515)]), .02) * m; stub = smooth(.60, .74, noise(P, 1500, 4, 1)); L += np.array([-.020, -.006, -.010]) * beard[..., None]; L[..., 0] += .075 * beard * stub; L[..., 2] -= .02 * beard * stub
    eyes(L, col(66, 44, 30), white=(.82, .008, .020)); h = wrinkle([('m', *K(136, 214, 104, 200, 66, 172)), ('m', *K(132, 226, 96, 228, 52, 220)), ('m', *K(136, 240, 106, 256, 66, 276)), ('m', *K(258, 252, 212, 274, 150, 266)), ('m', *K(250, 268, 205, 292, 158, 284)), K(140, 52, 333, 38, 526, 54), K(130, 84, 333, 70, 536, 86), K(160, 114, 333, 102, 506, 116), ('m', *K(256, 330, 218, 378, 188, 440, 180, 505)), ('m', *K(150, 330, 118, 400, 112, 470)), ('m', *K(318, 118, 312, 150, 316, 178)), ('m', *K(40, 330, 20, 420, 40, 500))], 9, 1.)
    c.L[..., 0] += .055 * h * m; c.N = addnormal(c.N, h, 3.2); fine = noise(P * [1, 1, 1.6], 620, 2, 2); c.N = addnormal(c.N, (fine * (1 - hair)).astype('f4'), 1.0); c.N = addnormal(c.N, (st * hair).astype('f4'), 1.2)
    c.G = np.where(inner > .5, c.G, 34 + c.G * .5 + 26 * ball(P, J['MNose'] + [0, -.012, -.01], .02) - 28 * hair)

def body_tex(c):
    L, P, J = c.L, c.P, c.J; z = P[..., 2]; Y, X = np.mgrid[0:S, 0:S].astype('f4') / S; arm = c.arm_w; skin = smooth(.35, .6, blur(smooth(.030, .045, L[..., 1]) * smooth(.40, .5, L[..., 0]), 5)) * smooth(.3, .5, arm); torso = boxmask([(.30, .0), (.69, .0), (.69, .87), (.30, .87)], .0005); under = boxmask([(.42, .87), (.58, .87), (.58, 1), (.42, 1)], .0005)
    hi = L[..., 0] - blur(L[..., 0], 60); fold = np.clip(hi * .9, -.12, .05) + cloth(c.N, .7)
    # light checked cotton: two blues and a thread of rust on off-white, woven with the panels
    def band(t, per, w, off=0.): a = np.abs(((t / per + off) % 1) - .5) * per; return smooth(w / 2 + .0006, w / 2 - .0006, a)
    base = np.array(col(226, 221, 206)); blue, sky, rust = col(74, 104, 142), col(132, 160, 186), col(150, 92, 66); per = .0225; sl = arm > .3; U = X + .0012 * np.sin(Y * 60); V = Y + .0010 * np.sin(X * 70); w1 = band(U, per, .0060) + 0; w2 = band(V, per, .0060); t1, t2 = band(U, per, .0014, .5), band(V, per, .0014, .5); r1, r2 = band(U, per * 2, .0010, .28), band(V, per * 2, .0010, .28)
    cl = np.repeat(np.repeat(base[None, None], S, 0), S, 1)
    for a, cc, k in ((w1, sky, .62), (w2, sky, .62), (w1 * w2, blue, .55), (t1, blue, .55), (t2, blue, .55), (r1, rust, .5), (r2, rust, .5)): cl = cl + (cc - cl) * (a * k)[..., None]
    thread = (noise(np.stack([X * 3.4, Y * .5, 0 * X], -1), 340, 1, 1) + noise(np.stack([X * .5, Y * 3.4, 0 * X + 1], -1), 340, 2, 1) - 1); cl[..., 0] += fold + .035 * thread + .025 * (noise(P, 12, 5, 2) - .5); dirt = smooth(J['Neck'][2] - .05, J['Neck'][2] + .04, z) * (1 - arm); cl[..., 0] -= .02 * dirt; cl[..., 2] += .006 * dirt
    btn = torso * smooth(.045, .07, L[..., 0] - blur(L[..., 0], 16)) * (np.abs(P[..., 0]) < .025); cl = cl + (np.array(col(236, 232, 222)) - cl) * btn[..., None]
    shirt = np.maximum(np.maximum(torso, smooth(.3, .5, arm)), z > J['Pelvis'][2] + .10); tee = np.array([.90, 0, .006]) + np.stack([hi + cloth(c.N, .6), 0 * hi, 0 * hi], -1); pants = L * [.0, .0, .0] + np.array(col(112, 98, 78)) + np.stack([1.2 * hi + cloth(c.N, .6), 0 * hi, 0 * hi], -1); shoe = z < .10
    out = np.where((under > .5)[..., None], tee, np.where((shirt > .5)[..., None], cl, np.where(shoe[..., None], L * [.9, 1, 1] + [0, .01, .015], pants))); ins = (L[..., 0] < .14) & (torso > .5); out[ins] = np.array(col(150, 150, 146))
    sk = skintone(L, skin, TONE + np.array([-.012, .003, .005]), (skin * (c.hand_w < .5) + .3 * skin).astype('f4'), .40, 1.1); A = arms(c, sk, skin, 1., 15, hair=(.50, .006, .014), count=2200); c.L = (out * (1 - skin[..., None]) + A * skin[..., None]).astype('f4')
    c.G = np.where(skin > .5, 24 + c.G * .8, 14 + 10 * noise(P, 600, 2, 1)); c.N = addnormal(c.N, (thread * (1 - skin)).astype('f4'), .8); c.N = addnormal(c.N, (noise(P, 420, 6, 2) * skin).astype('f4'), 1.0)

def hair(c, T):
    T.plant(300, at(c.hair), lambda p, n: np.stack([0 * p[:, 0], .55 + 0 * p[:, 0], -1 + 0 * p[:, 0]], 1), lambda p: .009 + 0 * p[:, 0], width=.0060, lift=9, droop=0, face=.05, sink=.0004, segs=1, tiles=(0, 1, 2, 6, 7))
    def way(p, n): x = p[:, 0:1]; return np.concatenate([np.sign(x) * np.clip(np.abs(x) / .020, .10, 1.0), 0 * x, -np.ones_like(x) * .95], 1)
    T.plant(110, lambda uv, p: at(boxmask(BROW, .002))(uv, p) * (np.abs(p[:, 0]) > .012), browway, lambda p: .0095 + 0 * p[:, 0], width=.0026, lift=20, droop=.10, face=.1, sink=.0005, segs=1)
    T.plant(340, at(boxmask(MOU, .003)), way, lambda p: .0120 - .06 * np.abs(np.abs(p[:, 0]) - .012), width=.0046, lift=24, droop=.5, face=.3, sink=.0008)

def hat(c):
    """A felt boina pulled down to the forehead, its plate falling to his right."""
    o, J, m = c.o, c.J, Mesh(c.o); bv = headmesh(m); e = Vector(((J['LEye'] + J['REye']) / 2).tolist()); up = Vector((-.07, .20, 1)).normalized(); fwd = Vector((0, -1, 0)); fwd = (fwd - up * fwd.dot(up)).normalized(); C = e + Vector((0, .088, .050)); n = 56
    r0, left = ring(bv, C, up, fwd, n, .000, .0016); lv = lambda l, g: ring(bv, C, up, fwd, n, l, g)[0]; r1, r2, r3 = lv(-.001, .0046), lv(.006, .0052), lv(.012, .0050); U, F, Lf = (np.array(x) for x in (up, fwd, left)); a = 2 * np.pi * np.arange(n) / n; way = np.cos(a)[:, None] * F + np.sin(a)[:, None] * Lf
    c0 = r3.mean(0); rad = np.linalg.norm(r3 - c0, axis=1); side = np.cos(a + np.radians(112)); over = .026 + .019 * side + .003 * np.sin(3 * a + 1) + .002 * np.sin(7 * a); hang = -.004 - .016 * np.clip(side, 0, 1)
    rows = [r0, r1, r2, r3]; prof = [(.45, .10), (.82, .42), (1.0, .95), (.96, 1.45)]; lift = .015 - hang * .2
    for q, h in prof: rows.append(c0 + way * (rad + over * q)[:, None] + U * (hang * q + lift * h)[:, None])
    # the plate: rests on the skull, sinks between skull and rim
    rim = rows[-1]; top = c0 + U * .0; rho = [.86, .70, .52, .34, .16, .0]; H = []
    for k in rho:
        pt = c0 + way * ((rad + over * .96) * k)[:, None]; z = []
        for i, x in enumerate(pt): hit = bv.ray_cast(Vector(x) + up * .25, -up); z.append(((np.array(hit[0]) - c0) @ U + .0045) if hit[0] is not None and (np.array(hit[0]) - c0) @ U > -.01 else -.02)
        rh = (rim - c0) @ U; H.append(np.maximum(np.array(z), rh * (k ** 2) + (.030) * (1 - k ** 2)))
    H = nd.gaussian_filter(np.array(H), (.55, 1.6), mode=('nearest', 'wrap')); H[-1] = H[-1].mean()
    for k, z in zip(rho, H): rows.append(c0 + way * ((rad + over * .96) * k)[:, None] + U * z[:, None])
    rng = np.random.default_rng(2)
    for j in range(4, len(rows) - 2): rows[j] = rows[j] + way * (.0016 * np.sin(5 * a + j) + .0012 * np.sin(11 * a + 2 * j))[:, None] + U * (.0014 * np.sin(4 * a + 1.3 * j) + .001 * np.sin(9 * a - j))[:, None]
    co, tri, uv = lathe(rows, np.linspace(0, 1, len(rows))); s = np.concatenate([[0], np.cumsum([np.linalg.norm(rows[i + 1] - rows[i], axis=1).mean() for i in range(len(rows) - 1)])]); s = (1 - s / s[-1]) * .49; ang = np.linspace(0, 2 * np.pi, n + 1); uv = np.stack([.5 + np.outer(s, np.cos(ang)), .5 + np.outer(s, np.sin(ang))], -1).reshape(-1, 2)
    # the little stalk in the middle
    k0 = len(co); t0 = rows[-1].mean(0); st = [t0 + U * h + (np.cos(b) * F + np.sin(b) * Lf) * r + F * h * .25 for h, r in ((-.002, .0028), (.005, .0020), (.011, .0018), (.0125, .0006)) for b in np.arange(6) * np.pi / 3]; tr = [(k0 + j * 6 + i, k0 + j * 6 + (i + 1) % 6, k0 + (j + 1) * 6 + (i + 1) % 6) for j in range(3) for i in range(6)] + [(k0 + j * 6 + i, k0 + (j + 1) * 6 + (i + 1) % 6, k0 + (j + 1) * 6 + i) for j in range(3) for i in range(6)]
    co = np.concatenate([co, st]); tri = np.concatenate([tri, tr]); uv = np.concatenate([uv, np.full((24, 2), .5)]); vn = shade_normals(co, tri); cen = c0 + U * .02
    if ((co - cen) * vn).sum(1).mean() < 0: tri = tri[:, ::-1]; vn = -vn
    W = 512; g = np.random.default_rng(1).random((W, W)).astype('f4'); fel = nd.gaussian_filter(g, (.6, 2.2), mode='wrap') + nd.gaussian_filter(g.T, (2.2, .6), mode='wrap'); fel = (fel - fel.mean()) / fel.std(); mot = nd.gaussian_filter(g, 26, mode='wrap'); mot = (mot - mot.mean()) / mot.std(); Lb = np.repeat(np.repeat(np.array(col(27, 28, 33))[None, None], W, 0), W, 1); Y, X = np.mgrid[0:W, 0:W]; rr = np.hypot(X - W / 2, Y - W / 2) / W; Lb[..., 0] += .018 * fel + .012 * mot + .03 * smooth(.40, .30, rr) * smooth(.2, .3, rr); Lb[..., 2] += .004
    N = addnormal(np.full((W, W, 3), (128, 128, 255), 'u1'), nd.gaussian_filter(fel, .5) * .5 + mot * 3, .30); mat = material('g_boina', c.tmp, Image.fromarray(rgb(Lb)), Image.fromarray(N).resize((256, 256), Image.LANCZOS), rough=.95)
    uncover(o, lambda v: (v - C).dot(up) > .006 and (v - C).length < .2); add_part(o, 'boina', co, tri, uv, onhead(o, len(co)), vn, mat)

R = hombre(dict(id='viejo', body='Male_Adult_08', head='Business_Male_07', seed=6, face={'AU_12_LipCornerPuller': .30, 'AU_06_CheekRaiser': .30, 'AU_01_InnerBrowRaiser': .30, 'AU_41_LidDroop': .22}, shape=shape, refine=[('g_head', .014, .6), ('g_body', .06, .5)], head_tex=head_tex, body_tex=body_tex, hair=hair, hat=hat,
    tones=[[.60, .003, .010]] * 3 + [[.70, .002, .008]] * 3 + [[.48, .004, .012]] * 2 + [[.36, .005, .012]] * 2))
