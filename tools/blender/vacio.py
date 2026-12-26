"""Whole raw flank (vacío) hanging from a hook in Don Cacho's shop, modelled and baked in Blender.

Run headless:  python tools/blender/vacio.py public/models   (needs the `bpy` package, Blender 5.x as a Python module)
Same pipeline and file layout as costillar.py: vacio.bin plus vacio_{color,normal,ao}. Local frame +y up, +z toward the
viewer (the meat side), origin at the centre of the sheet. The fat cap is on the back.
"""
import sys, os, math, random
import bpy, bmesh
import numpy as np
from mathutils import Vector, noise

OUT = sys.argv[-1] if len(sys.argv) > 1 and not sys.argv[-1].endswith('.py') else '.'
os.makedirs(OUT, exist_ok=True)
random.seed(5)
W, H, T = 0.38, 0.84, 0.036          # widest, tall, thickest

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def sm(a, b, t):
    t = max(0.0, min(1.0, (t - a) / (b - a))); return t * t * (3 - 2 * t)

def mix(c0, c1, k):
    return [c0[j] * (1 - k) + c1[j] * k for j in range(3)]

def shape(u, v, side, detail):
    """u,v in -0.5..0.5 across and up; side +1 meat side (toward viewer, Blender -y), -1 fat side."""
    # outline: a long lobe, pinched where the hook goes through at the top, broad and ragged at the bottom
    hw = max(0.0, 1 - (2 * v) ** 2) ** 0.42 * (0.70 + 0.30 * sm(0.42, -0.25, v))
    wob = 1 + (0.13 * noise.noise(Vector((v * 4.0, 1.7 + 3 * (u > 0), 0.3))) + 0.05 * noise.noise(Vector((v * 15.0, 4.1 + 3 * (u > 0), 0.9))) + 0.025 * noise.noise(Vector((v * 45.0, 2.0 + 3 * (u > 0), 5.0)))) * min(1.0, abs(2 * u) * 1.5)   # each side frays on its own
    x = u * W * hw * wob + 0.035 * math.sin(v * 3.1) * W
    z = v * H
    # the sheet sags and folds a little under its own weight
    y = 0.05 * (2 * u) ** 2 * W + 0.018 * noise.noise(Vector((z * 3.0, 2.2, 0.1))) + 0.010 * noise.noise(Vector((x * 4, z * 5, 1.7))) + 0.006 * noise.noise(Vector((x * 9, z * 4, 8.0)))
    edge = max(0.0, 1 - max(abs(2 * u), abs(2 * v) ** 1.6) ** 5)
    h = 0.5 * T * edge ** 0.6 * (0.75 + 0.25 * sm(0.4, -0.3, v)) + 0.0025
    lump = noise.noise(Vector((x * 8, z * 5, 3.1))) * 0.0035 + noise.noise(Vector((x * 20, z * 12, 7.7))) * 0.0014
    fib = 0.0
    if detail:   # the grain runs the length of the flank, which hangs lengthwise
        fib = noise.noise(Vector((x * 210, z * 14, 1.3))) * 0.0005 + noise.noise(Vector((x * 520, z * 40, 5.5))) * 0.0002
    if side > 0:
        g = noise.noise(Vector((x * 70, z * 5, 2.4))) * 0.5 + noise.noise(Vector((x * 170, z * 11, 6.0))) * 0.25
        meat = mix((0.46, 0.068, 0.058), (0.56, 0.095, 0.075), 0.5 + g)
        meat = mix(meat, (0.30, 0.050, 0.045), 0.55 * (1 - edge) ** 1.5)            # the thin edges dry and darken first
        # fat: a rim of it all round the edge (wider on the cap side), a thin film in patches that lets the red through,
        # and a few seams between the muscles
        rimfat = sm(0.62, 0.95, (1 - edge) + 0.18 * noise.noise(Vector((x * 11, z * 7, 3.0))) + 0.10 * u)
        film = sm(0.40, 0.80, noise.noise(Vector((x * 22, z * 3.0, 6.2))) + 0.08 * noise.noise(Vector((x * 70, z * 12, 1.0)))) * 0.38   # thin membrane streaks along the grain
        seam = sm(0.62, 0.90, noise.noise(Vector((x * 13, z * 2.5, 8.8))) + 0.5) * 0.6
        fat = max(rimfat, film, seam * (1 - film))
        c = mix(meat, (0.84, 0.72, 0.58), fat)
        # silver skin: thin pearly streaks along the grain
        sil = sm(0.25, 0.55, noise.noise(Vector((x * 16, z * 2.2, 9.0))))
        c = mix(c, (0.70, 0.58, 0.58), 0.45 * sil * (1 - fat))
        d = h + lump * 0.8 + fib + 0.0035 * fat + 0.003 * rimfat
    else:
        fatk = max(0.0, min(1.0, 0.75 + noise.noise(Vector((x * 6, z * 4, 4.4))) * 1.6))
        c = mix((0.45, 0.07, 0.058), (0.82, 0.70, 0.54), fatk)
        d = h + lump + fib * 1.5 + 0.004 * fatk
    return (x, y - side * d, z), c, edge, 1.0

def build(nu, nv, detail):
    bm = bmesh.new()
    col = bm.loops.layers.color.new('col')
    grid = {}
    cols = {}
    for side in (1, -1):
        for j in range(nv + 1):
            for i in range(nu + 1):
                u, v = i / nu - 0.5, j / nv - 0.5
                p, c, _, _ = shape(u, v, side, detail)
                grid[side, i, j] = bm.verts.new(p)
                cols[side, i, j] = c
    def face(vs, cs):
        f = bm.faces.new(vs)
        for l, c in zip(f.loops, cs): l[col] = (c[0], c[1], c[2], 1.0)
    for side in (1, -1):
        for j in range(nv):
            for i in range(nu):
                q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                if side < 0: q = q[::-1]
                face([grid[side, a, b] for a, b in q], [cols[side, a, b] for a, b in q])
    # rim: the sawn edge. Bone ovals where a rib meets the left and right edges, meat elsewhere
    def rim(path):
        for (a0, b0), (a1, b1) in zip(path, path[1:]):
            vs = [grid[1, a0, b0], grid[1, a1, b1], grid[-1, a1, b1], grid[-1, a0, b0]]
            face(vs, [(0.40, 0.06, 0.05), (0.40, 0.06, 0.05), (0.78, 0.66, 0.52), (0.78, 0.66, 0.52)])
    path = [(i, 0) for i in range(nu + 1)] + [(nu, j) for j in range(1, nv + 1)] + [(i, nv) for i in range(nu - 1, -1, -1)] + [(0, j) for j in range(nv - 1, -1, -1)]
    rim(path)
    me = bpy.data.meshes.new('m')
    bm.normal_update(); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new('hi' if detail else 'lo', me)
    bpy.context.scene.collection.objects.link(ob)
    return ob

reset()
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = 16
hi = build(200, 440, True)
lo = build(22, 50, False)
for p in lo.data.polygons: p.use_smooth = True
# material on the sculpt: its vertex colour becomes the base colour
mat = bpy.data.materials.new('hi'); mat.use_nodes = True
nt = mat.node_tree; bsdf = nt.nodes['Principled BSDF']
at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'col'
nt.links.new(at.outputs['Color'], bsdf.inputs['Base Color'])
hi.data.materials.append(mat)
# low poly: unwrap and give it images to bake into
bpy.context.view_layer.objects.active = lo; lo.select_set(True)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(85), island_margin=0.015)
bpy.ops.object.mode_set(mode='OBJECT')
S = 1024
lm = bpy.data.materials.new('lo'); lm.use_nodes = True; lo.data.materials.append(lm)
imgs = {}
for k in ('color', 'normal', 'ao'):
    im = bpy.data.images.new(k, S, S, alpha=False, float_buffer=(k == 'normal'))
    if k != 'color': im.colorspace_settings.name = 'Non-Color'
    imgs[k] = im
node = lm.node_tree.nodes.new('ShaderNodeTexImage')
lm.node_tree.nodes.active = node
def bake(kind, img, **kw):
    node.image = img
    bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active = lo
    sc.render.bake.use_selected_to_active = True
    sc.render.bake.cage_extrusion = 0.02
    sc.render.bake.max_ray_distance = 0.04
    sc.render.bake.margin = 16
    bpy.ops.object.bake(type=kind, **kw)
bake('DIFFUSE', imgs['color'], pass_filter={'COLOR'})
bake('NORMAL', imgs['normal'], normal_space='OBJECT')
sc.cycles.samples = 64
bake('AO', imgs['ao'])
for k, im in imgs.items():
    im.filepath_raw = os.path.join(OUT, f'vacio_{k}.png'); im.file_format = 'PNG'; im.save()
# geometry, Blender z-up to y-up (x, z, -y)
lo.data.calc_loop_triangles()
me = lo.data; uv = me.uv_layers.active.data
P, N, U, I = [], [], [], []
idx = {}
for tri in me.loop_triangles:
    for li in tri.loops:
        lp = me.loops[li]; v = me.vertices[lp.vertex_index]
        n = me.corner_normals[li].vector if hasattr(me, 'corner_normals') else v.normal
        key = (lp.vertex_index, round(uv[li].uv[0], 5), round(uv[li].uv[1], 5))
        if key not in idx:
            idx[key] = len(P)
            P.append((v.co.x, v.co.z, -v.co.y)); N.append((n.x, n.z, -n.y)); U.append((uv[li].uv[0], 1 - uv[li].uv[1]))      # image rows run top-down in the browser
        I.append(idx[key])
P = np.array(P, np.float32); N = np.array(N, np.float32); U = np.array(U, np.float32); I = np.array(I, np.uint16)
with open(os.path.join(OUT, 'vacio.bin'), 'wb') as f:
    f.write(np.array([len(P), len(I)], np.uint32).tobytes()); f.write(P.tobytes()); f.write(N.tobytes()); f.write(U.tobytes()); f.write(I.tobytes())
print('verts', len(P), 'tris', len(I) // 3, 'hi tris', len(hi.data.polygons) * 2)
