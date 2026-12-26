"""Keep one object of a Poly Haven glTF and export it alone as a .glb.  python tools/blender/prop_part.py in.gltf name out.glb"""
import bpy, sys
src, keep, out = sys.argv[1:4]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
for o in list(bpy.data.objects):
    if o.name != keep: bpy.data.objects.remove(o)
k = bpy.data.objects[keep]; k.location = (0, 0, 0)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='JPEG', export_jpeg_quality=85)
print('OK', out)
