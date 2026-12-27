"""Shared by scan_cut.py and vitrina.py: decimate a detailed mesh, unwrap it, bake colour / object-space normal / occlusion
from the detailed one, and write the game's <name>.bin + maps (same layout as costillar.py). Blender frame in, game frame out
(x length, y up, z width): Blender (x, y, z) goes to (x, z, -y)."""
import os, math
import bpy, bmesh
import numpy as np

def bake_export(hi, out, name, L, W, T, FACES=4000, PX=1024, DL=0.0, vcol=None, uvmode='flat', rough=None):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 4
    # low poly copy
    lo = hi.copy(); lo.data = hi.data.copy(); sc.collection.objects.link(lo)
    bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True); bpy.context.view_layer.objects.active = lo
    d = lo.modifiers.new('d', 'DECIMATE'); d.ratio = min(1.0, FACES / max(1, len(lo.data.polygons))); bpy.ops.object.modifier_apply(modifier='d')
    for p in lo.data.polygons: p.use_smooth = True
    while lo.data.uv_layers: lo.data.uv_layers.remove(lo.data.uv_layers[0])
    lo.data.uv_layers.new(name='bake')
    if uvmode == 'tube':
        # a sausage: unrolled around its long axis (x), the seam underneath where it lies on the tray
        bm = bmesh.new(); bm.from_mesh(lo.data); uvl = bm.loops.layers.uv['bake']; yc = T / 2
        for f in bm.faces:
            th = [(math.atan2(l.vert.co.y, -(l.vert.co.z - yc)) / (2 * math.pi)) % 1.0 for l in f.loops]   # 0 at the bottom
            if max(th) - min(th) > 0.5: th = [t + 1 if t < 0.5 else t for t in th]
            for l, t in zip(f.loops, th): l[uvl].uv = ((l.vert.co.x + L / 2) / L, t)
        bm.to_mesh(lo.data); bm.free()
    else:
        # a lying cut is nearly a height field: its top and bottom are projected straight down (one island each, most of the texels to
        # the top, which is what the counter shows); only the steep rim goes through smart projection, packed into a corner
        A, B, C = (0.0, 0.0, 1.0, 0.68), (0.0, 0.70, 0.5, 1.0), (0.5, 0.70, 1.0, 1.0)
        bm = bmesh.new(); bm.from_mesh(lo.data); bm.faces.ensure_lookup_table(); uvl = bm.loops.layers.uv['bake']
        put = lambda r, u, v: (r[0] + (r[2] - r[0]) * u, r[1] + (r[3] - r[1]) * v)
        side = []
        for f in bm.faces:
            nz = f.normal.z
            if abs(nz) < 0.3: side.append(f.index); continue
            for l in f.loops:
                u = (l.vert.co.x + L / 2) / L; v = (l.vert.co.y + W / 2) / W
                l[uvl].uv = put(A, u, v) if nz > 0 else put(B, u, 1 - v)
        bm.to_mesh(lo.data); bm.free()
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_mode(type='FACE'); bpy.ops.mesh.select_all(action='DESELECT'); bpy.ops.object.mode_set(mode='OBJECT')
        for i in side: lo.data.polygons[i].select = True
        bpy.ops.object.mode_set(mode='EDIT')
        if side: bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.01)
        bpy.ops.object.mode_set(mode='OBJECT')
        bm = bmesh.new(); bm.from_mesh(lo.data); bm.faces.ensure_lookup_table(); uvl = bm.loops.layers.uv['bake']
        for i in side:
            for l in bm.faces[i].loops: l[uvl].uv = put(C, *l[uvl].uv)
        bm.to_mesh(lo.data); bm.free()
    lo.data.materials.clear(); lm = bpy.data.materials.new('lo'); lm.use_nodes = True; lo.data.materials.append(lm)
    imgs = {}
    for k in ('color', 'normal', 'ao'):
        im = bpy.data.images.new(k, PX, PX, alpha=False, float_buffer=(k != 'color'))
        if k != 'color': im.colorspace_settings.name = 'Non-Color'
        imgs[k] = im
    node = lm.node_tree.nodes.new('ShaderNodeTexImage'); lm.node_tree.nodes.active = node
    ext = max(0.004, T * 0.25)
    def bake(kind, img, **kw):
        node.image = img
        bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active = lo
        b = sc.render.bake; b.use_selected_to_active = True; b.cage_extrusion = ext; b.max_ray_distance = ext * 2; b.margin = 12
        bpy.ops.object.bake(type=kind, **kw)
    # the colour, read flat: the hi mesh's image or vertex colour goes through an emission shader whatever the import made
    hm = bpy.data.materials.new('hi'); hm.use_nodes = True; nt = hm.node_tree; nt.nodes.clear(); o_ = nt.nodes.new('ShaderNodeOutputMaterial'); e_ = nt.nodes.new('ShaderNodeEmission')
    if vcol: t_ = nt.nodes.new('ShaderNodeVertexColor'); t_.layer_name = vcol
    else:
        img = next((n.image for mt in bpy.data.materials if mt.use_nodes for n in mt.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image), None); t_ = nt.nodes.new('ShaderNodeTexImage'); t_.image = img; t_.interpolation = 'Cubic'
    nt.links.new(t_.outputs[0], e_.inputs[0]); nt.links.new(e_.outputs[0], o_.inputs[0]); hi.data.materials.clear(); hi.data.materials.append(hm)
    sc.view_settings.view_transform = 'Standard'
    bake('EMIT', imgs['color'])
    bake('NORMAL', imgs['normal'], normal_space='OBJECT')
    sc.cycles.samples = 32
    bake('AO', imgs['ao'])

    def arr(im):
        return np.array(im.pixels[:], np.float32).reshape(PX, PX, 4)[::-1, :, :3]     # top row first
    def blur(x, r):
        """Gaussian-ish: three box passes each way (cumulative sums), edges clamped."""
        h = max(1, int(r * 0.9))
        def box(a, axis):
            p = np.concatenate([np.repeat(a.take([0], axis), h + 1, axis), a, np.repeat(a.take([-1], axis), h, axis)], axis)
            c = np.cumsum(p, axis); n = a.shape[axis]
            return (c.take(range(2 * h + 1, 2 * h + 1 + n), axis) - c.take(range(0, n), axis)) / (2 * h + 1)
        for _ in range(3): x = box(box(x, 0), 1)
        return x
    from PIL import Image
    col = arr(imgs['color']); col = np.clip(col, 0, 1)
    # texels the bake rays missed (holes in the scan, crevices) come out black: fill them from their neighbours
    good = (col.sum(-1) > 0.02).astype(np.float32)
    for r_ in (3, 8, 20, 50):
        if good.min() > 0: break
        fill = blur(col * good[..., None], r_) / np.maximum(blur(good, r_), 1e-4)[..., None]; has = blur(good, r_) > 0.02
        col = np.where((good < 0.5)[..., None] & has[..., None], fill, col); good = np.maximum(good, has.astype(np.float32))
    lin = np.where(col <= 0.04045, col / 12.92, ((col + 0.055) / 1.055) ** 2.4)
    # which texels the unwrap uses (the bake leaves the rest black): the photographed light is divided out over them only
    used = (lin.sum(-1) > 1e-4).astype(np.float32); lum = (lin @ np.array([0.2126, 0.7152, 0.0722], np.float32))
    r = PX / 22; low = blur(lum * used, r) / np.maximum(blur(used, r), 1e-3); mean = float((lum * used).sum() / used.sum())
    k = np.clip((mean / np.maximum(low, 1e-3)), 0.55, 1.8) ** DL
    lin = np.clip(lin * k[..., None], 0, 1)
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)
    Image.fromarray((srgb * 255 + 0.5).astype(np.uint8)).save(os.path.join(out, f'{name}_color.jpg'), quality=88)
    nr = arr(imgs['normal']); Image.fromarray((np.clip(nr, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(out, f'{name}_normal.jpg'), quality=92)
    ao = arr(imgs['ao'])[..., 0]; Image.fromarray((np.clip(ao, 0, 1) * 255 + 0.5).astype(np.uint8)).save(os.path.join(out, f'{name}_ao.jpg'), quality=85)

    # geometry, Blender z-up to y-up (x, z, -y)
    m = lo.data; m.calc_loop_triangles(); uv = m.uv_layers.active.data
    P, N, U, I = [], [], [], []; idx = {}
    for tri in m.loop_triangles:
        for li in tri.loops:
            lp = m.loops[li]; v = m.vertices[lp.vertex_index]; n = m.corner_normals[li].vector if hasattr(m, 'corner_normals') else v.normal
            key = (lp.vertex_index, round(uv[li].uv[0], 5), round(uv[li].uv[1], 5))
            if key not in idx:
                idx[key] = len(P); P.append((v.co.x, v.co.z, -v.co.y)); N.append((n.x, n.z, -n.y)); U.append((uv[li].uv[0], 1 - uv[li].uv[1]))
            I.append(idx[key])
    P = np.array(P, np.float32); N = np.array(N, np.float32); U = np.array(U, np.float32); I = np.array(I, np.uint16)
    assert len(P) < 65536
    with open(os.path.join(out, f'{name}.bin'), 'wb') as f:
        f.write(np.array([len(P), len(I)], np.uint32).tobytes()); f.write(P.tobytes()); f.write(N.tobytes()); f.write(U.tobytes()); f.write(I.tobytes())
    print('RES', name, 'verts', len(P), 'tris', len(I) // 3, 'size', [round(x, 4) for x in P.max(0) - P.min(0)])
