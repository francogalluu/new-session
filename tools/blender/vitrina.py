"""Sausages, sweetbreads and provoleta for the shop's display case, modelled in detail and baked down (cutbake.py).

Run headless:  python tools/blender/vitrina.py out_dir [names...]     names: chorizo_a chorizo_b morcilla_a morcilla_b molleja_a molleja_b provoleta_a provoleta_b
Nothing here cooks, so each piece can carry what the simulated ones can't: the coarse grind seen through a glossy casing,
twisted ends tied with cotton, the lobes of a sweetbread under their membrane, the waxy rind of a provolone slice.
Blender frame: x along the piece, z up (lying on z = 0), y across.
"""
import sys, os, math, random
import bpy, bmesh
import numpy as np
from mathutils import Vector, noise, kdtree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cutbake import bake_export

args = [a for a in sys.argv[1:] if not a.endswith('.py')]
OUT = args[0]; WANT = args[1:] or ['chorizo_a', 'chorizo_b', 'morcilla_a', 'morcilla_b', 'molleja_a', 'molleja_b', 'provoleta_a', 'provoleta_b']

def lin(c): return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
def mix(a, b, k): return [a[i] * (1 - k) + b[i] * k for i in range(3)]
def sm(a, b, t): t = max(0.0, min(1.0, (t - a) / (b - a))); return t * t * (3 - 2 * t)
def N(x, y, z, s=0.0): return noise.noise(Vector((x, y, z + s * 17.3)))

def make_obj(name, verts, faces, cols):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update()
    a = me.color_attributes.new('col', 'FLOAT_COLOR', 'POINT')
    for i, c in enumerate(cols): a.data[i].color = (*lin(c), 1.0)
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    for p in me.polygons: p.use_smooth = True
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    return o

def join(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); return bpy.context.view_layer.objects.active

def particles(n, pick, rmin, rmax, rng):
    pts = [pick() for _ in range(n)]; t = kdtree.KDTree(n)
    for i, p in enumerate(pts): t.insert(p, i)
    t.balance(); rad = [rmin * (rmax / rmin) ** (rng.random() ** 1.6) for _ in range(n)]; return t, rad

def blob(t, rad, p, warp):
    """0..1 inside the nearest irregular particle."""
    best = 0.0
    for (q, i, d) in t.find_range(p, max(rad) * 1.6):
        r = rad[i] * (1 + 0.38 * warp(p, i))
        best = max(best, 1 - d / r)
    return best

# ---------------------------------------------------------------- sausages
def sausage(name, kind, seed):
    rng = random.Random(seed); ch = kind == 'chorizo'
    L = 0.150 if ch else 0.146; r0 = 0.0186 if ch else 0.0200; half = L / 2; xb = half - 0.0135; rn = 0.0033
    bend = rng.uniform(-0.007, 0.007); sq = 0.86 if ch else 0.80; tw = rng.choice([-1, 1])
    nx, nt = 520, 150
    def prof(x, th):
        a = abs(x); body = r0 * max(0.0, 1 - (a / xb) ** 5) ** 0.25 if a < xb else 0.0
        if a < half - 0.0062: r = (body ** 4 + rn ** 4) ** 0.25
        else: e = (a - (half - 0.0062)) / 0.0062; r = rn * (1 + 0.7 * e) * (1 - sm(0.82, 1.0, e))      # the casing's cut tail, a little flared
        k = sm(xb * 0.78, xb + 0.002, a)                                                                       # gathered and twisted towards the tie
        r *= 1 - 0.085 * k * (0.5 + 0.5 * math.sin(7 * th + tw * 330 * a + N(a * 300, th, 1, seed) * 1.5))
        if half - 0.0062 > a > xb - 0.002: r *= 1 + 0.22 * math.sin(5 * th + tw * 900 * a)
        return r
    # what shows through the casing: fat, darker lean, the mince between
    def onbody():
        x = rng.uniform(-xb, xb); th = rng.uniform(0, 2 * math.pi); return Vector((x, math.sin(th) * r0, -math.cos(th) * r0))
    fat_t, fat_r = particles(1300 if ch else 520, onbody, 0.0005 if ch else 0.0004, 0.0021 if ch else 0.0014, rng)
    dark_t, dark_r = particles(800 if ch else 260, onbody, 0.0005, 0.0018, rng)
    warp = lambda p, i: N(p.x * 900, p.y * 900, p.z * 900, i * 0.37)
    verts, cols, faces = [], [], []
    for i in range(nx + 1):
        x = -half + L * i / nx; yo = bend * (1 - (x / half) ** 2)
        for j in range(nt):
            th = 2 * math.pi * j / nt; d = Vector((0, math.sin(th), -math.cos(th))); r = prof(x, th)
            p0 = Vector((x, d.y * r0, d.z * r0)); a = abs(x); inb = sm(xb, xb * 0.88, a)
            f = sm(0.0, 0.30, blob(fat_t, fat_r, p0, warp)) * inb; dk = sm(0.0, 0.35, blob(dark_t, dark_r, p0, warp)) * inb * (1 - f)
            m = 0.5 + 0.5 * N(x * 260, d.y * 5, d.z * 5, seed) * 0.9 + 0.25 * N(x * 700, d.y * 13, d.z * 13, seed + 2)
            lump = N(x * 330, d.y * 6.5, d.z * 6.5, seed + 3) * 0.00028 + N(x * 900, d.y * 16, d.z * 16, seed + 4) * 0.00010
            crease = 0.00007 * math.sin(th * 23 + N(x * 60, th, 2, seed) * 4) * (1 - inb * 0.6)
            rr = r + (lump + f * 0.00014 - dk * 0.00007) * inb + crease
            pz = d.z * rr; pz = pz * sq if pz < 0 else pz
            verts.append((x, yo + d.y * rr, pz))
            if ch:
                base = mix((0.60, 0.205, 0.165), (0.76, 0.345, 0.275), max(0.0, min(1.0, m)))
                c = mix(mix(base, (0.44, 0.105, 0.095), dk * 0.85), (0.92, 0.79, 0.71), f * 0.92)
                haze = (0.86, 0.74, 0.70)
            else:
                base = mix((0.085, 0.030, 0.036), (0.19, 0.070, 0.078), max(0.0, min(1.0, m)))
                c = mix(mix(base, (0.30, 0.16, 0.10), dk * 0.6), (0.66, 0.55, 0.50), f * 0.85)
                haze = (0.30, 0.20, 0.21)
            loose = 1 - inb                                                         # where the casing stands off the filling it is a pale film
            c = mix(c, haze, 0.06 + 0.55 * loose ** 1.5 + 0.05 * max(0, math.sin(th * 23)))
            cols.append(c)
    for i in range(nx):
        for j in range(nt):
            a, b = i * nt + j, i * nt + (j + 1) % nt; faces.append((a, b, b + nt, a + nt))
    for end, i in ((0, 0), (1, nx)):                                                 # close the tails
        c = len(verts); x = -half if end == 0 else half; verts.append((x + (0.0004 if end == 0 else -0.0004), bend * 0 , 0.0)); cols.append(cols[i * nt])
        ring = [i * nt + j for j in range(nt)]
        for j in range(nt):
            q = (ring[j], ring[(j + 1) % nt], c) if end == 1 else (ring[(j + 1) % nt], ring[j], c); faces.append(q)
    # the closing vertex sits on the axis
    for k, i in ((len(verts) - 2, 0), (len(verts) - 1, nx)):
        ring = [Vector(verts[i * nt + j]) for j in range(nt)]; c = sum(ring, Vector()) / nt; verts[k] = tuple(c)
    tube = make_obj(name + '_tube', verts, faces, cols)
    # cotton string: two turns round each neck and a loose end
    parts = [tube]
    for s in (-1, 1):
        for k, dx in enumerate((0.0, 0.0016)):
            x = s * (half - 0.0092 + dx); bpy.ops.mesh.primitive_torus_add(major_radius=rn * 1.05 + 0.0006, minor_radius=0.00075, major_segments=28, minor_segments=8, location=(x, 0, 0), rotation=(0, math.pi / 2 + 0.25 * s * (k - 0.5), 0))
            o = bpy.context.object; parts.append(o)
        bpy.ops.curve.primitive_bezier_curve_add(location=(0, 0, 0)); cu = bpy.context.object; sp = cu.data.splines[0]
        x0 = s * (half - 0.0085); sp.bezier_points[0].co = (x0, 0.0030, 0.0022); sp.bezier_points[0].handle_left = (x0, 0.002, 0.003); sp.bezier_points[0].handle_right = (x0 + s * 0.003, 0.007, 0.001)
        sp.bezier_points[1].co = (x0 + s * rng.uniform(0.004, 0.009), rng.uniform(0.009, 0.015), -r0 * sq + 0.0008); sp.bezier_points[1].handle_left = (x0 + s * 0.004, 0.011, -r0 * sq * 0.5); sp.bezier_points[1].handle_right = sp.bezier_points[1].co
        cu.data.bevel_depth = 0.0007; cu.data.bevel_resolution = 2; cu.data.resolution_u = 10
        bpy.ops.object.convert(target='MESH'); parts.append(bpy.context.object)
    for o in parts[1:]:
        me = o.data; a = me.color_attributes.new('col', 'FLOAT_COLOR', 'POINT')
        for i in range(len(me.vertices)): a.data[i].color = (*lin(mix((0.80, 0.77, 0.69), (0.70, 0.66, 0.57), random.random() * 0.5)), 1)
        for p in me.polygons: p.use_smooth = True
    hi = join(parts); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    co = np.array([v.co[:] for v in hi.data.vertices]); mn, mx = co.min(0), co.max(0); c = (mn + mx) / 2
    for v in hi.data.vertices: v.co.x -= c[0]; v.co.y -= c[1]; v.co.z -= mn[2]
    s = mx - mn; return hi, (s[0], s[1], s[2])

# ---------------------------------------------------------------- sweetbread
def molleja(name, seed):
    rng = random.Random(seed); mb = bpy.data.metaballs.new(name); mb.resolution = 0.0013; mb.render_resolution = 0.0013; mb.threshold = 0.6
    A, B, C = 0.058, 0.038, 0.020
    for k in range(64):
        while True:
            u, v = rng.uniform(-1, 1), rng.uniform(-1, 1)
            if u * u + v * v < 1: break
        e = mb.elements.new(); e.co = (u * A * (1 + 0.15 * math.sin(v * 3 + seed)), v * B, rng.uniform(-0.3, 0.7) * C * (1 - 0.5 * (u * u + v * v))); e.radius = rng.uniform(0.009, 0.016) * (1 - 0.30 * (u * u + v * v)); e.stiffness = 2.0
    o = bpy.data.objects.new(name, mb); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); bpy.data.objects.remove(o)
    ob = bpy.data.objects.new(name + '_m', me); bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0002)
    # sit it down, and give each lobe its little lobules and the membrane its creases
    zmin = min(v.co.z for v in bm.verts)
    for v in bm.verts:
        p = v.co
        if p.z < zmin + 0.012: p.z = zmin + 0.012 - (zmin + 0.012 - p.z) * 0.35
    bm.normal_update()
    for v in bm.verts:
        p = v.co.copy(); n = v.normal; lob = abs(N(p.x * 260, p.y * 260, p.z * 260, seed)); v.co = p + n * (0.0011 * (0.35 - lob) + 0.00025 * N(p.x * 900, p.y * 900, p.z * 900, seed + 1))
    bm.normal_update()
    cav = {}
    for v in bm.verts:
        if not v.link_edges: cav[v.index] = 0; continue
        avg = sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(v.link_edges); cav[v.index] = (avg - v.co).dot(v.normal)
    bm.to_mesh(me); bm.free(); me.update()
    a = me.color_attributes.new('col', 'FLOAT_COLOR', 'POINT')
    for v in me.vertices:
        p = v.co; k = sm(-0.00005, 0.00030, cav[v.index]); fat = sm(0.25, 0.55, N(p.x * 55, p.y * 55, p.z * 55, seed + 5)); vein = sm(0.045, 0.0, abs(N(p.x * 70, p.y * 70, p.z * 40, seed + 7))) * sm(0.1, 0.4, N(p.x * 20, p.y * 20, p.z * 20, seed + 8))
        c = mix((0.90, 0.74, 0.69), (0.84, 0.63, 0.59), 0.5 + 0.5 * N(p.x * 120, p.y * 120, p.z * 120, seed + 2))
        c = mix(c, (0.70, 0.38, 0.36), k * 0.75); c = mix(c, (0.95, 0.88, 0.74), fat * 0.55 * (1 - k)); c = mix(c, (0.62, 0.17, 0.16), vein * 0.7)
        a.data[v.index].color = (*lin(c), 1)
    for p in me.polygons: p.use_smooth = True
    co = np.array([v.co[:] for v in me.vertices]); mn, mx = co.min(0), co.max(0); c = (mn + mx) / 2
    for v in me.vertices: v.co.x -= c[0]; v.co.y -= c[1]; v.co.z -= mn[2]
    s = mx - mn; return ob, (s[0], s[1], s[2])

# ---------------------------------------------------------------- provoleta
def provoleta(name, seed, herbs):
    rng = random.Random(seed); R0, T = 0.064, 0.021; nphi, nr, nside = 300, 70, 30
    holes = [(rng.uniform(0, 2 * math.pi), R0 * math.sqrt(rng.random()) * 0.9, rng.uniform(0.0006, 0.0022)) for _ in range(38)]
    hp = [Vector((r * math.cos(a), r * math.sin(a), 0)) for a, r, _ in holes]
    herb = [(Vector((r * math.cos(a), r * math.sin(a), 0)), rng.uniform(0.0004, 0.0013)) for a, r in ((rng.uniform(0, 6.283), R0 * 0.92 * math.sqrt(rng.random())) for _ in range(260 if herbs else 0))]
    Rf = lambda phi: R0 * (1 + 0.018 * N(math.cos(phi) * 2, math.sin(phi) * 2, 0, seed) + 0.006 * N(math.cos(phi) * 9, math.sin(phi) * 9, 1, seed))
    def top_h(x, y, up):
        h = T * (0.97 + 0.03 * N(x * 30, y * 30, up, seed)) if up else 0.0
        for q, (a, r, hr) in zip(hp, holes):
            d = math.hypot(x - q.x, y - q.y)
            if d < hr: h += (-1 if up else 1) * 0.0008 * (1 - (d / hr) ** 2) ** 0.5
        return h + (0.00012 * N(x * 400, y * 400, up, seed) if up else 0)
    def col_top(x, y, rr):
        c = mix((0.93, 0.83, 0.58), (0.97, 0.90, 0.68), 0.5 + 0.5 * N(x * 90, y * 90, 3, seed)); edge = sm(0.86, 0.985, rr)
        for q, (a, r, hr) in zip(hp, holes):
            if math.hypot(x - q.x, y - q.y) < hr: c = mix(c, (0.80, 0.68, 0.44), 0.55)
        crack = sm(0.025, 0.0, abs(N(x * 55, y * 55, 7, seed))) * 0.35; c = mix(c, (0.78, 0.64, 0.40), crack)
        for q, s in herb:
            if math.hypot(x - q.x, y - q.y) < s: c = mix((0.20, 0.24, 0.08), (0.32, 0.30, 0.12), rng.random())
        return mix(c, (0.86, 0.66, 0.34), edge * 0.8)
    verts, cols, faces = [], [], []
    def ring_idx(k): return k * nphi
    rows = []
    for up in (1, 0):                                                                  # top cap, side, bottom cap as one sheet of rings
        rng_r = range(nr + 1) if up else range(nr, -1, -1)
        for i in (rng_r if up else []): rows.append(('cap', up, i / nr))
        if up:
            for k in range(1, nside): rows.append(('side', 1, k / nside))
        else:
            for i in rng_r: rows.append(('cap', 0, i / nr))
    for kind, up, t in rows:
        for j in range(nphi):
            phi = 2 * math.pi * j / nphi; R = Rf(phi); cx, sx = math.cos(phi), math.sin(phi)
            if kind == 'cap':
                rr = t * (1 - 0.035); x, y = rr * R * cx, rr * R * sx; z = top_h(x, y, up) - (0.0012 * sm(0.9, 1.0, t) if up else -0.0010 * sm(0.9, 1.0, t))
                c = col_top(x, y, t) if up else mix((0.90, 0.80, 0.55), (0.84, 0.66, 0.36), sm(0.86, 0.985, t))
            else:
                z = T * (1 - t); bulge = 1 + 0.012 * math.sin(math.pi * t) + 0.0015 * math.sin(t * 60 + N(cx * 5, sx * 5, 0, seed) * 3)
                x, y = R * bulge * cx, R * bulge * sx
                c = mix((0.80, 0.58, 0.27), (0.88, 0.70, 0.38), 0.5 + 0.5 * N(cx * 40, sx * 40, t * 6, seed + 3)); c = mix(c, (0.62, 0.42, 0.18), sm(0.6, 1.0, abs(N(cx * 3, sx * 3, t * 20, seed + 9))) * 0.4)
            verts.append((x, y, z)); cols.append(c)
    nrow = len(rows)
    for i in range(nrow - 1):
        for j in range(nphi):
            a, b = i * nphi + j, i * nphi + (j + 1) % nphi; faces.append((a, a + nphi, b + nphi, b))
    o = make_obj(name, verts, faces, cols)
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6); bm.to_mesh(o.data); bm.free()
    co = np.array([v.co[:] for v in o.data.vertices]); mn, mx = co.min(0), co.max(0); c = (mn + mx) / 2
    for v in o.data.vertices: v.co.x -= c[0]; v.co.y -= c[1]; v.co.z -= mn[2]
    s = mx - mn; return o, (s[0], s[1], s[2])


# ---------------------------------------------------------------- tira de asado
def tira(name, seed):
    """A strip sawn across the ribs, lying on a sawn face: a row of rib sections (cream bone round red marrow) near the
    membrane edge, marbled lean and seams of fat between them, the fat cap along the other edge. Colours from the scan patches."""
    from PIL import Image
    rng = np.random.default_rng(seed); L, W, T = 0.33, 0.115, 0.036; a, b = L / 2, W / 2; nx, ny, ns = 560, 200, 18
    P = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', 'carne')
    def patch(n, tile, px):
        im = Image.open(os.path.join(P, n + '.jpg')).convert('RGB'); w = int(px); h = max(8, int(px * tile[1] / tile[0]))
        x = np.asarray(im.resize((w, h), Image.LANCZOS), np.float32) / 255; x = np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4); return x / x.reshape(-1, 3).mean(0), tile
    mar, fat_p = patch('marmol', (0.085, 0.058), 140), patch('grasa', (0.16, 0.05), 220)
    def samp(pt, x, y, ox=0.0):
        img, tile = pt; h, w = img.shape[:2]; u = ((x + ox) / tile[0] * w) % w; v = ((y + ox * 0.7) / tile[1] * h) % h
        i0 = np.floor(u).astype(int) % w; j0 = np.floor(v).astype(int) % h; i1 = (i0 + 1) % w; j1 = (j0 + 1) % h; fu = (u - np.floor(u))[..., None]; fv = (v - np.floor(v))[..., None]
        return (img[j0, i0] * (1 - fu) + img[j0, i1] * fu) * (1 - fv) + (img[j1, i0] * (1 - fu) + img[j1, i1] * fu) * fv
    def vn(x, y, z, sc, off=0.0):
        f = np.vectorize(lambda X, Y, Z: noise.noise(Vector((X * sc + off, Y * sc + off * 1.3, Z * sc + off * 0.7))), otypes=[np.float32]); return f(x, y, z)
    # outline: a rounded rectangle, wavy along the cut sides, a little narrower at one end
    s_, t_ = np.meshgrid(np.linspace(-1, 1, nx), np.linspace(-1, 1, ny), indexing='ij')
    th = np.arctan2(t_ * b, s_ * a); c, sn = np.cos(th), np.sin(th); p_ = 9
    rsq = 1 / np.maximum(np.abs(c) / a, np.abs(sn) / b); rout = (np.abs(c / a) ** p_ + np.abs(sn / b) ** p_) ** (-1 / p_)
    wav = 1 + 0.035 * vn(c * 2, sn * 2, 0 * c, 1.0, seed) + 0.012 * vn(c * 7, sn * 7, 0 * c, 1.0, seed + 1); taper = 1 - 0.06 * (s_ + 1) / 2 * np.abs(sn)
    k = rout / rsq * wav * taper; X = s_ * a * k; Y = t_ * b * k
    # what each point of a sawn face shows
    nb = 6; xs = np.linspace(-a + L / nb / 2, a - L / nb / 2, nb) + rng.uniform(-0.006, 0.006, nb); yb = b * 0.48 + rng.uniform(-0.004, 0.004, nb)
    ra, rb = rng.uniform(0.0120, 0.0165, nb), rng.uniform(0.0060, 0.0090, nb); ang = rng.uniform(-0.35, 0.35, nb)
    def face(x, y, up):
        z0 = np.zeros_like(x); bone = np.zeros_like(x); cort = np.zeros_like(x); dust = np.zeros_like(x)
        for i in range(nb):
            dx, dy = x - xs[i], y - yb[i]; ca, sa = math.cos(ang[i]), math.sin(ang[i]); u = (dx * ca + dy * sa) / ra[i]; v = (-dx * sa + dy * ca) / rb[i]
            r = np.sqrt(u * u + v * v) * (1 + 0.16 * vn(x, y, z0, 110.0, i) + 0.06 * vn(x, y, z0, 380.0, i + 3)) * (1 - 0.18 * np.clip(u, 0, 1) * (v > 0)); bone = np.maximum(bone, (r < 1).astype(np.float32)); cort = np.maximum(cort, ((r < 1) & (r > 0.84 - 0.06 * vn(x, y, z0, 500.0, i + 9))).astype(np.float32)); dust = np.maximum(dust, np.clip(1.5 - r, 0, 1) * (r >= 1))
        yy = y / b + 0.10 * vn(x, y, z0, 30.0, seed + 3) + 0.04 * vn(x, y, z0, 90.0, seed + 4)
        cap = np.clip((-0.62 - yy) / 0.10, 0, 1)                                           # the fat cap
        sw = lambda o: np.clip(0.5 + 0.9 * vn(x, y * 0.2, z0, 22.0, o), 0, 1) ** 1.5   # each seam swells, thins and breaks along the strip
        seam = np.clip(1 - np.abs(yy - (0.05 + 0.10 * vn(x, 0 * y, z0, 14.0, seed + 11))) / (0.07 * sw(1) + 0.004), 0, 1) ** 1.2 * sw(1) + np.clip(1 - np.abs(yy + 0.36 + 0.07 * vn(x, 0 * y, z0, 18.0, seed + 12)) / (0.05 * sw(2) + 0.003), 0, 1) ** 1.2 * sw(2) * 0.85 + np.clip(1 - np.abs(yy - 0.30 - 0.6 * (x / a) - 0.05 * vn(x, y, z0, 30.0, 4)) / 0.03, 0, 1) * np.clip(0.4 - np.abs(x / a - 0.2), 0, 1) * 1.5   # fat between the muscles
        mem = np.clip((yy - 0.84) / 0.10, 0, 1)                                            # the membrane over the ribs
        lean = 0.70 * samp(mar, x, y, 0.37 * up) + 0.30 * samp(mar, y * 1.3, x * 1.3, 0.11)
        ll = lean @ np.array([0.2126, 0.7152, 0.0722], np.float32); lean_c = np.array([0.27, 0.030, 0.031], np.float32) * np.clip(ll[..., None] + (lean - ll[..., None]) * 0.5, 0.25, 3.0) ** 0.8
        fleck = np.clip((ll - 1.35) / 1.1, 0, 1) * np.clip(0.3 + vn(x, y, z0, 40.0, seed + 13), 0, 1)
        fp = samp(fat_p, x, y); fat_c = np.array([0.50, 0.38, 0.27], np.float32) * np.clip(fp, 0.5, 1.6) ** 0.7
        f = np.clip(np.maximum(np.maximum(cap, seam), fleck * 0.6), 0, 1)
        col = lean_c * (1 - f[..., None]) + fat_c * f[..., None]
        col = col * (1 - mem[..., None] * 0.55) + np.array([0.50, 0.25, 0.22], np.float32) * mem[..., None] * 0.55
        por = np.clip(0.5 + vn(x, y, z0, 900.0, 21), 0, 1)[..., None]; marrow = np.array([0.24, 0.045, 0.040], np.float32) * (1 - por) + np.array([0.40, 0.16, 0.12], np.float32) * por
        bc = marrow * (1 - cort[..., None]) + np.array([0.50, 0.38, 0.27], np.float32) * (0.85 + 0.3 * vn(x, y, z0, 400.0, 5)[..., None]) * cort[..., None]
        col = col * (1 - bone[..., None]) + bc * bone[..., None]
        col = col * (1 - dust[..., None] * 0.30) + np.array([0.60, 0.48, 0.40], np.float32) * dust[..., None] * 0.30   # bone dust from the saw
        hz = (0.0007 * (1 - bone) * (1 - f) + 0.0004 * f) * (0.6 + 0.4 * vn(x, y, z0, 120.0, seed + 6)) + 0.00015 * vn(x, y, z0, 600.0, seed + 7) * (1 - bone) - 0.0002 * bone * (1 - cort)
        return col, hz
    ct, ht = face(X, Y, 1); cb, hb = face(X, Y, -1)
    edge = np.clip(1 - np.maximum(np.abs(s_), np.abs(t_)), 0, 1); round_ = 0.003 * (1 - np.clip(edge / 0.03, 0, 1) ** 0.5)
    thick = T * (1 + 0.06 * vn(X, Y, 0 * X, 12.0, seed + 8))
    Zt = thick + ht - round_; Zb = -hb * 0.5 + round_ * 0.6
    # sides: the boundary ring of the grid, from the top face down to the bottom one
    ring = [(i, 0) for i in range(nx)] + [(nx - 1, j) for j in range(1, ny)] + [(i, ny - 1) for i in range(nx - 2, -1, -1)] + [(0, j) for j in range(ny - 2, 0, -1)]
    V = []; C = []
    V.extend(np.stack([X, Y, Zt], -1).reshape(-1, 3)); C.extend(ct.reshape(-1, 3)); off_b = len(V)
    V.extend(np.stack([X, Y, Zb], -1).reshape(-1, 3)); C.extend(cb.reshape(-1, 3)); off_s = len(V)
    for k in range(1, ns):
        w = k / ns
        for (i, j) in ring:
            x, y = X[i, j], Y[i, j]; bul = 1 + 0.03 * math.sin(math.pi * w); z = Zt[i, j] * (1 - w) + Zb[i, j] * w
            V.append((x * bul, y * bul, z)); yy = y / b
            side = np.array([0.50, 0.23, 0.20], np.float32) if yy > 0.5 else (np.array([0.55, 0.43, 0.30], np.float32) if yy < -0.5 else np.array([0.20, 0.025, 0.027], np.float32))
            C.append(side * (0.85 + 0.3 * noise.noise(Vector((x * 200, y * 200, z * 300))) ))
    F = []
    idx = lambda i, j: i * ny + j
    for i in range(nx - 1):
        for j in range(ny - 1):
            q = (idx(i, j), idx(i + 1, j), idx(i + 1, j + 1), idx(i, j + 1)); F.append(q); F.append(tuple(off_b + v for v in q[::-1]))
    nr = len(ring); rowi = lambda k, m: idx(*ring[m % nr]) if k == 0 else (off_b + idx(*ring[m % nr]) if k == ns else off_s + (k - 1) * nr + m % nr)
    for k in range(ns):
        for m in range(nr): F.append((rowi(k, m), rowi(k + 1, m), rowi(k + 1, m + 1), rowi(k, m + 1)))
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, v)) for v in V], [], F); me.update()
    at = me.color_attributes.new('col', 'FLOAT_COLOR', 'POINT'); Ca = np.ones((len(C), 4), np.float32); Ca[:, :3] = np.clip(np.array(C, np.float32), 0, 1); at.data.foreach_set('color', Ca.ravel())
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    co = np.array([v.co[:] for v in me.vertices]); mn, mx = co.min(0), co.max(0); c0 = (mn + mx) / 2
    for v in me.vertices: v.co.x -= c0[0]; v.co.y -= c0[1]; v.co.z -= mn[2]
    s = mx - mn; return o, (s[0], s[1], s[2])

for nm in WANT:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    kind, var = nm.split('_'); seed = {'a': 3, 'b': 11}[var] + len(kind)
    if kind in ('chorizo', 'morcilla'): hi, s = sausage(nm, kind, seed); uv = 'tube'; faces = 4200
    elif kind == 'molleja': hi, s = molleja(nm, seed); uv = 'flat'; faces = 3600
    elif kind == 'tira': hi, s = tira(nm, seed); uv = 'flat'; faces = 5000
    else: hi, s = provoleta(nm, seed, var == 'b'); uv = 'flat'; faces = 3200
    bake_export(hi, OUT, 'vitrina_' + nm, s[0], s[1], s[2], faces, 1024 if kind == 'tira' else 512, 0.0, vcol='col', uvmode=uv)
    print('SIZE', nm, [round(float(x), 4) for x in s])
