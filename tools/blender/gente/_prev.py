"""Quick look at a finished person: python _prev.py <x.glb> <out.jpg> [views] [size] [samples] ; views: cara,tres,perfil,otro,nuca,busto,mesa,mesa3,manos,cuerpo,ojos (suffix ' = seated pose)."""
import bpy, sys, math
from mathutils import Matrix, Vector, Quaternion
from PIL import Image
glb, out = sys.argv[1], sys.argv[2]; views = (sys.argv[3] if len(sys.argv) > 3 else 'cara,tres,perfil,mesa').split(','); S = int(sys.argv[4]) if len(sys.argv) > 4 else 560; N = int(sys.argv[5]) if len(sys.argv) > 5 else 40
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=glb)
A = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]; B = A.pose.bones; sc = bpy.context.scene
for m in bpy.data.materials:
    if not m.use_nodes or not m.name.startswith('g_'): continue
    nt = m.node_tree; b = [n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'][0]; r = b.inputs['Roughness']
    b.inputs['Metallic'].default_value = 0
    if r.is_linked and m.name in ('g_head', 'g_body'):      # carried as gloss
        l = r.links[0]; mp = nt.nodes.new('ShaderNodeMapRange'); mp.inputs['To Min'].default_value = 0.92; mp.inputs['To Max'].default_value = 0.28; nt.links.new(l.from_socket, mp.inputs['Value']); nt.links.new(mp.outputs[0], r)
    if m.name in ('g_opacity', 'g_pelo'):
        a = b.inputs['Alpha']
        if a.is_linked: l = a.links[0]; g = nt.nodes.new('ShaderNodeMath'); g.operation = 'GREATER_THAN'; g.inputs[1].default_value = 0.4; nt.links.new(l.from_socket, g.inputs[0]); nt.links.new(g.outputs[0], a)
W = A.matrix_world; wi = W.inverted()
def J(n): return (W @ B['Bip01 ' + n].matrix).translation.copy()
def turn(n, M):      # rotate bone n by the world rotation M about its own head
    bpy.context.view_layer.update(); b = B['Bip01 ' + n]; w = W @ b.matrix; p = w.translation.copy(); b.matrix = wi @ (Matrix.Translation(p) @ M.to_4x4() @ Matrix.Translation(-p) @ w); bpy.context.view_layer.update()
def frame(d, n): a = d.normalized(); c = a.cross(n).normalized(); b = c.cross(a); return Matrix((a, b, c)).transposed()
def aim(d0, n0, d1, n1): return frame(d1, n1) @ frame(d0, n0).transposed()
def sit():      # the same two-bone reach the game uses (src/render/people/avatar.ts)
    fwd = Vector((0, -1, 0)); hands = {}
    for s, g in (('L', 1), ('R', -1)):
        turn(f'{s} Thigh', Matrix.Rotation(math.radians(-84), 3, 'X')); turn(f'{s} Calf', Matrix.Rotation(math.radians(84), 3, 'X'))
        sh, el, wr = J(f'{s} UpperArm'), J(f'{s} Forearm'), J(f'{s} Hand'); la, lb = (el - sh).length, (wr - el).length
        T = Vector((g * 0.20, sh.y - 0.36, J('Pelvis').z + 0.24)); d = T - sh; L = min(d.length, .97 * (la + lb)); d.normalize(); c = (la * la + L * L - lb * lb) / (2 * la * L); h = la * math.sqrt(max(0, 1 - c * c)); pole = Vector((g * .55, .55, -.75)); side = (pole - d * pole.dot(d)).normalized(); E = sh + d * la * c + side * h
        d0 = el - sh; n0 = d0.cross(fwd); d1 = E - sh; f1 = T - E; n1 = d1.cross(f1); R1 = aim(d0, n0, d1, n1); e0 = wr - el; R2 = aim(e0, n0, f1, n1)
        fi = lambda n: J(f'{s} Finger{n}'); f = (fi(2) - wr).normalized(); ac = (fi(1) - fi(3)).normalized(); back = ac.cross(f) * g; hf = f.copy()
        turn(f'{s} UpperArm', R1); turn(f'{s} Forearm', R2 @ R1.transposed()); H = aim(hf, back, Vector((-g * .35, -.9, -.12)), Vector((g * .25, -.1, 1))); turn(f'{s} Hand', H @ R2.transposed())
        ax = back.cross(hf); 
        for k in range(5):
            for q in range(3):
                n = f'{s} Finger{k}{q or ""}'; axw = (H @ ax); turn(n, Matrix.Rotation((.12 + .1 * q if k == 0 else .22 + .16 * q + .05 * k), 3, axw))
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = N; sc.cycles.use_denoising = True; sc.render.threads_mode = 'FIXED'; sc.render.threads = 2; sc.cycles.max_bounces = 4; sc.cycles.transparent_max_bounces = 40
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = 0.1
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']; tc = w.node_tree.nodes.new('ShaderNodeTexCoord'); sp = w.node_tree.nodes.new('ShaderNodeSeparateXYZ'); cr = w.node_tree.nodes.new('ShaderNodeValToRGB'); w.node_tree.links.new(tc.outputs['Generated'], sp.inputs[0]); w.node_tree.links.new(sp.outputs[2], cr.inputs[0]); w.node_tree.links.new(cr.outputs[0], bg.inputs[0])
e = cr.color_ramp.elements; e[0].position = 0; e[0].color = (.09, .12, .05, 1); e[1].position = .9; e[1].color = (.30, .5, .95, 1); k = cr.color_ramp.elements.new(.02); k.color = (.75, .85, 1, 1); bg.inputs[1].default_value = 0.85
sl = bpy.data.lights.new('s', 'SUN'); sl.energy = 4.0; sl.angle = .02; sl.color = (1, .86, .70); so = bpy.data.objects.new('s', sl); sc.collection.objects.link(so); so.rotation_euler = Vector((-.62, .85, -.95)).to_track_quat('-Z', 'Y').to_euler()
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co; cam.sensor_width = 36
bpy.context.view_layer.update(); eye = (J('LEye') + J('REye')) / 2; ims = []; seated = False
V = {'cara': (0, .05, 1.0, -.03, .30), 'tres': (38, .05, 1.0, -.03, .30), 'otro': (-40, .05, 1.0, -.03, .30), 'perfil': (90, .02, 1.0, -.03, .32), 'nuca': (160, .15, 1.0, -.03, .34), 'ojos': (12, .0, .6, 0, .13), 'boca': (20, -.05, .6, -.07, .14), 'bajo': (15, -.25, 1.0, -.06, .32), 'busto': (18, .05, 1.6, -.16, .62), 'mesa': (0, .20, 2.2, -.34, .95), 'mesa3': (42, .25, 2.2, -.34, .95), 'lado': (90, .1, 2.2, -.36, 1.0), 'atras': (170, .3, 2.2, -.30, .95), 'manos': (15, .55, 1.4, -.45, .55), 'codo': (75, .15, 1.6, -.35, .55), 'cuerpo': (25, .1, 4, -.75, 2.0), 'torso': (0, .05, 2.4, -.35, .95), 'gorro': (20, .45, 1.0, .06, .34), 'jaw': (30, -.05, .8, -.10, .13), 'cuello': (25, .35, 1.0, -.16, .30)}
for v in views:
    p = v.endswith("'"); v = v.rstrip("'")
    if (p or v in ('mesa', 'mesa3', 'lado', 'manos', 'codo', 'atras')) and not seated: sit(); seated = True
    a, up, d, dz, span = V[v]; a = math.radians(a); at = eye + Vector((0, 0.03, dz)); co.location = at + Vector((math.sin(a) * d, -math.cos(a) * d, up * d)); co.rotation_euler = (at - co.location).to_track_quat('-Z', 'Y').to_euler(); cam.angle = 2 * math.atan(span / 2 / d)
    sc.render.resolution_x = S; sc.render.resolution_y = int(S * 1.12); sc.render.filepath = '/tmp/_hp.png'; bpy.ops.render.render(write_still=True); ims.append(Image.open('/tmp/_hp.png').convert('RGB'))
c = min(4, len(ims)) if len(ims) != 6 else 3; r = (len(ims) + c - 1) // c; o = Image.new('RGB', (c * S, r * ims[0].size[1]))
for i, im in enumerate(ims): o.paste(im, (i % c * S, i // c * im.size[1]))
o.save(out, quality=92)
