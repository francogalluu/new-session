"""A raw cut for the shop's display case, made from a real photo-scan (CC BY 4.0, authors in docs/ASSETS.md).

Run headless:  python tools/blender/scan_cut.py in.glb out_dir name L W T [faces=4000] [crop=x0,x1,y0,y1] [side=top|bottom] [delight=0.6] [px=1024]
The scan is cropped (fractions of its top-down box, cut faces filled), turned so its long side runs along x, squashed or
stretched to L x W x T metres (the cut it stands in for), decimated, given a clean unwrap and baked from the full scan:
colour (its photographed light divided out in part, so the shop's lamps light it), object-space normal and occlusion.
Same file layout as costillar.py / vacio.py: <name>.bin plus <name>_{color.jpg,normal.png,ao.jpg}. Game frame: +x length,
+y up (thickness, the tray at y = 0), +z width.
"""
import sys, os, math
import bpy, bmesh
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cutbake import bake_export
import numpy as np
from mathutils import Vector, Matrix

a = [x for x in sys.argv[sys.argv.index('--') + 1:]] if '--' in sys.argv else sys.argv[1:]
if a and a[0].endswith('.py'): a = a[1:]
src, out, name, L, W, T = a[0], a[1], a[2], float(a[3]), float(a[4]), float(a[5])
opt = dict(x.split('=', 1) for x in a[6:])
FACES = int(opt.get('faces', 4000)); PX = int(opt.get('px', 1024)); DL = float(opt.get('delight', 0.6))
os.makedirs(out, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
ms = [o for o in bpy.data.objects if o.type == 'MESH']
for o in bpy.data.objects: o.select_set(o in ms)
bpy.context.view_layer.objects.active = ms[0]
if len(ms) > 1: bpy.ops.object.join()
hi = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = hi.data

def bounds():
    co = np.array([v.co[:] for v in me.vertices]); return co.min(0), co.max(0)

if opt.get('side') == 'bottom': me.transform(Matrix.Rotation(math.pi, 4, 'X'))
if 'rotz' in opt: me.transform(Matrix.Rotation(math.radians(float(opt['rotz'])), 4, 'Z'))
# crop: four planes, cut faces filled
if 'crop' in opt:
    x0, x1, y0, y1 = [float(v) for v in opt['crop'].split(',')]; mn, mx = bounds(); s = mx - mn
    bm = bmesh.new(); bm.from_mesh(me)
    for co, no in (((mn[0] + s[0] * x0, 0, 0), (-1, 0, 0)), ((mn[0] + s[0] * x1, 0, 0), (1, 0, 0)), ((0, mn[1] + s[1] * y0, 0), (0, -1, 0)), ((0, mn[1] + s[1] * y1, 0), (0, 1, 0))):
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        r = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, clear_outer=True)
        edges = [e for e in r['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            try: bmesh.ops.holes_fill(bm, edges=edges, sides=0)
            except Exception as e: print('fill', e)
    # a knife never goes dead straight: the crop's edges wander a centimetre or so in and out
    amp = float(opt.get('ragged', 0.0)) * max(s[0], s[1])
    if amp > 0:
        from mathutils import noise
        lim = ((0, mn[0] + s[0] * x0, -1), (0, mn[0] + s[0] * x1, 1), (1, mn[1] + s[1] * y0, -1), (1, mn[1] + s[1] * y1, 1))
        for v in bm.verts:
            for ax_, c_, sg in lim:
                d = abs(v.co[ax_] - c_)
                if d < amp * 3 and not (c_ <= mn[ax_] + 1e-6 or c_ >= mx[ax_] - 1e-6):
                    k = (1 - d / (amp * 3)) ** 2; o_ = v.co[1 - ax_] / max(s[0], s[1])
                    v.co[ax_] -= sg * amp * k * (0.6 + 0.55 * noise.noise(Vector((o_ * 7, c_ * 3, 0.5))) + 0.25 * noise.noise(Vector((o_ * 23, c_ * 5, 1.5))))
    bm.to_mesh(me); bm.free()
# long side along x: principal axis of the footprint
co = np.array([v.co[:] for v in me.vertices]); xy = co[:, :2] - co[:, :2].mean(0); w, v = np.linalg.eigh(np.cov(xy.T)); ax = v[:, np.argmax(w)]
me.transform(Matrix.Rotation(-math.atan2(ax[1], ax[0]), 4, 'Z'))
mn, mx = bounds(); s = mx - mn; c = (mn + mx) / 2
me.transform(Matrix.Diagonal((L / s[0], W / s[1], T / s[2], 1)) @ Matrix.Translation((-c[0], -c[1], -mn[2])))
me.update()

bake_export(hi, out, name, L, W, T, FACES, PX, DL)
