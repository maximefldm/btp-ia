"""Visuel de chantier de l'accueil, fond transparent, rendu avec Blender (pip install bpy, Python 3.13).
python scripts/visuels/chantier.py terre 2400 840 48 chantier.png, puis recadrer la partie droite (x > 960)."""
import bpy,sys,math,random
from mathutils import Vector
style,W,H,S,out=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4]),sys.argv[5]
random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene; col=sc.collection
def hexc(h):
    h=h.lstrip('#'); c=[int(h[i:i+2],16)/255 for i in(0,2,4)]; return [((x+.055)/1.055)**2.4 if x>.04045 else x/12.92 for x in c]+[1]
# --- matières ---
def mat(name,color,rough=.8,metal=0,kind=None,color2=None,scale=5,bump=.15,emit=None,trans=0):
    m=bpy.data.materials.new(name); m.use_nodes=True; n=m.node_tree; b=n.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=hexc(color); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    if emit: b.inputs['Emission Color'].default_value=hexc(emit[0]); b.inputs['Emission Strength'].default_value=emit[1]
    if trans: b.inputs['Transmission Weight'].default_value=trans
    if kind:
        tc=n.nodes.new('ShaderNodeTexCoord'); mp=n.nodes.new('ShaderNodeMapping'); n.links.new(tc.outputs['UV' if kind=='brick' else 'Object'],mp.inputs[0])
        bp=n.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value=bump; bp.inputs['Distance'].default_value=.02
        if kind=='brick':
            t=n.nodes.new('ShaderNodeTexBrick'); t.inputs['Color1'].default_value=hexc(color); t.inputs['Color2'].default_value=hexc(color2); t.inputs['Mortar'].default_value=hexc(MORTAR)
            t.inputs['Scale'].default_value=1; t.inputs['Brick Width'].default_value=.5; t.inputs['Row Height'].default_value=.2; t.inputs['Mortar Size'].default_value=.008
            n.links.new(mp.outputs[0],t.inputs['Vector']); n.links.new(t.outputs['Color'],b.inputs['Base Color']); n.links.new(t.outputs['Fac'],bp.inputs['Height']); bp.invert=True
        else:
            t=n.nodes.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=scale; t.inputs['Detail'].default_value=8
            if kind=='wood': mp.inputs['Scale'].default_value=(.6,9,9)
            r=n.nodes.new('ShaderNodeMix'); r.data_type='RGBA'; r.inputs[6].default_value=hexc(color); r.inputs[7].default_value=hexc(color2)
            n.links.new(mp.outputs[0],t.inputs['Vector']); n.links.new(t.outputs['Fac'],r.inputs[0]); n.links.new(r.outputs[2],b.inputs['Base Color']); n.links.new(t.outputs['Fac'],bp.inputs['Height'])
        n.links.new(bp.outputs[0],b.inputs['Normal'])
    return m
clay=style in('mono','studio'); studio=style=='studio'
MORTAR='#d8d8d6' if clay else '#b9a894'
if clay:
    M=dict(brick=mat('brick','#f1f1ef',.9,kind='brick',color2='#e9e9e6',bump=.5),conc=mat('conc','#e4e4e1',.9),wood=mat('wood','#d9d9d5',.8),wood2=mat('wood2','#c9c9c4',.8),
      frame=mat('frame','#17181a',.4),glass=mat('glass','#2a2c2f',.08,metal=.6),steel=mat('steel','#8b8d90',.4,metal=.6),crane=mat('crane','#17181a',.45),tile=mat('tile','#2a2b2d',.7),
      ground=mat('ground','#ffffff',1),sand=mat('sand','#dededa',1),hut=mat('hut','#f4f4f2',.6),accent=mat('accent','#17181a',.5),render=mat('render','#fafaf8',.9))
    if studio:
        M.update(brick=mat('brick','#cfcdc9',.9,kind='brick',color2='#bebcb7',bump=.6),render=mat('render','#e6e4e0',.9),conc=mat('conc','#8f8e8b',.9,kind='noise',color2='#7b7a77',scale=3),
          wood=mat('wood','#ef7a2a',.6,kind='wood',color2='#c9561a',scale=2),wood2=mat('wood2','#77736d',.8),crane=mat('crane','#c9c8c4',.4,metal=.3),steel=mat('steel','#c4c6c8',.3,metal=.8),tile=mat('tile','#2b2c2f',.55),
          ground=mat('ground','#1b1c1e',.5),sand=mat('sand','#8d8b86',1),hut=mat('hut','#3a3b3e',.6),accent=mat('accent','#ef7a2a',.5),glass=mat('glass','#ffdcb0',.2,emit=('#ffb970',.75)),frame=mat('frame','#101113',.4))
else:
    n=style in('night','nuit')
    M=dict(brick=mat('brick','#b9694a',.9,kind='brick',color2='#a4573b',bump=.6),conc=mat('conc','#b9b4aa',.9,kind='noise',color2='#9d978c',scale=3),wood=mat('wood','#d3a066',.65,kind='wood',color2='#a8743f',scale=2),
      wood2=mat('wood2','#b98a57',.7,kind='wood',color2='#8a6038',scale=2),frame=mat('frame','#25282c',.4),glass=mat('glass','#ffc27a',.2,emit=('#ffb45e',5)) if n else mat('glass','#3b4a52',.06,metal=.7),
      steel=mat('steel','#a9adb0',.35,metal=.85),crane=mat('crane','#e8892c' if n else '#d99a2b',.45),tile=mat('tile','#8f4a35',.8,kind='noise',color2='#6f3526',scale=6),
      ground=mat('ground','#3a3f47' if n else '#d9c8ae',1,kind='noise',color2='#2c3038' if n else '#c9b595',scale=.6,bump=.3),sand=mat('sand','#d8b988',1,kind='noise',color2='#c19e69',scale=8),hut=mat('hut','#e9e6df',.6),accent=mat('accent','#d9702a',.5),render=mat('render','#efe7da',.95,kind='noise',color2='#e4d9c8',scale=10,bump=.08))
if style=='sapin': M.update(brick=mat('brick','#d9d2c3',.9,kind='brick',color2='#c9c1b0',bump=.6),tile=mat('tile','#2d5a4b',.6,kind='noise',color2='#224a3d',scale=6),crane=mat('crane','#d8a03a',.4,metal=.2),accent=mat('accent','#d8a03a',.5),glass=mat('glass','#ffdca8',.2,emit=('#ffc074',1.2)))
if style=='terre': M.update(crane=mat('crane','#a8482c',.45),accent=mat('accent','#a8482c',.5))
if style=='nuit': M.update(glass=mat('glass','#ffc27a',.2,emit=('#ffb45e',2.2)),ground=mat('ground','#24406b',.9),render=mat('render','#e9e6e0',.9),crane=mat('crane','#ff7d1f',.45),accent=mat('accent','#ff7d1f',.5))
def box(x0,x1,y0,y1,z0,z1,m,bev=.012):
    me=bpy.data.meshes.new('b'); v=[(x,y,z) for x in(x0,x1) for y in(y0,y1) for z in(z0,z1)]
    f=[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]; me.from_pydata(v,[],f); me.update()
    uv=me.uv_layers.new()
    for p in me.polygons:
        a=max(range(3),key=lambda i:abs(p.normal[i]))
        for li in p.loop_indices:
            c=me.vertices[me.loops[li].vertex_index].co; uv.data[li].uv=((c.y if a==0 else c.x),(c.y if a==2 else c.z))
    o=bpy.data.objects.new('b',me); col.objects.link(o); me.materials.append(M[m])
    if bev: b=o.modifiers.new('v','BEVEL'); b.width=bev; b.segments=2
    return o
def beam(a,b,t,m,t2=None):
    a,b=Vector(a),Vector(b); d=b-a; o=box(-d.length/2,d.length/2,-t/2,t/2,-(t2 or t)/2,(t2 or t)/2,m,min(t*.12,.01)); o.location=(a+b)/2; o.rotation_mode='QUATERNION'; o.rotation_quaternion=d.to_track_quat('X','Z'); return o
def wall(axis,c,u0,u1,z0,z1,ops,m,t=.22,glaze=True):
    """mur le long de x (axis=x, y=c) ou y, avec ouvertures (u0,u1,z0,z1)"""
    def B(a,b,p,q,mm=m,d0=-t/2,d1=t/2,bev=0):
        if b-a<.005 or q-p<.005: return
        return box(a,b,c+d0,c+d1,p,q,mm,bev) if axis=='x' else box(c+d0,c+d1,a,b,p,q,mm,bev)
    u=u0
    for a,b,p,q in sorted(ops):
        B(u,a,z0,z1); B(a,b,z0,p); B(a,b,q,z1); u=b
        if glaze:
            f=.07; B(a,b,p,p+f,'frame',-.05,.05); B(a,b,q-f,q,'frame',-.05,.05)
            k=max(1,round((b-a)/1.1))
            for i in range(k+1): s=a+(b-a-f)*i/k; B(s,s+f,p,q,'frame',-.05,.05)
            B(a,b,p,q,'glass',-.012,.012)
    B(u,u1,z0,z1)
X,Y,F=5.4,3.8,2.75
box(-X-.5,X+.5,-Y-.5,Y+.5,-.25,.02,'conc'); box(-2.2,4.6,-Y-3.0,-Y-.5,-.25,-.06,'conc')
# rez-de-chaussée enduit
wall('x',-Y,-X,X,0,F,[(-4.5,-3.5,.02,2.2),(-2.2,1.9,.02,2.35),(3.0,4.5,.9,2.3)],'render'); wall('y',X,-Y,Y,0,F,[(-2.4,-.6,.9,2.3),(.8,2.8,.02,2.3)],'render'); wall('x',Y,-X,X,0,F,[],'render'); wall('y',-X,-Y,Y,0,F,[(-1,1,.9,2.3)],'render')
box(-X-.18,X+.18,-Y-.18,Y+.18,F,F+.26,'conc')
# étage en brique, ouvertures vides, maçonnerie en cours à droite
z=F+.26; T=2.55
wall('x',-Y,-X,X,z,z+T,[(-4.4,-3.0,z+.9,z+2.1),(-1.5,.3,z+.05,z+2.1),(2.1,3.6,z+.9,z+2.1)],'brick',glaze=False); wall('y',X,-Y,Y,z,z+T,[(-1.0,.9,z+.9,z+2.1)],'brick',glaze=False); wall('x',Y,-X,X,z,z+T,[],'brick',glaze=False); wall('y',-X,-Y,Y,z,z+T,[],'brick',glaze=False)
for a,b in((-4.4,-3.0),(-1.5,.3),(2.1,3.6)): box(a-.2,b+.2,-Y-.13,-Y+.13,z+2.1,z+2.3,'conc')
box(X-.13,X+.13,-1.2,1.1,z+2.1,z+2.3,'conc')
# charpente
e=z+T; R=2.5; ov=.6
slope=R/Y
def pt(x,s,k): return (x,s*Y*(1-k)*1.0 if k<=1 else 0,e+.12+R*k)
for s in(-1,1): box(-X-.5,X+.5,s*Y-.1,s*Y+.1,e,e+.16,'wood')
box(-X-.5,X+.5,-.08,.08,e+R-.08,e+R+.16,'wood')
for s in(-1,1): beam((-X-.5,s*Y/2,e+R/2+.02),(X+.5,s*Y/2,e+R/2+.02),.16,'wood',.2)
n=19
for i in range(n):
    x=-X-.4+(2*X+.8)*i/(n-1)
    for s in(-1,1): beam((x,s*(Y+ov),e+.2-ov*slope),(x,0,e+R+.2),.075,'wood',.19)
    if i%3==0:
        beam((x,-Y,e+.1),(x,Y,e+.1),.1,'wood',.18); beam((x,0,e+.1),(x,0,e+R),.1,'wood')
        for s in(-1,1): beam((x,0,e+.5),(x,s*Y*.5,e+R*.5),.09,'wood')
for j in range(13):  # liteaux
    k=j/12
    for s in(-1,1):
        y=s*(Y+ov)*(1-k); zz=e+.32-ov*slope+(R+ov*slope)*k
        beam((-X-.45,y,zz),(1.6 if s<0 else X+.45,y,zz),.045,'wood2')
# couverture commencée à gauche : rangs de tuiles
for r in range(17):
    k=r/17; y=-(Y+ov)*(1-k); zz=e+.38-ov*slope+(R+ov*slope)*k; end=-1.0-(r*.17)
    x=-X-.5
    while x<end:
        o=box(-.145,.145,-.03,.36,-.02,.035,'tile',.02); o.location=(x+.15,y,zz); o.rotation_euler=(math.atan2(R+ov*slope,Y+ov)-.05,0,0); x+=.3
# échafaudage : pignon droit et angle de façade
def scaf(pts,dirv):
    (ax,ay),(ux,uy)=pts,dirv; nx,ny=(uy,-ux); L=5
    for i in range(L):
        for w in(0,.9):
            px,py=ax+ux*i*2+nx*w,ay+uy*i*2+ny*w; beam((px,py,-.2),(px,py,7.0),.055,'steel')
    for lv in(2.1,4.2,6.0):
        for i in range(L-1):
            p=lambda t,w:(ax+ux*(i+t)*2+nx*w,ay+uy*(i+t)*2+ny*w)
            for w in(.12,.36,.60,.82):
                a,b=p(0,w),p(1,w); beam((*a,lv),(*b,lv),.21,'wood2',.05)
            for h in(.5,1.0): a,b=p(0,.9),p(1,.9); beam((*a,lv+h),(*b,lv+h),.045,'steel')
            a,b=p(0,.9),p(1,.9); beam((*a,lv+.1),(*b,lv+.1),.03,'accent',.18)
    for i in range(0,L-1):
        q=lambda t:(ax+ux*(i+t)*2+nx*.93,ay+uy*(i+t)*2+ny*.93)
        for z0,z1 in((-.2,2.1),(2.1,4.2)): a,b=q(0),q(1); beam((*(a if i%2 else b),z0),(*(b if i%2 else a),z1),.04,'steel')
scaf((X+.55,-Y-.2),(0,1))
# grue à tour
cx,cy,hh=-7.2,8.5,17.5 if style!='x' else 17
w=.62
for sx in(-w,w):
    for sy in(-w,w): beam((cx+sx,cy+sy,-.2),(cx+sx,cy+sy,hh),.13,'crane')
k=0; zz=0
while zz<hh-.6:
    for sx,sy,tx,ty in((-w,-w,w,-w),(w,-w,w,w),(w,w,-w,w),(-w,w,-w,-w)):
        beam((cx+sx,cy+sy,zz),(cx+tx,cy+ty,zz),.06,'crane'); a,b=((sx,sy),(tx,ty)) if k%2 else ((tx,ty),(sx,sy)); beam((cx+a[0],cy+a[1],zz),(cx+b[0],cy+b[1],zz+1.24),.06,'crane')
    zz+=1.24; k+=1
box(cx-1.6,cx+1.6,cy-1.6,cy+1.6,-.25,.35,'conc'); box(cx-.8,cx+.8,cy-.8,cy+.8,hh,hh+.4,'crane'); box(cx+.65,cx+1.75,cy-1.7,cy-.5,hh-.2,hh+1.6,'hut',.05); box(cx+.7,cx+1.77,cy-1.72,cy-.6,hh+.5,hh+1.3,'glass',.02)
jl,z0=21,hh+.7; jy=-.28
d=Vector((math.cos(jy),math.sin(jy),0)); nn=Vector((-d.y,d.x,0)); c0=Vector((cx,cy,z0))
top=lambda t:c0+d*t+Vector((0,0,1.15)); bl=lambda t,s:c0+d*t+nn*s*.55
for s in(-1,1): beam(bl(-6.5,s),bl(jl,s),.11,'crane')
beam(top(-1),top(jl-.6),.11,'crane')
t=0
while t<jl-1:
    for s in(-1,1): beam(bl(t,s),top(t+.7),.05,'crane'); beam(top(t+.7),bl(t+1.4,s),.05,'crane')
    beam(bl(t,-1),bl(t,1),.05,'crane'); t+=1.4
ap=c0+Vector((0,0,4.2))
for q in((.6,.6),(-.6,.6),(.6,-.6),(-.6,-.6)): beam(c0+Vector((*q,0)),ap,.1,'crane')
beam(ap,top(13),.05,'steel'); beam(ap,top(6),.05,'steel'); beam(ap,bl(-6.2,0),.06,'steel')
for i in range(3): o=box(-.45,.45,-.7,.7,-1.4,.2,'conc',.03); o.location=c0+d*(-6+i*.95); o.rotation_euler=(0,0,jy)
hk=c0+d*12.5; hz=e+R+2.0
box(hk.x-.4,hk.x+.4,hk.y-.4,hk.y+.4,z0-.3,z0,'steel'); beam((hk.x,hk.y,z0),(hk.x,hk.y,hz+1.1),.035,'steel')
for i in range(5): o=box(-1.9,1.9,-.08,.08,0,.16,'wood'); o.location=(hk.x,hk.y+(i%3)*.2-.2,hz+(i//3)*.18)
for s in(-1,1): beam((hk.x,hk.y,hz+1.1),(hk.x+s*1.3,hk.y,hz+.3),.03,'steel')
# approvisionnement
def pallet(x,y,r,m,nz=5):
    root=[]
    for i in range(3): root.append(box(-.6,.6,-.5+i*.42,-.34+i*.42,-.24,-.1,'wood2'))
    for a in range(4):
        for b in range(2):
            for c in range(nz): root.append(box(-.58+a*.29,-.31+a*.29,-.46+b*.47,-.02+b*.47,-.1+c*.2,.09+c*.2,m,.012))
    for o in root: o.location=(x,y,0); o.rotation_euler=(0,0,r)
g=-.24
pallet(6.6,-7.2,.15,'brick'); pallet(8.2,-6.9,.05,'brick',3); pallet(-6.6,-6.2,-.2,'conc',4)
for i in range(12): o=box(-2.1,2.1,-.07,.07,-.08,.08,'wood'); o.location=(1.4,-8.6+(i%4)*.2,-.1+(i//4)*.2); o.rotation_euler=(0,0,.06)
bpy.ops.mesh.primitive_uv_sphere_add(segments=64,ring_count=32,radius=1.7,location=(-4.4,-8.0,-.35)); o=bpy.context.object; o.scale=(1.1,.85,.55); o.data.materials.append(M['sand'])
tx=bpy.data.textures.new('n','CLOUDS'); tx.noise_scale=.5; dm=o.modifiers.new('d','DISPLACE'); dm.texture=tx; dm.strength=.35
for p in o.data.polygons: p.use_smooth=True
# bungalow
box(11.0,17,3.5,6,-.1,2.5,'hut',.04); box(11.9,13.2,3.46,3.52,.95,1.95,'glass'); box(14.7,15.6,3.46,3.52,0,2.05,'accent')
for x in(11,12.5,14,15.5,17): box(x-.05,x+.05,3.45,3.55,-.1,2.5,'frame',0)
# --- sol, lumière, caméra ---
shot=style in('terre','sapin','nuit')
bpy.ops.mesh.primitive_plane_add(size=300,location=(0,0,-.25)); gr=bpy.context.object; gr.data.materials.append(M['ground'])
wd=bpy.data.worlds.new('w'); sc.world=wd; wd.use_nodes=True; bg=wd.node_tree.nodes['Background']
def sun(e,c,rx,rz,a):
    l=bpy.data.lights.new('s','SUN'); l.energy=e; l.color=hexc(c)[:3]; l.angle=a; o=bpy.data.objects.new('s',l); o.rotation_euler=(rx,0,rz); col.objects.link(o)
def area(loc,tgt,e,c,s):
    l=bpy.data.lights.new('a','AREA'); l.energy=e; l.color=hexc(c)[:3]; l.size=s; o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler=(Vector(tgt)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); col.objects.link(o)
if studio:
    nt=wd.node_tree; lp=nt.nodes.new('ShaderNodeLightPath'); mx=nt.nodes.new('ShaderNodeMix'); mx.data_type='RGBA'; mx.inputs[6].default_value=hexc('#1a1b1d'); mx.inputs[7].default_value=hexc('#0d0e10'); nt.links.new(lp.outputs['Is Camera Ray'],mx.inputs[0]); nt.links.new(mx.outputs[2],bg.inputs[0]); bg.inputs[1].default_value=1.0
    area((-13,-17,15),(0,0,4),4200,'#fff4e8',5); area((15,14,13),(0,0,6),5200,'#f4f5f8',5); area((-14,14,14),(-7,8,9),2600,'#f4f5f8',4); area((16,-16,6),(5,0,3),700,'#ffffff',5); area((0,0,e+.4),(0,0,9),90,'#ffc48f',3); area((-1,0,z+2.2),(-1,-4,z+1),110,'#ffd9b0',2)
elif style=='nuit':
    nt=wd.node_tree; tc=nt.nodes.new('ShaderNodeTexCoord'); sp=nt.nodes.new('ShaderNodeSeparateXYZ'); rp=nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(tc.outputs['Generated'],sp.inputs[0]); nt.links.new(sp.outputs[2],rp.inputs[0]); nt.links.new(rp.outputs[0],bg.inputs[0])
    el=rp.color_ramp.elements; el[0].position=.0; el[0].color=hexc('#4f86d9'); el[1].position=.6; el[1].color=hexc('#16356b'); bg.inputs[1].default_value=.8
    sun(1.6,'#a9c6ff',math.radians(50),math.radians(40),.1); area((-13,-17,13),(0,0,4),3600,'#ffd2a0',4); area((0,0,e+.4),(0,0,9),160,'#ffb870',3); area((-1,0,z+2.2),(-1,-4,z+1),260,'#ffb45e',2); gr.is_shadow_catcher=True; sc.render.film_transparent=True
elif style=='night':
    nt=wd.node_tree; tc=nt.nodes.new('ShaderNodeTexCoord'); sp=nt.nodes.new('ShaderNodeSeparateXYZ'); rp=nt.nodes.new('ShaderNodeValToRGB'); nt.links.new(tc.outputs['Generated'],sp.inputs[0]); nt.links.new(sp.outputs[2],rp.inputs[0]); nt.links.new(rp.outputs[0],bg.inputs[0])
    el=rp.color_ramp.elements; el[0].position=.0; el[0].color=hexc('#c9794a'); el[1].position=.45; el[1].color=hexc('#0d1a2e')
    for p,c in((.035,'#8a5a5a'),(.09,'#3a4763'),(.2,'#1a2c49')): x=el.new(p); x.color=hexc(c)
    bg.inputs[1].default_value=.75; sun(.9,'#8fb0e8',math.radians(50),math.radians(-25),.1)
    area((-3,-15,9),(0,-3,3),1500,'#ffd9a8',1.2); area((13,-9,8),(5,0,3),900,'#ffc890',1); area((0,0,e+.3),(0,0,9),160,'#ffb870',3); area((-1,0,z+2.2),(-1,-4,z+1),260,'#ffb45e',2)
else:
    bg.inputs[0].default_value=hexc('#ffffff' if clay else '#dfe9f2'); bg.inputs[1].default_value=.75 if clay else .7
    sun(3.0 if clay else 4.2,'#ffffff' if clay else '#ffe3bd',math.radians(52),math.radians(-38),.06 if clay else .02); gr.is_shadow_catcher=True; sc.render.film_transparent=True
cam=bpy.data.cameras.new('c'); co=bpy.data.objects.new('c',cam); col.objects.link(co); sc.camera=co
if (studio or shot) and W>1.5*H: co.location=(18,-33,10.5); tgt=Vector((-9.3,0,4.4)); cam.lens=29
elif studio or shot: co.location=(18,-33,10.5); tgt=Vector((.6,0,4.9)); cam.lens=52
elif style=='night': co.location=(17,-31,5.2); tgt=Vector((-6.5,0,6.6)); cam.lens=38
else: co.location=(22,-36,15); tgt=Vector((1.5,0,7.2)); cam.lens=52
co.rotation_euler=(tgt-co.location).to_track_quat('-Z','Y').to_euler()
sc.render.engine='CYCLES'; cy_=sc.cycles; cy_.device='CPU'; cy_.samples=S; cy_.use_denoising=True; cy_.max_bounces=6; cy_.use_adaptive_sampling=True
sc.view_settings.view_transform='AgX'; sc.view_settings.look='AgX - Medium High Contrast' if style!='mono' else 'None'
if style=='mono': sc.view_settings.view_transform='Standard'
sc.render.resolution_x=W; sc.render.resolution_y=H; sc.render.image_settings.file_format='PNG'; sc.render.image_settings.color_mode='RGBA' if style=='warm' or shot else 'RGB'; sc.render.filepath=out
bpy.ops.render.render(write_still=True)
