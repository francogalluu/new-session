"""La Vieja, 58: runs the table. Dyed dark bob, blue short-sleeved blouse, striped kitchen apron with a bib."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _hombres import *

TONE = col(198, 146, 116); BLUE = col(108, 140, 156)

def shape(m, J, c):
    p = m.co; W = m.weight; zp = J['Pelvis'][2]; w = 1 - np.clip(W('arm', 'Arm', 'Hand', 'Finger', 'Head', 'Neck', 'Calf', 'Foot', 'Toe', 'Clavicle'), 0, 1); w[m.verts('g_head')] = 0; z = p[:, 2]; r = p[:, :2] - np.array([0, J['Spine'][1]]); f = np.clip(-unit(r)[:, 1], -1, 1)
    a = w * smooth(zp - .30, zp + .02, z) * smooth(zp + .46, zp + .20, z); p[:, 0] *= 1 + .13 * a; p[:, 1] -= .035 * a * smooth(-.2, .9, f); p[:, 1] += .015 * a * smooth(.2, -.9, f)      # a waist that had children
    for s in 'LR':
        A, B = J[f'{s} UpperArm'], J[f'{s} Forearm']; ax = (B - A) / np.linalg.norm(B - A); q = p - A; t = q @ ax; rad = q - t[:, None] * ax; L = np.linalg.norm(B - A); k = W(f'{s} UpperArm') * smooth(.02, .10, t) * smooth(L + .04, L * .7, t); p += rad * (.10 * k)[:, None]
    h = m.verts('g_head'); e = (J['LEye'] + J['REye']) / 2
    for s in (-1, 1): d = np.exp(-(((p - (e + np.array([s * .040, .004, -.088]))) / [.018, .024, .016]) ** 2).sum(1)) * h; p[:, 2] -= .0065 * d; p[:, 0] += s * .0030 * d      # jowls starting

def head_tex(c):
    L, P, J = c.L, c.P, c.J; e = (J['LEye'] + J['REye']) / 2; Y, X = np.mgrid[0:S, 0:S].astype('f4') / S; inner = boxmask([(0, .58), (.36, .58), (.36, 1), (0, 1)], .001); base = L.copy(); low = L[..., 0]; hair = smooth(.46, .33, blur(low, 3)) * (1 - inner) * (1 - boxmask([(.405, .25), (.595, .25), (.62, .40), (.58, .46), (.42, .46), (.38, .40)], .008)) * (Y < .60); hair = np.maximum(hair, (blur(low, 6) < .30) * (Y < .55) * (1 - inner) * (np.hypot((X - .5) / .10, (Y - .33) / .11) > 1))
    m = (1 - inner) * (1 - hair) * smooth(.22, .36, low); ref = boxmask([(.42, .31), (.58, .31), (.57, .37), (.43, .37)], .01); lip = smooth(.070, .090, blur(L[..., 1], 3)) * boxmask([(.44, .375), (.56, .375), (.56, .435), (.44, .435)], .005); L = c.L = skintone(L, m * (1 - lip * .7), TONE, ref, .45, 1.1); weather(L, P, J, m * (1 - lip), .85, 13, 1.1, 1.0); bag = ball(P, J['LEye'] + [.0, -.012, -.020], .013) + ball(P, J['REye'] + [.0, -.012, -.020], .013); L += np.array([-.045, .006, -.004]) * (bag * m)[..., None]; L[..., 0] = L[..., 0] * (1 - lip) + (.57 + .6 * (L[..., 0] - blur(L[..., 0], 12))) * lip; L[..., 1] = L[..., 1] * (1 - lip) + .072 * lip; L[..., 2] = L[..., 2] * (1 - lip) + .040 * lip
    d = base[..., 0] - blur(base[..., 0], 14); L[:] = L + (np.stack([np.clip(.25 + 1.5 * d + .015 * (noise(P * [1, 1, .15], 160, 4, 2) - .5) * 2 + .10 * smooth(.02, .0, np.abs(P[..., 0] + .012)) * smooth(e[2] + .06, e[2] + .09, P[..., 2]), .12, .5), .022 + 0 * d, .030 + 0 * d], -1) - L) * hair[..., None]; c.hair = hair
    h = wrinkle([('m', *K(128, 212, 100, 200, 72, 180)), ('m', *K(126, 224, 95, 226, 60, 222)), ('m', *K(130, 238, 104, 252, 76, 268)), ('m', *K(262, 250, 215, 270, 160, 262)), ('m', *K(262, 330, 222, 366, 196, 420, 200, 455)), ('m', *K(236, 470, 222, 498, 224, 530)), K(180, 70, 333, 58, 490, 72), K(170, 98, 333, 86, 500, 100)], 10, .5); c.L[..., 0] += .10 * h * m; c.N = addnormal(c.N, h, 4.4); c.N = addnormal(c.N, (noise(P, 900, 2, 2) * (1 - hair)).astype('f4'), .6); eyes(L, col(66, 42, 26), white=(.84, .006, .016)); c.G = np.where(inner > .5, c.G, 36 + c.G * .5 - 20 * hair + 18 * lip)

def own(im):
    a = np.asarray(im, 'f4'); L = lab(a[..., :3]); g = (a[..., 3] > 128).astype('f4'); d = L[..., 0] - mblur(L[..., 0], g, 14); L = np.stack([np.clip(.29 + 1.4 * d, .14, .5), .022 + 0 * d, .030 + 0 * d], -1); return Image.fromarray(np.dstack([rgb(L.astype('f4')), np.maximum(a[..., 3], 3).astype('u1')]), 'RGBA')

def body_tex(c):
    L, P, J = c.L, c.P, c.J; l = L[..., 0]; arm = c.arm_w; skin = smooth(.35, .6, blur(smooth(.030, .045, L[..., 1]) * smooth(.40, .5, l), 5)) * np.maximum(smooth(.3, .5, arm), 0); vest = smooth(-.012, -.030, L[..., 2]) * (np.abs(P[..., 0]) < .10); leg = smooth(J['Pelvis'][2] - .05, J['Pelvis'][2] - .09, P[..., 2]) * (c.leg_w > .5); g = ((1 - skin) * (1 - vest) * (l > .5)).astype('f4'); hi = np.clip(l - mblur(l, g, 40), -.12, .05) * (1 - vest); f = cloth(c.N, 1.); th = noise(P, 900, 1, 1) - .5
    base = np.repeat(np.repeat(BLUE[None, None], S, 0), S, 1); q = noise(P, 60, 4, 2) - .5; base[..., 0] += .9 * hi + f + .02 * th + .02 * q; pants = np.array(col(58, 62, 78)) + np.stack([1.0 * hi + f, 0 * f, 0 * f], -1); out = base + (pants - base) * leg[..., None]; foot = P[..., 2] < .10; out[foot] = np.array(col(70, 52, 44))
    sk = skintone(L, skin, TONE + np.array([-.010, .004, .004]), (skin * (c.hand_w < .5) + .3 * skin).astype('f4'), .42, 1.0); A = arms(c, sk, skin, .7, 45, hair=(.45, .010, .02), count=200); c.L = (out * (1 - skin[..., None]) + A * skin[..., None]).astype('f4'); c.G = np.where(skin > .5, 28 + c.G * .6, 16 + 10 * noise(P, 600, 2, 1)); c.N = addnormal(c.N, (th * (1 - skin)).astype('f4'), .6)

def apron(c):
    """Bib, skirt, neck strap and ties, laid on the body by casting rays at it and eased where cloth would bridge a hollow."""
    o, J = c.o, c.J; m = Mesh(o); t = m.of('g_body') & (m.weight('Arm', 'Hand', 'Finger', 'Forearm')[m.tri].mean(1) < .25); bv = BVHTree.FromPolygons([tuple(v) for v in m.co.tolist()], [tuple(x) for x in m.tri[t].tolist()]); torso = (m.weight('Spine', 'Pelvis', 'Thigh', 'Calf', 'Clavicle', 'Neck') > .5) & m.verts('g_body'); kd = cKDTree(m.co[torso]); W = m.w[torso]; ay = float(J['Spine'][1]) + .01
    def weights(co): d, i = kd.query(co, k=6); k = 1 / (d + .004); k /= k.sum(1, keepdims=True); return (W[i] * k[..., None]).sum(1)
    def cast(a, z): d = Vector((math.sin(a), -math.cos(a), 0)); h = bv.ray_cast(Vector((0, ay, z)) + d * .6, -d, .6); return (Vector((0, ay, z)) + d * .6 - h[0]).length if h[0] is not None else None
    top, waist, bot = float(J['Spine2'][2]) + .115, float(J['Spine'][2]) + .02, float(J['L Calf'][2]) + .13; rows, cols = 44, 30; Z = np.linspace(top, bot, rows); half = np.where(Z > waist, .115 + .055 * smooth(top, waist, Z), .17 + .055 * smooth(waist, waist - .10, Z)); R = np.zeros((rows, cols)); Ang = np.zeros((rows, cols))
    for j, z in enumerate(Z):
        for i in range(cols):
            u = (i / (cols - 1) - .5) * 2; a = u * half[j] / .155; Ang[j, i] = a; q = cast(a, z); R[j, i] = (.6 - q) if q is not None else np.nan
    bad = np.isnan(R); R = R[tuple(nd.distance_transform_edt(bad, return_distances=False, return_indices=True))]; low = Z < waist - .06; hang = np.maximum.accumulate(np.where(low[:, None], R, 0), axis=0); R = np.where(low[:, None], np.maximum(R, hang * .985), R); R = np.maximum(R, nd.gaussian_filter(R, (2.0, 2.4), mode='nearest')) + .009
    fall = smooth(waist - .05, bot, Z)[:, None]; u = np.linspace(-1, 1, cols)[None]; R = R + fall * (.012 * np.sin(u * 7.5 + .6) + .006 * np.sin(u * 15 + 2)) + .0016 * np.sin(u * 9 + Z[:, None] * 40); co = np.stack([R * np.sin(Ang), ay - R * np.cos(Ang), np.repeat(Z[:, None], cols, 1) + .008 * (u ** 2) * (Z[:, None] > waist)], -1).reshape(-1, 3)
    uv = np.stack([np.repeat((np.linspace(-1, 1, cols)[None] * half[:, None]) / .5 + .5, 1, 0), 1 - (top - Z[:, None] + 0 * u) / 1.0], -1).reshape(-1, 2); tri = []
    for j in range(rows - 1):
        for i in range(cols - 1): a = j * cols + i; b, d, e_ = a + 1, a + cols, a + cols + 1; tri += [(a, d, b), (b, d, e_)]
    P, T, U, WW = [co], [np.array(tri)], [uv], [weights(co)]; n0 = len(co)
    def band(path, w, updir, flat):
        nonlocal n0
        path = np.array(path); k = len(path); up = np.array(updir)[None] * np.ones((k, 1)); q = np.concatenate([path + up * w / 2, path - up * w / 2]); P.append(q); T.append(np.array([x for i in range(k - 1) for x in ((n0 + i, n0 + k + i, n0 + i + 1), (n0 + i + 1, n0 + k + i, n0 + k + i + 1))])); U.append(np.stack([np.tile(np.linspace(.02, .98, k), 2), np.repeat([.012, .0], k)], -1)); WW.append(weights(q)); n0 += 2 * k
    ring_ = []
    for a in np.linspace(half[np.argmin(np.abs(Z - waist))] / .155 - .1, 2 * np.pi - half[np.argmin(np.abs(Z - waist))] / .155 + .1, 26): q = cast(a, waist); r = (.6 - q if q is not None else .15) + .006; ring_.append((r * math.sin(a), ay - r * math.cos(a), waist))
    band(ring_, .022, (0, 0, 1), True); nk = J['Neck']
    for s in (-1, 1):      # from the corner of the bib up over the shoulder beside the neck to the nape
        a0 = co.reshape(rows, cols, 3)[0, 0 if s < 0 else cols - 1]; pts = [a0]; cy, cz = float(nk[1]) + .01, float(nk[2]) - .075; t0 = math.atan2(a0[2] - cz, -(a0[1] - cy)); T0 = np.linspace(t0, math.pi - .35, 30)
        for i, t in enumerate(T0[1:], 1):
            k = i / 29; x = a0[0] + (s * .072 - a0[0]) * smooth(0, .5, k) - s * .030 * smooth(.6, 1, k); d = Vector((0, -math.cos(t), math.sin(t))); h = bv.ray_cast(Vector((x, cy, cz)) + d * .4, -d, .5)
            if h[0] is not None: pts.append(tuple(h[0] + d * .007))
        pts = nd.gaussian_filter1d(np.array(pts), 1.3, axis=0, mode='nearest'); pts[0] = a0; n1 = len(P); band(pts, .026, (s * 1.0, 0, 0), True); k = len(pts); U[-1] = np.stack([np.repeat([.476, .524], k), np.tile(np.linspace(.70, .95, k), 2)], -1)
    co = np.concatenate(P); tri = np.concatenate(T); uv = np.concatenate(U); w = np.concatenate(WW); vn = shade_normals(co, tri); ce = np.array([0, ay, 0]); out = co * [1, 1, 0] - ce
    if (vn[:rows * cols] * out[:rows * cols]).sum(1).mean() < 0: tri = tri[:, ::-1]; vn = -vn
    A = 1024; Yv, X = np.mgrid[0:A, 0:A].astype('f4') / A; r = np.random.default_rng(3).random((A, A)).astype('f4'); wv = nd.gaussian_filter(r, (.5, 2.5), mode='wrap') + nd.gaussian_filter(r.T, (2.5, .5), mode='wrap'); wv = (wv - wv.mean()) / wv.std(); s = np.abs(((X * 1.0 / .034) % 1) - .5); st = smooth(.33, .35, s) + .8 * smooth(.018, .010, np.abs(s - .20)); cream, stripe = np.array(col(222, 214, 194)), np.array(col(150, 52, 44)); Lb = cream + (stripe - cream) * np.clip(st, 0, 1)[..., None]; Lb = Lb.astype('f4'); Lb[..., 0] += .012 * wv + .02 * (nd.gaussian_filter(r, 30, mode='wrap') - .5) * 12
    hem = np.maximum(smooth(.012, .009, Yv) * smooth(.0, .001, Yv) * 0, np.maximum(smooth(.003, .001, np.abs(Yv - .026)), 0)); pk = (np.abs(X - .5) < .19) & (Yv > .46) & (Yv < .63); ed = nd.binary_dilation(pk, iterations=3) & ~nd.binary_erosion(pk, iterations=3); Lb[..., 0] -= .07 * hem + .10 * nd.gaussian_filter(ed.astype('f4'), 1.2); fl = spots(np.stack([X, Yv, 0 * X], -1), 16, .16, 8, .06, .20); Lb += (np.array([.62, .03, .06]) - Lb) * (fl * .28 * smooth(.25, .5, Yv))[..., None]
    N = addnormal(np.full((A, A, 3), (128, 128, 255), 'u1'), wv * .5 + 6 * nd.gaussian_filter(pk.astype('f4'), 1.5), .35); mat = material('g_delantal', c.tmp, Image.fromarray(rgb(Lb)), Image.fromarray(N).resize((512, 512), Image.LANCZOS), rough=.92); mat.use_backface_culling = False; add_part(o, 'delantal', co, tri, uv, w.astype('f4'), vn, mat)

R = hombre(dict(id='vieja', body='Medical_Female_01', head='Business_Female_03', own=own, neck=False, seed=15, face={'AU_12_LipCornerPuller': .60, 'AU_06_CheekRaiser': .45, 'AU_01_InnerBrowRaiser': .15, 'AU_41_LidDroop': .10}, shape=shape, refine=[('g_head', .014, .6), ('g_body', .06, .5)], head_tex=head_tex, body_tex=body_tex, extra=apron,
    tones=[[.25, .02, .03]] * 10))
