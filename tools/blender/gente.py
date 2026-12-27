"""One guest from two Microsoft Rocketbox avatars (MIT): the head of one on the clothed body of another, as a light glTF.

  python tools/blender/gente.py <recipe.py> <out.glb>

A recipe is a Python file with a dict R:
  body, head   folders of the source avatars (…/Assets/Avatars/<group>/<Name>)
  tex(name, im) -> im         optional: paints a map before it is shrunk. name: 'body_color', 'body_normal', 'body_specular',
                              'head_color', 'head_normal', 'head_specular', 'opacity_color', 'bodyskin_color'… ; im: PIL image
  mesh(obj, arm, parts)       optional: edits the joined mesh in Blender before export (rest pose, metres, z up, facing -y)
  head_mesh(obj, arm), body_mesh(obj, arm)  optional: edit one avatar's whole mesh right after loading (vertex order still that of _facial.fbx)
  drop         optional: words; parts whose source material name holds one of them are left out (e.g. 'stetoskop', 'tools')
  px           {'head': 1024, 'body': 1024, 'opacity': 1024, 'normal': 1024}; 'head_normal' / 'body_normal' override 'normal'
Bones keep their 'Bip01 …' names: the game drives them with captured motion (src/render/people). Neck, head and face bones come
from the head's avatar, shifted so both necks meet; everything else from the body's.
"""
import bpy, sys, os, glob, runpy, json
from mathutils import Matrix, Vector
from PIL import Image

HEADBONES = lambda n: n.split(' ', 1)[-1] in ('Head',) or (n.startswith('Bip0') and ' ' in n and n.split(' ', 1)[1][0] in 'RLM' and len(n.split(' ')) == 2 and n.split(' ')[1] not in ('Pelvis', 'Neck', 'Head') and not n.split(' ')[1].startswith('Spine'))

def load(folder):
    before = set(bpy.data.objects); fbx = [f for f in glob.glob(os.path.join(folder, 'Export', '*.fbx')) if 'facial' not in f][0]
    bpy.ops.import_scene.fbx(filepath=fbx, ignore_leaf_bones=False)
    new = [o for o in bpy.data.objects if o not in before]; arm = [o for o in new if o.type == 'ARMATURE'][0]; ms = [o for o in new if o.type == 'MESH' and 'hipoly' in o.name] or [o for o in new if o.type == 'MESH']
    for o in new:
        if o not in ms and o is not arm: bpy.data.objects.remove(o)
    # children avatars call the root Bip02
    for b in arm.data.bones: b.name = 'Bip01' + b.name[5:]
    me = ms[0]; at = me.data.attributes.new('oid', 'INT', 'POINT'); at.data.foreach_set('value', range(len(me.data.vertices)))      # vertex number in the source, to match the shape keys of <Name>_facial.fbx
    for g in me.vertex_groups: g.name = 'Bip01' + g.name[5:]
    if arm.animation_data: arm.animation_data_clear()
    for a in list(me.data.color_attributes): me.data.color_attributes.remove(a)      # two unused vertex colour sets: 300 KB, and three.js would multiply by them
    # rest pose: metres, transforms applied to both
    bpy.context.view_layer.update(); bpy.ops.object.select_all(action='DESELECT')
    for o in (arm, me): o.hide_set(False); o.select_set(True)
    bpy.context.view_layer.objects.active = arm
    for m in list(me.modifiers): me.modifiers.remove(m)
    M = me.matrix_world.copy(); me.parent = None; me.matrix_world = M; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return arm, me

SLOTS = False      # a recipe with 'slots': True keeps materials whose faces it has already removed (it brings its own hair cards)
def neckpos(arm): return arm.data.bones['Bip01 Neck'].head_local.copy()

def keep(me, test):
    """Delete the faces whose material fails `test`."""
    import bmesh; bm = bmesh.new(); bm.from_mesh(me.data); names = [m.name for m in me.data.materials]
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not test(names[f.material_index])], context='FACES'); used = {f.material_index for f in bm.faces}; bm.to_mesh(me.data); bm.free()
    for i in reversed(range(len(names))):      # an empty slot would give its material (and texture) to the other avatar's part
        if i not in used and not SLOTS: me.data.materials.pop(index=i)

def shrink(folder, key, px, tex, tmp, tag):
    p = glob.glob(os.path.join(folder, 'Textures', f'*_{key}.tga'))
    if not p: return None
    im = Image.open(p[0]); im = im.convert('RGBA' if key == 'opacity_color' else 'RGB')
    if tex: im = tex(key, im) or im
    s = px / max(im.size); wh = (max(1, int(im.size[0] * s)), max(1, int(im.size[1] * s)))
    if s < 1 and im.mode == 'RGBA': im = Image.merge('RGBA', [c.resize(wh, Image.LANCZOS) for c in im.split()])      # channel by channel: PIL would blacken the colour under clear pixels (dark halo on hair)
    elif s < 1: im = im.resize(wh, Image.LANCZOS)
    o = os.path.join(tmp, f'{tag}_{key}.png'); im.save(o); return bpy.data.images.load(o)

def material(name, folder, key, R, tmp):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); px = {'head': 1024, 'body': 1024, 'opacity': 1024, 'normal': 1024, **R.get('px', {})}; tex = R.get('tex')
    b = nt.nodes.new('ShaderNodeBsdfPrincipled'); o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(b.outputs[0], o.inputs[0]); b.inputs['Roughness'].default_value = 0.6
    def img(k, p, data=False):
        i = shrink(folder, k, p, tex, tmp, name)
        if not i: return None
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = i
        if data: i.colorspace_settings.name = 'Non-Color'
        return t
    if key == 'opacity':
        t = img('opacity_color', px['opacity'])
        if t: nt.links.new(t.outputs['Color'], b.inputs['Base Color']); nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
        return m
    t = img(f'{key}_color', px[key]);  t and nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    t = img(f'{key}_normal', px.get(f'{key}_normal', px['normal']), True)
    if t: n = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t.outputs['Color'], n.inputs['Color']); nt.links.new(n.outputs['Normal'], b.inputs['Normal'])
    t = img(f'{key}_specular', px['normal'] // 2, True)      # Rocketbox gloss, carried as the roughness map: bright = shiny, the game inverts it
    if t: sp = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(t.outputs['Color'], sp.inputs[0]); nt.links.new(sp.outputs[1], b.inputs['Roughness'])
    return m

def build(R, out):
    global SLOTS; SLOTS = bool(R.get('slots'))
    bpy.ops.wm.read_factory_settings(use_empty=True); tmp = os.path.splitext(out)[0] + '_tmp'; os.makedirs(tmp, exist_ok=True)
    A, body = load(R['body']); parts = {'body': body}
    if R.get('body_mesh'): R['body_mesh'](body, A)
    if R.get('head') and R['head'] != R['body']:
        H, head = load(R['head'])
        if R.get('head_mesh'): R['head_mesh'](head, H)
        drop = tuple(R.get('drop', ())); keep(body, lambda n: 'head' not in n and 'opacity' not in n and not any(x in n for x in drop)); keep(head, lambda n: 'body' not in n and not any(x in n for x in drop))
        d = neckpos(A) - neckpos(H); head.data.transform(Matrix.Translation(d))
        # neck, head and face joints of the head's avatar, moved with it
        hb = {b.name: (b.head_local.copy() + d, b.tail_local.copy() + d, b.matrix_local.to_3x3().copy()) for b in H.data.bones if b.name in ('Bip01 Neck', 'Bip01 Head') or HEADBONES(b.name)}
        bpy.context.view_layer.objects.active = A; bpy.ops.object.mode_set(mode='EDIT')
        for n, (h, t, r) in hb.items():
            e = A.data.edit_bones.get(n)
            if e: L = (t - h).length; M = r.to_4x4(); M.translation = h; e.matrix = M; e.length = L
        bpy.ops.object.mode_set(mode='OBJECT'); bpy.data.objects.remove(H); parts['head'] = head
    hd = R.get('head') or R['body']
    for tag, o in parts.items():
        for i, m in enumerate(o.data.materials):
            k = m.name.split('_')[-1].split('.')[0]; k = k if k in ('body', 'head', 'opacity') else 'body'
            src = R['body'] if tag == 'body' and not (len(parts) == 1 and k != 'body') else hd; name = {'body': 'body', 'head': 'head', 'opacity': 'opacity'}[k]
            nm = bpy.data.materials.get('g_' + name) or material('g_' + name, src, k, R, tmp); o.data.materials[i] = nm
    if 'head' in parts:
        bpy.ops.object.select_all(action='DESELECT'); parts['head'].select_set(True); body.select_set(True); bpy.context.view_layer.objects.active = body; bpy.ops.object.join()
    body.name = 'persona'
    if R.get('mesh'): R['mesh'](body, A, parts)
    body.parent = A; md = body.modifiers.new('Armature', 'ARMATURE'); md.object = A
    for o in list(bpy.data.objects):
        if o not in (A, body): bpy.data.objects.remove(o)
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_image_format='WEBP', export_image_quality=R.get('q', 86), export_skins=True, export_animations=False, export_yup=True, export_morph=False, export_tangents=False)
    print('OK', out, os.path.getsize(out), 'tris', sum(len(p.vertices) - 2 for p in body.data.polygons))

if __name__ == '__main__': build(runpy.run_path(sys.argv[1])['R'], sys.argv[2])
