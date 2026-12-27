"""Downloaded models -> the butcher shop's props (public/models/props/tienda/*.glb before packing).
bvenv/bin/python -I tools/blender/shop_props.py SRC_DIR OUT_DIR [name ...]     then tools/prop_pack.sh on each file.
Scans that come without relief get a normal map baked from their dense mesh; every prop sits on the ground at the middle of its footprint, y up, in metres."""
import sys, os, glob, math
import bpy, bmesh
from mathutils import Vector, Euler, Matrix
SRC, OUT, ONLY = sys.argv[1], sys.argv[2], sys.argv[3:]
# src: folder prefix. size: longest side in metres (or axis). tris: target. tex: colour px. bake: normal map px from the dense mesh. rot: degrees, z up, before scaling
J = {
 'tomate': dict(src='201d42', drop='Object_7', size=.074, tris=1300, tex=512, bake=512),
 'lechuga': dict(src='0e3052', size=.27, tris=5200, tex=1024, bake=1024),
 'morron_rojo': dict(src='cd8023', size=.128, axis='z', tris=1300, tex=512, bake=512),
 'morron_verde': dict(src='8e689f', size=.120, axis='z', tris=1300, tex=512, bake=512),
 'ajo': dict(src='65c61c', size=.064, tris=1100, tex=256),
 'cebolla': dict(src='ph_yellow_onion', size=.092, tris=1100, tex=512),
 'limon': dict(src='ph_lemon', size=.082, tris=700, tex=256),
 'pan': dict(src='ba8e96', size=.255, tris=1500, tex=512, bake=512),
 'lena': dict(src='01edee', split=5, size=.40, tris=3800, tex=1024),
 'cajon': dict(src='9c66e4', keep='Box_504020', size=.36, tris=400, tex=512),
 'perejil': dict(src='076330', keep='Object_8,Object_9', size=.215, axis='z', tris=3600, tex=512, double=True),
 'registradora': dict(src='ph_CashRegister', size=.47, axis='z', tris=6500, tex=1024),
 'escoba': dict(src='ph_plastic_broom', size=1.36, axis='z', tris=2600, tex=256),
 'reloj': dict(src='ph_wall_clock', size=.32, tris=2600, tex=512),
 'termo': dict(src='ph_plastic_thermos', size=.31, axis='z', tris=2200, tex=512),
 'mate': dict(src='bdb4a5', cutframe=True, size=.115, axis='z', tris=2200, tex=512, bake=256),
 'virgen': dict(src='a1e633', size=.27, axis='z', tris=2600, tex=512, bake=512),
 'radio': dict(src='e2b64f', size=.36, tris=1900, tex=512),
 'canasta': dict(src='ph_wicker_basket_01', size=.40, tris=7000, tex=512),
 'cuchilla': dict(src='a8677d', size=.33, tris=760, tex=512),
 'cuchillos': dict(src='7f6df3', knives=[3, 5, 9], size=.33, tris=3600, tex=256),
 'bolsa': dict(src='d2e8ff', size=.47, axis='z', tris=5000, tex=64),
}
def box(ms): P = [v.co for o in ms for v in o.data.vertices]; return Vector([min(q[i] for q in P) for i in range(3)]), Vector([max(q[i] for q in P) for i in range(3)])
def xf(ms, M):
    for o in ms: o.data.transform(M); o.data.update()
def ground(ms): lo, hi = box(ms); xf(ms, Matrix.Translation(Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))))
def join(ms):
    if len(ms) > 1:
        bpy.ops.object.select_all(action='DESELECT')
        for o in ms: o.select_set(True)
        bpy.context.view_layer.objects.active = ms[0]; bpy.ops.object.join()
    return ms[0]
def tris(o): return sum(len(q.vertices) - 2 for q in o.data.polygons)
def weld(o, d):
    b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.remove_doubles(b, verts=b.verts[:], dist=d); b.to_mesh(o.data); b.free()
def decimate(o, n):
    t = tris(o)
    if t > n: m = o.modifiers.new('d', 'DECIMATE'); m.ratio = n / t; m.use_collapse_triangulate = True; bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='d')
def smooth(o):
    for q in o.data.polygons: q.use_smooth = True
def pca_long(o):   # turn the longest direction of a loose piece to x
    import numpy as np
    P = np.array([v.co for v in o.data.vertices]); c = P.mean(0); w, V = np.linalg.eigh(np.cov((P - c).T)); d = Vector(V[:, 2]); o.data.transform(Matrix.Translation(-Vector(c))); o.data.transform(d.rotation_difference(Vector((1, 0, 0))).to_matrix().to_4x4()); o.data.update()
def bake(high, low, px, dist):
    S = bpy.context.scene; S.render.engine = 'CYCLES'; S.cycles.samples = 1; S.render.threads_mode = 'FIXED'; S.render.threads = 2
    im = bpy.data.images.new('n', px, px); im.colorspace_settings.name = 'Non-Color'
    m = low.material_slots[0].material.copy(); low.material_slots[0].material = m; m.use_nodes = True; t = m.node_tree; b = next((n for n in t.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not b:   # an unlit scan
        img = next(n for n in t.nodes if n.type == 'TEX_IMAGE'); out = next(n for n in t.nodes if n.type == 'OUTPUT_MATERIAL'); b = t.nodes.new('ShaderNodeBsdfPrincipled'); b.inputs['Metallic'].default_value = 0; b.inputs['Roughness'].default_value = .7
        for l in list(out.inputs['Surface'].links): t.links.remove(l)
        t.links.new(img.outputs['Color'], b.inputs['Base Color']); t.links.new(b.outputs['BSDF'], out.inputs['Surface'])
    for l in list(b.inputs['Normal'].links): t.links.remove(l)
    n = t.nodes.new('ShaderNodeTexImage'); n.image = im; t.nodes.active = n
    bpy.ops.object.select_all(action='DESELECT'); high.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active = low
    bpy.ops.object.bake(type='NORMAL', use_selected_to_active=True, cage_extrusion=dist, max_ray_distance=dist * 2.5, margin=6)
    k = t.nodes.new('ShaderNodeNormalMap'); t.links.new(n.outputs['Color'], k.inputs['Color']); t.links.new(k.outputs['Normal'], b.inputs['Normal']); im.pack()
for name, j in J.items():
    if ONLY and name not in ONLY: continue
    bpy.ops.wm.read_factory_settings(use_empty=True); f = [q for q in glob.glob(os.path.join(SRC, j['src'] + '*', 'model.*')) if q.endswith(('.glb', '.gltf'))][0]; bpy.ops.import_scene.gltf(filepath=f); bpy.context.view_layer.update()
    ms = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    if j.get('keep'): ms = [o for o in ms if any(q in o.name for q in j['keep'].split(','))]
    if j.get('drop'): ms = [o for o in ms if not any(q in o.name for q in j['drop'].split(','))]
    if j.get('knives'): ms = [o for o in ms if any(o.name.startswith('knife %d_' % k) for k in j['knives'])]
    for o in ms: W = o.matrix_world.copy(); o.parent = None; o.data = o.data.copy(); o.data.transform(W); o.matrix_world = Matrix.Identity(4)
    for o in ms:
        if 'drawer' in o.name: o.data.transform(Matrix.Translation(Vector((0, .19, 0))))   # the till is shut
    for o in list(bpy.context.scene.objects):
        if o not in ms: bpy.data.objects.remove(o)
    if j.get('cutframe'):   # the mate stands on a board: keep what is above it
        o = join(ms); lo, hi = box([o]); b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], plane_co=(0, 0, lo.z + (hi.z - lo.z) * j.get('cut', .115)), plane_no=(0, 0, 1), clear_inner=True); b.to_mesh(o.data); b.free(); ms = [o]
    if j.get('split'):
        o = join(ms); weld(o, 1e-4); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.mesh.separate(type='LOOSE'); ms = sorted([q for q in bpy.context.scene.objects if q.type == 'MESH'], key=lambda q: -len(q.data.polygons)); 
        for q in ms[j['split']:]: bpy.data.objects.remove(q)
        ms = ms[:j['split']]
        for q in ms: pca_long(q); lo, hi = box([q]); q.data.transform(Matrix.Scale(j['size'] / (hi.x - lo.x), 4)); lo, hi = box([q]); q.data.transform(Matrix.Translation(-(lo + hi) / 2)); decimate(q, j['tris'] // j['split']); smooth(q); lo, hi = box([q]); print('  log', [round(v, 3) for v in hi - lo])
        for i, q in enumerate(ms): q.name = q.data.name = f'{name}_{i}'
    elif j.get('knives'):
        G, sets = [], [[o for o in ms if o.name.startswith('knife %d_' % k)] for k in j['knives']]
        for i, k in enumerate(sets):
            q = join(k); pca_long(q); decimate(q, j['tris'] // 3); smooth(q); q.name = q.data.name = f'{name}_{i}'; G.append(q)
        lo, hi = box([G[0]]); s = j['size'] / (hi.x - lo.x)
        for q in G: q.data.transform(Matrix.Scale(s, 4)); lo, hi = box([q]); q.data.transform(Matrix.Translation(-(lo + hi) / 2))
        ms = G
    else:
        if j.get('rot'): xf(ms, Euler([math.radians(v) for v in j['rot']]).to_matrix().to_4x4())
        lo, hi = box(ms); d = hi - lo; xf(ms, Matrix.Scale(j['size'] / (max(d) if j.get('axis', 'max') == 'max' else d['xyz'.index(j['axis'])]), 4)); ground(ms); o = join(ms); weld(o, 2e-6 if not j.get('bake') else 1e-5)
        if j.get('bake'): high = o.copy(); high.data = o.data.copy(); bpy.context.scene.collection.objects.link(high); smooth(high)
        decimate(o, j['tris']); smooth(o); o.name = o.data.name = name
        if j.get('bake'): bake(high, o, j['bake'], max(o.dimensions) * .02 if o.dimensions.length else .003); bpy.data.objects.remove(high)
        ms = [o]
    for q in ms:
        for sl in q.material_slots:
            if sl.material and j.get('double'): sl.material.use_backface_culling = False
    for i in bpy.data.images:
        if max(i.size) > j['tex'] and i.name != 'n': k = j['tex'] / max(i.size); i.scale(max(1, round(i.size[0] * k)), max(1, round(i.size[1] * k)))
    bpy.ops.object.select_all(action='DESELECT')
    for q in ms: q.select_set(True)
    out = os.path.join(OUT, name + '.glb'); bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_animations=False, export_yup=True)
    lo, hi = box(ms); print('PROP', name, 'tris', sum(tris(q) for q in ms), 'size', [round(v, 3) for v in hi - lo], os.path.getsize(out) // 1000, 'kB')
