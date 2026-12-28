# The cook's right hand from a Microsoft Rocketbox avatar (MIT; docs/ASSETS.md): four grips posed on its own finger bones, cut at the wrist,
# moved into the game's hand frame (wrist at the origin, fingers toward -z, back of the hand +y, thumb on -x) and saved as one glb.
# The tongs grip is fitted, not guessed: the fingers close until their pads reach a bar the size of both tong arms squeezed together.
#   /home/user/bvenv/bin/python tools/blender/mano.py   ->  public/models/mano/mano.glb  + mano_uv.json (the texture window to crop)
import bpy, json, math, os, sys
from mathutils import Vector, Euler
SRC = '/home/user/rb/Ruben/Male_Adult_14.fbx'; OUT = os.path.join(os.path.dirname(__file__), '../../public/models/mano')
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.fbx(filepath=SRC)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]; body = [o for o in bpy.data.objects if o.type == 'MESH'][0]; MW = arm.matrix_world
def BH(n): return MW @ arm.data.bones[n].head_local
W = BH('Bip01 R Hand'); F1, F2, F4 = BH('Bip01 R Finger1'), BH('Bip01 R Finger2'), BH('Bip01 R Finger4')
f = (F2 - W).normalized(); side = F1 - F4; side = (side - side.dot(f) * f).normalized(); X = -side; Z = -f; Y = Z.cross(X)
def H(p): d = p - W; return Vector((d.dot(X), d.dot(Y), d.dot(Z)))
upd = lambda: bpy.context.view_layer.update()
PB = arm.pose.bones
for pb in PB: pb.rotation_mode = 'XYZ'
FING = {n: [f'Bip01 R Finger{n}', f'Bip01 R Finger{n}1', f'Bip01 R Finger{n}2'] for n in range(5)}
def chain_pts(n):  # joint heads and the tip, in the hand frame, with points along each bone
  pts = []
  for b in FING[n]:
    h, t = H(MW @ PB[b].head), H(MW @ PB[b].tail)
    for k in range(5): pts.append(h.lerp(t, k / 4))
  return pts, H(MW @ PB[FING[n][2]].tail)
def curl(n, a, b, c):
  for bone, v in zip(FING[n], (a, b, c)): PB[bone].rotation_euler = (0, 0, v)
def reset():
  for pb in PB: pb.rotation_euler = (0, 0, 0)
# ---------------------------------------------------------------- the bar the fingers close on
A = math.radians(30); D = Vector((math.cos(A), 0, math.sin(A))); C = Vector((0.0, -0.030, -0.083)); R = 0.0155
def axis_dist(p): q = p - C; return (q - q.dot(D) * D).length
def fit_fingers():
  out = {}
  for n in (1, 2, 3, 4):
    best = None
    for i in range(0, 120):
      k = -0.3 + i * 0.02; curl(n, k * 1.0, k * 1.15, k * 0.8); upd(); pts, tip = chain_pts(n)
      pen = sum(max(0, (R + 0.0075) - axis_dist(p)) for p in pts[5:]) * 40
      score = abs(axis_dist(tip) - (R + 0.0075)) + pen + (0.02 if tip.y > C.y + 0.004 else 0)
      if best is None or score < best[0]: best = (score, k)
    k = best[1]; curl(n, k * 1.0, k * 1.15, k * 0.8); out[n] = round(k, 3)
  upd(); return out
def fit_thumb(target, avoid=True):
  best = None
  for ex in [i * 0.2 - 1.2 for i in range(13)]:
    for ez in [i * 0.2 - 1.2 for i in range(13)]:
      for c in (0.0, 0.3, 0.6):
        PB[FING[0][0]].rotation_euler = (ex, 0, ez); PB[FING[0][1]].rotation_euler = (0, 0, c); PB[FING[0][2]].rotation_euler = (0, 0, c * 0.8); upd()
        pts, tip = chain_pts(0); pen = sum(max(0, (R + 0.009) - axis_dist(p)) for p in pts[3:]) * 40 if avoid else 0
        s = (tip - target).length + pen
        if best is None or s < best[0]: best = (s, ex, ez, c)
  _, ex, ez, c = best; PB[FING[0][0]].rotation_euler = (ex, 0, ez); PB[FING[0][1]].rotation_euler = (0, 0, c); PB[FING[0][2]].rotation_euler = (0, 0, c * 0.8); upd()
  return best
# ---------------------------------------------------------------- cutting the hand off the posed body
SLEEVE = 0.152   # body-texture v where the painted shirt cuff starts, above the hand's island
HANDSET = {'Bip01 R Hand'} | {b for n in FING for b in FING[n]}
def bake(name):
  dg = bpy.context.evaluated_depsgraph_get(); ev = body.evaluated_get(dg); me = ev.to_mesh(); vg = {g.index: g.name for g in body.vertex_groups}
  keep = set()
  for v in body.data.vertices:
    w = sum(g.weight for g in v.groups if vg.get(g.group) in HANDSET)
    if w >= 0.5: keep.add(v.index)
  uvl = me.uv_layers.active.data; verts, uvs, idx, remap = [], [], [], {}
  for poly in me.polygons:
    if not all(v in keep for v in poly.vertices): continue
    if max(uvl[li].uv[1] for li in poly.loop_indices) > SLEEVE: continue   # faces on the wrist's cut edge that sample the shirt cuff
    tri = []
    for li in poly.loop_indices:
      lp = me.loops[li]; key = (lp.vertex_index, round(uvl[li].uv[0], 5), round(uvl[li].uv[1], 5))
      if key not in remap: remap[key] = len(verts); verts.append(H(body.matrix_world @ me.vertices[lp.vertex_index].co)); uvs.append(tuple(uvl[li].uv))
      tri.append(remap[key])
    for i in range(1, len(tri) - 1): idx += [tri[0], tri[i], tri[i + 1]]
  ev.to_mesh_clear()
  m = bpy.data.meshes.new(name); m.from_pydata([tuple(v) for v in verts], [], [idx[i:i + 3] for i in range(0, len(idx), 3)]); uv = m.uv_layers.new(name='UVMap')
  for poly in m.polygons:
    for li in poly.loop_indices: uv.data[li].uv = uvs[m.loops[li].vertex_index]
  for p in m.polygons: p.use_smooth = True
  o = bpy.data.objects.new(name, m); bpy.context.scene.collection.objects.link(o)
  mod = o.modifiers.new('sub', 'SUBSURF'); mod.levels = 1; mod.render_levels = 1
  return o, uvs
# ---------------------------------------------------------------- the four grips
made, allu = [], []
# fitted by tools/blender/agarre.py on the game's own tongs (GRIPS.pinza in src/render/hands.ts holds the matching wrist frame)
# ring and little finger close into the palm under the lower arm, as in a real grip (the fit left them straight)
reset(); KS = {1: 1.250, 2: 1.460, 3: 1.520, 4: 1.560}; TH = (0.500, 1.000, 0.600)
for n, k in KS.items(): curl(n, k, k * 1.15, k * 0.8)
PB[FING[0][0]].rotation_euler = (TH[0], 0, TH[1]); PB[FING[0][1]].rotation_euler = (0, 0, TH[2]); PB[FING[0][2]].rotation_euler = (0, 0, TH[2] * 0.8); upd(); o, u = bake('pinza'); made.append(o); allu += u
reset()
for n, (a, b, c) in {1: (0.85, 1.15, 0.55), 2: (0.93, 1.2, 0.6), 3: (0.99, 1.2, 0.6), 4: (1.05, 1.15, 0.6)}.items(): curl(n, a, b, c)
PB[FING[0][0]].rotation_euler = (0.5, 0, 0.55); PB[FING[0][1]].rotation_euler = (0, 0, 0.35); PB[FING[0][2]].rotation_euler = (0, 0, 0.3); upd(); o, u = bake('puno'); made.append(o); allu += u
reset()
for n, (a, b, c) in {1: (0.37, 0.4, 0.22), 2: (0.43, 0.44, 0.24), 3: (0.55, 0.6, 0.25), 4: (0.63, 0.65, 0.25)}.items(): curl(n, a, b, c)
upd(); _, tip1 = chain_pts(1); fit_thumb(tip1 + Vector((0.004, -0.006, 0.006)), avoid=False); o, u = bake('pizca'); made.append(o); allu += u
reset()
for n in (1, 2, 3, 4): curl(n, -0.25, -0.2, -0.1)
upd(); o, u = bake('palma'); made.append(o); allu += u
# ---------------------------------------------------------------- texture window: every uv of the hand, padded, so the crop stays small
us = [p[0] for p in allu]; vs = [p[1] for p in allu]; pad = 0.01; win = [max(0, min(us) - pad), max(0, min(vs) - pad), min(1, max(us) + pad), min(1, max(vs) + pad)]
for o in made:
  for l in o.data.uv_layers.active.data: l.uv = ((l.uv[0] - win[0]) / (win[2] - win[0]), (l.uv[1] - win[1]) / (win[3] - win[1]))
for o in list(bpy.data.objects):
  if o not in made: bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'mano.glb'), export_format='GLB', use_selection=True, export_materials='NONE', export_apply=True, export_yup=False, export_normals=True, export_texcoords=True)
json.dump({'window': win, 'source': SRC}, open(os.path.join(OUT, 'mano_uv.json'), 'w'))
print('done', win, [len(o.data.vertices) for o in made])
