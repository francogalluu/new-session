# LibHand (Marin Saric, CC BY 3.0) -> public/models/mano3/mano.glb: photographic skin, hair ribbons bound to the bones, metres, wrist at the origin.
# /home/user/bvenv/bin/python tools/blender/mano3.py 0.0035 public/models/mano3/mano.glb   (needs hand.blend and hand_texture.png, see docs/ASSETS.md)
import bpy,sys,math,random,mathutils as M,bmesh
V=M.Vector
out=sys.argv[-1]
bpy.ops.wm.open_mainfile(filepath='/mnt/project-files/modelos/mano-real/hand.blend',use_scripts=False)
S=bpy.context.scene;o=bpy.data.objects['hand_mesh'];A=bpy.data.objects['Armature']
for x in list(S.objects):
    if x.type in('CAMERA','LIGHT'): bpy.data.objects.remove(x)
im=bpy.data.images.load('/mnt/project-files/modelos/mano-real/hand_texture.png')
m=bpy.data.materials.new('piel');m.use_nodes=True;t=m.node_tree;b=t.nodes['Principled BSDF']
ti=t.nodes.new('ShaderNodeTexImage');ti.image=im;t.links.new(ti.outputs[0],b.inputs['Base Color']);b.inputs['Roughness'].default_value=.45
o.data.materials.clear();o.data.materials.append(m)
for p in o.data.polygons:p.use_smooth=True
# hair ribbons, in rest pose, skinned from the nearest skin vertex
random.seed(4)
rest=[o.matrix_world@v.co for v in o.data.vertices];nor=[(o.matrix_world.to_3x3()@v.normal).normalized() for v in o.data.vertices]
kd=M.kdtree.KDTree(len(rest))
for i,q in enumerate(rest): kd.insert(q,i)
kd.balance()
bm=bmesh.new();W=float(sys.argv[-2]) if len(sys.argv)>3 else .006
src=[]
for _ in range(150000):
    i=random.randrange(len(rest));q=rest[i];nn=nor[i]
    if nn.z<.05: continue
    if q.x>.25: d=.95*min(1,(q.x-.1)/.6)
    elif q.x>-1.0: d=.16 if q.y<.75 else .26
    elif -2.05<q.x<-1.7: d=.06
    else: d=0
    if random.random()>d*.45: continue
    dirw=V((-.75,.45+random.uniform(-.3,.3),0));tg=(dirw-nn*dirw.dot(nn)).normalized();sd=nn.cross(tg).normalized()
    L=random.uniform(.07,.21)*(1 if q.x>.2 else .55);vs=[]
    for k in range(4):
        s_=k/3;pt=q+tg*L*s_+nn*(L*(.16*s_-.10*s_*s_)+.003);w=W*(1-.8*s_)
        vs.append((bm.verts.new(pt-sd*w),bm.verts.new(pt+sd*w)))
    for k in range(3): bm.faces.new((vs[k][0],vs[k][1],vs[k+1][1],vs[k+1][0]))
    src+= [i]*8
hm=bpy.data.meshes.new('pelos');bm.to_mesh(hm);ho=bpy.data.objects.new('pelos',hm);S.collection.objects.link(ho)
mh=bpy.data.materials.new('pelo');mh.use_nodes=True;mh.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(.11,.07,.045,1);mh.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value=.5;hm.materials.append(mh)
print('pelos',len(src)//8)
# copy weights
for g in o.vertex_groups: ho.vertex_groups.new(name=g.name)
for vi,si in enumerate(src):
    for ge in o.data.vertices[si].groups:
        ho.vertex_groups[ge.group].add([vi],ge.weight,'REPLACE')
ho.parent=A;md=ho.modifiers.new('Armature','ARMATURE');md.object=A
# drop stray groups not driven by bones? keep; scale to meters with wrist at origin
sc=0.0575;wr=A.matrix_world@A.data.bones['metacarpals'].head_local
for x in (A,):
    x.location=(x.location-wr)*sc;x.scale=(sc,sc,sc)
bpy.context.view_layer.update()
bpy.ops.object.select_all(action='DESELECT')
for x in (A,o,ho): x.select_set(True)
bpy.context.view_layer.objects.active=A
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',use_selection=True,export_animations=False,export_image_format='JPEG',export_jpeg_quality=88,export_skins=True,export_yup=True)
print('ok')
