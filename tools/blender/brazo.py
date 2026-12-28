"""Cook's right arm for the game from "FPS Arms with Advanced Rig" by aidanp (Sketchfab via Objaverse, CC BY 4.0).
Keeps the right forearm, hand and fingers as one skinned mesh, puts the hand in the game's hand frame
(wrist at the origin, fingers toward -z, back of the hand +y, thumb on -x, metres) and writes
public/models/mano/brazo.glb plus brazo.json with the finger pose of every grip (local rotations over the rest pose).
Run: /home/user/bvenv/bin/python tools/blender/brazo.py <model.glb> <out dir>"""
import bpy, sys, json, math
from mathutils import Vector, Matrix, Quaternion, Euler
src, out = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=src)
arm = [o for o in S.objects if o.type == 'ARMATURE'][0]
me = [o for o in S.objects if o.type == 'MESH' and o.vertex_groups][0]
for o in list(S.objects):
    if o not in (arm, me): bpy.data.objects.remove(o, do_unlink=True)
B = lambda k: next(b for b in arm.data.bones if b.name.startswith(k + '_'))
KEEP = ('def.arm.lower.r', 'def.forearm.upper.r', 'def.forearm.lower.r', 'def.hand.r', 'def.f.', 'def.palm.')
keep = lambda n: (n.split('_0')[0] in KEEP[:4] or (n.startswith(('def.f.', 'def.palm.')) and '.r_' in n))
# 1. drop the left arm and the upper arm: vertices whose weight sits mostly outside what we keep
vg = {g.index: g.name for g in me.vertex_groups}
bad = [v.index for v in me.data.vertices if sum(g.weight for g in v.groups if not keep(vg[g.group])) > 0.5 or sum(g.weight for g in v.groups) < 0.01]
import bmesh
bm = bmesh.new(); bm.from_mesh(me.data); bm.verts.ensure_lookup_table()
bmesh.ops.delete(bm, geom=[bm.verts[i] for i in bad], context='VERTS'); bm.to_mesh(me.data); bm.free()
print('verts left', len(me.data.vertices))
# 2. the hand frame, in world space of the import
W = arm.matrix_world
hh = W @ B('def.hand.r').head_local
tip = W @ B('def.f.middle.01.r').tail_local
across = (W @ B('def.palm.01.r').head_local) - (W @ B('def.palm.04.r').head_local)    # pinky -> index: toward the thumb
z = -(tip - hh).normalized(); x = -(across - across.dot(z) * z).normalized(); y = z.cross(x)
L = (tip - hh).length; s = 0.19 / L
F = Matrix((x.to_4d(), y.to_4d(), z.to_4d(), (0, 0, 0, 1))); F[0][3] = F[1][3] = F[2][3] = 0
R = Matrix.Scale(s, 4) @ F.transposed().inverted() @ Matrix.Translation(-hh)  # world -> hand frame
R = Matrix.Scale(s, 4) @ Matrix(((x.x, x.y, x.z, 0), (y.x, y.y, y.z, 0), (z.x, z.y, z.z, 0), (0, 0, 0, 1))) @ Matrix.Translation(-hh)
me.parent = None; me.matrix_world = R @ me.matrix_world
arm.matrix_world = R @ arm.matrix_world
bpy.context.view_layer.update()
for o in (arm, me):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me.parent = arm; me.matrix_parent_inverse = Matrix.Identity(4)
for m in me.modifiers:
    if m.type == 'ARMATURE': m.object = arm
# 3. only the bones we drive
bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='EDIT')
for eb in list(arm.data.edit_bones):
    if not keep(eb.name): arm.data.edit_bones.remove(eb)
arm.data.edit_bones[[b.name for b in arm.data.edit_bones if b.name.startswith('def.arm.lower.r')][0]].parent = None
bpy.ops.object.mode_set(mode='OBJECT')
for g in list(me.vertex_groups):
    if not keep(g.name): me.vertex_groups.remove(g)
for b in arm.data.bones: b.name = b.name.split('_0')[0]
for g in me.vertex_groups: g.name = g.name.split('_0')[0]
print('hand head', [round(v, 4) for v in arm.data.bones['def.hand.r'].head_local], 'tip', [round(v, 4) for v in arm.data.bones['def.f.middle.01.r'].tail_local])
print('elbow', [round(v, 4) for v in arm.data.bones['def.forearm.upper.r'].head_local])
# 4. grips: curl per finger joint (radians about the bone's own x), thumb set apart
FING = ('index', 'middle', 'ring', 'pinky')
def pose(curl, thumb, spread=0.0):
    P = {}
    for i, f in enumerate(FING):
        c = curl[i] if isinstance(curl[0], (list, tuple)) else curl
        for j, a in zip(('03', '02', '01'), c): P[f'def.f.{f}.{j}.r'] = Euler((a, 0, (i - 1.5) * spread), 'XYZ').to_quaternion()
    for j, e in zip(('03', '02', '01'), thumb): P[f'def.f.thumb.{j}.r'] = Euler(e, 'XYZ').to_quaternion()
    return P
SIGN = float(sys.argv[-3]) if len(sys.argv) > 3 and sys.argv[-3].lstrip('-').replace('.', '').isdigit() else 1.0
fist = lambda k: [k * 1.25, k * 1.45, k * 0.95]
GRIPS = {
    'puno': pose([fist(1.0)] * 4, [(0.25, 0, -0.35), (0.35, 0, 0), (0.45, 0, 0)]),
    'pinza': pose([fist(0.80), fist(0.90), fist(1.0), fist(1.05)], [(0.15, 0, -0.25), (0.25, 0, 0), (0.25, 0, 0)]),
    'pizca': pose([[0.55, 0.55, 0.35], [0.60, 0.65, 0.40], [1.1, 1.3, 0.9], [1.2, 1.35, 0.9]], [(0.35, 0, -0.55), (0.35, 0, 0), (0.30, 0, 0)]),
    'palma': pose([[0.18, 0.22, 0.12]] * 4, [(0.05, 0, -0.1), (0.1, 0, 0), (0.1, 0, 0)], 0.04),
}
json.dump({k: {b: [q.w, q.x * SIGN, q.y, q.z] for b, q in v.items()} for k, v in GRIPS.items()}, open(out + '/brazo.json', 'w'), indent=0)
# preview each grip
bpy.context.view_layer.objects.active = arm; bpy.ops.object.mode_set(mode='POSE')
for k, P in GRIPS.items():
    for pb in arm.pose.bones: pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = P.get(pb.name, Quaternion())
    if SIGN < 0:
        for pb in arm.pose.bones: q = pb.rotation_quaternion; pb.rotation_quaternion = Quaternion((q.w, -q.x, q.y, q.z))
    bpy.context.view_layer.update()
    cam = bpy.data.objects.get('cam') or bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    if cam.name not in S.objects: S.collection.objects.link(cam)
    S.camera = cam; cam.data.lens = 40; d = Vector((-0.8, 0.45, -0.35)).normalized(); c = Vector((0, -0.01, -0.06)); cam.location = c + d * 0.36; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); cam.data.clip_start = 0.01
    if not S.world: w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.6, 0.62, 0.66, 1)
    if not any(o.type == 'LIGHT' for o in S.objects): l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'SUN')); l.data.energy = 3.5; l.rotation_euler = (0.6, 0.3, 0.8); S.collection.objects.link(l)
    S.render.engine = 'CYCLES'; S.cycles.samples = 16; S.cycles.use_denoising = False; S.render.resolution_x = S.render.resolution_y = 320; S.view_settings.view_transform = 'Standard'
    S.render.filepath = f'/tmp/brazo_{k}.png'; bpy.ops.render.render(write_still=True)
for pb in arm.pose.bones: pb.rotation_quaternion = Quaternion()
bpy.ops.object.mode_set(mode='OBJECT')
bpy.ops.object.select_all(action='DESELECT'); arm.select_set(True); me.select_set(True)
bpy.ops.export_scene.gltf(filepath=out + '/brazo.glb', use_selection=True, export_animations=False, export_skins=True, export_yup=False, export_image_format='JPEG', export_jpeg_quality=85)
