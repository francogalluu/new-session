"""Hanging rack of beef ribs (costillar) for Don Cacho's shop, modelled and baked in Blender.

Run headless:  python tools/blender/costillar.py public/models   (needs the `bpy` package, Blender 5.x as a Python module)
Writes costillar.bin (positions, normals, uvs, indices) and costillar_{color,normal,ao}.png: a 6k-triangle mesh carrying
the detail of a 600k-triangle sculpt. Local frame in metres, glTF-style: +y up, +z toward the viewer (the bone side),
origin at the centre of the slab.
"""
import sys, os, math, random
import bpy, bmesh
import numpy as np
from mathutils import Vector, noise

OUT = sys.argv[-1] if len(sys.argv) > 1 and not sys.argv[-1].endswith('.py') else '.'
os.makedirs(OUT, exist_ok=True)
random.seed(3)
W, H, T = 0.40, 0.74, 0.034          # width, height, thickness at the meat
RIBS = 9

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def rib_z(i):                         # rib centres, top to bottom (Blender z is up)
    return 0.33 - i * (0.66 / (RIBS - 1))

def shape(u, v, side, detail):
    """u,v in -0.5..0.5 across the width and height; side +1 bone side (toward viewer, Blender -y), -1 fat side.
    Returns (x, y, z) in Blender axes and a colour."""
    taper = 1 - 0.22 * max(0.0, v)
    # irregular outline: the flank edge wanders, the first and last ribs round the corners off (same on both faces)
    wob = 1 + 0.07 * noise.noise(Vector((v * 5.0, 1.7, 0.3))) + 0.025 * noise.noise(Vector((v * 17.0, 4.1, 0.9)))
    av = abs(v)
    corner = math.sqrt(max(0.0, 1 - ((av - 0.40) / 0.105) ** 2)) if av > 0.40 else 1.0
    x = u * W * taper * wob * (0.35 + 0.65 * corner) if u < 0 else u * W * taper * wob * (0.55 + 0.45 * corner)
    z = v * H
    bend = 0.55 * u * u * W                           # the rack curls round the ribs
    y = bend + 0.03 * math.cos(v * 2.6)
    # half thickness: thinner at the edges, ribs swell the bone side
    edge = max(0.0, 1 - (max(abs(u) * 2, abs(v) * 2)) ** 6)
    h = 0.5 * T * math.sqrt(edge) + 0.004
    rib = 0.0
    near = 1.0
    for i in range(RIBS):
        dz = (z - rib_z(i) + 0.10 * (u + 0.2) ** 2 + 0.006 * noise.noise(Vector((x * 8, i * 3.3, 1.0)))) / 0.021   # flat bones about 3 cm wide, a little crooked
        k = math.exp(-dz * dz)
        rib = max(rib, k)
        near = min(near, abs(dz))
    lump = noise.noise(Vector((x * 9, z * 7, 3.1))) * 0.004 + noise.noise(Vector((x * 22, z * 18, 7.7))) * 0.0018
    fib = 0.0
    if detail:
        fib = noise.noise(Vector((x * 160, z * 18, 1.3))) * 0.0006 + noise.noise(Vector((x * 420, z * 60, 5.5))) * 0.00025
    if side > 0:
        d = h + rib * 0.009 * edge + lump * 0.6 + fib
        # colour: silver membrane over bone, red meat between the ribs, pale sawn ends at the left edge
        meat = (0.50, 0.075, 0.062)
        bone_m = (0.80, 0.66, 0.58)
        kb = (0.50 + 0.38 * noise.noise(Vector((x * 7, z * 3, 12.0)))) * rib ** 1.3   # the membrane and meat cover the bone in places                                   # the bone shows pale through the membrane
        c = [meat[j] * (1 - kb) + bone_m[j] * kb for j in range(3)]
        # seams of fat toward the thin flank side and in patches between the ribs
        fat = max(0.0, min(1.0, (noise.noise(Vector((x * 14, z * 9, 6.2))) + 0.35 * (u + 0.1) - 0.15) * 3.0)) * (1 - kb)
        c = [c[j] * (1 - fat) + (0.80, 0.66, 0.52)[j] * fat for j in range(3)]
        sil = max(0.0, noise.noise(Vector((x * 30, z * 6, 9.0))))
        c = [c[j] * (1 - 0.35 * sil) + (0.66, 0.50, 0.47)[j] * 0.35 * sil for j in range(3)]
    else:
        d = h + lump + fib * 1.5 + 0.004 * max(0.0, noise.noise(Vector((x * 6, z * 4, 2.0))))
        fatk = max(0.0, min(1.0, 0.65 + noise.noise(Vector((x * 7, z * 5, 4.4))) * 1.6))
        c = [(0.50, 0.075, 0.062)[j] * (1 - fatk) + (0.80, 0.66, 0.50)[j] * fatk for j in range(3)]
    # the bone side faces the viewer: Blender -y
    return (x, y - side * d, z), c, edge, near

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
            cs = []
            for (a, b) in [(a0, b0), (a1, b1), (a1, b1), (a0, b0)]:
                u, v = a / nu - 0.5, b / nv - 0.5
                _, _, _, near = shape(u, v, 1, False)
                bone = near < 0.9 and abs(u) > 0.45
                cs.append((0.78, 0.66, 0.55) if bone and near > 0.45 else (0.42, 0.06, 0.05) if bone else (0.46, 0.07, 0.06))
            face(vs, cs)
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
hi = build(220, 400, True)
lo = build(26, 48, False)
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
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.01)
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
    sc.render.bake.margin = 8
    bpy.ops.object.bake(type=kind, **kw)
bake('DIFFUSE', imgs['color'], pass_filter={'COLOR'})
bake('NORMAL', imgs['normal'], normal_space='OBJECT')
sc.cycles.samples = 64
bake('AO', imgs['ao'])
for k, im in imgs.items():
    im.filepath_raw = os.path.join(OUT, f'costillar_{k}.png'); im.file_format = 'PNG'; im.save()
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
with open(os.path.join(OUT, 'costillar.bin'), 'wb') as f:
    f.write(np.array([len(P), len(I)], np.uint32).tobytes()); f.write(P.tobytes()); f.write(N.tobytes()); f.write(U.tobytes()); f.write(I.tobytes())
print('verts', len(P), 'tris', len(I) // 3, 'hi tris', len(hi.data.polygons) * 2)
