"""Top-down orthographic renders of a photo-scan: unlit colour, height and normal, for tools/carne_texturas.py.  python tools/blender/scan_ortho.py in.glb out_prefix px [top|bottom|front]"""
import bpy, sys, math, mathutils
f, out, px = sys.argv[1], sys.argv[2], int(sys.argv[3]); view = sys.argv[4] if len(sys.argv) > 4 else 'top'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=f)
ms = [o for o in bpy.data.objects if o.type == 'MESH']
img = None
for m in bpy.data.materials:
    if m.use_nodes:
        for n in m.node_tree.nodes:
            if n.type == 'TEX_IMAGE' and n.image and img is None: img = n.image
pts = [o.matrix_world @ v.co for o in ms for v in o.data.vertices]
mn = mathutils.Vector([min(p[i] for p in pts) for i in range(3)]); mx = mathutils.Vector([max(p[i] for p in pts) for i in range(3)])
c = (mn + mx) / 2; s = mx - mn
def mat(kind):
    m = bpy.data.materials.new(kind); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    o = nt.nodes.new('ShaderNodeOutputMaterial'); e = nt.nodes.new('ShaderNodeEmission'); nt.links.new(e.outputs[0], o.inputs[0])
    if kind == 'col':
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; t.interpolation = 'Cubic'; nt.links.new(t.outputs[0], e.inputs[0])
    elif kind == 'hgt':
        g = nt.nodes.new('ShaderNodeNewGeometry'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); mr = nt.nodes.new('ShaderNodeMapRange')
        nt.links.new(g.outputs['Position'], sp.inputs[0]); ax = {'top': 2, 'bottom': 2, 'front': 1}[view]
        nt.links.new(sp.outputs[ax], mr.inputs[0]); lo, hi = mn[ax], mx[ax]
        if view in ('bottom', 'front'): lo, hi = hi, lo
        mr.inputs[1].default_value = lo; mr.inputs[2].default_value = hi; nt.links.new(mr.outputs[0], e.inputs[0])
    else:
        g = nt.nodes.new('ShaderNodeNewGeometry'); vm = nt.nodes.new('ShaderNodeVectorMath'); vm.operation = 'MULTIPLY_ADD'
        vm.inputs[1].default_value = (0.5, 0.5, 0.5); vm.inputs[2].default_value = (0.5, 0.5, 0.5); nt.links.new(g.outputs['Normal'], vm.inputs[0]); nt.links.new(vm.outputs[0], e.inputs[0])
    return m
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 4; sc.cycles.use_denoising = False
sc.view_settings.view_transform = 'Standard'; sc.render.film_transparent = True; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
if view == 'top': co.location = (c.x, c.y, mx.z + 1); co.rotation_euler = (0, 0, 0); w, h = s.x, s.y
elif view == 'bottom': co.location = (c.x, c.y, mn.z - 1); co.rotation_euler = (math.pi, 0, 0); w, h = s.x, s.y
else: co.location = (c.x, mn.y - 1, c.z); co.rotation_euler = (math.pi / 2, 0, 0); w, h = s.x, s.z
cam.ortho_scale = max(w, h) * 1.02; cam.clip_end = 10 + max(s) * 3
sc.render.resolution_x = px if w >= h else int(px * w / h); sc.render.resolution_y = px if h >= w else int(px * h / w)
for kind in ('col', 'hgt', 'nrm'):
    m = mat(kind)
    for o in ms:
        o.data.materials.clear(); o.data.materials.append(m)
    if kind != 'col': sc.view_settings.view_transform = 'Raw' if hasattr(sc.view_settings, 'view_transform') else 'Standard'
    try: sc.view_settings.view_transform = 'Raw' if kind != 'col' else 'Standard'
    except Exception: pass
    sc.render.filepath = f'{out}_{kind}.png'; bpy.ops.render.render(write_still=True)
print('RES', out, 'size m', [round(x, 4) for x in s], 'px', sc.render.resolution_x, sc.render.resolution_y)
