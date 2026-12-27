"""One downloaded model -> one light game prop.
bvenv/bin/python -I tools/blender/prop_prep.py in.glb out.glb --tris 6000 [--size 0.28] [--axis max|x|y|z] [--keep name,name] [--drop name,name]
  [--rot x,y,z (degrees, Blender axes, z up)] [--tex 1024] [--cut z0 (metres after scaling: throw away everything below, e.g. the table of a scan)] [--double]
Joins every mesh kept, scales so the chosen side measures --size metres, puts the origin at the middle of the footprint, on the ground.
Then: tools/prop_pack.sh out.glb   (WebP textures, quantized vertices)."""
import argparse, math, sys
import bpy, bmesh
from mathutils import Vector, Euler, Matrix
p = argparse.ArgumentParser(); p.add_argument('src'); p.add_argument('out'); p.add_argument('--tris', type=int, default=6000); p.add_argument('--size', type=float); p.add_argument('--axis', default='max')
p.add_argument('--keep'); p.add_argument('--drop'); p.add_argument('--rot'); p.add_argument('--tex', type=int, default=1024); p.add_argument('--cut', type=float); p.add_argument('--double', action='store_true'); p.add_argument('--separate', action='store_true', help='keep the objects apart (for parts that move or repeat)')
a = p.parse_args(sys.argv[1:])
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=a.src); S = bpy.context.scene
ms = [o for o in S.objects if o.type == 'MESH']
if a.keep: k = a.keep.split(','); ms = [o for o in ms if any(q in o.name for q in k)]
if a.drop: k = a.drop.split(','); ms = [o for o in ms if not any(q in o.name for q in k)]
bpy.context.view_layer.update()
for o in ms: W = o.matrix_world.copy(); o.parent = None; o.data = o.data.copy(); o.data.transform(W); o.matrix_world = Matrix.Identity(4); o.data.update()
for o in list(S.objects):
    if o not in ms: bpy.data.objects.remove(o)
def box(): P = [Vector(v.co) for o in ms for v in o.data.vertices]; return Vector([min(q[i] for q in P) for i in range(3)]), Vector([max(q[i] for q in P) for i in range(3)])
def xf(M):
    for o in ms: o.data.transform(M); o.data.update()
if a.rot: xf(Euler([math.radians(float(v)) for v in a.rot.split(',')]).to_matrix().to_4x4())
lo, hi = box(); d = hi - lo
if a.size: s = a.size / (max(d) if a.axis == 'max' else d['xyz'.index(a.axis)]); xf(Matrix.Scale(s, 4))
def ground(): lo, hi = box(); xf(Matrix.Translation(Vector((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))))
ground()
if a.cut is not None:
    for o in ms:
        b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], plane_co=(0, 0, a.cut), plane_no=(0, 0, 1), clear_inner=True); b.to_mesh(o.data); b.free()
    ground()
if not a.separate and len(ms) > 1:
    bpy.ops.object.select_all(action='DESELECT')
    for o in ms: o.select_set(True)
    bpy.context.view_layer.objects.active = ms[0]; bpy.ops.object.join(); ms = [ms[0]]
n = sum(len(q.vertices) - 2 for o in ms for q in o.data.polygons)
if n > a.tris:
    for o in ms:
        m = o.modifiers.new('d', 'DECIMATE'); m.ratio = a.tris / n; m.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='d')
for o in ms:
    for q in o.data.polygons: q.use_smooth = True
used = {sl.material for o in ms for sl in o.material_slots if sl.material}
for m in used:
    if a.double: m.use_backface_culling = False
for i in bpy.data.images:
    if max(i.size) > a.tex: k = a.tex / max(i.size); i.scale(max(1, round(i.size[0] * k)), max(1, round(i.size[1] * k)))
bpy.ops.export_scene.gltf(filepath=a.out, export_format='GLB', export_image_format='AUTO', export_animations=False, export_apply=True, export_yup=True)
lo, hi = box(); print('PROP', a.out, 'tris', sum(len(q.vertices) - 2 for o in ms for q in o.data.polygons), 'from', n, 'size m (x, y=depth, z=up)', [round(v, 3) for v in hi - lo], [o.name for o in ms][:20])
