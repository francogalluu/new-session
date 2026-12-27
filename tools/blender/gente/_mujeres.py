"""Shared tools for the recipes of the women and the boy (vieja, abuela, caro, primo): sculpting on the avatar's mesh, painting on its maps,
hair cards, skin matching. Everything works on numpy arrays; pictures are float RGB 0..1 (sRGB) at the size of the source map (2048)."""
import bpy, bmesh, os, glob, math, tempfile
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter as gf, map_coordinates, distance_transform_edt
from scipy.interpolate import RBFInterpolator, LinearNDInterpolator
from scipy.spatial import cKDTree
RB = os.environ.get('RB', '/root/w/rocketbox-src/Assets/Avatars')
MH = os.environ.get('MHSKIN', '/root/w/lab_m/mhdeb/usr/share/makehuman/data/skins/textures')      # MakeHuman 1.1.1 data (CC0), from Ubuntu's makehuman-data package

# ---------------------------------------------------------------- pictures
def arr(im): return np.asarray(im.convert('RGB')).astype(np.float32) / 255
def img(a): return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
def lum(a): return a[..., 0] * 0.30 + a[..., 1] * 0.59 + a[..., 2] * 0.11
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, m): m = m[..., None] if np.ndim(m) == 2 and np.ndim(a) == 3 else m; return a * (1 - m) + b * m
def blur(a, s): return gf(a, (s, s) + (0,) * (np.ndim(a) - 2))
def mblur(a, m, s): w = gf(m, s); return blur(a * (m[..., None] if a.ndim == 3 else m), s) / np.maximum(w, 1e-4)[..., None if a.ndim == 3 else slice(None)]
_M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], np.float32)
_M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.4072456500, -0.4331483110]], np.float32)
def lin(a): return np.where(a <= 0.04045, a / 12.92, ((np.maximum(a, 0) + 0.055) / 1.055) ** 2.4)
def srgb(a): a = np.maximum(a, 0); return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)
def lab(a): return np.cbrt(np.maximum(lin(a) @ _M1.T, 0)) @ _M2.T
def unlab(L): return srgb(((L @ np.linalg.inv(_M2).T) ** 3) @ np.linalg.inv(_M1).T).astype(np.float32)
def stats(a, m): L = lab(a[m]); return L.mean(0), L.std(0)
def retone(a, m, dst, spread=0.6, keep=1.0):
    """Move the pixels of mask m (soft, 0..1) so that their mean colour in OKLab becomes dst = (mean, std); detail is kept, its spread eased toward the target's."""
    h = m > 0.6; mu, sd = stats(a, h); k = np.clip(dst[1] / np.maximum(sd, 1e-4), 0.35, 1.8) ** spread; L = lab(a); return mix(a, np.clip(unlab((L - mu) * k * keep + dst[0]), 0, 1), m)
def noise(shape, cell, seed=0, octaves=1):
    out = 0; amp = 1; tot = 0
    for o in range(octaves):
        c = cell / 2 ** o; r = np.random.default_rng(seed + o); g = r.random((int(shape[0] / c) + 4, int(shape[1] / c) + 4)); yy, xx = np.mgrid[0:shape[0], 0:shape[1]]; out = out + amp * map_coordinates(g, [yy / c + 1, xx / c + 1], order=3 if c > 3 else 1, mode='reflect'); tot += amp; amp *= 0.55
    return (out / tot).astype(np.float32)
def cells(shape, cell, seed=0, sx=1.0):
    """Skin's own net of fine furrows: 0 on the lines between cells, 1 inside."""
    r = np.random.default_rng(seed); n = int(shape[0] * shape[1] / cell ** 2 * sx); p = r.random((n, 2)) * [shape[0], shape[1] * sx]; yy, xx = np.mgrid[0:shape[0], 0:shape[1]]; q = np.stack([yy.ravel(), xx.ravel() * sx], 1); d, _ = cKDTree(p).query(q, k=2, workers=2); return np.clip((d[:, 1] - d[:, 0]) / cell, 0, 1).reshape(shape).astype(np.float32)
def lines(shape, paths, blurpx=1.6, ss=1):
    """Sum of soft strokes. path: (points, width px, value) or a list of points with the width easing to nothing at both ends."""
    out = np.zeros(shape, np.float32)
    im = Image.new('L', (shape[1] * ss, shape[0] * ss), 0); d = ImageDraw.Draw(im)
    for pts, wd, v in paths:
        P = curve(pts, 24); n = len(P)
        for i in range(n - 1):
            t = i / (n - 1); e = math.sin(math.pi * min(1, max(0, 0.06 + 0.88 * t))) ** 0.6; w = max(1, int(round(wd * ss * e))); x = int(255 * v * (0.35 + 0.65 * e)); a, b = P[i] * ss, P[i + 1] * ss
            d.line([tuple(a), tuple(b)], fill=x, width=w)
    a = np.asarray(im.resize((shape[1], shape[0]), Image.BOX)).astype(np.float32) / 255; return gf(a, blurpx) if blurpx else a
def curve(pts, n):
    """Catmull-Rom through pts, n steps a span in all."""
    p = np.asarray(pts, float); p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); out = []; m = len(p) - 3; k = max(2, n // m)
    for i in range(m):
        a, b, c, d = p[i:i + 4]
        for t in np.linspace(0, 1, k, endpoint=False): out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - 3 * c + d - a) * t ** 3))
    out.append(p[-2]); return np.array(out)
def hnormal(h, k):
    """Height map (px units) to a tangent normal, y up (the Rocketbox maps' convention)."""
    gy, gx = np.gradient(h); n = np.stack([-gx * k, gy * k, np.ones_like(h)], -1); return n / np.linalg.norm(n, axis=-1, keepdims=True)
def addnormal(nm, h, k):
    """Whiteout blend of the map nm (0..1) with a height map."""
    a = nm * 2 - 1; b = hnormal(h, k); n = np.stack([a[..., 0] + b[..., 0], a[..., 1] + b[..., 1], a[..., 2] * b[..., 2]], -1); n[..., 2] = np.maximum(n[..., 2], 0.05); return (n / np.linalg.norm(n, axis=-1, keepdims=True)) * 0.5 + 0.5
def fill(a, bad, s=0):
    """Replace the pixels of `bad` by their nearest good neighbour's colour, then soften inside."""
    i = distance_transform_edt(bad, return_distances=False, return_indices=True); o = a[i[0], i[1]]
    if s: o = np.where(bad[..., None], blur(o, s), o)
    return o
def bleed(rgba, black=0.045):
    """Hair cards: colour under clear pixels and in the black, unpainted middle of a card comes from the nearest painted hair; alpha never reaches 0 (WebP would drop the colour)."""
    a = np.asarray(rgba).astype(np.float32) / 255; bad = (a[..., 3] < 0.55) | (a[..., :3].max(-1) < black); rgb = fill(a[..., :3], bad); return rgb, a[..., 3]
def rgba(rgb, al): return Image.fromarray((np.clip(np.dstack([rgb, np.maximum(al, 3 / 255)]), 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')

# ---------------------------------------------------------------- mesh
def co(me): a = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def setco(me, P): me.vertices.foreach_set('co', np.asarray(P, float).ravel()); me.update()
def bone(arm, n): return np.array(arm.data.bones['Bip01 ' + n].head_local)
def freshnormals(o):
    """Drop the file's own split normals (stale after sculpting) and shade smooth."""
    me = o.data
    for n in ('custom_normal',):
        if n in me.attributes: me.attributes.remove(me.attributes[n])
    for n in ('sharp_edge', 'sharp_face'):
        if n in me.attributes: me.attributes.remove(me.attributes[n])
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.update()
def skirt(o, zmax, step=0.018, rows=2, sink=0.25, sel=None):
    """Carry the open lower edge of the neck and chest skin on under the clothes, following the slope it had, so no gap shows inside a neckline."""
    bm = bmesh.new(); bm.from_mesh(o.data); uvl = bm.loops.layers.uv.active; bm.normal_update()
    for _ in range(rows):
        es = [e for e in bm.edges if e.is_boundary and max(v.co.z for v in e.verts) < zmax and (sel is None or all(sel(v.co) for v in e.verts))]; vs = {v for e in es for v in e.verts}; dr = {}
        for v in vs:
            d = [(v.co - e.other_vert(v).co).normalized() for e in v.link_edges if not e.is_boundary]; t = sum(d, d[0] * 0) if d else v.normal * 0; t = t - v.normal * t.dot(v.normal); dr[v] = (t.normalized() if t.length > 1e-5 else t) - v.normal * sink
        sm = {v: sum([dr[e.other_vert(v)] for e in v.link_edges if e.other_vert(v) in dr], dr[v] * 1.0) for v in vs}; uvw = {}
        for e in es:
            f = e.link_faces[0]
            for l in f.loops: uvw.setdefault((l.vert, f), l[uvl].uv.copy())
        r = bmesh.ops.extrude_edge_only(bm, edges=es); nv = [g for g in r['geom'] if isinstance(g, bmesh.types.BMVert)]; nf = [g for g in r['geom'] if isinstance(g, bmesh.types.BMFace)]; src = {}
        for e in {e for v in nv for e in v.link_edges}:
            a, b = e.verts
            if (a in vs) != (b in vs): src[b if a in vs else a] = a if a in vs else b
        for v in nv: q = src[v]; d = sm[q]; v.co = q.co + (d.normalized() if d.length > 1e-6 else d) * step
        for f in nf:
            nb = [x for e in f.edges for x in e.link_faces if x is not f and x not in nf]; k = nb[0] if nb else None
            for l in f.loops: q = l.vert if l.vert in vs else src.get(l.vert, l.vert); l[uvl].uv = uvw.get((q, k), next((u for (a, _), u in uvw.items() if a == q), l[uvl].uv))
            f.smooth = True
            if k: f.material_index = k.material_index
        bm.normal_update()
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3]); bm.to_mesh(o.data); bm.free()
def easeweights(o, sel, it=8):
    """Average the bone weights of the chosen vertices with their neighbours: loose cloth bends in one curve instead of breaking at the joint."""
    me = o.data; n = len(me.vertices); G = len(o.vertex_groups); W = np.zeros((n, G)); [W.__setitem__((v.index, e.group), e.weight) for v in me.vertices for e in v.groups]; E = np.array([e.vertices[:] for e in me.edges]); P = co(me); k, inv = np.unique(np.round(P, 5), axis=0, return_inverse=True); inv = inv.ravel(); m = len(k); Q = np.zeros((m, G)); c = np.bincount(inv, minlength=m)[:, None]; np.add.at(Q, inv, W); Q /= c; s2 = np.zeros(m, bool); s2[inv[sel]] = True; E = inv[E]
    for _ in range(it): A = np.zeros_like(Q); d = np.zeros(m); np.add.at(A, E[:, 0], Q[E[:, 1]]); np.add.at(A, E[:, 1], Q[E[:, 0]]); np.add.at(d, E.ravel(), 1); A /= np.maximum(d, 1)[:, None]; Q[s2] = 0.4 * Q[s2] + 0.6 * A[s2]
    for i in np.nonzero(s2[inv])[0]:
        q = Q[inv[i]]; top = np.argsort(q)[-4:]; q4 = q[top] / max(q[top].sum(), 1e-9)
        for g in o.vertex_groups: g.remove([int(i)])
        for g, x in zip(top, q4):
            if x > 1e-3: o.vertex_groups[int(g)].add([int(i)], float(x), 'REPLACE')
def matfaces(me, key): ix = [i for i, m in enumerate(me.materials) if key in m.name]; a = np.zeros(len(me.polygons), int); me.polygons.foreach_get('material_index', a); return np.isin(a, ix)
def loops(me):
    uv = np.zeros(len(me.loops) * 2); me.uv_layers[0].data.foreach_get('uv', uv); lv = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', lv); lp = np.concatenate([[p.index] * p.loop_total for p in me.polygons]) if len(me.polygons) else np.zeros(0, int); return uv.reshape(-1, 2), lv, lp
def vertuv(me, key, S=2048):
    """uv in map pixels of every vertex of the material `key` (nan elsewhere)."""
    uv, lv, lp = loops(me); f = matfaces(me, key)[lp]; o = np.full((len(me.vertices), 2), np.nan); o[lv[f]] = np.stack([uv[f, 0] * S, (1 - uv[f, 1]) * S], 1); return o
class At:
    """3D point under a pixel of a material's map (neutral pose)."""
    def __init__(s, me, key, box=None): u = vertuv(me, key); ok = ~np.isnan(u[:, 0]); s.f = LinearNDInterpolator(u[ok], co(me)[ok])
    def __call__(s, x, y): return s.f(np.array([[x, y]], float))[0]
def expression(o, folder, keys):
    """Bake shape keys of <Name>_facial.fbx (same vertex order) into the rest shape. keys: {name: weight}."""
    fx = glob.glob(os.path.join(folder, 'Export', '*_facial.fbx'))[0]; before = set(bpy.data.objects); bpy.ops.import_scene.fbx(filepath=fx, ignore_leaf_bones=False); new = [x for x in bpy.data.objects if x not in before]; m = [x for x in new if x.type == 'MESH' and x.data.shape_keys][0]; bpy.context.view_layer.update(); M = np.array(m.matrix_world)[:3, :3]; kb = m.data.shape_keys.key_blocks; n = len(m.data.vertices); assert n == len(o.data.vertices)
    get = lambda k: (lambda a: (k.data.foreach_get('co', a), a.reshape(-1, 3))[1])(np.zeros(n * 3)); b = get(kb[0]); D = np.zeros((n, 3))
    for k, w in keys.items(): D += w * (get(kb[k]) - b)
    for x in new: bpy.data.objects.remove(x)
    setco(o.data, co(o.data) + D @ M.T); return D @ M.T
def refine(o, sel):
    """Split the chosen faces 1 to 4; new points lie on the curved surface (PN triangles), so outlines get rounder. Weights and uv are interpolated."""
    me = o.data; bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); bm.normal_update(); fs = [bm.faces[i] for i in np.nonzero(sel)[0]]; es = list({e for f in fs for e in f.edges}); mid = {}
    for e in es:
        a, b = e.verts; d = b.co - a.co; m = (a.co + b.co) / 2
        if not e.is_boundary and len(e.link_faces) == 2 and e.calc_face_angle(0) < 1.2: m = m - (a.normal * d.dot(a.normal) - b.normal * d.dot(b.normal)) / 8
        mid[tuple(round(x, 6) for x in (a.co + b.co) / 2)] = m
    old = set(bm.verts); bmesh.ops.subdivide_edges(bm, edges=es, cuts=1, use_grid_fill=True); n = 0
    for v in bm.verts:
        if v not in old:
            k = tuple(round(x, 6) for x in v.co)
            if k in mid: v.co = mid[k]; n += 1
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3]); bm.to_mesh(me); bm.free(); return n
def dropfaces(o, sel):
    bm = bmesh.new(); bm.from_mesh(o.data); bm.faces.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(sel)[0]], context='FACES'); bm.to_mesh(o.data); bm.free()
def faceuv(me, S=2048):
    uv, lv, lp = loops(me); c = np.zeros((len(me.polygons), 2)); n = np.bincount(lp, minlength=len(me.polygons)); np.add.at(c, lp, uv); c /= n[:, None]; return np.stack([c[:, 0] * S, (1 - c[:, 1]) * S], 1)
def vnormals(me): a = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('normal', a) if hasattr(me.vertices, 'foreach_get') else None; return a.reshape(-1, 3)

class Clay:
    """Brushes on the points P (metres, x left of the person, -y front, z up); mirrored in x unless told not to. `m` limits what moves."""
    def __init__(s, P, N, m): s.P = P.copy(); s.N = N; s.m = m.astype(float)
    def _w(s, c, r): c = np.asarray(c, float); r = np.asarray(r, float) * np.ones(3); return np.exp(-(((s.P - c) / r) ** 2).sum(1)) * s.m
    def push(s, c, r, v, mirror=True):
        c = np.asarray(c, float); v = np.asarray(v, float); D = s._w(c, r)[:, None] * v
        if mirror and abs(c[0]) > 1e-4: D = D + s._w(c * [-1, 1, 1], r)[:, None] * (v * [-1, 1, 1])
        s.P += D
    def scale(s, c, r, k, mirror=True):
        """Scale around c by the vector k inside a soft ball r."""
        for q in ([c, np.asarray(c) * [-1, 1, 1]] if mirror and abs(c[0]) > 1e-4 else [c]): q = np.asarray(q, float); s.P += s._w(q, r)[:, None] * (s.P - q) * (np.asarray(k, float) - 1)
    def groove(s, pts, r, d, mirror=True, n=None):
        """Press (d < 0) or raise (d > 0) a soft line along pts, in the direction of the surface normal."""
        P = curve(pts, 24)
        for q in ([P, P * [-1, 1, 1]] if mirror else [P]):
            dist, i = cKDTree(q).query(s.P); t = i / (len(q) - 1); e = np.sin(np.pi * np.clip(0.08 + 0.84 * t, 0, 1)) ** 0.7; s.P += (np.exp(-(dist / r) ** 2) * e * d * s.m)[:, None] * s.N

# ---------------------------------------------------------------- new geometry (tubes, cards, sheets)
class Build:
    """Collects vertices, faces, uv, weights and material names; `into` adds them to an object."""
    def __init__(s): s.v = []; s.f = []; s.uv = []; s.w = []; s.mat = []
    def grid(s, P, UV, w, mat, closed=False):
        """P: rows x cols x 3; UV same x 2 (0..1, v up); w: dict of bone weights or a function(point) -> dict."""
        R, C = P.shape[:2]; b = len(s.v)
        for r in range(R):
            for c in range(C): s.v.append(tuple(P[r, c])); s.w.append(w(P[r, c]) if callable(w) else w)
        for r in range(R - 1):
            for c in range(C - 1 if not closed else C):
                d = (c + 1) % C; q = [b + r * C + c, b + r * C + d, b + (r + 1) * C + d, b + (r + 1) * C + c]; s.f.append(q); s.uv.append([tuple(UV[r, c]), tuple(UV[r, c + 1]), tuple(UV[r + 1, c + 1]), tuple(UV[r + 1, c])]); s.mat.append(mat)
    def tube(s, path, rad, w, mat, sides=6, uvr=((0, 1), (0, 1)), up=(0, 0, 1), closedpath=False, flat=1.0):
        """uvr: ((u0, u1) along, (v0, v1) around)."""
        p = np.asarray(path, float); n = len(p); T = np.gradient(p, axis=0) if not closedpath else np.roll(p, -1, 0) - np.roll(p, 1, 0); T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-12; rad = np.ones(n) * rad; A = np.asarray(up, float); a = A - T[0] * (A @ T[0]); a /= np.linalg.norm(a); fr = []
        for i in range(n): a = a - T[i] * (a @ T[i]); a = a / np.linalg.norm(a); fr.append((a.copy(), np.cross(T[i], a)))
        th = np.linspace(0, 2 * np.pi, sides, endpoint=False); ring = lambda i: p[i] + rad[i] * (np.cos(th)[:, None] * fr[i][0] + flat * np.sin(th)[:, None] * fr[i][1]); idx = list(range(n)) + ([0] if closedpath else []); P = np.array([ring(i) for i in idx]); m = len(idx)
        U = np.zeros((m, sides + 1, 2)); U[..., 0] = uvr[0][0] + (uvr[0][1] - uvr[0][0]) * np.linspace(0, 1, m)[:, None]; U[..., 1] = uvr[1][0] + (uvr[1][1] - uvr[1][0]) * np.linspace(0, 1, sides + 1)[None]; s.grid(P, U, w, mat, closed=True)
    def card(s, path, wdir, width, rect, w, mat='g_opacity', cup=0.0, cols=2):
        """A hair card along path; rect = (x0, y0, x1, y1) in 0..1 of the map, y down, root at x0 (hair runs along x)."""
        p = np.asarray(path, float); n = len(p); W = np.asarray(wdir, float) * np.ones((n, 3)); T = np.gradient(p, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True); W = W - T * (W * T).sum(1, keepdims=True); W /= np.linalg.norm(W, axis=1, keepdims=True); N = np.cross(T, W); wd = np.ones(n) * width; t = np.linspace(-0.5, 0.5, cols)
        P = p[:, None] + W[:, None] * (wd[:, None] * t)[..., None] + N[:, None] * ((0.25 - t ** 2) * 4 * cup * wd[:, None])[..., None]; U = np.zeros((n, cols, 2)); U[..., 0] = np.linspace(rect[0], rect[2], n)[:, None]; U[..., 1] = 1 - np.linspace(rect[1], rect[3], cols)[None]; s.grid(P, U, w, mat)
    def into(s, o, mats):
        """Make the pieces a mesh and join it to o. mats: name -> material."""
        if not s.v: return
        me = bpy.data.meshes.new('pieza'); me.from_pydata(s.v, [], s.f); names = sorted(set(s.mat)); [me.materials.append(mats[n]) for n in names]; me.polygons.foreach_set('material_index', [names.index(m) for m in s.mat]); me.polygons.foreach_set('use_smooth', [True] * len(s.f)); ul = me.uv_layers.new(name=o.data.uv_layers[0].name); ul.data.foreach_set('uv', [x for f in s.uv for q in f for x in q]); q = bpy.data.objects.new('pieza', me); bpy.context.scene.collection.objects.link(q); g = {}
        for i, w in enumerate(s.w):
            for b, x in w.items():
                if b not in g: g[b] = q.vertex_groups.new(name=b)
                g[b].add([i], x, 'REPLACE')
        bpy.ops.object.select_all(action='DESELECT'); q.select_set(True); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.join()
def combed(o, c, key='g_opacity', k=1.0):
    """Light hair cards like the volume they lie on: normals point away from the head's middle c, faces wound outward."""
    me = o.data; P = co(me); f = matfaces(me, key); bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); bmesh.ops.reverse_faces(bm, faces=[bm.faces[i] for i in np.nonzero(f)[0] if bm.faces[i].normal.dot(bm.faces[i].calc_center_median() - __import__('mathutils').Vector(c)) < 0]); bm.to_mesh(me); bm.free(); me.update()
    n = np.zeros(len(me.loops) * 3); me.corner_normals.foreach_get('vector', n); n = n.reshape(-1, 3); uv, lv, lp = loops(me); h = f[lp]; d = P[lv[h]] - c; d /= np.linalg.norm(d, axis=1, keepdims=True); m = n[h] * (1 - k) + d * k; n[h] = m / np.linalg.norm(m, axis=1, keepdims=True); me.normals_split_custom_set([tuple(x) for x in n])
def plain(name, rgb, rough=0.5, metal=0.0, double=False):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; m.use_backface_culling = not double; return m
def textured(name, im, tmp, rough=0.9, normal=None):
    m = plain(name, (1, 1, 1), rough, double=True); nt = m.node_tree; b = nt.nodes['Principled BSDF']; p = os.path.join(tmp, name + '.png'); im.save(p); t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(p); nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if normal is not None: p = os.path.join(tmp, name + '_n.png'); normal.save(p); t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(p); t.image.colorspace_settings.name = 'Non-Color'; n = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t.outputs['Color'], n.inputs['Color']); nt.links.new(n.outputs['Normal'], b.inputs['Normal'])
    return m
def weights(o):
    """Weights as a list of dicts, one a vertex, and a sampler: nearest skinned point -> its weights."""
    g = [x.name for x in o.vertex_groups]; return [{g[e.group]: e.weight for e in v.groups if e.weight > 1e-3} for v in o.data.vertices]

def strands(size, kinds, rng, base, var, tip=0.0):
    """Draw hair card art: kinds is a list of (rect px, n strands, wave px, spread at root, spread at tip, width px, raggedness 0..1). Hair runs along +x. Returns rgb, alpha (float)."""
    ss = 3; W, H = size; al = np.zeros((H, W), np.float32); rgb = np.ones((H, W, 3), np.float32) * np.array(base, np.float32)
    for (x0, y0, x1, y1), n, wave, r0, r1, wd, rag in kinds:
        w, h = x1 - x0, y1 - y0; A = Image.new('L', (w * ss, h * ss), 0); C = Image.new('RGB', (w * ss, h * ss), tuple(int(c * 255) for c in base)); da, dc = ImageDraw.Draw(A), ImageDraw.Draw(C)
        order = rng.permutation(n)
        for k in order:
            u = (k + rng.random()) / n - 0.5; end = 1 - rag * rng.random() ** 1.5; ph, fr = rng.random() * 6.28, 0.6 + rng.random() * 1.2; off = rng.normal() * 0.05; t = np.linspace(0, end, 28); y = 0.5 + u * (r0 + (r1 - r0) * t ** 1.3) + off * t ** 2 + wave / h * np.sin(ph + fr * 6.28 * t) * t; f = (1 + rng.normal() * var); col = tuple(int(np.clip(c * f * (1 + rng.normal() * var * 0.25), 0, 1) * 255) for c in base); P = np.stack([t * w * ss, y * h * ss], 1)
            for i in range(len(P) - 1): z = max(1, int(round(wd * ss * (1 - 0.75 * (i / len(P)) ** 2)))); q = [tuple(P[i]), tuple(P[i + 1])]; da.line(q, fill=255, width=z); dc.line(q, fill=col, width=z + 2 * ss)
        al[y0:y1, x0:x1] = np.asarray(A.resize((w, h), Image.BOX)).astype(np.float32) / 255; rgb[y0:y1, x0:x1] = np.asarray(C.resize((w, h), Image.BOX)).astype(np.float32) / 255
    return rgb, al
