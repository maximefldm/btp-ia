"""Fabrique les meubles en tissu (canapé, lit, coussins, plaid) : le tissu est vraiment simulé, puis figé en GLB pour public/3d.

    python tissus.py sortie/ [canape-3 lit-160 ...]

Les matières portent le nom de celles de l'app (sofa, duvet, linen...) et les coordonnées de motif sont en mètres.
"""
import math
import os
import random
import sys

import bpy
from mathutils import Vector


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.gravity = (0, 0, -9.81)
    return s


def matter(name):
    return bpy.data.materials.get(name) or bpy.data.materials.new(name)


def mesh(name, verts, faces, uvs, mat):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(matter(mat))
    if uvs:
        layer = me.uv_layers.new(name="UVMap")
        for loop in me.loops:
            layer.data[loop.index].uv = uvs[loop.vertex_index] if isinstance(uvs, list) else uvs(me, loop)
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def active(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o


def bake(o):
    """Fige les modificateurs dans le maillage."""
    active(o)
    bpy.ops.object.convert(target="MESH")
    return o


def smooth(o):
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def metric(o):
    """Motif à l'échelle réelle : chaque face est dépliée selon sa direction principale."""
    me = o.data
    layer = me.uv_layers.get("UVMap") or me.uv_layers.new(name="UVMap")
    for p in me.polygons:
        n = p.normal
        a = max(range(3), key=lambda k: abs(n[k]))
        for i in p.loop_indices:
            v = me.vertices[me.loops[i].vertex_index].co
            layer.data[i].uv = (v.y, v.z) if a == 0 else (v.x, v.z) if a == 1 else (v.x, v.y)
    return o


def box(name, c, size, mat, r=0.0, seg=3, cut=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=c)
    o = bpy.context.object
    o.name = name
    o.scale = size
    active(o)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(matter(mat))
    if r:
        m = o.modifiers.new("b", "BEVEL")
        m.width = r
        m.segments = seg
        m.limit_method = "NONE"
    if cut:
        m = o.modifiers.new("s", "SUBSURF")
        m.subdivision_type = "SIMPLE"
        m.levels = cut
    bake(o)
    return metric(smooth(o))


def solid(o, thick=0.004, friction=40):
    m = o.modifiers.new("Collision", "COLLISION")
    o.collision.thickness_outer = thick
    o.collision.cloth_friction = friction
    return m


def cloth(o, *, pressure=0.0, shrink=0.0, mass=0.3, bend=0.5, stiff=15, own=True, gap=0.004, sew=False, quality=6):
    m = o.modifiers.new("Cloth", "CLOTH")
    s = m.settings
    s.quality = quality
    s.mass = mass
    s.tension_stiffness = s.compression_stiffness = stiff
    s.shear_stiffness = stiff / 2
    s.bending_stiffness = bend
    s.shrink_min = shrink
    s.air_damping = 2
    if pressure:
        s.use_pressure = True
        s.uniform_pressure_force = pressure
    if sew:
        s.use_sewing_springs = True
        s.sewing_force_max = 8
    c = m.collision_settings
    c.distance_min = gap
    c.collision_quality = 5
    c.use_self_collision = own
    c.self_distance_min = gap * 0.7
    return m


def run(frames):
    s = bpy.context.scene
    s.frame_start, s.frame_end = 1, frames
    for o in s.objects:
        for m in o.modifiers:
            if m.type == "CLOTH":
                m.point_cache.frame_start, m.point_cache.frame_end = 1, frames
    for f in range(1, frames + 1):
        s.frame_set(f)


def pillow(name, w, d, mat, *, n=34, pressure=6.0, puff=0.02, at=(0, 0, 0), turn=(0, 0, 0), shrink=-0.02):
    """Deux carrés de tissu cousus sur le bord, puis gonflés : les plis des coins viennent de là."""
    nx, ny = n, max(6, round(n * d / w))
    verts, uvs, faces, ids = [], [], [], {}
    for side in (1, -1):
        for j in range(ny + 1):
            for i in range(nx + 1):
                edge = i in (0, nx) or j in (0, ny)
                if edge and side < 0:
                    ids[side, i, j] = ids[1, i, j]
                    continue
                x, y = (i / nx - 0.5) * w, (j / ny - 0.5) * d
                ids[side, i, j] = len(verts)
                verts.append((x, y, 0 if edge else side * puff * (1 - (2 * i / nx - 1) ** 4) * (1 - (2 * j / ny - 1) ** 4)))
                uvs.append((x, y))
        for j in range(ny):
            for i in range(nx):
                q = [ids[side, i, j], ids[side, i + 1, j], ids[side, i + 1, j + 1], ids[side, i, j + 1]]
                faces.append(q if side > 0 else q[::-1])
    # Gonflé à part, sans pesanteur, puis posé : un coussin debout s'effondrerait.
    o = mesh(name, verts, faces, uvs, mat)
    o.location = (0, 0, 50)
    cloth(o, pressure=pressure, shrink=shrink, bend=0.8, own=False, stiff=40)
    s = bpy.context.scene
    hidden = [(m, m.show_viewport) for x in s.objects if x is not o for m in x.modifiers]
    for m, _ in hidden:
        m.show_viewport = False
    s.gravity = (0, 0, 0)
    run(40)
    s.gravity = (0, 0, -9.81)
    for m, on in hidden:
        m.show_viewport = on
    bake(o)
    s.frame_set(1)
    o.location, o.rotation_euler = at, turn
    active(o)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=False)
    return o


def pinch(o, k=0.12):
    """Creux du haut d'un coussin, comme tapé de la main."""
    hi = max(v.co.z for v in o.data.vertices)
    lo = min(v.co.z for v in o.data.vertices)
    cx = sum(v.co.x for v in o.data.vertices) / len(o.data.vertices)
    for v in o.data.vertices:
        t = (v.co.z - lo) / (hi - lo)
        v.co.z -= k * (hi - lo) * math.exp(-(((v.co.x - cx) / 0.07) ** 2)) * max(0, t - 0.5) * 2
    return o


def block(name, c, size, mat, *, step=0.035, pressure=3.0, r=0.03, shrink=-0.025, pins=None):
    """Coussin d'assise : bloc à bords cousus, housse un peu trop grande, gonflée."""
    w, d, h = size
    nx, ny, nz = (max(2, round(v / step)) for v in size)
    verts, faces, seen = [], [], {}

    def vid(i, j, k):
        if (i, j, k) not in seen:
            seen[i, j, k] = len(verts)
            verts.append(((i / nx - 0.5) * w + c[0], (j / ny - 0.5) * d + c[1], (k / nz - 0.5) * h + c[2]))
        return seen[i, j, k]

    def quad(a, b, e, f):
        faces.append([vid(*a), vid(*b), vid(*e), vid(*f)])

    for i in range(nx):
        for j in range(ny):
            quad((i, j, nz), (i + 1, j, nz), (i + 1, j + 1, nz), (i, j + 1, nz))
            quad((i, j + 1, 0), (i + 1, j + 1, 0), (i + 1, j, 0), (i, j, 0))
    for k in range(nz):
        for i in range(nx):
            quad((i, 0, k), (i + 1, 0, k), (i + 1, 0, k + 1), (i, 0, k + 1))
            quad((i + 1, ny, k), (i, ny, k), (i, ny, k + 1), (i + 1, ny, k + 1))
        for j in range(ny):
            quad((0, j + 1, k), (0, j, k), (0, j, k + 1), (0, j + 1, k + 1))
            quad((nx, j, k), (nx, j + 1, k), (nx, j + 1, k + 1), (nx, j, k + 1))
    o = metric(mesh(name, verts, faces, None, mat))
    m = cloth(o, pressure=pressure, shrink=shrink, bend=0.6, own=False, stiff=20)
    g = o.vertex_groups.new(name="pin")
    # Le dessous et les coutures tiennent la forme.
    for (i, j, k), v in seen.items():
        rim = (i in (0, nx)) + (j in (0, ny)) + (k in (0, nz))
        g.add([v], 0.97 if k == 0 else 0.55 if rim >= 2 else 0.0, "REPLACE")
    m.settings.vertex_group_mass = "pin"
    m.settings.pin_stiffness = 0.6
    return o


def soften(o, levels=1):
    m = o.modifiers.new("s", "SUBSURF")
    m.levels = levels
    return smooth(bake(o))


def sheet(name, w, d, z, mat, *, n, at=(0, 0), wave=0.0):
    """Tissu à plat ; `wave` : longues ondulations de départ, d'où naissent les plis."""
    waves = [(random.uniform(2, 9), random.uniform(-9, 9), random.uniform(0, 6)) for _ in range(9)]
    lift = lambda x, y: wave * sum(math.sin(a * x + b * y + c) for a, b, c in waves) / 3
    nx, ny = round(w / n), round(d / n)
    verts = [((i / nx - 0.5) * w + at[0], (j / ny - 0.5) * d + at[1], z + lift(i * n, j * n)) for j in range(ny + 1) for i in range(nx + 1)]
    uvs = [((i / nx) * w, (j / ny) * d) for j in range(ny + 1) for i in range(nx + 1)]
    faces = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(ny) for i in range(nx)]
    return mesh(name, verts, faces, uvs, mat)


def sofa(seats, w, d=0.95, chaise=0.0):
    """`chaise` : la dernière place est allongée jusqu'à cette profondeur."""
    reset()
    random.seed(4)
    arm, foot, base = 0.17, 0.12, 0.2
    L, F, B = -w / 2, -d / 2, d / 2  # l'avant est vers -y
    for x in (L + 0.09, -L - 0.09):
        for y in (F + 0.1, B - 0.1):
            bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=0.013, radius2=0.022, depth=foot, location=(x, y, foot / 2))
            bpy.context.object.data.materials.append(matter("walnut"))
            metric(smooth(bpy.context.object))
    frame = [box("socle", (0, 0.01, foot + base / 2), (w - 0.03, d - 0.05, base), "sofa", 0.03)]
    if chaise:
        deep = chaise - d
        frame.append(box("socle", (w / 2 - arm - (w - 2 * arm) / seats / 2 + 0.03, F - deep / 2 + 0.02, foot + base / 2), ((w - 2 * arm) / seats + 0.06, deep + 0.04, base), "sofa", 0.03))
    for a in (-1, 1):
        frame.append(box("bras", (a * (w / 2 - arm / 2), 0, foot + 0.235), (arm, d, 0.47), "sofa", 0.05, 5))
    frame.append(box("dos", (0, B - 0.09, foot + 0.31), (w - 2 * arm + 0.04, 0.18, 0.62), "sofa", 0.055, 5))
    for o in frame:
        solid(o)
    inner = w - 2 * arm
    cw = inner / seats
    top = foot + base
    soft = []
    for k in range(seats):
        x = L + arm + (k + 0.5) * cw
        long = 0.76 + (chaise - d if chaise and k == seats - 1 else 0)
        soft.append(block("assise", (x, F + 0.76 - long / 2, top + 0.085), (cw - 0.012, long, 0.16), "sofa", pressure=5))
    run(45)
    for o in soft:
        bake(o)
        solid(o)
    backs = []
    for k in range(seats):
        x = L + arm + (k + 0.5) * cw
        o = block("dossier", (0, 0, 0), (cw - 0.02, 0.44, 0.15), "sofa", pressure=7)
        o.rotation_euler = (math.radians(76), 0, 0)
        o.location = (x, B - 0.285, top + 0.17 + 0.23)
        active(o)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=False)
        backs.append(o)
    run(45)
    for o in backs:
        bake(o)
        solid(o)
    pads = []
    for a, t in ((-1, 0.2), (1, -0.28)):
        pads.append(pillow("coussin", 0.46, 0.46, "accent" if a < 0 else "cream", at=(a * (inner / 2 - 0.25), B - 0.475, top + 0.37), turn=(math.radians(66), 0, t), pressure=2.2, puff=0.055))
    # Plaid jeté sur l'accoudoir droit.
    plaid = sheet("plaid", 1.05, 0.52, foot + 0.56, "cream", n=0.022, at=(w / 2 - arm / 2 - 0.02, -0.13), wave=0.012)
    cloth(plaid, mass=0.35, bend=0.25, gap=0.006, quality=8, shrink=-0.03)
    run(80)
    for o in pads:
        soften(pinch(o))
    m = plaid.modifiers.new("e", "SOLIDIFY")
    m.thickness = 0.008
    soften(plaid)
    for o in soft + backs:
        for m in list(o.modifiers):
            o.modifiers.remove(m)
        smooth(o)
    if chaise:
        for o in bpy.context.scene.objects:
            o.location.y += (chaise - d) / 2


def bed(w, d=2.0):
    reset()
    random.seed(7)
    H, F = d / 2, -d / 2  # la tête est vers +y
    for x in (-w / 2 + 0.1, w / 2 - 0.1):
        for y in (F + 0.12, H - 0.12):
            box("pied", (x, y, 0.06), (0.05, 0.05, 0.12), "walnut", 0.004)
    frame = box("cadre", (0, -0.0, 0.21), (w, d, 0.18), "sofa", 0.025)
    mattress = box("matelas", (0, 0, 0.40), (w - 0.04, d - 0.06, 0.24), "linen", 0.06, 5)
    head = box("tete", (0, H + 0.045, 0.56), (w + 0.06, 0.09, 1.0), "sofa", 0.03, 4)
    floor = box("sol", (0, 0, -0.05), (6, 6, 0.1), "linen")
    for o in (frame, mattress, head, floor):
        solid(o, 0.006, 20)
    pads = []
    n = 2 if w > 1.2 else 1
    for k in range(n):
        x = 0 if n == 1 else (-1 if k == 0 else 1) * w * 0.245
        pads.append(pillow("oreiller", 0.68, 0.46, "linen", at=(x, H - 0.2, 0.68), turn=(math.radians(38), 0, 0.03 * (1 - 2 * k)), pressure=2, puff=0.06, n=38))
    for o in pads:
        solid(o, 0.005)
    # Couette : tombe sur les côtés et le pied du lit.
    duvet = sheet("couette", w + 0.66, d - 0.36, 0.60, "duvet", n=0.028, at=(0, -0.36), wave=0.035)
    cloth(duvet, mass=0.4, bend=1.6, gap=0.012, stiff=12, quality=8, shrink=-0.03)
    decor = []
    run(75)
    m = duvet.modifiers.new("e", "SOLIDIFY")
    m.thickness = 0.03
    m.offset = 1
    bake(duvet)
    solid(duvet, 0.004)
    # Revers de drap et jeté de lit.
    top = max(v.co.z for v in duvet.data.vertices if v.co.y < F + 0.9)
    throw = sheet("jete", w + 0.5, 0.62, top + 0.05, "accent", n=0.025, at=(0, F + 0.44), wave=0.01)
    cloth(throw, mass=0.35, bend=0.8, gap=0.012, quality=14, shrink=-0.012)
    for k in range(n):
        x = 0.05 if n == 1 else (-1 if k == 0 else 1) * w * 0.2
        decor.append(pillow("coussin", 0.45, 0.45, "accent" if k else "cream", at=(x, H - 0.43, 0.73), turn=(math.radians(60), 0, 0.12 * (1 - 2 * k)), pressure=2.2, puff=0.055))
    run(80)
    m = throw.modifiers.new("e", "SOLIDIFY")
    m.thickness = 0.009
    soften(throw)
    for o in decor:
        soften(pinch(o))
    for o in pads:
        for m in list(o.modifiers):
            o.modifiers.remove(m)
        soften(o)
    for m in list(duvet.modifiers):
        duvet.modifiers.remove(m)
    soften(duvet)
    bpy.data.objects.remove(floor)
    # Centré tête de lit comprise.
    for o in bpy.context.scene.objects:
        o.location.y -= 0.045


MAKE = {
    "canape-3": lambda: sofa(3, 2.2),
    "canape-2": lambda: sofa(2, 1.65),
    "canape-angle": lambda: sofa(3, 2.6, 0.95, 1.6),
    "lit-160": lambda: bed(1.6),
    "lit-90": lambda: bed(0.9),
}

if __name__ == "__main__":
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    for name in sys.argv[2:] or MAKE:
        MAKE[name]()
        for o in bpy.context.scene.objects:
            for m in list(o.modifiers):
                o.modifiers.remove(m)
        bpy.ops.object.select_all(action="SELECT")
        bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + ".glb"), export_apply=True)
        print(name, sum(len(o.data.polygons) for o in bpy.context.scene.objects))
