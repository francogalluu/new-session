# LibHand (Marin Saric, CC BY 3.0) -> public/models/mano3/mano.glb: photographic skin, hair ribbons bound to the bones, metres, wrist at the origin.
# HAIR=tex (default) paints the hair into the skin texture; HAIR=mesh exports ribbons instead. /home/user/bvenv/bin/python tools/blender/mano3.py 0.0009 public/models/mano3/mano.glb (needs hand.blend and hand_texture.png, see docs/ASSETS.md)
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
for pb in A.pose.bones: pb.rotation_mode='XYZ'; pb.rotation_euler=(0,0,0); pb.location=(0,0,0); pb.scale=(1,1,1)
bpy.context.view_layer.update()
# the scan's forearm is a short stub: draw it out along the arm (+x) past 2 cm above the wrist, fuller toward the elbow,
# so a sleeve rolled to mid forearm leaves hairy skin in view. Done before the hair, so the hair grows on the new skin.
wx=(A.matrix_world@A.data.bones['metacarpals'].head_local).x; X0=wx+.40; K=float(__import__('os').environ.get('FORE','4.6'))
mw=o.matrix_world; mi=mw.inverted(); ws=[mw@v.co for v in o.data.vertices]; xm=max(q.x for q in ws)
cy=sum(q.y for q in ws if q.x>X0)/max(1,sum(1 for q in ws if q.x>X0)); cz=sum(q.z for q in ws if q.x>X0)/max(1,sum(1 for q in ws if q.x>X0))
for v,q in zip(o.data.vertices,ws):
    if q.x<=X0: continue
    u=(q.x-X0)/(xm-X0); g=1+.22*u; v.co=mi@V((X0+(q.x-X0)*K, cy+(q.y-cy)*g, cz+(q.z-cz)*g))
# hair ribbons, in rest pose, skinned from the nearest skin vertex
random.seed(4)
rest=[o.matrix_world@v.co for v in o.data.vertices];nor=[(o.matrix_world.to_3x3()@v.normal).normalized() for v in o.data.vertices]
kd=M.kdtree.KDTree(len(rest))
for i,q in enumerate(rest): kd.insert(q,i)
kd.balance()
TEXP=__import__('os').environ.get('HAIR','tex')=='tex'
strands=[];bm=bmesh.new();W=float(sys.argv[-2]) if len(sys.argv)>3 else .006
src=[]
bnames={b.name for b in A.data.bones}; gname={g.index:g.name for g in o.vertex_groups}
skin_ok=[any(gname[ge.group] in bnames and ge.weight>1e-3 for ge in v.groups) for v in o.data.vertices]   # loose geometry the skin never moves gets no hair
for _ in range(int(150000*(1+.6*(K-1)))):
    i=random.randrange(len(rest));q=rest[i];nn=nor[i]
    if not skin_ok[i]: continue
    if nn.z<.05: continue
    if q.x>.25: d=.95*min(1,(q.x-.1)/.6)
    elif q.x>-1.0: d=.05 if q.y<.75 else .08
    else: d=0
    d*=min(1,max(0,(nn.z-.05)/.55))   # thinning out round the sides, so the hair has no edge
    if random.random()>d*(3 if TEXP else 1)*(.05 if q.x<=.25 else .03)*(1+.5*(K-1) if q.x>X0 else 1): continue
    dirw=V((-1,.22+random.uniform(-.18,.18),0));tg=(dirw-nn*dirw.dot(nn)).normalized();sd=nn.cross(tg).normalized()   # combed toward the wrist, a little to the outer side
    L=random.uniform(.08,.19)*(1 if q.x>.2 else .5);vs=[]
    for k in range(4):
        s_=k/3;pt=q+tg*L*s_+nn*(L*(.06*s_-.03*s_*s_)+.002);w=W*(1-.8*s_)
        vs.append((bm.verts.new(pt-sd*w),bm.verts.new(pt+sd*w)))
    for k in range(3): bm.faces.new((vs[k][0],vs[k][1],vs[k+1][1],vs[k+1][0]))
    src+= [i]*8; strands.append((i,q+tg*L))

TEX=__import__('os').environ.get('HAIR','tex')=='tex'
if TEX:
    # hair painted into the skin's own texture: each strand drawn from its root's UV to the UV of the skin under its tip,
    # thin, dark and a little see-through, so it reads as hair at any distance and never as a strip of geometry
    import numpy as np
    from PIL import Image, ImageDraw
    uvl=o.data.uv_layers[0].data; vuv={}
    for poly in o.data.polygons:
        for li in poly.loop_indices:
            vi=o.data.loops[li].vertex_index; u=tuple(uvl[li].uv); vuv.setdefault(vi,[]).append(u)
    def uvof(vi):
        l=vuv.get(vi)
        if not l: return None
        u0=l[0]
        if any(abs(a-u0[0])+abs(b-u0[1])>.01 for a,b in l): return None   # on a seam: skip
        return u0
    SZ=4096; base=Image.open('/mnt/project-files/modelos/mano-real/hand_texture.png').convert('RGB').resize((SZ,SZ),Image.LANCZOS)
    ov=Image.new('RGBA',(SZ,SZ),(0,0,0,0)); dr=ImageDraw.Draw(ov); n=0
    for vi,tip in strands:
        a=uvof(vi); _,j,_=kd.find(tip); b=uvof(j)
        if not a or not b or abs(a[0]-b[0])+abs(a[1]-b[1])>.04: continue
        A_=(a[0]*SZ,(1-a[1])*SZ); B_=(b[0]*SZ,(1-b[1])*SZ); M_=((A_[0]+B_[0])/2,(A_[1]+B_[1])/2)
        al=random.randint(70,130); c=(random.randint(38,58),random.randint(24,36),random.randint(16,24))
        dr.line([A_,M_],fill=c+(al,),width=2); dr.line([M_,B_],fill=c+(int(al*.6),),width=1); n+=1
    print('painted',n)
    out_t=Image.alpha_composite(base.convert('RGBA'),ov).convert('RGB').resize((2048,2048),Image.LANCZOS)
    tp='/home/user/libhand/hand_texture_pelos.png'; out_t.save(tp); im.filepath=tp; im.reload()
hm=bpy.data.meshes.new('pelos');bm.to_mesh(hm);ho=bpy.data.objects.new('pelos',hm);S.collection.objects.link(ho)
mh=bpy.data.materials.new('pelo');mh.use_nodes=True;mh.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(.16,.10,.065,1);mh.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value=.5;hm.materials.append(mh)
print('pelos',len(src)//8)
# copy weights
for g in o.vertex_groups: ho.vertex_groups.new(name=g.name)
bn={b.name for b in A.data.bones}
for vi,si in enumerate(src):
    # hair on the forearm and the back of the hand only, held by the wrist bones: a finger's curl never swings a strand away
    gs=[(o.vertex_groups[ge.group].name,ge.weight) for ge in o.data.vertices[si].groups if o.vertex_groups[ge.group].name in ('root','carpals','metacarpals') and ge.weight>1e-4]
    if not gs: gs=[('metacarpals',1.0)]
    tw=sum(w_ for _,w_ in gs); gs=[(n_,w_/tw) for n_,w_ in gs]
    for n_,w_ in gs: ho.vertex_groups[n_].add([vi],w_,'REPLACE')
ho.parent=A;ho.matrix_parent_inverse=A.matrix_world.inverted();md=ho.modifiers.new('Armature','ARMATURE');md.object=A
# drop stray groups not driven by bones? keep; scale to meters with wrist at origin
sc=0.0575;wr=A.matrix_world@A.data.bones['metacarpals'].head_local
for x in (A,):
    x.location=(x.location-wr)*sc;x.scale=(sc,sc,sc)
bpy.context.view_layer.update()
bpy.ops.object.select_all(action='DESELECT')
for x in ((A,o) if TEX else (A,o,ho)): x.select_set(True)
bpy.context.view_layer.objects.active=A
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',use_selection=True,export_animations=False,export_image_format='JPEG',export_jpeg_quality=88,export_skins=True,export_yup=True)
print('ok')
