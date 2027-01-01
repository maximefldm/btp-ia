"""Fabrique les tissus (lit de 90, couette et plaid des lits de 160) : le tissu est vraiment simulé, puis figé en GLB pour public/3d.

    python tissus.py sortie/ [lit-90 linge-160 …]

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


def linge(top=0.705, side=1.5, foot=-1.03, head=1.03, frame=(1.58, 2.12, 0.39, -0.03), pads=False):
    """Couette et plaid d'un vrai lit de 160, à sa taille réelle : origine au centre du lit, au sol. `frame` : largeur, longueur, dessus et centre du sommier. `pads` : lit vendu sans oreillers."""
    reset()
    random.seed(11)
    # Le vrai lit, réduit à deux volumes : sommier et matelas.
    w, d, high, y = frame
    under = [box("sommier", (0, y, high - 0.1), (w, d, 0.2), "walnut", 0.02), box("matelas", (0, (foot + head) / 2, top - 0.16), (side, head - foot, 0.32), "linen", 0.06, 5)]
    for o in under:
        solid(o, 0.006, 25)
    pillows = [pillow("oreiller", 0.68, 0.46, "linen", at=(x, head - 0.24, top + 0.21), turn=(math.radians(32), 0, 0.03 * (1 if x < 0 else -1)), pressure=2, puff=0.06, n=38) for x in ((-0.38, 0.38) if pads else ())]
    for o in pillows:
        solid(o, 0.005)
    duvet = sheet("couette", side + 0.74, 1.78, top + 0.03, "duvet", n=0.028, at=(0, foot + 0.58), wave=0.035)
    cloth(duvet, mass=0.4, bend=1.6, gap=0.012, stiff=12, quality=8, shrink=-0.03)
    run(75)
    m = duvet.modifiers.new("e", "SOLIDIFY")
    m.thickness, m.offset = 0.035, 1
    bake(duvet)
    solid(duvet, 0.004)
    over = max(v.co.z for v in duvet.data.vertices if v.co.y < foot + 0.83)
    throw = sheet("jete", side + 0.6, 0.62, over + 0.03, "accent", n=0.025, at=(0, foot + 0.41), wave=0.012)
    cloth(throw, mass=0.35, bend=0.8, gap=0.012, quality=12, shrink=-0.012)
    run(70)
    m = throw.modifiers.new("e", "SOLIDIFY")
    m.thickness = 0.009
    soften(throw)
    for o in [duvet, *pillows]:
        for m in list(o.modifiers):
            o.modifiers.remove(m)
        soften(o)
    for o in under:
        bpy.data.objects.remove(o)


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
    "lit-90": lambda: bed(0.9),
    "linge-160": linge,
    "linge-160-bois": lambda: linge(0.51, 1.54, -1.05, 0.93, (1.82, 2.34, 0.22, 0), pads=True),
    "linge-160-metal": lambda: linge(0.53, 1.55, -1.05, 1.0, (1.57, 2.1, 0.36, 0)),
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
