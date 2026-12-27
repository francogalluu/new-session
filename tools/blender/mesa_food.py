"""Food for the family table, cut out of photo-scans and rebaked onto light meshes (colour + normal maps).
bvenv/bin/python -I tools/blender/mesa_food.py <src dir with <uid>/model.glb> <out dir> [pan,ensalada,jamon]
Writes one .glb per piece; then tools/prop_pack.sh each. Sources and authors: docs/ASSETS.md, "The family table"."""
import math, sys, os
import bpy, bmesh
import numpy as np
from mathutils import Matrix, Vector
SRC, OUT = sys.argv[1:3]; ONLY = sys.argv[3].split(',') if len(sys.argv) > 3 else ['pan', 'ensalada', 'jamon']
UID = dict(pan='1e439d130092410a9abb5c9822b39881', miga='5e8f3d6175d24aab97266f0cad5f1b7f', ensalada='5ba444a224244edcae89d58b11161b4d', tabla='5350e6ec2afa48ca864cc216fa4af76e')
def load(uid):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f'{SRC}/{uid}/model.glb'); bpy.context.view_layer.update(); ms = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in ms: W = o.matrix_world.copy(); o.parent = None; o.data.transform(W); o.matrix_world = Matrix.Identity(4)
    for o in list(bpy.context.scene.objects):
        if o not in ms: bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in ms]; bpy.context.view_layer.objects.active = ms[0]
    if len(ms) > 1: bpy.ops.object.join()
    return ms[0]
def co(o): a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def image(o): return next(n.image for n in o.data.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE' and (n.outputs[0].links and 'olor' in n.outputs[0].links[0].to_socket.name))
def facecolor(o):
    I = image(o); w, h = I.size; px = np.array(I.pixels[:], dtype=np.float32).reshape(h, w, 4)[..., :3]; me = o.data; me.calc_loop_triangles(); uv = np.empty(len(me.loops) * 2); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    n = len(me.polygons); st = np.empty(n, int); me.polygons.foreach_get('loop_start', st); c = (uv[st] + uv[st + 1] + uv[st + 2]) / 3; return px[np.clip((c[:, 1] % 1 * h).astype(int), 0, h - 1), np.clip((c[:, 0] % 1 * w).astype(int), 0, w - 1)]
def centers(o): a = np.empty(len(o.data.polygons) * 3); o.data.polygons.foreach_get('center', a); return a.reshape(-1, 3)
def keep(o, mask):
    b = bmesh.new(); b.from_mesh(o.data); b.faces.ensure_lookup_table(); bmesh.ops.delete(b, geom=[b.faces[i] for i in np.nonzero(~mask)[0]], context='FACES'); b.to_mesh(o.data); b.free()
def crumbs(o, least):
    """Drop islands smaller than `least` faces."""
    b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-6); b.faces.ensure_lookup_table(); seen = set(); dead = []
    for f in b.faces:
        if f.index in seen: continue
        st = [f]; isl = []; seen.add(f.index)
        while st:
            g = st.pop(); isl.append(g)
            for v in g.verts:
                for q in v.link_faces:
                    if q.index not in seen: seen.add(q.index); st.append(q)
        if len(isl) < least: dead += isl
    bmesh.ops.delete(b, geom=dead, context='FACES'); b.to_mesh(o.data); b.free()
def center(o, z=True): P = co(o); lo, hi = P.min(0), P.max(0); o.data.transform(Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2] if z else 0)))
def rebake(hi, name, tris, res, ext, thick=0.0):
    S = bpy.context.scene; lo = hi.copy(); lo.data = hi.data.copy(); lo.name = lo.data.name = name; S.collection.objects.link(lo); lo.data.uv_layers.remove(lo.data.uv_layers[0]); lo.data.materials.clear()
    b = bmesh.new(); b.from_mesh(lo.data); bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-5); b.to_mesh(lo.data); b.free(); bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True); bpy.context.view_layer.objects.active = lo
    m = lo.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, tris / len(lo.data.polygons)); bpy.ops.object.modifier_apply(modifier='d')
    for q in lo.data.polygons: q.use_smooth = True
    for q in hi.data.polygons: q.use_smooth = True
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.006); bpy.ops.object.mode_set(mode='OBJECT')
    # sources as plain emission
    src = image(hi)
    for mt in hi.data.materials: t = mt.node_tree; t.nodes.clear(); i = t.nodes.new('ShaderNodeTexImage'); i.image = src; e = t.nodes.new('ShaderNodeEmission'); u = t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(i.outputs[0], e.inputs[0]); t.links.new(e.outputs[0], u.inputs[0])
    mt = bpy.data.materials.new(name); mt.use_nodes = True; lo.data.materials.append(mt); t = mt.node_tree; S.render.engine = 'CYCLES'; S.cycles.samples = 4; S.render.threads_mode = 'FIXED'; S.render.threads = 3; out = {}
    for k in ('EMIT', 'NORMAL'):
        I = bpy.data.images.new(name + '_' + k, res, res); I.colorspace_settings.name = 'sRGB' if k == 'EMIT' else 'Non-Color'; n = t.nodes.new('ShaderNodeTexImage'); n.image = I; t.nodes.active = n; bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active = lo
        bpy.ops.object.bake(type=k, use_selected_to_active=True, cage_extrusion=ext, max_ray_distance=ext * 2.2, margin=6, margin_type='EXTEND'); I.filepath_raw = f'{OUT}/{name}_{k}.png'; I.file_format = 'PNG'; I.save(); out[k] = I
    t.nodes.clear(); u = t.nodes.new('ShaderNodeOutputMaterial'); p = t.nodes.new('ShaderNodeBsdfPrincipled'); p.inputs['Roughness'].default_value = 0.6; t.links.new(p.outputs[0], u.inputs[0]); a = t.nodes.new('ShaderNodeTexImage'); a.image = out['EMIT']; t.links.new(a.outputs[0], p.inputs['Base Color']); nn = t.nodes.new('ShaderNodeTexImage'); nn.image = out['NORMAL']; nm = t.nodes.new('ShaderNodeNormalMap'); t.links.new(nn.outputs[0], nm.inputs['Color']); t.links.new(nm.outputs[0], p.inputs['Normal'])
    bpy.data.objects.remove(hi); return lo
def save(name, obs):
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in obs]; f = f'{OUT}/{name}.glb'; bpy.ops.export_scene.gltf(filepath=f, export_format='GLB', use_selection=True, export_image_format='AUTO', export_animations=False, export_yup=True)
    for o in obs: P = co(o); print('PIECE', name, o.name, 'tris', sum(len(q.vertices) - 2 for q in o.data.polygons), 'size', np.round(P.max(0) - P.min(0), 3))

if 'pan' in ONLY:
    # crumb: straight down on the scan of a slice
    o = load(UID['miga']); P = co(o); lo, hi = P.min(0), P.max(0); S = bpy.context.scene; I = image(o); t = o.data.materials[0].node_tree; t.nodes.clear(); i = t.nodes.new('ShaderNodeTexImage'); i.image = I; e = t.nodes.new('ShaderNodeEmission'); u = t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(i.outputs[0], e.inputs[0]); t.links.new(e.outputs[0], u.inputs[0])
    c = bpy.data.objects.new('c', bpy.data.cameras.new('c')); S.collection.objects.link(c); S.camera = c; c.data.type = 'ORTHO'; c.data.ortho_scale = 0.060; c.location = ((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2 - 0.004, 1); S.render.engine = 'CYCLES'; S.cycles.samples = 8; S.cycles.use_denoising = False; S.render.resolution_x = S.render.resolution_y = 512; S.view_settings.view_transform = 'Standard'; S.render.filepath = f'{OUT}/miga.png'; bpy.ops.render.render(write_still=True)
    o = load(UID['pan']); P = co(o); Q = P - P.mean(0); w, V = np.linalg.eigh(np.cov(Q[:, :2].T)); a = math.atan2(V[1, 1], V[0, 1]); o.data.transform(Matrix.Rotation(-a, 4, 'Z')); P = co(o); o.data.transform(Matrix.Scale(0.215 / np.ptp(P[:, 0]), 4)); center(o); P = co(o); print('pan', np.ptp(P, axis=0))
    pan = rebake(o, 'pan', 3600, 1024, 0.0012)
    mg = bpy.data.materials.new('miga'); mg.use_nodes = True; I = bpy.data.images.load(f'{OUT}/miga.png'); I.scale(256, 256); t = mg.node_tree; p = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'); i = t.nodes.new('ShaderNodeTexImage'); i.image = I; t.links.new(i.outputs[0], p.inputs['Base Color']); p.inputs['Roughness'].default_value = 0.95
    def cut(name, x0, x1, tilt=0.0):
        """The loaf between two knife strokes; crumb on the open faces."""
        q = pan.copy(); q.data = pan.data.copy(); q.name = q.data.name = name; bpy.context.scene.collection.objects.link(q); q.data.materials.append(mg); b = bmesh.new(); b.from_mesh(q.data); uv = b.loops.layers.uv.active
        for x, s in ((x0, -1), (x1, 1)):
            if x is None: continue
            n = Vector((s, tilt, 0)).normalized(); r = bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], plane_co=(x, 0, 0), plane_no=n, clear_outer=True); ed = [e for e in r['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]; fs = bmesh.ops.triangle_fill(b, edges=ed, use_beauty=True, normal=n)['geom']; fs = [f for f in fs if isinstance(f, bmesh.types.BMFace)]
            for f in fs:
                f.material_index = 1; f.smooth = False
                if f.normal.dot(n) < 0: f.normal_flip()
                for l in f.loops: l[uv].uv = (l.vert.co.y / 0.060 + 0.5 + x * 3, l.vert.co.z / 0.060 + 0.08)
        b.to_mesh(q.data); b.free(); center(q); return q
    save('pan', [pan, cut('codo', None, 0.012, 0.08), cut('rodaja', 0.020, 0.034, 0.05)])

if 'ensalada' in ONLY:
    o = load(UID['ensalada']); P = co(o); o.data.transform(Matrix.Scale(0.232 / np.ptp(P[:, 0]), 4)); center(o); c, C = facecolor(o), centers(o); mx, mn = c.max(1), c.min(1); sat = (mx - mn) / np.maximum(mx, 1e-3); r = np.hypot(C[:, 0], C[:, 1])
    print('heights', np.percentile(C[:, 2], [1, 10, 50, 90, 99]).round(4)); veg = (sat > 0.34) & (r < 0.098)
    # a leaf's pale ribs belong to it: whatever has mostly leaf within 4 mm
    from mathutils.kdtree import KDTree
    k = KDTree(len(C)); [k.insert(v, i) for i, v in enumerate(C)]; k.balance(); near = np.array([np.mean([veg[j] for _, j, _ in k.find_n(C[i], 60)]) for i in range(len(C))]); keep(o, (near > 0.5) & (r < 0.100)); crumbs(o, 300); center(o); print('ensalada', len(o.data.polygons), np.ptp(co(o), axis=0))
    save('ensalada', [rebake(o, 'ensalada', 9000, 1024, 0.0015)])

if 'jamon' in ONLY:
    def board():
        """The scan level on its own board: returns it with every face's height over the wood."""
        o = load(UID['tabla']); center(o); c, C = facecolor(o), centers(o); w = (np.abs(C[:, 2] - 0.0235) < 0.003) & (np.abs(C[:, 0]) < 0.13) & (np.abs(C[:, 1]) < 0.12); A = np.c_[C[:, :2], np.ones(len(C))]
        for _ in range(4): f = np.linalg.lstsq(A[w], C[w, 2], rcond=None)[0]; h = C[:, 2] - A @ f; w = np.abs(h) < 0.0012
        return o, c, C, h
    if True:
        o, c, C, h = board(); red = (c[:, 0] - c[:, 1] > 0.28) & (c[:, 2] > 0.10) & (c[:, 1] < c[:, 0] * 0.55); q = np.hypot(C[:, 0] + 0.0667, C[:, 1] - 0.052) > 0.070; keep(o, q & ((h > 0.0022) | (red & (h > 0.0004))) & (np.abs(C[:, 0]) < 0.12) & (C[:, 1] > -0.12)); crumbs(o, 400); center(o); save('jamon', [rebake(o, 'jamon', 4200, 768, 0.0015)])
