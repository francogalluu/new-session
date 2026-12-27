"""Look at a finished guest without the game: Cycles on the CPU, sun plus sky, several views on one sheet.

  python tools/blender/gente_ver.py <in.glb> <out.png> [views] [px] [samples]
views: comma list of frente, tres (3/4), perfil, atras, cuerpo (seated, 3/4), mesa (seated, front), manos, parado, lejos (3 m); default frente,tres,perfil,cuerpo
"""
import bpy, sys, os, math
from mathutils import Vector, Matrix, Quaternion
from PIL import Image
src, out = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]); views = (sys.argv[3] if len(sys.argv) > 3 else 'frente,tres,perfil,cuerpo').split(','); px = int(sys.argv[4]) if len(sys.argv) > 4 else 512; spp = int(sys.argv[5]) if len(sys.argv) > 5 else 40
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; bpy.ops.import_scene.gltf(filepath=src)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]; ms = [o for o in bpy.data.objects if o.type == 'MESH' and o.find_armature() is arm]
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o not in ms: bpy.data.objects.remove(o)
for m in bpy.data.materials:      # the maps carry gloss in the roughness channel (bright = shiny): invert it, as the game does; hair is cut at alpha 0.4
    if not m.use_nodes: continue
    nt = m.node_tree; b = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED']
    if not b: continue
    b = b[0]; r = b.inputs['Roughness']
    if r.links and ('body' in m.name or 'head' in m.name):
        s = r.links[0].from_socket; mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs['To Min'].default_value = 0.80; mr.inputs['To Max'].default_value = 0.22; nt.links.new(s, mr.inputs[0]); nt.links.new(mr.outputs[0], r)
    a = b.inputs['Alpha']
    if a.links and 'opacity' in m.name:
        s = a.links[0].from_socket; c = nt.nodes.new('ShaderNodeMath'); c.operation = 'GREATER_THAN'; c.inputs[1].default_value = 0.4; nt.links.new(s, c.inputs[0]); nt.links.new(c.outputs[0], a)
A = arm.matrix_world; B = lambda n: arm.pose.bones['Bip01 ' + n]; at = lambda n: A @ B(n).head
def aim(n, to, d):
    """Turn bone n so the joint `to` lies in world direction d."""
    bpy.context.view_layer.update(); p = at(n); c = (at(to) - p).normalized(); q = c.rotation_difference(Vector(d).normalized()); M = A @ B(n).matrix; L = Matrix.Translation(p) @ q.to_matrix().to_4x4() @ Matrix.Translation(-p); B(n).matrix = A.inverted() @ L @ M; bpy.context.view_layer.update()
def seat():
    for s, x in (('L', 1), ('R', -1)):
        aim(s + ' Thigh', s + ' Calf', (x * 0.10, -1, -0.04)); aim(s + ' Calf', s + ' Foot', (0, 0.05, -1)); aim(s + ' Foot', s + ' Toe0', (x * 0.1, -1, -0.45))
        aim(s + ' UpperArm', s + ' Forearm', (x * 0.28, -0.62, -0.95)); aim(s + ' Forearm', s + ' Hand', (-x * 0.42, -1, 0.10)); aim(s + ' Hand', s + ' Finger2', (-x * 0.30, -1, -0.22))
def stand():
    for s, x in (('L', 1), ('R', -1)): aim(s + ' UpperArm', s + ' Forearm', (x * 0.22, 0.02, -1)); aim(s + ' Forearm', s + ' Hand', (x * 0.05, -0.25, -1))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes['Background']; tc = nt.nodes.new('ShaderNodeTexCoord'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); cr = nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(tc.outputs['Generated'], sp.inputs[0]); mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs[1].default_value = -1; nt.links.new(sp.outputs[2], mr.inputs[0]); nt.links.new(mr.outputs[0], cr.inputs[0]); nt.links.new(cr.outputs[0], bg.inputs[0]); e = cr.color_ramp.elements; e[0].position = 0.47; e[0].color = (0.13, 0.15, 0.07, 1); e[1].position = 0.53; e[1].color = (0.75, 0.82, 0.92, 1); bg.inputs[1].default_value = 0.8
sd = bpy.data.lights.new('sun', 'SUN'); sd.energy = 3.4; sd.angle = 0.03; sd.color = (1, 0.90, 0.76); so = bpy.data.objects.new('sun', sd); sc.collection.objects.link(so); so.rotation_euler = Vector((0.55, -0.62, 0.75)).to_track_quat('Z', 'Y').to_euler()
cd = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam; cd.sensor_width = 36
sc.render.engine = 'CYCLES'; sc.cycles.samples = spp; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 5; sc.cycles.transparent_max_bounces = 24; sc.render.threads_mode = 'FIXED'; sc.render.threads = int(os.environ.get('HILOS', '2')); sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = 0.35
bpy.context.view_layer.update(); H = at('Head'); eye = (at('LEye') + at('REye')) / 2; rest = {b.name: b.matrix_basis.copy() for b in arm.pose.bones}
V = {'frente': (0, 0.9, 0.0, 85), 'tres': (0.75, 0.9, 0.02, 85), 'perfil': (math.pi / 2, 0.9, 0.0, 85), 'atras': (2.6, 0.95, 0.12, 80), 'cuerpo': (0.6, 2.3, 0.25, 62), 'mesa': (0.0, 2.2, 0.15, 62), 'manos': (0.45, 1.1, 0.35, 70), 'parado': (0.55, 4.2, 0.1, 62), 'lejos': (0.3, 3.0, 0.1, 62), 'ojos': (0.25, 0.55, 0.0, 120), 'espalda': (2.7, 2.6, 0.3, 62)}
ims = []; f = eye + Vector((0, 0.06, -0.045))
for v in views:
    a, d, up, lens = V[v]; g = f
    for b in arm.pose.bones: b.matrix_basis = rest[b.name]
    if v in ('cuerpo', 'mesa', 'manos', 'lejos'): seat()
    if v in ('parado', 'espalda'): stand()
    bpy.context.view_layer.update()
    if v in ('cuerpo', 'mesa', 'lejos'): g = f + Vector((0, -0.08, -0.38))
    if v == 'manos': g = (at('L Hand') + at('R Hand')) / 2 + Vector((0, -0.04, 0))
    if v in ('parado', 'espalda'): g = Vector((0, 0, f.z * (0.55 if v == 'parado' else 0.8)))
    if v == 'ojos': g = eye + Vector((0, 0, -0.012))
    cam.location = g + Vector((math.sin(a) * d, -math.cos(a) * d, up)); cam.rotation_euler = (g - cam.location).to_track_quat('-Z', 'Y').to_euler(); cd.lens = lens
    sc.render.resolution_x = px; sc.render.resolution_y = int(px * (1.2 if v not in ('manos', 'ojos') else 0.8)); sc.render.filepath = out + f'.{v}.png'; bpy.ops.render.render(write_still=True); ims.append(Image.open(out + f'.{v}.png').convert('RGB'))
h = max(i.size[1] for i in ims); S = Image.new('RGB', (sum(i.size[0] for i in ims), h)); x = 0
for i in ims: S.paste(i, (x, 0)); x += i.size[0]
S.save(out); [os.remove(out + f'.{v}.png') for v in set(views)]; print('VISTO', out)
