"""Shared workshop for the four men (viejo, ruben, tincho, cacho): everything between "head of one avatar on the body of another"
and a finished person. A recipe calls hombre(spec) and gets the dict that tools/blender/gente.py expects; the work happens in its
mesh callback, in Blender's rest pose (metres, z up, the man faces -y, his left is +x).

Maps are repainted at the source's 2048 in OKLab, knowing for every texel where it sits on the body (raster), then packed again so
the face, hands and shirt front get the pixels that soles and trouser legs were taking.
"""
import bpy, bmesh, os, glob, math, hashlib
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.spatial import cKDTree

RB = os.environ.get('RB', '/root/w/rocketbox-src/Assets/Avatars')
S = 2048
def av(n): return glob.glob(f'{RB}/*/{n}')[0]
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)

# ---------------------------------------------------------------- colour
M1 = np.array([[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566], [.0883024619, .2817188376, .6299787005]], 'f4')
M2 = np.array([[.2104542553, .7936177850, -.0040720468], [1.9779984951, -2.4285922050, .4505937099], [.0259040371, .7827717662, -.8086757660]], 'f4')
I1, I2 = np.linalg.inv(M1).astype('f4'), np.linalg.inv(M2).astype('f4')
def lab(im): c = np.asarray(im, 'f4') / 255; l = np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4).astype('f4'); return np.cbrt(l @ M1.T) @ M2.T
def rgb(L): l = np.clip(((L @ I2.T) ** 3) @ I1.T, 0, 1); return (np.where(l <= .0031308, l * 12.92, 1.055 * l ** (1 / 2.4) - .055) * 255 + .5).astype('u1')
def col(r, g, b): return lab(np.array([[[r, g, b]]], 'f4'))[0, 0]
def src(n, key):
    p = glob.glob(os.path.join(av(n), 'Textures', f'*_{key}.tga')); im = Image.open(p[0]); im = im.convert('RGBA' if key == 'opacity_color' else 'RGB')
    return im if key == 'opacity_color' or im.size == (S, S) else im.resize((S, S), Image.LANCZOS)
def blur(a, s): return nd.gaussian_filter(a, (s, s) + (0,) * (a.ndim - 2), mode='nearest')
def mblur(a, m, s): w = blur(m, s) + 1e-4; return blur(a * (m if a.ndim == 2 else m[..., None]), s) / (w if a.ndim == 2 else w[..., None])      # blur that ignores what is outside the mask

# ---------------------------------------------------------------- noise in 3D, so nothing breaks at a texture seam
_G = np.random.default_rng(5).random((64, 64, 64)).astype('f4')
def noise(P, scale, seed=0, octaves=3, gain=.5):
    """Value noise, 0..1 around .5. scale = features per metre."""
    o, a, t = 0, 1., 0.
    for k in range(octaves): q = P * (scale * 2 ** k) + 11.3 * (seed + k) + 17; o = o + a * nd.map_coordinates(_G, np.moveaxis(q, -1, 0).reshape(3, -1), order=1, mode='grid-wrap').reshape(P.shape[:-1]); t += a; a *= gain
    return (o / t).astype('f4')
def spots(P, scale, dens, seed, r0=.18, r1=.42):
    """Scattered soft round-ish spots (freckles, age spots): 0..1."""
    q = P * scale + 7.7 * seed + 40; q = q + (noise(P, scale * 2.2, seed + 3, 2)[..., None] - .5) * .55; c = np.floor(q); best = np.zeros(P.shape[:-1], 'f4')
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                k = c + np.array([dx, dy, dz]) - .5 * 0; h = np.sin(k @ np.array([127.1, 311.7, 74.7]) + seed) * 43758.5453; h = h - np.floor(h); h2 = (h * 97.31) % 1; h3 = (h * 53.77) % 1; h4 = (h * 131.9) % 1
                d = np.linalg.norm(q - k - (np.stack([h2, h3, h4], -1) - .5) * .5, axis=-1); r = r0 + (r1 - r0) * h2; best = np.maximum(best, (h < dens) * (1 - smooth(r * .55, r, d)) * (.45 + .55 * h3))
    return best.astype('f4')

# ---------------------------------------------------------------- mesh in arrays
class Mesh:
    def __init__(s, o):
        me = o.data; s.o = o; me.calc_loop_triangles(); n = len(me.vertices); s.co = np.empty(n * 3, 'f4'); me.vertices.foreach_get('co', s.co); s.co = s.co.reshape(-1, 3)
        T = len(me.loop_triangles); s.tri = np.empty(T * 3, 'i4'); me.loop_triangles.foreach_get('vertices', s.tri); s.tri = s.tri.reshape(-1, 3)
        l = np.empty(T * 3, 'i4'); me.loop_triangles.foreach_get('loops', l); s.loops = l.reshape(-1, 3); u = np.empty(len(me.loops) * 2, 'f4'); me.uv_layers.active.data.foreach_get('uv', u); s.uv = u.reshape(-1, 2)[s.loops]
        m = np.empty(T, 'i4'); me.loop_triangles.foreach_get('material_index', m); s.mat = m; s.names = [x.name for x in me.materials]
        s.groups = [g.name for g in o.vertex_groups]; s.w = np.zeros((n, len(s.groups)), 'f4')
        for v in me.vertices:
            for g in v.groups: s.w[v.index, g.group] = g.weight
        s.w /= np.maximum(s.w.sum(1, keepdims=True), 1e-6); s.vn = s.normals()
    def normals(s):
        a, b, c = (s.co[s.tri[:, i]] for i in range(3)); f = np.cross(b - a, c - a); vn = np.zeros_like(s.co)
        for i in range(3): np.add.at(vn, s.tri[:, i], f)
        return unit(vn)
    def of(s, name): return s.mat == s.names.index(name)
    def verts(s, name): v = np.zeros(len(s.co), bool); v[s.tri[s.of(name)].ravel()] = True; return v
    def weight(s, *keys): return s.w[:, [i for i, g in enumerate(s.groups) if any(k in g for k in keys)]].sum(1)
    def put(s): s.o.data.vertices.foreach_set('co', s.co.astype('f4').ravel()); s.o.data.update()

class Raster:
    """For each texel of a map: which triangle covers it and where in it."""
    def __init__(s, m, name, size=S):
        k = np.where(m.of(name))[0]; s.m = m; uv = m.uv[k]; s.id = np.full((size, size), -1, 'i4'); s.bc = np.zeros((size, size, 3), 'f4'); xy = np.stack([uv[..., 0] * size - .5, (1 - uv[..., 1]) * size - .5], -1)
        for f, t in zip(k, xy):
            x0, y0 = np.maximum(np.floor(t.min(0)).astype(int), 0); x1, y1 = np.minimum(np.ceil(t.max(0)).astype(int) + 1, size)
            if x1 <= x0 or y1 <= y0: continue
            X, Y = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1)); (ax, ay), (bx, by), (cx, cy) = t; d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(d) < 1e-9: continue
            u = ((by - cy) * (X - cx) + (cx - bx) * (Y - cy)) / d; v = ((cy - ay) * (X - cx) + (ax - cx) * (Y - cy)) / d; w = 1 - u - v; q = (u > -.02) & (v > -.02) & (w > -.02); s.id[y0:y1, x0:x1][q] = f; s.bc[y0:y1, x0:x1][q] = np.stack([u, v, w], -1)[q]
        s.on = s.id >= 0; s.near = nd.distance_transform_edt(~s.on, return_distances=False, return_indices=True)
    def get(s, a):
        """Per-vertex values spread over the map (gutters take the nearest texel's)."""
        t = s.m.tri[np.maximum(s.id, 0)]; o = sum(a[t[..., i]] * (s.bc[..., i] if a.ndim == 1 else s.bc[..., i, None]) for i in range(3)); return o[s.near[0], s.near[1]].astype('f4')

def deltas(name, keys):
    """Shape-key offsets of <Name>_facial.fbx in metres, by vertex number of the source."""
    c = f'/tmp/_keys_{name}_{hashlib.md5(",".join(sorted(keys)).encode()).hexdigest()[:8]}.npz'
    if os.path.exists(c): return dict(np.load(c))
    before = set(bpy.data.objects); mats = set(bpy.data.materials); bpy.ops.import_scene.fbx(filepath=glob.glob(av(name) + '/Export/*_facial.fbx')[0], ignore_leaf_bones=False)
    new = [o for o in bpy.data.objects if o not in before]; o = [x for x in new if x.type == 'MESH' and x.data.shape_keys][0]; bpy.context.view_layer.update(); R = np.array(o.matrix_world.to_3x3(), 'f4'); kb = o.data.shape_keys.key_blocks; n = len(o.data.vertices)
    g = lambda k: (lambda a: (k.data.foreach_get('co', a), a.reshape(-1, 3))[1])(np.empty(n * 3, 'f4')); b = g(kb[0]); r = {k: (g(kb[k]) - b) @ R.T for k in keys}
    for x in new: bpy.data.objects.remove(x)
    np.savez(c, **r); return r

def boxmask(pts, soft, size=S):
    """Polygon in texture units (0..1, y down) with a soft edge."""
    k = 4; im = Image.new('L', (size // k, size // k)); ImageDraw.Draw(im).polygon([(x * size / k, y * size / k) for x, y in pts], fill=255); return np.asarray(Image.fromarray(nd.gaussian_filter(np.asarray(im, 'f4'), soft * size / k)).resize((size, size), Image.BILINEAR), 'f4') / 255
def K(*xy): return [(.32910 + .0005127 * x, .17090 + .0005127 * y) for x, y in zip(xy[::2], xy[1::2])]      # points read off the face sheet (docs: face crop at 0.952) to texture units
def mirror(pts): return pts + [(1 - x, y) for x, y in reversed(pts)]

def heightnormal(h, k): gy, gx = np.gradient(h); return -gx * k, gy * k        # slopes to add to a normal map (green up)
def addnormal(N, h, k):
    n = N.astype('f4') / 127.5 - 1; dx, dy = heightnormal(h, k); n[..., 2] = np.maximum(n[..., 2], .2); x = n[..., 0] / n[..., 2] + dx; y = n[..., 1] / n[..., 2] + dy; z = 1 / np.sqrt(1 + x * x + y * y); return np.clip((np.stack([x * z, y * z, z], -1) + 1) * 127.5 + .5, 0, 255).astype('u1')

# ---------------------------------------------------------------- shape
def refine(o, name, longest, bulge=.6, where=None):
    """Split the long edges of a part and round the new points out along the normals: smooth outlines on a bald head or a belly."""
    bm = bmesh.new(); bm.from_mesh(o.data); bm.normal_update(); i = [m.name for m in o.data.materials].index(name)
    xl = bm.verts.layers.float.get('ext'); low = {v for f in bm.faces if xl and any(v[xl] > 0 for v in f.verts) for v in f.verts}      # the added ring of neck stays as it is: splitting its seam folds slivers
    E = {e for f in bm.faces if f.material_index == i for e in f.edges if not (e.verts[0] in low and e.verts[1] in low) and e.calc_length() > longest and (where is None or where((e.verts[0].co + e.verts[1].co) / 2))}; new = {}
    for e in E: a, b = e.verts; m = (a.co + b.co) / 2; pa = m - (m - a.co).dot(a.normal) * a.normal; pb = m - (m - b.co).dot(b.normal) * b.normal; new[tuple(round(x, 6) for x in m)] = m + min(bulge, .10 * (b.co - a.co).length / max(1e-6, ((pa + pb) / 2 - m).length)) * ((pa + pb) / 2 - m) * (1 if a.normal.dot(b.normal) > .3 and not e.is_boundary else 0)
    dl = bm.verts.layers.deform.verify(); ws = {}
    for e in E:
        a, b = e.verts; w = {}
        for v in (a, b):
            for g, x in v[dl].items(): w[g] = w.get(g, 0) + x / 2
        ws[tuple(round(x, 6) for x in (a.co + b.co) / 2)] = w
    r = bmesh.ops.subdivide_edges(bm, edges=list(E), cuts=1, use_grid_fill=True)
    mid = {}
    for v in {x for x in r['geom_inner'] if isinstance(x, bmesh.types.BMVert)}:
        k = tuple(round(x, 6) for x in v.co); t = new.get(k)
        if k in ws: v[dl].clear(); [v[dl].__setitem__(g, x) for g, x in ws[k].items()]
        mid[v] = v.co.copy()
        if t is not None: v.co = t
    bm.normal_update()
    for _ in range(3):      # a fin where two new points passed each other: put them back on the edge
        for f in bm.faces:
            if f.material_index == i and any(f.normal.dot(v.normal) < .45 for v in f.verts):
                for v in f.verts:
                    if v in mid: v.co = v.co.lerp(mid[v], .7)
        bm.normal_update()
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3 and f.material_index == i], quad_method='SHORT_EDGE'); bm.to_mesh(o.data); bm.free(); o.data.update()

def neck(o, arm, rings=4, step=.014, out=.1, fall=1.2, close=0):
    """Carry the skin of the neck on down inside the collar: the head's mesh stops where its own coat began. close: how much the skin heads for the edge of a wide collar."""
    o.data.attributes.new('ext', 'FLOAT', 'POINT'); bm = bmesh.new(); bm.from_mesh(o.data); dl = bm.verts.layers.deform.verify(); xl = bm.verts.layers.float['ext']; uv = bm.loops.layers.uv.active; hi = [m.name for m in o.data.materials].index('g_head'); nk = arm.data.bones['Bip01 Neck'].head_local; B = [e for e in bm.edges if e.is_boundary and e.link_faces[0].material_index == hi]
    seen, loops = set(), []
    for e in B:
        if e in seen: continue
        L, st = [], [e]
        while st:
            x = st.pop()
            if x in seen: continue
            seen.add(x); L.append(x); st += [y for v in x.verts for y in v.link_edges if y.is_boundary and y not in seen]
        loops.append(L)
    L = min((l for l in loops if len(l) > 8), key=lambda l: sum(v.co.z for e in l for v in e.verts) / len(l)); body = [v for v in bm.verts if any(f.material_index != hi for f in v.link_faces)]; kd = cKDTree(np.array([v.co for v in body])); vs = {v for e in L for v in e.verts}; run = {v: sum(((v.co - x.co).normalized() for x in (e.other_vert(v) for e in v.link_edges) if x not in vs), Vector()) for v in vs}; nb = {v: [e.other_vert(v) for e in v.link_edges if e in seen and e.other_vert(v) in vs and e.is_boundary] for v in vs}
    for _ in range(12): run = {v: (run[v] + sum((run[x] for x in nb[v]), Vector())) / (1 + len(nb[v])) for v in vs}
    run = {v: r.normalized() for v, r in run.items()}; prev = {v: v for v in vs}; uvp = {(e, l.vert): l[uv].uv.copy() for e in L for l in e.link_loops[0].face.loops if l.vert in e.verts}
    way = {e: (e.link_loops[0].vert, e.link_loops[0].link_loop_next.vert) for e in L}      # read once: a new face changes which loop comes first
    goal = {}
    if close:
        bf = [f for f in bm.faces if f.material_index != hi]; ix = {v: i for i, v in enumerate({v for f in bf for v in f.verts})}; tree = BVHTree.FromPolygons([tuple(v.co) for v in ix], [[ix[v] for v in f.verts] for f in bf])
        for v in vs:      # the edge of the collar: the highest cloth met on the way out from the neck's axis
            d = Vector((v.co.x - nk.x, v.co.y - nk.y, 0)).normalized(); goal[v] = None
            for z in np.arange(.06, -.16, -.004):
                h = tree.ray_cast(Vector((nk.x, nk.y, nk.z + z)), d, .14)
                if h[0] is not None: goal[v] = h[0] + d * (.002 + .030 * abs(d.x) ** 1.5) + Vector((0, 0, -.007 - .009 * abs(d.x))); break
        for _ in range(3): goal = {v: (g + sum((goal[x] for x in nb[v] if goal[x]), Vector())) / (1 + sum(1 for x in nb[v] if goal[x])) if g else g for v, g in goal.items()}
    for k in range(1, rings + 1):
        cur = {}
        for v in vs:
            r = Vector((v.co.x - nk.x, v.co.y - nk.y, 0)).normalized(); q = min(1, (k - 1) / rings * fall); d = (run[v] * (1 - q) + (Vector((0, 0, -1)) + r * out) * q).normalized(); t = k / rings; q1 = prev[v].co + d * step; n = bm.verts.new(q1.lerp(v.co.lerp(goal[v], t) + Vector((0, 0, -.012 * math.sin(math.pi * t))), close * t ** .5) if goal.get(v) else q1); n[xl] = 1
            for g, w in v[dl].items(): n[dl][g] = n[dl].get(g, 0) + w * (1 - t)
            for g, w in body[kd.query(np.array(n.co))[1]][dl].items(): n[dl][g] = n[dl].get(g, 0) + w * t
            cur[v] = n
        for e in L:
            a, b = way[e]; f = bm.faces.new((prev[b], prev[a], cur[a], cur[b])); f.material_index = hi; f.smooth = True
            for l, (v, kk) in zip(f.loops, ((b, k - 1), (a, k - 1), (a, k), (b, k))): l[uv].uv = uvp[(e, v)] + Vector((0, -.012 * kk))
        prev = cur
    bm.to_mesh(o.data); bm.free(); o.data.update()

def add_part(o, name, co, tris, uv, w, vn, mat):
    """New geometry (arrays) joined to the person: w = weights over the person's vertex groups, vn = shading normals."""
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, c)) for c in co], [], [tuple(map(int, t)) for t in tris]); l = me.uv_layers.new(name=o.data.uv_layers.active.name); idx = np.empty(len(me.loops), 'i4'); me.loops.foreach_get('vertex_index', idx); l.data.foreach_set('uv', np.asarray(uv, 'f4')[idx].ravel()); me.materials.append(mat)
    me.attributes.new('cn', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.asarray(vn, 'f4').ravel()); p = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(p)
    names = [g.name for g in o.vertex_groups]
    for i, g in enumerate(names):
        k = np.where(w[:, i] > .004)[0]
        if len(k):
            vg = p.vertex_groups.new(name=g)
            for v in k: vg.add([int(v)], float(w[v, i]), 'REPLACE')
    for f in me.polygons: f.use_smooth = True
    bpy.ops.object.select_all(action='DESELECT'); p.select_set(True); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.join()

# ---------------------------------------------------------------- hair
TILES = 10; TH = .375            # strand tiles fill the top of the opacity map, the avatar's own cards the rest
def strandmap(tones, seed, own=None, size=1024, dense=24):
    """Opacity map: ten tufts of tapering strands, root at the top. tones: one OKLab colour per tile."""
    rng = np.random.default_rng(seed); q = 4; H, W = int(size * TH), size // TILES; out = np.zeros((size, size, 4), 'f4'); out[..., :3] = rgb(np.array(tones[0], 'f4')[None, None])[0, 0]
    for t in range(TILES):
        L = np.zeros((H, W), 'f4'); A = np.zeros((H, W), 'f4')
        for s in range(dense + rng.integers(-2, 3)):
            im = Image.new('L', (W * q // 2, H * q // 2)); d = ImageDraw.Draw(im); w, h = im.size; x0 = rng.uniform(.12, .88); x1 = np.clip(x0 + rng.normal(0, .16), .05, .95); bow = rng.normal(0, .10); ln = rng.uniform(.62, .98); th = rng.uniform(.032, .058) * w; n = 14; y = np.linspace(0, 1, n); xs = (x0 + (x1 - x0) * y ** 1.4 + bow * np.sin(np.pi * y)) * w
            for i in range(n - 1): d.line([(xs[i], y[i] * ln * h), (xs[i + 1], y[i + 1] * ln * h)], fill=255, width=max(1, int(th * (1 - .82 * y[i] ** 1.5))))
            a = np.asarray(im.resize((W, H), Image.BOX), 'f4') / 255; v = rng.uniform(-.045, .05); L = L * (1 - a) + v * a; A = 1 - (1 - A) * (1 - a)
        yy = np.linspace(0, 1, H)[:, None]; c = np.repeat(np.repeat(np.array(tones[t], 'f4')[None, None], H, 0), W, 1).copy(); c[..., 0] += L - .06 * (1 - yy) ** 3 + .03 * yy
        out[:H, t * W:(t + 1) * W, :3] = rgb(np.maximum(c, [0.02, -1, -1])); out[:H, t * W:(t + 1) * W, 3] = A * 255
    if own is not None: h = size - H; o = np.asarray(own.resize((size, h), Image.LANCZOS), 'f4'); out[H:] = o
    return Image.fromarray(np.clip(out, 0, 255).astype('u1'), 'RGBA')

def at(mask):
    """A painted mask as a chance to plant there."""
    return lambda uv, p: mask[np.clip(((1 - uv[:, 1]) * S).astype(int), 0, S - 1), np.clip((uv[:, 0] * S).astype(int), 0, S - 1)] ** 1.5
def browway(p, n): x = np.abs(p[:, 0:1]); return np.concatenate([np.sign(p[:, 0:1]) * np.clip((x - .008) / .014, .15, 1.2), 0 * x, .8 - np.clip((x - .012) / .02, 0, 1.25)], 1)

class Tufts:
    """Little cards of strands planted on the skin."""
    def __init__(s, m, seed): s.m = m; s.rng = np.random.default_rng(seed); s.P = []; s.T = []; s.U = []; s.W = []; s.N = []
    def plant(s, count, mask, direction, length, width=.0065, lift=25, droop=.35, tiles=range(TILES), sink=.0012, face=.35, segs=2):
        """mask(uv, p) -> 0..1 chance; direction(p, n) -> way the hair runs; length(p) metres; lift degrees off the skin; droop bends to gravity."""
        m, rng = s.m, s.rng; k = np.where(m.of('g_head'))[0]; a, b, c = (m.co[m.tri[k, i]] for i in range(3)); ar = np.linalg.norm(np.cross(b - a, c - a), axis=1); got = 0; tiles = np.array(list(tiles))
        cu = m.uv[k].mean(1); keep = mask(cu, (a + b + c) / 3) > .002; near = np.zeros(len(k), bool)
        near[keep] = True; ar = np.where(near | (ar > 4e-4), ar, 0); ar = ar / ar.sum()
        for _ in range(60):
            if got >= count: break
            f = rng.choice(len(k), 4000, p=ar); r1, r2 = np.sqrt(rng.random(4000)), rng.random(4000); B = np.stack([1 - r1, r1 * (1 - r2), r1 * r2], -1); t = m.tri[k[f]]; p = (m.co[t] * B[..., None]).sum(1); uv = (m.uv[k[f]] * B[..., None]).sum(1); ok = rng.random(4000) < mask(uv, p)
            idx = np.where(ok)[0][:count - got]; got += len(idx)
            if not len(idx): continue
            p, t, B = p[idx], t[idx], B[idx]; n = unit((m.vn[t] * B[..., None]).sum(1)); w = (m.w[t] * B[..., None]).sum(1); d = direction(p, n); d = d - (d * n).sum(1, keepdims=True) * n; d = unit(unit(d) + rng.normal(0, .14, d.shape)); d = unit(d - (d * n).sum(1, keepdims=True) * n); L = length(p) * rng.uniform(.75, 1.2, len(p)); side = np.cross(d, n); tw = rng.normal(0, .5, len(p))[:, None]; side = unit(side + n * tw)
            la = np.radians(lift) * rng.uniform(.6, 1.4, len(p)); wd = width * rng.uniform(.75, 1.25, len(p)); tl = rng.choice(tiles, len(p)); q = p - n * sink; dv = d * np.cos(la)[:, None] + n * np.sin(la)[:, None]
            rows = []
            for g in range(segs + 1): rows.append(q); q = q + dv * (L / segs)[:, None]; dv = unit(dv + np.array([0, 0, -1]) * droop * 1.0 - n * .25 * droop)
            for i in range(len(p)):
                for g, qq in enumerate(rows):
                    ww = wd[i] * (1 - .35 * g / segs)
                    s.P.append(np.stack([qq[i] - side[i] * ww / 2, qq[i] + side[i] * ww / 2])); u0 = tl[i] / TILES; s.U.append([[u0 + .004, 1 - TH * (g / segs) - .002], [u0 + 1 / TILES - .004, 1 - TH * (g / segs) - .002]]); s.W.append(np.stack([w[i]] * 2)); up = unit(n[i] + face * unit(dv[i]) * (g / segs) + rng.normal(0, .06, 3)); s.N.append(np.stack([up, up]))
                b0 = s.nv
                for g in range(segs): r = b0 + g * 2; s.T += [(r, r + 1, r + 3), (r, r + 3, r + 2)]
                s.nv += (segs + 1) * 2
        return s
    nv = 0
    def join(s, o, mat):
        if s.nv: add_part(o, 'pelo', np.concatenate(s.P), s.T, np.concatenate(s.U), np.concatenate(s.W), np.concatenate(s.N), mat)

# ---------------------------------------------------------------- packing
def pack(m, name, maps, scale, size, warp=None, res=512, pad=3):
    """Lay the islands of a part out again, each at its own scale (scale(points, uv box) -> factor), and move its maps along.
    maps: {key: (HxWx3 array, output size)}; returns new per-loop uv for the part and the packed maps."""
    k = np.where(m.of(name))[0]; uv = m.uv[k]; im = Image.new('L', (res, res)); d = ImageDraw.Draw(im)
    for t in uv: q = [(x * res, (1 - y) * res) for x, y in t]; d.polygon(q, fill=255, outline=255)
    lb, n = nd.label(np.asarray(im) > 0, np.ones((3, 3))); c = uv.mean(1); L = lb[np.clip(((1 - c[:, 1]) * res).astype(int), 0, res - 1), np.clip((c[:, 0] * res).astype(int), 0, res - 1)]; near = nd.distance_transform_edt(lb == 0, return_distances=False, return_indices=True); lab_ = lb[near[0], near[1]]
    I = []
    for i in range(1, n + 1):
        f = L == i
        if not f.any(): continue
        a, b = uv[f].reshape(-1, 2).min(0), uv[f].reshape(-1, 2).max(0); s = scale(m.co[m.tri[k[f]]].reshape(-1, 3), a, b, m.w[m.tri[k[f]].ravel()]); I.append([i, f, a, b, s])
    gut = pad / 1024
    def shelves(z):
        x = y = h = 0; out = {}
        for i, f, a, b, s in sorted(I, key=lambda q: -(q[3][1] - q[2][1]) * q[4]):
            w, t = (b - a) * s * z + 2 * gut
            if w > 1: return None
            done = False
            for sh in shelf:      # first shelf with room, else a new one
                if sh[2] >= t and sh[0] + w <= 1: out[i] = (sh[0], sh[1]); sh[0] += w; done = True; break
            if not done:
                yy = shelf[-1][1] + shelf[-1][2] if shelf else 0
                if yy + t > 1: return None
                out[i] = (0, yy); shelf.append([w, yy, t])
        return out
    z = 3.0; pos = None
    while pos is None: shelf = []; z *= .985; pos = shelves(z)
    new = np.zeros_like(uv); out = {key: np.zeros((o * 2, o * 2, 3), 'f4') for key, (_, o) in maps.items()}; filt = {}
    for key, (a, o) in maps.items(): filt[key] = blur(a.astype('f4'), max(0, .35 * a.shape[0] / (o * 2 * z) - .3)) if a.shape[0] / (o * 2) > 1 else a.astype('f4')
    for i, f, a, b, s in I:
        px, py = pos[i]; q = s * z; W = warp(a, b) if warp else None; t = (uv[f] - a) / (b - a)
        if W: t = np.stack([np.interp(t[..., 0], W[0], W[1]), np.interp(t[..., 1], W[2], W[3])], -1)
        new[f] = t * (b - a) * q + np.array([px, py]) + gut
        for key, (img, o) in maps.items():
            o2 = o * 2; x0, y0 = int(px * o2), int(py * o2); w, h = np.ceil(((b - a) * q + 2 * gut) * o2).astype(int) + 1; X, Y = np.meshgrid(np.arange(x0, min(o2, x0 + w)), np.arange(y0, min(o2, y0 + h))); tx = ((X + .5) / o2 - px - gut) / ((b - a)[0] * q); ty = ((Y + .5) / o2 - py - gut) / ((b - a)[1] * q)
            if W: tx = np.interp(tx, W[1], W[0]) + np.minimum(tx, 0) + np.maximum(tx - 1, 0); ty = np.interp(ty, W[3], W[2]) + np.minimum(ty, 0) + np.maximum(ty - 1, 0)
            u, v = a[0] + tx * (b - a)[0], a[1] + ty * (b - a)[1]; H = img.shape[0]; cx, cy = u * H - .5, (1 - v) * H - .5; li = lab_[np.clip(((1 - v) * res).astype(int), 0, res - 1), np.clip((u * res).astype(int), 0, res - 1)]; sel = li == i
            for ch in range(3): e = out[key][..., ch]; e[o2 - 1 - Y[sel], X[sel]] = nd.map_coordinates(filt[key][..., ch], [cy[sel], cx[sel]], order=1, mode='nearest')
            on.setdefault(key, np.zeros((o2, o2), bool))[o2 - 1 - Y[sel], X[sel]] = True
    res_ = {}
    for key, (a, o) in maps.items(): nn = nd.distance_transform_edt(~on[key], return_distances=False, return_indices=True); q = out[key][nn[0], nn[1]]; res_[key] = np.clip(q.reshape(o, 2, o, 2, 3).mean((1, 3)) + .5, 0, 255).astype('u1')
    on.clear(); return k, new, res_
on = {}

# ---------------------------------------------------------------- materials
def material(name, tmp, color, normal=None, gloss=None, rough=.9, alpha=False):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); b = nt.nodes.new('ShaderNodeBsdfPrincipled'); o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(b.outputs[0], o.inputs[0]); b.inputs['Roughness'].default_value = rough
    def tex(im, tag, data=False):
        p = os.path.join(tmp, f'{name}_{tag}.png'); (im if isinstance(im, Image.Image) else Image.fromarray(im)).save(p); i = bpy.data.images.load(p); i.name = f'{name}_{tag}'; t = nt.nodes.new('ShaderNodeTexImage'); t.image = i
        if data: i.colorspace_settings.name = 'Non-Color'
        return t
    t = tex(color, 'color'); nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if alpha: nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    if normal is not None: t = tex(normal, 'normal', True); n = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t.outputs['Color'], n.inputs['Color']); nt.links.new(n.outputs['Normal'], b.inputs['Normal'])
    if gloss is not None: t = tex(gloss, 'gloss', True); s = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(t.outputs['Color'], s.inputs[0]); nt.links.new(s.outputs[1], b.inputs['Roughness'])
    return m

# ---------------------------------------------------------------- skin
class Ctx: pass
def bones(arm): return {b.name[6:]: np.array(b.head_local, 'f4') for b in arm.data.bones}
def ball(P, c, r): return np.exp(-((P - c) ** 2).sum(-1) / (r * r))
EYES = [(.36, .24), (.485, .24), (.485, .325), (.36, .325)]      # texture box round one eye socket; the other is its mirror image

def skintone(L, m, tone, ref, keep=.45, spread=1., wide=70):
    """Bring skin to `tone` (OKLab): photographic light is flattened to `keep` of itself, pores and veins stay. m: where it is skin, ref: where to read its present mean."""
    mean = (L * (ref * m)[..., None]).sum((0, 1)) / (ref * m).sum(); low = mblur(L, m + 1e-3, wide); d = L - low; n = tone + d * np.array([spread, 1.1, 1.0]) + (low - mean) * np.array([keep, .75, .6]); return L + (n - L) * m[..., None]

def weather(L, P, J, m, age, seed, flush=1., tan=1.):
    """Life on the skin. age 0..1; zones: yellower brow, red nose, cheeks and ears, greyer jaw; blotches, broken veins, sun and age spots. Masked by m."""
    A = lambda dl, da, db, w: L.__iadd__(np.array([dl, da, db], 'f4') * (w * m)[..., None])
    nose, cl, cr = J['MNose'], J['LCheek'], J['RCheek']; eye = (J['LEye'] + J['REye']) / 2
    A(-.012, .017 * flush, .000, ball(P, nose + [0, -.012, -.012], .024)); A(-.012, .014 * flush, .002, ball(P, cl + [.004, -.01, .006], .032) + ball(P, cr + [-.004, -.01, .006], .032))
    ear = smooth(.066, .080, np.abs(P[..., 0])) * smooth(.05, .02, np.abs(P[..., 2] - eye[2] + .01)); A(-.015, .020 * flush, .004, ear)
    A(-.010 * tan, .006, .008 * tan, smooth(eye[2] + .025, eye[2] + .07, P[..., 2]))      # brow and scalp take the sun
    A(-.018, .012 * flush, .006, smooth(J['Neck'][2] + .05, J['Neck'][2] - .02, P[..., 2]) * smooth(.03, -.02, P[..., 1] - J['Neck'][1] + .02))      # red V of the neck
    b = noise(P, 38, seed, 3) - .5; c = noise(P, 95, seed + 9, 3) - .5; A(0, .05 * (.5 + age), .012, b); A(-.10 * (.35 + .65 * age), .02, .02, b * .5 + c * .5)
    f = noise(P, 700, seed + 21, 2) - .5; A(.055, .0, .0, f)
    if age > .3:
        a = (age - .3) / .7; top = smooth(-.04, .06, P[..., 2] - eye[2]); A(-.075, .010, .022, spots(P, 90, .22 + .16 * a, seed) * a * (.35 + .65 * top)); A(-.05, .008, .016, spots(P, 210, .26, seed + 5) * a * .8)
        v = np.abs(noise(P, 190, seed + 31, 2) - .5); A(-.02, .035 * flush, .004, (1 - smooth(.0, .035, v)) * a * (ball(P, cl, .030) + ball(P, cr, .030) + 1.2 * ball(P, nose + [0, -.01, -.01], .02)))

def wrinkle(lines, width, depth, size=S):
    """Creases as a height map. lines: polylines in texture units, each mirrored too when it starts with 'm'."""
    h = np.zeros((size, size), 'f4')
    for ln in lines:
        mm = ln[0] == 'm'; p = ln[1:] if mm else ln; q = np.array(p, 'f4'); t = np.linspace(0, len(q) - 1, 40); xy = np.stack([np.interp(t, np.arange(len(q)), q[:, 0]), np.interp(t, np.arange(len(q)), q[:, 1])], -1); xy = nd.gaussian_filter1d(xy, 3, axis=0, mode='nearest')
        for z in ((xy, np.stack([1 - xy[:, 0], xy[:, 1]], -1)) if mm else (xy,)):
            im = Image.new('L', (size, size)); d = ImageDraw.Draw(im); n = len(z)
            for i in range(n - 1): k = np.sin(np.pi * (i + .5) / (n - 1)) ** .6; d.line([tuple(z[i] * size), tuple(z[i + 1] * size)], fill=int(255 * k), width=max(1, int(width * k)))
            h = np.maximum(h, np.asarray(im, 'f4') / 255)
    return -depth * nd.gaussian_filter(h, width * .45)

def eyes(L, iris, S=S, white=(.86, .004, .012)):
    """Repaint the one eye both eyeballs share: iris in the family's brown, a ring round it, a white that is not white."""
    cx, cy, r = .2625 * S, .9325 * S, .0205 * S; Y, X = np.mgrid[0:S, 0:S].astype('f4'); s = np.s_[int(cy - 5 * r):int(min(S, cy + 5 * r)), int(cx - 5 * r):int(cx + 5 * r)]; x, y = X[s] - cx, Y[s] - cy; d = np.hypot(x, y) / r; a = np.arctan2(y, x); q = L[s]; ph = np.sin(a * 31 + 3 * np.sin(a * 5)) * .5 + np.sin(a * 53 + 1.7) * .5
    ir = np.array(iris, 'f4') + np.stack([.045 * ph * smooth(.35, .7, d) + .07 * smooth(.95, .5, d) * smooth(.34, .5, d) - .10 * smooth(.78, 1.0, d), .010 * smooth(.9, .45, d), .022 * smooth(.9, .45, d)], -1); ir[..., 0] -= .04 * smooth(.2, -.9, y / r)      # shade of the upper lid
    pu = smooth(.40, .34, d)[..., None]; ir = ir * (1 - pu) + np.array([.10, 0, 0]) * pu; w = smooth(1.04, .94, d)[..., None]; wh = q.copy(); far = smooth(1., 1.6, d) * smooth(3.6, 2.2, d); wh[..., 0] = wh[..., 0] * (1 - far * .5) + (white[0] - .03 * (d - 1)) * far * .5; q[:] = wh * (1 - w) + ir * w
    return L

def cloth(N, k=.5, wide=7):
    """Light a fold keeps from above, read from the normal map: soft multiplier of luminance (OKLab L offset)."""
    n = N.astype('f4') / 127.5 - 1; g = blur(n[..., 1], wide); e = blur(np.gradient(n[..., 0], axis=1) - np.gradient(n[..., 1], axis=0), wide * .8); return np.clip(k * .10 * g - k * 1.6 * e, -.10, .06).astype('f4')

def armhair(L, P, m, W, J, tone, seed, count=2600):
    """Dark hairs along the outer forearm and the back of the hand, drawn thin on the map (they run down the arm: down the texture)."""
    rng = np.random.default_rng(seed); im = Image.new('L', (S, S)); d = ImageDraw.Draw(im); ys, xs = np.where(m[::4, ::4] > .5); n = 0
    for i in rng.integers(0, len(ys), count * 6):
        y, x = ys[i] * 4, xs[i] * 4
        if rng.random() > W[y, x]: continue
        a = rng.normal(0, .35) + (.5 if (x // 90) % 2 else -.3); l = rng.uniform(10, 24); pts = [(x + math.sin(a * (1 + t)) * l * t, y + math.cos(a) * l * t) for t in (0, .35, .7, 1)]; d.line(pts, fill=int(rng.uniform(50, 150)), width=1); n += 1
        if n > count: break
    w = nd.gaussian_filter(np.asarray(im, 'f4') / 255, .5); return L + (np.array(tone, 'f4') - L) * w[..., None]

def arms(c, L, m, age, seed, hair=(.24, .008, .015), count=2800):
    P, J = c.P, c.J; b = noise(P, 34, seed, 3) - .5; L = L.copy(); L += np.stack([-.05 * b, .045 * b, .01 * b], -1) * m[..., None]; L += np.array([-.075, .010, .022]) * (spots(P, 85, .20, seed) * age * m)[..., None] + np.array([-.05, .008, .016]) * (spots(P, 190, .3, seed + 2) * age * m)[..., None]
    kn = c.R.get(sum((c.m.w[:, c.m.groups.index(f'Bip01 {s} Finger{k}1')] for s in 'LR' for k in range(1, 5)), 0 * c.m.w[:, 0])); L += np.array([-.02, .016, .0]) * (kn * m)[..., None]
    return armhair(L, P, m, np.clip(c.R.get(c.m.weight('Forearm')) * 1.0 + .10 * c.hand_w, 0, 1), J, hair, seed, count)

# ---------------------------------------------------------------- hats
def headmesh(m): v = m.of('g_head'); return BVHTree.FromPolygons([tuple(c) for c in m.co.tolist()], [tuple(t) for t in m.tri[v].tolist()])
def ring(bvh, c, up, fwd, n, level, gap, reach=.3):
    """Outline of the head cut by a tilted plane at `level` above c, pushed out by gap: n points, starting at the front, going to his left."""
    left = up.cross(fwd).normalized(); o = []
    for i in range(n):
        a = 2 * math.pi * i / n; d = fwd * math.cos(a) + left * math.sin(a); p = c + up * level; h = bvh.ray_cast(p + d * reach, -d); o.append((h[0] + d * gap) if h[0] is not None else None)
    ok = [i for i, x in enumerate(o) if x is not None]; o = [x if x is not None else o[min(ok, key=lambda j: min(abs(j - i), n - abs(j - i)))] for i, x in enumerate(o)]; a = np.array(o); k = np.fft.fft(a, axis=0); f = np.abs(np.fft.fftfreq(n) * n); k[f > 7] = 0; return np.real(np.fft.ifft(k, axis=0)), left       # the hair's bumps smoothed away
def lathe(rows, uvs):
    """Rows of closed rings (n points each) to a mesh with a uv seam at the back."""
    n = rows[0].shape[0]; co = np.concatenate([np.concatenate([np.roll(r, n // 2, 0), np.roll(r, n // 2, 0)[:1]]) for r in rows]); tri = []; uv = []
    for j, v in enumerate(uvs): uv += [(i / n, v) for i in range(n + 1)]
    for j in range(len(rows) - 1):
        for i in range(n): a = j * (n + 1) + i; b, c, d = a + 1, a + n + 1, a + n + 2; tri += [(a, b, d), (a, d, c)]
    return co, np.array(tri), np.array(uv)
def shade_normals(co, tri):
    f = np.cross(co[tri[:, 1]] - co[tri[:, 0]], co[tri[:, 2]] - co[tri[:, 0]]); vn = np.zeros_like(co)
    for i in range(3): np.add.at(vn, tri[:, i], f)
    k = np.round(co, 6); _, inv = np.unique(k, axis=0, return_inverse=True); inv = inv.ravel(); s = np.zeros((inv.max() + 1, 3)); np.add.at(s, inv, vn); return unit(s[inv])
def onhead(o, n): w = np.zeros((n, len(o.vertex_groups)), 'f4'); w[:, [g.name for g in o.vertex_groups].index('Bip01 Head')] = 1; return w
def uncover(o, test, names=('g_head', 'g_opacity')):
    """Drop what a hat hides, so nothing can poke through it: faces of those parts whose every corner passes test(co)."""
    bm = bmesh.new(); bm.from_mesh(o.data); ns = [x.name for x in o.data.materials]; bmesh.ops.delete(bm, geom=[f for f in bm.faces if ns[f.material_index] in names and all(test(v.co) for v in f.verts)], context='FACES'); bm.to_mesh(o.data); bm.free(); o.data.update()

def strip(o, J, body, test, drop=.06, reach=.11, shell=False):
    """Delete the body's own bits round the neck (a stub of skin, a collar) by the colour of its map: test(OKLab) -> gone."""
    a = lab(src(body, 'body_color')); me = o.data; bi = [m.name for m in me.materials].index('g_body'); n = J['Neck']; bm = bmesh.new(); bm.from_mesh(me); ul = bm.loops.layers.uv.active; kill = []
    for f in bm.faces:
        if f.material_index != bi: continue
        q = f.calc_center_median(); u = sum((l[ul].uv for l in f.loops), Vector((0, 0))) / len(f.loops)
        if q.z > n[2] - drop and np.hypot(q.x - n[0], q.y - n[1]) < reach and test(a[min(S - 1, max(0, int((1 - u.y) * S))), min(S - 1, max(0, int(u.x * S)))]): kill.append(f)
    if shell:      # the whole loose shell the found faces belong to, if it is a small one
        seen, st = set(kill), list(kill)
        while st:
            for e in st.pop().edges:
                for f in e.link_faces:
                    if f not in seen: seen.add(f); st.append(f)
        print('shell', len(kill), len(seen), sorted((round(f.calc_center_median().z - n[2], 3) for f in seen))[::max(1, len(seen) // 8)])
        if len(seen) < 700: kill = list(seen)
    print('strip', len(kill)); bmesh.ops.delete(bm, geom=kill, context='FACES'); bm.to_mesh(me); bm.free()
def bareskin(c): return c[1] > .026 and c[0] > .35 and c[1] < .12

def resize(c, m, root, f=1., move=(0, 0, 0)):
    """Scales a limb (the joint `root` and all it carries) about its own joint and shifts it: skin by its weights, bones with it."""
    arm, J = c.arm, c.J; b0 = arm.data.bones['Bip01 ' + root]; names = [b0.name] + [b.name for b in b0.children_recursive]; pv = J[root].copy(); w = np.clip(sum(m.w[:, m.groups.index(n)] for n in names if n in m.groups), 0, 1)[:, None]; mv = np.array(move, 'f4')
    m.co += w * ((m.co - pv) * (f - 1) + mv); bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='EDIT')
    for b in arm.data.edit_bones: b.use_connect = False
    for n in names: b = arm.data.edit_bones[n]; g = lambda p: Vector((pv + (np.array(p) - pv) * f + mv).tolist()); h, t = g(b.head), g(b.tail); b.head = h; b.tail = t
    bpy.ops.object.mode_set(mode='OBJECT'); J.update(bones(arm))

# ---------------------------------------------------------------- the whole man
def hombre(spec):
    g = spec.get
    def mesh(o, arm, parts):
        tmp = os.path.join('/tmp', 'hombres_' + spec['id']); os.makedirs(tmp, exist_ok=True); me = o.data; J = bones(arm); c = Ctx(); c.o, c.arm, c.J, c.tmp = o, arm, J, tmp
        # expression: the source's shape keys, by vertex number
        m = Mesh(o); oid = np.empty(len(me.vertices), 'i4'); me.attributes['oid'].data.foreach_get('value', oid); hv = m.verts('g_head') | (m.verts('g_opacity') if 'g_opacity' in m.names else False); K = deltas(spec['head'], list(spec['face']))
        for k, w in spec['face'].items(): m.co[hv] += w * K[k][oid[hv]]
        m.put()
        if g('pre'): g('pre')(o, J)
        if g('neck', True): neck(o, arm, **g('neckfit', {}))
        for r in g('refine', [('g_head', .013, .8)]): refine(o, *r)
        if g('shape'): m = Mesh(o); g('shape')(m, J, c); m.put()
        m = c.m = Mesh(o); me = o.data; hr = Raster(m, 'g_head'); br = Raster(m, 'g_body')
        # the avatar's own hair cards wound outward: a card facing in is lit as if from inside the skull
        if 'g_opacity' in m.names:
            ce = Vector(((J['LEye'] + J['REye']) / 2 + np.array([0, .085, .02])).tolist()); oi = m.names.index('g_opacity'); bm = bmesh.new(); bm.from_mesh(me); bm.normal_update(); bmesh.ops.reverse_faces(bm, faces=[f for f in bm.faces if f.material_index == oi and f.normal.dot(f.calc_center_median() - ce) < 0]); bm.to_mesh(me); bm.free(); me.update(); m = c.m = Mesh(o); me = o.data
        # head maps
        L = lab(src(spec['head'], 'head_color')); N = np.asarray(src(spec['head'], 'head_normal')); G = np.asarray(src(spec['head'], 'head_specular'), 'f4').mean(-1); c.P, c.R = hr.get(m.co), hr; c.L, c.N, c.G = L, N.copy(), G
        old = hr.on & (c.P[..., 2] < 9); s = np.asarray(nd.distance_transform_edt(~nd.binary_erosion(L[..., 0] > .12, iterations=6), return_distances=False, return_indices=True)); c.L = L[s[0], s[1]]; ex = np.zeros(len(me.vertices), 'f4')
        if 'ext' in me.attributes: me.attributes['ext'].data.foreach_get('value', ex)
        c.ext = np.maximum(hr.get(ex), smooth(4, 14, nd.distance_transform_edt(~hr.on))); soft = mblur(c.L, ((c.ext < .02) & (c.L[..., 0] > .45)).astype('f4'), 34); rim = smooth(60, 30, nd.distance_transform_edt(~((c.ext > .02) & hr.on))) * smooth(.02, .06, soft[..., 0] - c.L[..., 0]); w = blur(np.maximum(smooth(.0, .5, c.ext), rim), 5)[..., None];      # the collar's shadow painted on the source's neck goes too
        c.L = c.L * (1 - w) + (soft + .06 * (noise(c.P, 420, 3, 3)[..., None] - .5) * np.array([1, .1, .1])) * w; c.N = (c.N * (1 - w) + np.array([128, 128, 255]) * w).astype('u1'); spec['head_tex'](c); hl, hn, hg = c.L, c.N, c.G
        L = lab(src(spec['body'], 'body_color')); c.P, c.R = br.get(m.co), br; c.L, c.N, c.G = L, np.asarray(src(spec['body'], 'body_normal')).copy(), np.asarray(src(spec['body'], 'body_specular'), 'f4').mean(-1); c.arm_w = br.get(m.weight('Forearm', 'Hand', 'Finger', 'UpperArm')); c.hand_w = br.get(m.weight('Hand', 'Finger')); c.leg_w = br.get(m.weight('Thigh', 'Calf', 'Foot', 'Toe', 'Pelvis')); spec['body_tex'](c); bl, bn, bg = c.L, c.N, c.G
        # hair and hat (cards take their skin from the finished head)
        own = src(spec['head'], 'opacity_color') if 'g_opacity' in m.names else None; opa = strandmap(spec['tones'], 3, g('own', lambda i: i)(own) if own is not None else None); om = material('g_opacity', tmp, opa, alpha=True, rough=.55)
        if own is not None:      # the avatar's own cards move to the lower part of the shared map
            uv = me.uv_layers.active.data; oi = m.names.index('g_opacity')
            for p in me.polygons:
                if p.material_index == oi:
                    for l in p.loop_indices: uv[l].uv = (uv[l].uv[0], uv[l].uv[1] * (1 - TH - 1 / 1024))
            m = c.m = Mesh(o)
        T = Tufts(m, spec.get('seed', 1)); g('hair', lambda c, T: None)(c, T)
        # packing: more pixels where people look
        E = {}; zone = g('zone', {})
        def hs(p, a, b, w): return 1.0 if b[1] - a[1] > .3 else zone.get('eye', .75)
        warp = lambda a, b: (np.array([0, .30, .36, .64, .70, 1]), np.array([0, .17, .235, .765, .83, 1]), np.array([0, .22, .30, .74, .82, 1]), np.array([0, .13, .20, .83, .90, 1])) if b[1] - a[1] > .3 else None
        def bs(p, a, b, w):
            zz = p[:, 2].mean(); return zone.get('feet', .35) if zz < .22 else zone.get('legs', .6) if zz < J['Pelvis'][2] - .12 else 1.
        hk, hu, H = pack(m, 'g_head', {'color': (rgb(hl), 1024), 'normal': (hn, 1024), 'gloss': (np.repeat(np.clip(hg, 0, 255)[..., None], 3, -1), 512)}, hs, 1024, warp)
        bk, bu, Bm = pack(m, 'g_body', {'color': (rgb(bl), 1024), 'normal': (bn, g('bn', 512)), 'gloss': (np.repeat(np.clip(bg, 0, 255)[..., None], 3, -1), 256)}, bs, 1024)
        uv = me.uv_layers.active.data
        for k, u in ((hk, hu), (bk, bu)):
            for t, q in zip(m.loops[k], u):
                for i in range(3): uv[t[i]].uv = q[i]
        material('g_head', tmp, H['color'], H['normal'], H['gloss']); material('g_body', tmp, Bm['color'], Bm['normal'], Bm['gloss']); c.maps = (H, Bm)
        # normals: smooth, also across doubled vertices; the avatar's own hair cards are shaded like the round head under them
        vn = m.vn.copy(); q = np.round(m.co, 5); _, inv = np.unique(q, axis=0, return_inverse=True); inv = inv.ravel(); sm = np.zeros((inv.max() + 1, 3)); np.add.at(sm, inv, vn); sv = unit(sm)[inv]; vn = np.where(((sv * vn).sum(1) > .5)[:, None], sv, vn)
        if 'g_opacity' in m.names: ov = m.verts('g_opacity') & ~m.verts('g_head'); ce = (J['LEye'] + J['REye']) / 2 + np.array([0, .085, .02]); r = unit(m.co - ce); vn[ov] = unit(np.where((vn[ov] * r[ov]).sum(1, keepdims=True) < 0, -vn[ov], vn[ov]) * .35 + r[ov])
        me.attributes.new('cn', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', vn.astype('f4').ravel())
        T.join(o, om); g('hat', lambda c: None)(c); g('extra', lambda c: None)(c)
        cn = np.empty(len(o.data.vertices) * 3, 'f4'); o.data.attributes['cn'].data.foreach_get('vector', cn); o.data.normals_split_custom_set_from_vertices(unit(cn.reshape(-1, 3)).tolist())
        for a in ('cn', 'oid', 'ext'):
            if a in o.data.attributes: o.data.attributes.remove(o.data.attributes[a])
        parts['body'] = o
    return {'body': av(spec['body']), 'head': av(spec['head']), 'drop': spec.get('drop', ()), 'px': {'head': 64, 'body': 64, 'opacity': 64, 'normal': 64}, 'q': spec.get('q', 84), 'mesh': mesh}
