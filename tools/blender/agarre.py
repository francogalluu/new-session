import bpy, math, json, random, sys
from mathutils import Vector, Matrix, Euler
_m=open('/home/claude/new-session/tools/blender/mano.py').read()
exec(_m.split('# ---------------------------------------------------------------- the bar')[0])
R={b.name:b.matrix_local.copy() for b in arm.data.bones}; LEN={b.name:b.length for b in arm.data.bones}
HAND='Bip01 R Hand'
# palm sample points: body vertices mostly weighted to the hand bone, in hand frame
vg={g.index:g.name for g in body.vertex_groups}; palm=[]
for v in body.data.vertices:
  w=sum(g.weight for g in v.groups if vg.get(g.group)==HAND)
  if w>0.8: palm.append(H(body.matrix_world@v.co))
palm=palm[::3]
def fk(n, rots):  # rots: list of 3 Euler tuples; returns points along chain in hand frame
  M=R[HAND]; pts=[]
  par=HAND
  for b,e in zip(FING[n],rots):
    M=M@R[par].inverted()@R[b]@Euler(e,'XYZ').to_matrix().to_4x4()
    h=MW@M.translation; t=MW@(M@Vector((0,LEN[b],0)))
    hh,tt=H(h),H(t)
    for k in range(4): pts.append(hh.lerp(tt,k/4))
    par=b
  pts.append(tt); return pts
def tong(s, gap=0.012, n=30):
  out=[]
  for i in range(n+1):
    t=i/n; x=s*(gap+0.004+0.021*math.sin(min(1,t*1.25)*math.pi*0.55)-0.020*max(0,(t-0.82)/0.18)**2); out.append(Vector((x,0,0.40*t**1.5)))
  return out
def sd(p,pts):
  b=9
  for a,c in zip(pts,pts[1:]):
    ab=c-a; t=max(0,min(1,(p-a).dot(ab)/ab.length_squared)); b=min(b,(p-(a+ab*t)).length)
  return b
def to_hand(at,rot):
  Mr=Euler(rot,'YXZ').to_matrix(); Mi=Mr.transposed()
  return lambda p: Mi@(p-Vector(at))
FR={1:0.0085,2:0.0085,3:0.008,4:0.007,0:0.0095}
def fit_finger(n,L,U):
  best=None
  for i in range(26):
    k=-0.15+i*0.07; pts=fk(n,[(0,0,k),(0,0,k*1.15),(0,0,k*0.8)])
    pen=sum(max(0,FR[n]+0.003-sd(p,L))+max(0,FR[n]+0.003-sd(p,U)) for p in pts)
    pad=min(sd(p,L) for p in pts[6:])
    sc=abs(pad-(FR[n]+0.003))+pen*3
    if best is None or sc<best[0]: best=(sc,k)
  return best
def fit_thumb(L,U):
  best=None
  for ex in [i*0.25-1.25 for i in range(11)]:
    for ez in [i*0.25-1.25 for i in range(11)]:
      for c in (0,0.3,0.6):
        pts=fk(0,[(ex,0,ez),(0,0,c),(0,0,c*0.8)])
        pen=sum(max(0,0.0125-sd(p,U))+max(0,0.0125-sd(p,L)) for p in pts)
        sc=abs(min(sd(p,U) for p in pts[8:])-0.0125)+pen*3
        if best is None or sc<best[0]: best=(sc,ex,ez,c)
  return best
# the game holds the tongs with Euler(-0.45, ~0.77, 1.38 when gripping, 'YXZ'); the camera looks from above, behind and to the left of the hand
_Rt=(Matrix.Rotation(0.77,3,'Y')@Matrix.Rotation(-0.45,3,'X')@Matrix.Rotation(1.38,3,'Z')).transposed()
CAM=(_Rt@Vector((-0.23,0.39,0.25))).normalized(); SHO=(_Rt@Vector((0.45,-0.05,0.55))).normalized()
def evaluate(at,rot,full=False):
  Mr=Euler(rot,'YXZ').to_matrix(); back=Mr@Vector((0,1,0)); elbow=Mr@Vector((0,0,1))
  facing=max(0,0.45-back.dot(CAM))*0.2+max(0,0.5-elbow.dot(SHO))*0.2
  T=to_hand(at,rot); L=[T(p) for p in tong(-1)]; U=[T(p) for p in tong(1)]
  ring=T(Vector((0,0,0.40)))
  pen=sum(max(0,0.006-sd(p,L))+max(0,0.006-sd(p,U)) for p in palm)
  # the ring sits in the heel of the palm, in front of it
  rs=(ring-Vector(RING)).length
  sc=pen*2+rs*0.5+facing
  if not full and sc>0.08: return sc,None
  ks={n:fit_finger(n,L,U) for n in (1,2,3,4)}; th=fit_thumb(L,U)
  sc+=sum(v[0] for v in ks.values())+th[0]*1.5
  return sc,(ks,th)
RING=(0.010,-0.030,0.090)   # the hinge a hand's width behind the wrist: the fist grips the tongs half way down, where the camera sees it
random.seed(int(sys.argv[-1]) if sys.argv[-1].isdigit() else 1)
best=None
for it in range(1400):
  if best is None or it<500:
    at=(random.uniform(-0.12,0.12),random.uniform(-0.12,0.12),random.uniform(0.32,0.50)); rot=(random.uniform(-math.pi,math.pi),random.uniform(-1.4,1.4),random.uniform(-math.pi,math.pi))
  else:
    a,r=best[1],best[2]; s=0.4*(1-it/1400)+0.03; at=tuple(x+random.gauss(0,0.02*s) for x in a); rot=tuple(x+random.gauss(0,0.4*s) for x in r)
  sc,info=evaluate(at,rot)
  if info and (best is None or sc<best[0]): best=(sc,at,rot,info); print(it,round(sc,4),[round(x,3) for x in at],[round(x,3) for x in rot],flush=True)
json.dump({'at':best[1],'rot':best[2],'ks':{n:v[1] for n,v in best[3][0].items()},'th':best[3][1][1:]},open('/tmp/grip.json','w'))
