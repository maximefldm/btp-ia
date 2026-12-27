"""Illustrations des appareils du catalogue Connect sans photo autorisée, en attendant l'accord des marques.
Formes modelées par nous, sans logo ni copie de photo : l'application les annonce comme « Illustration ».
pip install bpy pillow (Python 3.13), puis : python scripts/visuels/appareils.py DOSSIER [hauteur] [échantillons] [clé…]"""
import bpy, bmesh, sys  # bmesh vient avec bpy : l'importer après
from mathutils import Euler, Vector
from math import sin, cos, pi, radians as rad

OUT, SIZE, SAMPLES, ONLY = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 800, int(sys.argv[3]) if len(sys.argv) > 3 else 48, sys.argv[4:]


def lin(h):
    h = h.lstrip("#")
    return [((x + .055) / 1.055) ** 2.4 if x > .04045 else x / 12.92 for x in (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))] + [1]


def mat(color, rough=.45, metal=0, emit=0, coat=0, glass=0, grain=0, soft=0):
    m = bpy.data.materials.new("m"); m.use_nodes = True; n = m.node_tree; b = n.nodes["Principled BSDF"]; v = b.inputs
    v["Base Color"].default_value = lin(color); v["Roughness"].default_value = rough; v["Metallic"].default_value = metal
    v["Coat Weight"].default_value = coat; v["Coat Roughness"].default_value = .05; v["Transmission Weight"].default_value = glass
    if soft: v["Subsurface Weight"].default_value = soft; v["Subsurface Radius"].default_value = (.12, .05, .03)
    if emit: v["Emission Color"].default_value = lin(color); v["Emission Strength"].default_value = emit
    if grain:
        t = n.nodes.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = 260; p = n.nodes.new("ShaderNodeBump"); p.inputs["Strength"].default_value = grain; p.inputs["Distance"].default_value = .004
        n.links.new(t.outputs[0], p.inputs["Height"]); n.links.new(p.outputs[0], v["Normal"])
    return m


def put(o, m, loc=(0, 0, 0), rot=(0, 0, 0)):
    o.data.materials.append(m); o.location = loc; o.rotation_euler = [rad(a) for a in rot]
    if o.type == "MESH": o.data.shade_smooth()
    return o


def shape(pts, d, r2, m, loc=(0, 0, 0), rot=(0, 0, 0), holes=()):
    """Contour vu de face (x, z), épaisseur d, arêtes arrondies r2."""
    c = bpy.data.curves.new("p", "CURVE"); c.dimensions = "2D"; c.fill_mode = "BOTH"
    for ring_ in (pts, *holes):
        s = c.splines.new("POLY"); s.points.add(len(ring_) - 1); s.use_cyclic_u = True
        for p, (x, y) in zip(s.points, ring_): p.co = (x, y, 0, 1)
    c.extrude = d / 2 - r2; c.bevel_depth = r2; c.offset = -r2; c.bevel_resolution = 6
    o = bpy.data.objects.new("o", c); bpy.context.collection.objects.link(o); c.materials.append(m); o.location = loc
    o.rotation_mode = "QUATERNION"; o.rotation_quaternion = Euler([rad(a) for a in rot]).to_quaternion() @ Euler((pi / 2, 0, 0)).to_quaternion()
    return o


def box(size, m, loc=(0, 0, 0), r=.1, r2=None, rot=(0, 0, 0)):
    w, d, h = size; r = min(r, w / 2 - .001, h / 2 - .001); r2 = min(r if r2 is None else r2, d / 2 - .001, r)
    pts = [(sx * (w / 2 - r) + r * cos(a), sz * (h / 2 - r) + r * sin(a)) for sx, sz, q in ((1, 1, 0), (-1, 1, 1), (-1, -1, 2), (1, -1, 3)) for a in [(q + i / 14) * pi / 2 for i in range(15)]]
    return shape(pts, d, r2, m, loc, rot)


def cyl(r, h, m, loc=(0, 0, 0), rot=(90, 0, 0), bevel=.03):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, vertices=96); o = bpy.context.object
    b = o.modifiers.new("b", "BEVEL"); b.width = min(bevel, h / 2.1, r / 2); b.segments = 6; b.limit_method = "ANGLE"
    return put(o, m, loc, rot)


def ball(r, m, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=96, ring_count=48); o = bpy.context.object; o.scale = scale
    return put(o, m, loc, rot)


def ring(R, r, m, loc=(0, 0, 0), rot=(90, 0, 0), scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=128, minor_segments=24); o = bpy.context.object; o.scale = scale
    return put(o, m, loc, rot)


def tube(pts, r, m, flat=None, cyclic=False):
    """Tube lisse qui passe par les points ; flat = (largeur, épaisseur) pour un bandeau."""
    c = bpy.data.curves.new("t", "CURVE"); c.dimensions = "3D"; c.resolution_u = 24; c.use_fill_caps = True
    s = c.splines.new("BEZIER"); s.bezier_points.add(len(pts) - 1); s.use_cyclic_u = cyclic
    for b, p in zip(s.bezier_points, pts): b.co = p; b.handle_left_type = b.handle_right_type = "AUTO"
    if flat:
        k = box((flat[0], .1, flat[1]), m, r=min(flat) * .48); k.data.bevel_depth = k.data.extrude = k.data.offset = 0; k.data.fill_mode = "NONE"; k.hide_render = True; k.location = (0, 0, -50); k["aide"] = 1
        c.bevel_mode = "OBJECT"; c.bevel_object = k
    else: c.bevel_depth = r; c.bevel_resolution = 8
    o = bpy.data.objects.new("t", c); bpy.context.collection.objects.link(o); c.materials.append(m)
    return o


def text(s, size, m, loc, rot=(90, 0, 0)):
    c = bpy.data.curves.new("x", "FONT"); c.body = s; c.size = size; c.align_x = c.align_y = "CENTER"; c.extrude = .001
    o = bpy.data.objects.new("x", c); bpy.context.collection.objects.link(o)
    return put(o, m, loc, rot)


def made(fn):
    before = set(bpy.data.objects); fn(); return [o for o in bpy.data.objects if o not in before and not o.get("aide")]


def group(objs, loc=(0, 0, 0), rot=(0, 0, 0), scale=1):
    e = bpy.data.objects.new("g", None); bpy.context.collection.objects.link(e)
    for o in objs:
        if o.parent is None: o.parent = e
    e.location = loc; e.rotation_euler = [rad(a) for a in rot]; e.scale = (scale,) * 3


def sculpt(objs, voxel, smooth):
    """Fond plusieurs volumes en une seule peau lisse."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.convert(target="MESH"); bpy.ops.object.join(); o = bpy.context.object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    a = o.modifiers.new("r", "REMESH"); a.mode = "VOXEL"; a.voxel_size = voxel; a.use_smooth_shade = True
    b = o.modifiers.new("s", "SMOOTH"); b.iterations = smooth; b.factor = .5
    return o


class M: pass


def materials():
    M.white = mat("#f1f2f3", .32, grain=.05, coat=.2); M.black = mat("#17181b", .42, grain=.12); M.soft = mat("#0f1012", .75, grain=.3); M.gloss = mat("#08090b", .08, coat=1)
    M.dark = mat("#2b2d31", .5, grain=.1); M.gray = mat("#74787e", .5); M.steel = mat("#c9ccd0", .25, metal=1); M.lens = mat("#0b1020", .03, coat=1); M.red = mat("#c4161c", .4, coat=.3)
    M.blue = mat("#0b4a86", .42, grain=.08); M.yellow = mat("#f2b51d", .35, coat=.4); M.ink = mat("#15171a", .7); M.screen = mat("#dfeaf0", .3, emit=.55); M.green = mat("#2ed07a", .3, emit=2.5)
    M.skin = mat("#c99b80", .5, soft=.12)


def lens(r, loc, depth=.12):
    cyl(r, depth, M.black, loc, bevel=.03); x, y, z = loc
    ball(r * .74, M.lens, (x, y - depth / 2 + .01, z), (1, .28, 1)); ring(r * .78, r * .05, M.dark, (x, y - depth / 2, z))


# --- appareils : la face est tournée vers -Y ---
def moa():
    s = M.skin; x = 1.27
    parts = [ball(1.5, s, (0, .1, 0), (.84, 1.9, 1.7)), ball(1.05, s, (0, .45, -1.7), (.95, .95, 1.4)),
             tube([(x + .0, -.2, -.42), (x + .07, .0, -.55), (x + .13, .2, -.3), (x + .2, .4, .12), (x + .2, .36, .46), (x + .13, .08, .62), (x + .04, -.17, .44), (x - .02, -.1, .16)], .08, s),
             ball(.42, s, (x - .02, .08, .04), (.22, .82, 1.25)), tube([(x + .06, -.02, -.3), (x + .11, .17, -.1), (x + .13, .22, .16), (x + .1, .1, .36)], .06, s), ball(.12, s, (x + .06, -.18, -.02), (.6, .8, 1.2)), ball(.15, s, (x + .05, -.03, -.5), (.6, 1, 1.1))]
    sculpt(parts, .022, 7)
    ball(.27, M.white, (x - .05, .78, .02), (.34, .72, 1.25), (0, 0, 16)); ball(.035, M.green, (x + .045, .79, .2), (.5, 1, 1)); ball(.022, M.ink, (x + .05, .76, -.12), (.4, 1, 1))


def peltor():
    for s in (-1, 1):
        cyl(.78, .5, M.black, (s * 1.18, 0, 0), (0, 90, 0), .2).scale = (1.22, .92, 1); cyl(.56, .12, M.dark, (s * 1.47, 0, 0), (0, 90, 0), .05).scale = (1.22, .92, 1)
        ring(.6, .2, M.soft, (s * .88, 0, 0), (0, 90, 0), (1.18, .9, 1)); tube([(s * 1.24, 0, .82), (s * 1.27, 0, 1.2), (s * 1.2, 0, 1.62)], .055, M.steel)
        box((.16, .3, .42), M.black, (s * 1.25, 0, 1.0), .07); cyl(.3, .06, M.red, (s * 1.55, 0, 0), (0, 90, 0), .02)
    tube([(1.23 * cos(a), 0, 1.35 + 1.12 * sin(a)) for a in [i * pi / 12 for i in range(13)]], .1, M.black, flat=(.52, .15))
    tube([(-1.3, -.45, -.5), (-1.25, -1.0, -.85), (-.85, -1.4, -1.0), (-.35, -1.5, -1.0)], .035, M.black); ball(.16, M.soft, (-.25, -1.5, -1.0), (1.5, .8, .9))
    for i in range(3): box((.05, .14, .2), M.gray, (1.52, (i - 1) * .26, -.52), .02)


def realwear():
    # casque de chantier, pour montrer comment l'appareil se porte
    h = ball(1.7, M.yellow, (0, .1, .5), (1, 1.18, .92)); bm = bmesh.new(); bm.from_mesh(h.data)
    bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=(0, 0, 0), plane_no=(0, 0, 1), clear_inner=True); bm.to_mesh(h.data); bm.free(); h.modifiers.new("e", "SOLIDIFY").thickness = .07
    ring(1.72, .07, M.yellow, (0, .1, .52), (0, 0, 0), (1, 1.18, 1)); ball(1.5, M.yellow, (0, -1.35, .5), (.95, .62, .06))
    # nervures posées sur la calotte
    for x in (-.42, 0, .42):
        k = (1 - (x / 1.7) ** 2) ** .5; tube([(x, .1 + 2.006 * k * cos(a), .5 + 1.575 * k * sin(a)) for a in [rad(d) for d in range(28, 153, 12)]], .06, M.yellow)
    tube([(1.78 * cos(a), .1 + 2.05 * sin(a), .28) for a in [rad(d) for d in range(-28, 209, 18)]], .1, M.soft, flat=(.12, .34))
    box((.42, 1.3, .62), M.black, (1.85, .1, .2), .18, .18); box((.42, 1.15, .6), M.black, (-1.85, .15, .2), .18, .18); lens(.17, (1.9, -.6, .28), .2)
    tube([(1.95, -.35, .05), (2.1, -1.0, -.25), (1.95, -1.75, -.6), (1.45, -2.15, -.78)], .1, M.black); ball(.15, M.dark, (1.97, -.4, .05)); ball(.14, M.dark, (1.95, -1.75, -.6))
    box((.85, .5, .52), M.black, (.98, -2.12, -.75), .16, .12, (0, 0, 10)); box((.55, .03, .34), M.screen, (.93, -1.86, -.74), .04, .01, (0, 0, 10))


def rayban():
    def rim(s, k):
        base = [(-.9, .4), (-.62, .57), (-.1, .61), (.45, .63), (.92, .66), (1.05, .5), (.98, .05), (.76, -.42), (.3, -.66), (-.2, -.66), (-.62, -.46), (-.86, -.02)]
        n = len(base); out = []
        for i in range(n):
            p0, p1, p2, p3 = (base[(i + j) % n] for j in (-1, 0, 1, 2))
            for t in [j / 10 for j in range(10)]:
                f = lambda a, b, c, d: .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
                out.append((s * f(p0[0], p1[0], p2[0], p3[0]) * k, f(p0[1], p1[1], p2[1], p3[1]) * k))
        return out
    tint = mat("#8a949c", .02, glass=.95)
    for s in (-1, 1):
        shape(rim(s, 1.07), .24, .05, M.gloss, (s * 1.16, 0, 0), holes=(rim(s, .84),)); shape(rim(s, .87), .05, .01, tint, (s * 1.16, 0, 0))
        box((.26, .34, .3), M.gloss, (s * 2.2, .1, .53), .07); cyl(.07, .03, M.lens, (s * 2.1, -.1, .56), bevel=.005)
        tube([(s * 2.27, .2, .53), (s * 2.3, 1.2, .53), (s * 2.24, 2.4, .5), (s * 2.18, 3.1, .25), (s * 2.12, 3.55, -.25)], .1, M.gloss, flat=(.13, .34))
    tube([(-.33, 0, .2), (-.14, -.03, .33), (.14, -.03, .33), (.33, 0, .2)], .11, M.gloss)
    box((.42, .02, .34), M.screen, (1.5, .04, -.1), .05, .005)
    # bracelet qui lit les gestes de la main
    b = made(lambda: (tube([(1.0 * cos(a), .82 * sin(a), 0) for a in [i * pi / 8 for i in range(16)]], .1, M.soft, flat=(.12, .5), cyclic=True), box((.95, .2, .55), M.black, (0, -.86, 0), .12, .08)))
    group(b, (-.2, -2.1, -.45), (0, 0, 25), .85)


def meter(body, side, accent, wide):
    """Télémètre laser : écran en haut, touches en dessous."""
    w = 1.5 if wide else 1.35
    box((w, .82, 3.7), side, (0, 0, 0), .32, .2); box((w - .24, .84, 3.5), body, (0, -.04, 0), .24, .16)
    box((w - .4, .04, 1.45), M.gloss, (0, -.46, .85), .1, .01); box((w - .52, .02, 1.3), M.screen, (0, -.485, .85), .06, .005)
    text("12,480 m", .22 if wide else .19, M.ink, (0, -.5, .5)); text("4,215 m", .17, M.ink, (0, -.5, .88)); text("3,060 m", .17, M.ink, (0, -.5, 1.18)); box((w - .62, .012, .012), M.ink, (0, -.5, .7), .005, .002)
    box((.52 if wide else .38, .1, .4), accent, (0, -.46, -.3), .16, .04)
    for r in range(3):
        for c in (-1, 0, 1):
            if r or c: box((.28, .08, .24), M.gray if side is M.black else M.dark, (c * (.4 if wide else .345), -.46, -.3 - r * .43), .09, .03)
    cyl(.17, .05, M.lens, (-.28, -.02, 1.86), (0, 0, 0)); cyl(.1, .05, mat("#ff3b30", .2, emit=1), (.3, -.02, 1.86), (0, 0, 0))


def disto(): meter(M.dark, M.black, M.red, False)
def glm(): meter(M.blue, M.black, M.red, True)


def flir():
    # téléphone posé derrière, avec une image thermique d'exemple
    def phone():
        box((2.0, .2, 4.0), M.black, (0, 0, 0), .32, .07); box((1.86, .02, 3.86), M.gloss, (0, -.1, 0), .27, .005)
        cols = ["#1b0b4a", "#5a1380", "#a81d74", "#e0523c", "#f99a1f", "#fde07a"]; box((1.74, .012, 3.3), mat(cols[0], .5, emit=.8), (0, -.113, 0), .1, .003)
        for i, c in enumerate(cols[1:]):
            k = 1 - i * .17; ps = [((.82 * k) * cos(a) * (1 + .1 * sin(3 * a + i * .3)), (1.35 * k) * sin(a) * (1 + .1 * cos(2 * a))) for a in [j * pi / 40 for j in range(80)]]
            shape(ps, .008, .002, mat(c, .5, emit=.8), (.02, -.122 - i * .006, -.1 - i * .06))
        text("38,2 °C", .26, M.white, (0, -.17, 1.36))
    group(made(phone), (.75, .7, .35), (-8, 0, -8))
    def cam():
        box((1.75, .5, 1.1), M.black, (0, 0, 0), .2, .12); box((1.45, .04, .8), M.dark, (0, -.25, 0), .14, .015); lens(.27, (-.35, -.27, 0), .1); lens(.17, (.32, -.27, .1), .1); cyl(.05, .04, M.green, (.62, -.27, -.25), bevel=.005)
    group(made(cam), (-.95, -.9, -1.12), (0, 0, 16), 1.05)


ALL = {"moa-patch": (moa, 72, 8), "peltor-ws-alert-xpv": (peltor, 28, 10), "realwear-navigator-520": (realwear, 32, 8), "meta-ray-ban-display": (rayban, 22, 18), "leica-disto-x3": (disto, 30, 14), "bosch-glm-50-27-cg": (glm, 30, 14), "flir-one-edge-pro": (flir, 18, 12)}


def render(key):
    fn, az, el = ALL[key]; ear = key == "moa-patch"
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; materials(); fn(); bpy.context.view_layer.update()
    dep = bpy.context.evaluated_depsgraph_get(); pts = []
    for o in bpy.data.objects:
        if o.type in ("MESH", "CURVE", "FONT") and not o.hide_render:
            e = o.evaluated_get(dep); me = e.to_mesh(); pts += [e.matrix_world @ v.co for v in me.vertices]; e.to_mesh_clear()
    if ear: pts = [Vector((1.3, y, z)) for y in (-.5, 1.15) for z in (-.8, .8)]  # cadrage serré sur l'oreille
    a, e = rad(108 if ear else az), rad(el); d = Vector((sin(a) * cos(e), -cos(a) * cos(e), sin(e)))
    q = (-d).to_track_quat("-Z", "Y"); X, Y = q @ Vector((1, 0, 0)), q @ Vector((0, 1, 0)); us, vs, ws = [p @ X for p in pts], [p @ Y for p in pts], [p @ d for p in pts]
    cx, cy, mid = (min(us) + max(us)) / 2, (min(vs) + max(vs)) / 2, (min(ws) + max(ws)) / 2; half = max((max(us) - min(us)) * .75, max(vs) - min(vs)) / 2
    cam = bpy.data.cameras.new("c"); cam.lens = 85; cam.sensor_fit = "VERTICAL"; cam.sensor_height = 36; co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co)
    co.location = X * cx + Y * (cy - half * .03) + d * (mid + half * (1 if ear else 1.24) / (18 / 85) + (max(ws) - min(ws)) / 2); co.rotation_mode = "QUATERNION"; co.rotation_quaternion = q; sc.camera = co
    ctr = X * cx + Y * cy + d * mid
    if not ear:
        bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, min(p.z for p in pts) - .01)); bpy.context.object.is_shadow_catcher = True
    def light(pos, size, power, col="#ffffff"):
        l = bpy.data.lights.new("l", "AREA"); l.size = size * half; l.energy = power * half * half; l.color = lin(col)[:3]; o = bpy.data.objects.new("l", l); sc.collection.objects.link(o)
        o.location = ctr + (X * pos[0] + Y * pos[1] + d * pos[2]) * half; o.rotation_euler = (ctr - o.location).to_track_quat("-Z", "Y").to_euler()
    light((-3, 3.4, 3), 3 if ear else 4.5, 150 if ear else 190); light((3.6, 1.2, 2.2), 2.2, 40 if ear else 85, "#eaf1ff")
    if not ear: light((.5, 3.2, -3.2), 4, 70)
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes["Background"].inputs; bg[0].default_value = (.92, .95, 1, 1); bg[1].default_value = .4 if ear else .62
    r = sc.render; r.engine = "CYCLES"; sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True; sc.cycles.device = "CPU"; sc.cycles.max_bounces = 8
    r.film_transparent = True; r.resolution_x, r.resolution_y = SIZE * 4 // 3, SIZE; r.resolution_percentage = 100; sc.view_settings.view_transform = "AgX"; sc.view_settings.look = "AgX - Medium High Contrast"; sc.view_settings.exposure = .25
    r.image_settings.file_format = "PNG"; r.image_settings.color_mode = "RGBA"; r.filepath = f"{OUT}/{key}.png"; bpy.ops.render.render(write_still=True)


for k in ONLY or ALL: render(k)
