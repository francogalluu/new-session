"""Microsoft Rocketbox avatar (MIT) to a light glTF for the web.

Run headless:  python tools/blender/rocketbox.py <dir with Name.fbx and the .tga maps> <out.glb> [tex px]
Textures come down to 1k JPEG (opacity map, eyelashes and hair cards, as PNG with alpha). Skin weights and the 80-bone
Bip01 skeleton are kept; no animation. Licence and origin: docs/ASSETS.md.
"""
import bpy, sys, os, glob
from PIL import Image

src, out = sys.argv[1], sys.argv[2]; px = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
fbx = glob.glob(os.path.join(src, '*.fbx'))[0]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx, ignore_leaf_bones=False)
tmp = os.path.join(src, 'web'); os.makedirs(tmp, exist_ok=True)

def small(name, alpha=False, size=None):
    p = glob.glob(os.path.join(src, f'*{name}.tga'))
    if not p: return None
    im = Image.open(p[0]); im = im.convert('RGBA' if alpha else 'RGB')
    w, h = im.size; s = (size or px) / max(w, h); im = im.resize((max(1, int(w * s)), max(1, int(h * s))), Image.LANCZOS)
    o = os.path.join(tmp, name + ('.png' if alpha else '.jpg')); im.save(o, quality=88) if not alpha else im.save(o); return bpy.data.images.load(o)

for m in bpy.data.materials:
    key = m.name.split('_')[-1].split('.')[0]          # body, head, opacity
    m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled'); outn = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(bsdf.outputs[0], outn.inputs[0])
    bsdf.inputs['Roughness'].default_value = 0.55; bsdf.inputs['Specular IOR Level'].default_value = 0.35
    if key == 'opacity':
        im = small('opacity_color', True, px // 2)
        if im:
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color']); nt.links.new(t.outputs['Alpha'], bsdf.inputs['Alpha'])
            m.blend_method = 'CLIP' if hasattr(m, 'blend_method') else None
        continue
    col, nor = small(f'{key}_color'), small(f'{key}_normal', size=px // 2)
    if col: t = nt.nodes.new('ShaderNodeTexImage'); t.image = col; nt.links.new(t.outputs['Color'], bsdf.inputs['Base Color'])
    if nor:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = nor; t.image.colorspace_settings.name = 'Non-Color'
        nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])

for o in bpy.data.objects:
    if o.type == 'EMPTY': bpy.data.objects.remove(o)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='AUTO', export_skins=True, export_animations=False, export_yup=True, export_apply=False, export_morph=False)
print('OK', out, os.path.getsize(out))
