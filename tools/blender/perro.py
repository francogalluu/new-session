# Pancho: quander's "Animated Dog, Shiba Inu" (Sketchfab 9abfce885a834399b2c3ccaed51cd474, CC BY 4.0) with its own clips (standing,
# sitting, shake), plus a run and a walk taken from the Khronos glTF sample Fox (model PixelMannen CC0, rig and animation tomkranis
# CC BY 4.0), retargeted bone by bone: each shiba bone turns so it points where the fox's matching bone points, keeping its own twist.
# The run is a cycle in place; the game moves the dog at the speed its planted paws travel, printed here, so the feet do not slide.
# /home/user/bvenv/bin/python tools/blender/perro.py -- <shiba.glb> <Fox.glb> <out.glb>, then tools/perro_merge.mjs puts the new clips
# into the untouched shiba file (Blender's export bends a few of the shiba's own skin bones).
import bpy, sys, mathutils, math, json
shiba, fox, out = sys.argv[-3:]
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=shiba); T = [o for o in S.objects if o.type == 'ARMATURE'][0]; tobj = set(o for o in S.objects if not o.name.startswith('Icosphere'))
bpy.ops.import_scene.gltf(filepath=fox); F = [o for o in S.objects if o.type == 'ARMATURE' and o is not T][0]; fobj = set(S.objects) - tobj
for o in list(S.objects):
    if o.name.startswith('Icosphere'): bpy.data.objects.remove(o, do_unlink=True)
tb = {b.name.split('_jnt')[0] if '_jnt' in b.name else b.name: b.name for b in T.data.bones}
fb = {b.name.rsplit('_', 1)[0]: b.name for b in F.data.bones}
# fox bone -> shiba bone, and the child whose head gives each bone's direction (None: the bone's own axis)
MAP = [('b_Hip', 'COG', None, None), ('b_Spine01', 'spine_1', 'b_Spine02', 'chest'), ('b_Spine02', 'chest', 'b_Neck', 'neck_base'), ('b_Neck', 'neck_base', 'b_Head', 'head'), ('b_Head', 'head', None, None),
       ('b_RightUpperArm', 'R_shoulder', 'b_RightForeArm', 'R_elbow'), ('b_RightForeArm', 'R_elbow', 'b_RightHand', 'R_wrist'), ('b_RightHand', 'R_wrist', None, None),
       ('b_LeftUpperArm', 'L_shoulder', 'b_LeftForeArm', 'L_elbow'), ('b_LeftForeArm', 'L_elbow', 'b_LeftHand', 'L_wrist'), ('b_LeftHand', 'L_wrist', None, None),
       ('b_RightLeg01', 'R_hip', 'b_RightLeg02', 'R_knee'), ('b_RightLeg02', 'R_knee', 'b_RightFoot01', 'R_ankle'), ('b_RightFoot01', 'R_ankle', 'b_RightFoot02', 'R_foot'), ('b_RightFoot02', 'R_foot', None, None),
       ('b_LeftLeg01', 'L_hip', 'b_LeftLeg02', 'L_knee'), ('b_LeftLeg02', 'L_knee', 'b_LeftFoot01', 'L_ankle'), ('b_LeftFoot01', 'L_ankle', 'b_LeftFoot02', 'L_foot'), ('b_LeftFoot02', 'L_foot', None, None)]   # the tail keeps its own curl over the back, as a shiba's does
fp = lambda n: F.pose.bones[fb[n]]; tp = lambda n: T.pose.bones[tb[n]]
def tdir_rest(t, tc):
    b = T.data.bones[tb[t]]; w = T.matrix_world
    return ((w @ T.data.bones[tb[tc]].head_local) - (w @ b.head_local)).normalized() if tc else (w.to_3x3() @ (b.matrix_local.to_3x3() @ mathutils.Vector((0, 1, 0)))).normalized()
def fdir(f, fc):
    w = F.matrix_world; b = fp(f)
    return ((w @ fp(fc).head) - (w @ b.head)).normalized() if fc else (w.to_3x3() @ (b.matrix.to_3x3() @ mathutils.Vector((0, 1, 0)))).normalized()
def fdir_rest(f, fc):
    w = F.matrix_world; b = F.data.bones[fb[f]]
    return ((w @ F.data.bones[fb[fc]].head_local) - (w @ b.head_local)).normalized() if fc else (w.to_3x3() @ (b.matrix_local.to_3x3() @ mathutils.Vector((0, 1, 0)))).normalized()
# line the fox up with the shiba: same facing, same shoulder height
def facing(arm, head, hip):
    w = arm.matrix_world; d = (w @ arm.data.bones[head].head_local) - (w @ arm.data.bones[hip].head_local); d.z = 0; return d.normalized()
S.frame_set(0); bpy.context.view_layer.update()
th = (T.matrix_world @ T.data.bones[tb['L_shoulder']].head_local).z; fh = (F.matrix_world @ F.data.bones[fb['b_LeftUpperArm']].head_local).z
k = th / fh; tf = facing(T, tb['head'], tb['pelvis']); ff = facing(F, fb['b_Head'], fb['b_Hip'])
F.matrix_world = mathutils.Matrix.Rotation(ff.to_track_quat('Y', 'Z').rotation_difference(tf.to_track_quat('Y', 'Z')).angle * (1 if ff.cross(tf).z >= 0 else -1), 4, 'Z') @ mathutils.Matrix.Scale(k, 4) @ F.matrix_world
bpy.context.view_layer.update(); print('>scale', round(k, 3), 'shiba shoulder', round(th, 2))
order = [b.name for b in T.data.bones]   # parents come first
def retarget(clip, name):
    ac = [a for a in bpy.data.actions if a.name == clip][0]; ad = F.animation_data or F.animation_data_create(); ad.action = ac
    try: ad.action_slot = ac.slots[0]
    except Exception: pass
    n = int(round(ac.frame_range[1])); new = bpy.data.actions.new(name); T.animation_data_create(); T.animation_data.action = new
    hip0 = F.matrix_world @ F.data.bones[fb['b_Hip']].head_local; cog0 = T.data.bones[tb['COG']].head_local.copy(); feet = []
    for f in range(n + 1):
        S.frame_set(f); bpy.context.view_layer.update()
        for pb in T.pose.bones: pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
        bpy.context.view_layer.update()
        for fs, ts, fc, tc in MAP:
            # the shiba bone's world rotation: its rest turned by the swing that takes the fox's rest direction to its current one
            sw = fdir_rest(fs, fc).rotation_difference(fdir(fs, fc)); pb = tp(ts); bone = pb.bone
            want = (sw.to_matrix() @ (T.matrix_world.to_3x3() @ bone.matrix_local.to_3x3())).normalized()
            parent = (T.matrix_world.to_3x3() @ pb.parent.matrix.to_3x3()).normalized() if pb.parent else T.matrix_world.to_3x3()
            rest_local = (bone.parent.matrix_local.to_3x3().inverted() @ bone.matrix_local.to_3x3()) if bone.parent else bone.matrix_local.to_3x3()
            pb.rotation_quaternion = (rest_local.inverted() @ parent.inverted() @ want).to_quaternion()
            if ts == 'COG':
                d = (F.matrix_world @ fp('b_Hip').head) - hip0; dl = T.matrix_world.to_3x3().inverted() @ d
                pb.location = (bone.matrix_local.to_3x3().inverted() @ dl)
            bpy.context.view_layer.update()
        for pb in T.pose.bones: pb.keyframe_insert('rotation_quaternion', frame=f); pb.keyframe_insert('location', frame=f)
        feet.append([tuple(T.matrix_world @ tp(x).head) for x in ('L_foot', 'R_foot', 'L_hand', 'R_hand')])
    # the planted paw: lowest point of each foot; speed = how far it travels backward while low
    sp = []
    for j in range(4):
        zs = [ff_[j][2] for ff_ in feet]; lo = min(zs)
        for f in range(n):
            if feet[f][j][2] < lo + 0.15 * (max(zs) - lo) and feet[f + 1][j][2] < lo + 0.15 * (max(zs) - lo): sp.append(math.hypot(feet[f + 1][j][0] - feet[f][j][0], feet[f + 1][j][1] - feet[f][j][1]) * S.render.fps)
    v = sum(sp) / max(1, len(sp)); low = min(min(ff_[j][2] for ff_ in feet) for j in range(4))
    print('>', name, 'frames', n, 'planted paw speed', round(v, 2), 'units/s', 'lowest paw', round(low, 2)); return {'frames': n, 'speed': v, 'low': low}
info = {'shoulder': th, 'correr': retarget('Run', 'correr'), 'caminar': retarget('Walk', 'caminar'), 'fps': S.render.fps}

# up at the counter: from his standing pose he rears on his hind legs, nose up, front paws reaching the edge of a 95 cm counter,
# looks over it, then drops back down. Keyed by hand on the hips and the paws; IK keeps the hind feet planted and lays the front paws.
def trepar():
    st = [a for a in bpy.data.actions if 'standing' in a.name][0]; ad = T.animation_data; ad.action = st
    try: ad.action_slot = st.slots[0]
    except Exception: pass
    S.frame_set(0); bpy.context.view_layer.update(); w = T.matrix_world; wi = w.inverted()
    base = {pb.name: (pb.location.copy(), pb.rotation_quaternion.copy()) for pb in T.pose.bones}
    new = bpy.data.actions.new('trepar'); ad.action = new
    for pb in T.pose.bones: pb.location, pb.rotation_quaternion = base[pb.name]
    bpy.context.view_layer.update()
    P = lambda n: (w @ tp(n).head).copy()
    feet = {k: P(k + '_foot') for k in ('L', 'R')}; paws = {k: P(k + '_hand') for k in ('L', 'R')}; hip = (P('L_hip') + P('R_hip')) / 2
    E = {}
    for k in ('L', 'R'):
        for part, pos in (('foot', feet[k]), ('hand', paws[k])):
            e = bpy.data.objects.new(k + part, None); S.collection.objects.link(e); e.location = pos; E[k + part] = e
        c = tp(k + '_ankle').constraints.new('IK'); c.target = E[k + 'foot']; c.chain_count = 3
        c = tp(k + '_wrist').constraints.new('IK'); c.target = E[k + 'hand']; c.chain_count = 3
    cog = tp('COG'); cog0 = (w @ cog.matrix).copy()
    # frame, pitch (deg, nose up), hips back and up (units), where the front paws go
    plan = [(0, 0, 0, 0, None), (5, -6, -2, -4, None), (10, 50, 8, 3, 'up'), (13, 66, 10, 5, 'edge'), (40, 65, 10, 5, 'edge'), (46, 32, 5, 2, 'mid'), (52, 0, 0, 0, None)]
    fwd = mathutils.Vector((0, -1, 0))
    for f, deg, back, up, paw in plan:
        S.frame_set(f); a = math.radians(-deg); piv = hip
        M = mathutils.Matrix.Translation(piv + mathutils.Vector((0, back, up))) @ mathutils.Matrix.Rotation(a, 4, 'X') @ mathutils.Matrix.Translation(-piv) @ cog0
        cog.matrix = wi @ M; bpy.context.view_layer.update(); cog.keyframe_insert('location', frame=f); cog.keyframe_insert('rotation_quaternion', frame=f)
        # neck and head take back most of the pitch, so he looks over the counter, not at the sky
        for n, k in (('neck_base', 0.42), ('head', 0.40)):
            b = tp(n); b.rotation_quaternion = base[b.name][1]; bpy.context.view_layer.update()
            hw = (w @ b.matrix).copy(); hp = hw.to_translation(); R = mathutils.Matrix.Translation(hp) @ mathutils.Matrix.Rotation(-a * k, 4, 'X') @ mathutils.Matrix.Translation(-hp)
            b.matrix = wi @ (R @ hw); bpy.context.view_layer.update(); b.keyframe_insert('rotation_quaternion', frame=f)
        for k in ('L', 'R'):
            e = E[k + 'hand']; sh = w @ tp(k + '_shoulder').head
            if paw is None: e.location = paws[k]
            elif paw == 'up': e.location = sh + fwd * 24 + mathutils.Vector((0, 0, 16))
            elif paw == 'edge': e.location = mathutils.Vector((paws[k].x, sh.y - 15, 107.0))
            else: e.location = sh + fwd * 20 - mathutils.Vector((0, 0, 20))
            e.keyframe_insert('location', frame=f)
    bpy.context.view_layer.objects.active = T; T.select_set(True); bpy.ops.object.mode_set(mode='POSE'); bpy.ops.pose.select_all(action='SELECT')
    bpy.ops.nla.bake(frame_start=0, frame_end=52, visual_keying=True, clear_constraints=True, use_current_action=True, bake_types={'POSE'})
    bpy.ops.object.mode_set(mode='OBJECT')
    for e in E.values(): bpy.data.objects.remove(e, do_unlink=True)
    # paws laid over the edge: the wrists flex while he leans on the counter (IK leaves them pointing along the forearm)
    flex = math.radians(float(__import__('os').environ.get('FLEX', '105'))); ax = __import__('os').environ.get('FLEXAX', 'X')
    if flex:
        for f in range(0, 53):
            k = max(0.0, min(1.0, (f - 9) / 4)) * max(0.0, min(1.0, (44 - f) / 4)); S.frame_set(f)
            for side in ('L', 'R'):
                for n, share in ((side + '_wrist', 0.45), (side + '_hand', 0.55)):
                    b = tp(n); b.rotation_quaternion = b.rotation_quaternion @ mathutils.Quaternion(mathutils.Vector({'X': (1, 0, 0), 'Y': (0, 1, 0), 'Z': (0, 0, 1)}[ax]), flex * share * k); b.keyframe_insert('rotation_quaternion', frame=f)
    S.frame_set(25); bpy.context.view_layer.update(); pz = (w @ tp('L_hand').head); print('>trepar f25 paw', [round(x, 1) for x in pz], 'head', [round(x, 1) for x in (w @ tp('head').head)], 'foot', [round(x, 1) for x in (w @ tp('L_foot').head)])
    info['trepar'] = {'paw': [pz.x, pz.y, pz.z], 'hold': 13, 'down': 40, 'frames': 52}
trepar()
T.animation_data.action = None
for o in list(S.objects):
    if o not in tobj or o.name.startswith('Icosphere'): bpy.data.objects.remove(o, do_unlink=True)
for a in list(bpy.data.actions):
    if a.name in ('Run', 'Walk', 'Survey') or 'play_dead' in a.name or 'rollover' in a.name: bpy.data.actions.remove(a)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_animations=True, export_animation_mode='ACTIONS', export_image_format='JPEG', export_jpeg_quality=85)
json.dump(info, open(out.replace('.glb', '.json'), 'w')); print('>written', out)
