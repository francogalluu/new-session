"""Leaf cards and tree clouds baked from a real plant model (millions of leaf triangles -> a few hundred alpha cards that carry the real leaves).
bvenv/bin/python -I tools/blender/leaf_cards.py model.gltf out_prefix --leaves name[,name] [--mode cloud|whole] [--k 700] [--tiles 2] [--px 512] [--wood 6000] [--thin 0.02] [--size 4.5]
cloud: a tree. The leaf triangles (materials whose name contains one of --leaves) are split into --k bunches; tiles*tiles typical bunches are photographed (colour + alpha, normals)
       into <prefix>_c.png / <prefix>_n.png and every bunch becomes x,y,z,radius (glTF axes, metres) in <prefix>.json; the wood goes to <prefix>_wood.glb with at most --wood triangles.
whole: every mesh object is one shoot; the first tiles*tiles objects are photographed whole, each fitted to its tile, foot at the bottom edge."""
import argparse, json, math, sys
import bpy, numpy as np
from mathutils import Vector, Matrix
p = argparse.ArgumentParser(); p.add_argument('src'); p.add_argument('out'); p.add_argument('--leaves', default=''); p.add_argument('--mode', default='cloud'); p.add_argument('--k', type=int, default=700); p.add_argument('--tiles', type=int, default=2); p.add_argument('--px', type=int, default=512)
p.add_argument('--wood', type=int, default=6000); p.add_argument('--thin', type=float, default=0.02); p.add_argument('--size', type=float); p.add_argument('--objects'); p.add_argument('--samples', type=int, default=24); p.add_argument('--split', type=int, default=0); p.add_argument('--ao', type=float, default=0.5); p.add_argument('--alpha', help='separate cut-out mask of the leaf material (Poly Haven ships it beside the glTF)')
a = p.parse_args(sys.argv[1:]); T = a.tiles; rng = np.random.default_rng(5)
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=a.src); S = bpy.context.scene; bpy.context.view_layer.update()
obs = [o for o in S.objects if o.type == 'MESH']
if a.objects: k = a.objects.split(','); obs = [o for q in k for o in obs if q == o.name]
S.render.engine = 'CYCLES'; S.cycles.samples = a.samples; S.cycles.use_denoising = False; S.render.film_transparent = True; S.view_settings.view_transform = 'Standard'; S.render.resolution_x = S.render.resolution_y = a.px; S.cycles.transparent_max_bounces = 32
S.render.image_settings.file_format = 'PNG'; S.render.image_settings.color_mode = 'RGBA'; S.render.image_settings.color_depth = '16'; S.world = bpy.data.worlds.new('w')
cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); S.collection.objects.link(cam); S.camera = cam; cam.data.type = 'ORTHO'; cam.data.clip_start = 0.001; cam.data.clip_end = 100
mats = [m for m in bpy.data.materials if m.use_nodes]; src = {}
for m in mats:
    nt = m.node_tree; b = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None); out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if not b or not out: continue
    al = b.inputs['Alpha'].links[0].from_socket if b.inputs['Alpha'].is_linked else None; bc = b.inputs['Base Color'].links[0].from_socket if b.inputs['Base Color'].is_linked else None; nm = b.inputs['Normal'].links[0].from_socket if b.inputs['Normal'].is_linked else None
    if a.alpha and (not a.leaves or any(q in m.name for q in a.leaves.split(','))) and bc:
        im = nt.nodes.new('ShaderNodeTexImage'); im.image = bpy.data.images.load(a.alpha, check_existing=True); im.image.colorspace_settings.name = 'Non-Color'; al = im.outputs['Color']
        th = nt.nodes.new('ShaderNodeMath'); th.operation = 'GREATER_THAN'; th.inputs[1].default_value = 0.4; nt.links.new(al, th.inputs[0]); al = th.outputs[0]
    ao = nt.nodes.new('ShaderNodeAmbientOcclusion'); ao.samples = 6; ao.inputs['Distance'].default_value = 0.12; mul = nt.nodes.new('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs[0].default_value = a.ao
    e1 = nt.nodes.new('ShaderNodeEmission'); (nt.links.new(bc, mul.inputs[6]) if bc else None); nt.links.new(ao.outputs['Color'], mul.inputs[7]); nt.links.new(mul.outputs[2], e1.inputs[0])
    vt = nt.nodes.new('ShaderNodeVectorTransform'); vt.vector_type = 'NORMAL'; vt.convert_from = 'WORLD'; vt.convert_to = 'CAMERA'; geo = nt.nodes.new('ShaderNodeNewGeometry'); (nt.links.new(nm, vt.inputs[0]) if nm else nt.links.new(geo.outputs['Normal'], vt.inputs[0]))
    ma = nt.nodes.new('ShaderNodeVectorMath'); ma.operation = 'MULTIPLY_ADD'; ma.inputs[1].default_value = (0.5, 0.5, -0.5); ma.inputs[2].default_value = (0.5, 0.5, 0.5); nt.links.new(vt.outputs[0], ma.inputs[0]); e2 = nt.nodes.new('ShaderNodeEmission'); nt.links.new(ma.outputs[0], e2.inputs[0])
    tr = nt.nodes.new('ShaderNodeBsdfTransparent'); mx = nt.nodes.new('ShaderNodeMixShader'); mx.inputs[0].default_value = 1; (nt.links.new(al, mx.inputs[0]) if al else None); nt.links.new(tr.outputs[0], mx.inputs[1]); nt.links.new(mx.outputs[0], out.inputs['Surface']); src[m.name] = (nt, e1, e2, mx)
def shot(objs, centre, view, up, half, name):
    for o in S.objects:
        if o.type == 'MESH': o.hide_render = o not in objs
    z = -Vector(view).normalized(); y = (Vector(up) - z * Vector(up).dot(z)).normalized(); x = y.cross(z); R = Matrix((x, y, z)).transposed().to_4x4(); cam.matrix_world = Matrix.Translation(Vector(centre) + z * 20) @ R; cam.data.ortho_scale = 2 * half; r = []
    for k in (0, 1):
        for nt, e1, e2, mx in src.values(): nt.links.new((e1, e2)[k].outputs[0], mx.inputs[2])
        S.view_settings.view_transform = ('Standard', 'Raw')[k]; f = f'/tmp/card_{name}_{k}.png'; S.render.filepath = f; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(f); im.colorspace_settings.name = 'Non-Color'; im.alpha_mode = 'CHANNEL_PACKED'; A = np.array(im.pixels[:], np.float32).reshape(a.px, a.px, 4); bpy.data.images.remove(im); r.append(A)
    return r
def save(tiles):
    from PIL import Image
    from scipy import ndimage
    for k, s in ((0, 'c'), (1, 'n')):
        W = np.zeros((T * a.px, T * a.px, 4), np.float32)
        for i, t in enumerate(tiles): y, x = i // T, i % T; W[y * a.px:(y + 1) * a.px, x * a.px:(x + 1) * a.px] = t[k][::-1]
        al = W[..., 3]; idx = ndimage.distance_transform_edt((al < 0.6) | ((W[..., :3].sum(2) < 0.22) if k == 0 else False), return_distances=False, return_indices=True); rgb = W[..., :3][idx[0], idx[1]]   # colour runs on past the leaf edge: no dark fringe in the mipmaps
        Q = np.dstack([rgb, al]) if k == 0 else rgb; Image.fromarray((np.clip(Q, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{a.out}_{s}.png')
        if k == 0: print('coverage per tile', [round(float((t[0][..., 3] > 0.5).mean()), 3) for t in tiles], 'mean sRGB', rgb[al > 0.5].mean(0).round(3))
if a.mode == 'whole':
    tiles, info = [], []
    if a.split:   # shoots laid out side by side in one mesh: cut it where they part
        import bmesh; new = []
        for o in obs:
            X = np.array([(o.matrix_world @ v.co)[0] for v in o.data.vertices]); c = np.linspace(X.min(), X.max(), a.split * 2 + 1)[1::2]
            for _ in range(40): w = np.abs(X[:, None] - c).argmin(1); c = np.array([X[w == i].mean() if (w == i).any() else c[i] for i in range(a.split)])
            for i in range(a.split):
                q = o.copy(); q.data = o.data.copy(); S.collection.objects.link(q); b = bmesh.new(); b.from_mesh(q.data); b.verts.ensure_lookup_table(); bmesh.ops.delete(b, geom=[v for v, k in zip(b.verts, w == i) if not k], context='VERTS'); b.to_mesh(q.data); b.free(); new.append(q)
        obs = new; bpy.context.view_layer.update()
    for i in range(T * T):
        o = obs[i % len(obs)]; P = np.array([o.matrix_world @ v.co for v in o.data.vertices]); lo, hi = P.min(0), P.max(0); h = hi[2] - lo[2]; half = max(h, 1.0 * math.hypot(hi[0] - lo[0], hi[1] - lo[1])) / 2 * 1.02; an = (i // len(obs)) * 1.3; v = (math.sin(an), math.cos(an), -0.12)
        tiles.append(shot([o], ((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2] + half), v, (0, 0, 1), half, i)); info.append(round(float(2 * half), 3))
    save(tiles); json.dump({'size': info}, open(a.out + '.json', 'w')); print('WHOLE', [o.name for o in obs][:T * T], info); sys.exit()
o = obs[0]; me = o.data; me.transform(o.matrix_world); o.matrix_world = Matrix.Identity(4)
nv = len(me.vertices); V = np.empty(nv * 3, np.float32); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3); ht = V[:, 2].max() - V[:, 2].min(); sc = (a.size / ht) if a.size else 1.0
np_ = len(me.polygons); mi = np.empty(np_, np.int32); me.polygons.foreach_get('material_index', mi); ls = np.empty(np_, np.int32); me.polygons.foreach_get('loop_start', ls); lv = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', lv); C = V[lv[ls]]
names = [s.material.name for s in o.material_slots]; leaf = np.isin(mi, [i for i, n in enumerate(names) if any(q in n for q in a.leaves.split(','))]); LI = np.nonzero(leaf)[0]; LP = C[LI]
sub = LP[rng.choice(len(LP), min(60000, len(LP)), False)]; K = sub[rng.choice(len(sub), a.k, False)].copy()
from scipy.spatial import cKDTree
for _ in range(14):
    _, w = cKDTree(K).query(sub)
    for i in range(a.k):
        q = sub[w == i]
        if len(q): K[i] = q.mean(0)
_, W = cKDTree(K).query(LP); cnt = np.bincount(W, minlength=a.k); rad = np.array([np.percentile(np.linalg.norm(LP[W == i] - K[i], axis=1), 90) if cnt[i] > 5 else 0 for i in range(a.k)]); ok = (cnt > np.median(cnt) * 0.12) & (rad > 0)
# typical bunches: middling size, well filled
sel = [i for i in np.argsort(-cnt) if ok[i] and rad[i] < np.median(rad) * 1.25][int(a.k * 0.04):int(a.k * 0.30)]; sel = [sel[int(k)] for k in np.linspace(0, len(sel) - 1, T * T)]; half = float(np.median(rad)) * 1.35; tiles = []
for n, i in enumerate(sel):
    keep = np.zeros(np_, bool); keep[LI[W == i]] = True; br = ~leaf & (np.linalg.norm(C - K[i], axis=1) < half * 0.95) & (np.array([('branch' in names[m]) for m in range(len(names))])[mi]); keep |= br
    nm = me.copy(); q = bpy.data.objects.new('t', nm); S.collection.objects.link(q); import bmesh; b = bmesh.new(); b.from_mesh(nm); b.faces.ensure_lookup_table(); bmesh.ops.delete(b, geom=[f for f, k in zip(b.faces, keep) if not k], context='FACES'); b.to_mesh(nm); b.free()
    d = K[i] - np.array([V[:, 0].mean(), V[:, 1].mean(), V[:, 2].min() + ht * 0.45]); d /= np.linalg.norm(d) + 1e-6; tiles.append(shot([q], K[i], tuple(-d * np.array([1, 1, 0.4])), (0, 0, 1), half, n)); bpy.data.objects.remove(q)
save(tiles); Z0 = V[:, 2].min(); stem = V[V[:, 2] < Z0 + ht * 0.03]; cx, cy = stem[:, 0].mean(), stem[:, 1].mean()
json.dump({'half': float(half * sc), 'p': [[round(float((K[i][0] - cx) * sc), 3), round(float((K[i][2] - Z0) * sc), 3), round(float(-(K[i][1] - cy) * sc), 3), round(float(rad[i] * sc), 3)] for i in range(a.k) if ok[i]]}, open(a.out + '.json', 'w'), separators=(',', ':'))
print('CLOUD', int(ok.sum()), 'bunches, half', round(half * sc, 3), 'height', round(float(ht * sc), 2))
# wood: drop leaves and hair-thin twigs, then thin out
import bmesh
b = bmesh.new(); b.from_mesh(me); b.faces.ensure_lookup_table(); bmesh.ops.delete(b, geom=[f for f, k in zip(b.faces, leaf) if k], context='FACES'); b.verts.ensure_lookup_table()
seen = set(); drop = []
for v in b.verts:
    if v in seen: continue
    st = [v]; seen.add(v); isl = []
    while st:
        q = st.pop(); isl.append(q)
        for e in q.link_edges:
            w = e.other_vert(q)
            if w not in seen: seen.add(w); st.append(w)
    P = np.array([q.co for q in isl]); ext = np.sort(P.max(0) - P.min(0))
    if ext[-1] < a.thin * ht * 5: drop += isl
bmesh.ops.delete(b, geom=drop, context='VERTS'); b.to_mesh(me); b.free(); n = sum(len(q.vertices) - 2 for q in me.polygons)
for x in S.objects:
    if x is not o and x.type == 'MESH': bpy.data.objects.remove(x)
if n > a.wood: m = o.modifiers.new('d', 'DECIMATE'); m.ratio = a.wood / n; bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='d')
for nt, e1, e2, mx in src.values():
    b_ = next(q for q in nt.nodes if q.type == 'BSDF_PRINCIPLED'); nt.links.new(b_.outputs[0], next(q for q in nt.nodes if q.type == 'OUTPUT_MATERIAL').inputs['Surface'])
o.data.transform(Matrix.Scale(sc, 4) @ Matrix.Translation(Vector((-cx, -cy, -Z0))))
for q in o.data.polygons: q.use_smooth = True
bpy.ops.export_scene.gltf(filepath=a.out + '_wood.glb', export_format='GLB', export_animations=False, export_yup=True); print('WOOD', sum(len(q.vertices) - 2 for q in o.data.polygons), 'from', n)
