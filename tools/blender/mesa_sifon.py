"""Soda siphon and spoon for the family table: only the head, its ring and the lever, as plain coloured materials; glass, soda, net and foot are lathed after the model's own profile in the game (render/tableprops.ts).
bvenv/bin/python -I tools/blender/mesa_sifon.py siphon.glb spoon.glb outdir"""
import sys, bpy
import numpy as np
from mathutils import Matrix, Vector
A, B, OUT = sys.argv[1:4]
def load(f):
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=f); bpy.context.view_layer.update(); ms = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in ms: W = o.matrix_world.copy(); o.parent = None; o.data = o.data.copy(); o.data.transform(W); o.matrix_world = Matrix.Identity(4)
    return ms
def co(o): a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def finish(ms, name, size, tris, keepuv=False):
    P = np.concatenate([co(o) for o in ms]); lo, hi = P.min(0), P.max(0); s = size / (hi[2] - lo[2] if name == 'sifon' else max(hi - lo)); M = Matrix.Scale(s, 4) @ Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))
    for o in ms:
        o.data.transform(M); n = len(o.data.polygons); k = tris.get(o.data.materials[0].name.split('.')[0], 1.0) if isinstance(tris, dict) else tris / n
        while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
        bpy.context.view_layer.objects.active = o
        w = o.modifiers.new('w', 'WELD'); w.merge_threshold = 1e-5; bpy.ops.object.modifier_apply(modifier='w')
        if k < 1: m = o.modifiers.new('d', 'DECIMATE'); m.ratio = k; bpy.ops.object.modifier_apply(modifier='d')
        for q in o.data.polygons: q.use_smooth = True
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.ops.object.shade_smooth_by_angle(angle=0.7)
        P = co(o); print('PART', name, o.name, o.data.materials[0].name, len(o.data.polygons), P.min(0).round(4), P.max(0).round(4), 'r', np.hypot(P[:, 0], P[:, 1]).max().round(4))
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in ms]; bpy.ops.export_scene.gltf(filepath=f'{OUT}/{name}.glb', export_format='GLB', use_selection=True, export_image_format='NONE', export_animations=False, export_yup=True)
by = {}
ms = load(A)
for o in ms:
    P = co(o); m = o.data.materials[0].name
    if m in ('Wireframe', 'Manija-Sifn.001', 'Material.001', 'Tapa-Sifn', 'Material.002', 'Material.003'): print(o.name, m, len(o.data.polygons), P.min(0).round(3), P.max(0).round(3)); by.setdefault(m, []).append(o)
for o in ms:
    if o.data.materials[0].name not in ('Wireframe', 'Manija-Sifn.001', 'Material.001', 'Tapa-Sifn'): bpy.data.objects.remove(o)
out = []
for m, l in by.items():
    if m in ('Material.002', 'Material.003', 'Material.001', 'Wireframe'): continue
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in l]; bpy.context.view_layer.objects.active = l[0]
    if len(l) > 1: bpy.ops.object.join()
    o = l[0]; nm = {'Wireframe': 'red', 'Manija-Sifn.001': 'crema', 'Material.001': 'base', 'Tapa-Sifn': 'cabeza'}[m]; o.name = o.data.name = nm; out.append(o); mt = bpy.data.materials.new(nm); o.data.materials.clear(); o.data.materials.append(mt)
P = np.concatenate([co(o) for o in by['Wireframe']]); R = np.hypot(P[:, 0], P[:, 1]); k = 0.335 / 2.696
for z in np.linspace(P[:, 2].min(), P[:, 2].max(), 15): q = np.abs(P[:, 2] - z) < 0.05; print('net', round(z * k, 4), (np.percentile(R[q], [1, 50, 99]) * k).round(4))
finish(out, 'sifon', 0.335 - 2.042 * k, {'crema': 0.14, 'cabeza': 1.0})
ms = load(B); [print(o.name, co(o).min(0).round(1), co(o).max(0).round(1)) for o in ms]
ms.sort(key=lambda o: np.ptp(co(o), axis=0).max()); o = ms[0]
for q in ms[1:]: bpy.data.objects.remove(q)
o.name = o.data.name = 'cucharita'; o.data.materials.clear(); o.data.materials.append(bpy.data.materials.new('acero')); finish([o], 'cucharita', 0.135, 900)
