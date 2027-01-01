"""Calcule une image, une visite 360° ou un film avec Blender Cycles, à partir du fichier de src/components/scene-file.ts.

    python scene.py maison.bin.gz sortie/ --assets assets/ --sewn tissus/ [--part 0/4] [--quality draft|final] [--only 2]

La lumière est simulée rayon par rayon : soleil, ciel, rebonds, reflets, tissu traversé par le jour.
"""
import argparse
import gzip
import json
import math
import os
import re
import struct
import time

import bpy
import bmesh  # après bpy, qui le fournit
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image, ImageChops, ImageFilter

TURN = Matrix.Rotation(math.pi / 2, 4, "X")  # app : hauteur sur y ; Blender : hauteur sur z
SUN = Vector((-0.55, -0.6, 1.15)).normalized()
P = lambda v: Vector((v[0], -v[2], v[1]))
rgb = lambda v: srgb(v) if isinstance(v, str) else tuple(map(float, v))
srgb = lambda h: tuple((v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)))

QUALITY = {
    # échantillons (image, 360°, film), seuil de bruit, largeur image, largeur 360°, largeur film
    "draft": dict(photo=48, visit=48, film=24, noise=0.1, w=1280, pano=2048, fw=640, fps=8),
    "final": dict(photo=1024, visit=640, film=192, noise=0.012, w=3840, pano=6144, fw=1920, fps=25),
}
# Matières photographiées : fichier, taille réelle (m), veines dans l'autre sens, teinte, relief, rugosité, velouté.
PHOTO = {
    "parquet": dict(file="parquet", size=1.7, relief=0.6, gloss=0.85),
    "oak": dict(file="chene", size=1, turn=True, relief=0.4, gloss=0.9, bevel=0.0012),
    "walnut": dict(file="chene", size=1, turn=True, tint="#8a6249", relief=0.4, gloss=0.9, bevel=0.0012),
    # Couvertures : `high` est la hauteur réelle de la photo quand elle n'est pas carrée.
    "clay": dict(file="tuile", size=2.6, tint="#e6cc9c", relief=1.0, rough=0.85),
    "dark": dict(file="tuile-sombre", like="tuile", size=2.6, relief=1.0, rough=0.6),
    "slate": dict(file="ardoise", size=3, high=2.275, tint="#a9b4c4", relief=0.9, rough=0.6),
    "marble": dict(file="marbre", size=1.7, rough=0.09, bevel=0.0015),
    "deck": dict(file="terrasse", size=1.8, relief=1, gloss=0.9, gain=1.9, sat=0.45),
    "concrete": dict(file="beton", size=2, tint="#f2f4f8", relief=0.4, rough=0.7),
    "sofa": dict(file="laine", size=0.27, tint="#b5ada0", cloth=True, relief=0.8),
    "accent": dict(file="laine", size=0.27, tint="#94836f", cloth=True, relief=0.8),
    "cream": dict(file="lin", size=0.27, tint="#efe8dc", cloth=True, relief=0.7),
    "duvet": dict(file="lin", size=0.27, tint="#d9d3c7", cloth=True, relief=0.5),
    "linen": dict(file="lin", size=0.27, tint="#ffffff", cloth=True, relief=0.4),
    "curtain": dict(file="lin", size=0.27, tint="#f4efe7", cloth=True, relief=0.6, through=0.6),
    "rug": dict(file="laine", size=0.27, tint="#e9e3da", cloth=True, relief=1.2),
}
PLAIN = {
    "render": dict(color="#e2ddd3", rough=0.95), "cut": dict(color="#4b5058", rough=0.9), "ceiling": dict(color="#f4f3f0", rough=1),
    "lacquer": dict(color="#d3ccc0", rough=0.5, bevel=0.0015), "frame": dict(color="#2a2c2f", rough=0.42, metal=0.3, bevel=0.0012),
    "white": dict(color="#ecebe7", rough=0.38, bevel=0.0018), "ceramic": dict(color="#f4f4f2", rough=0.06, coat=0.5, bevel=0.003), "worktop": dict(color="#3b3d41", rough=0.28, bevel=0.002, grain=True),
    "steel": dict(color="#c9ccd0", rough=0.27, metal=1, bevel=0.0015), "chrome": dict(color="#e6e9ec", rough=0.05, metal=1), "mirror": dict(color="#f2f5f6", rough=0.0, metal=1),
    "black": dict(color="#1b1d20", rough=0.42, bevel=0.0015), "screen": dict(color="#08090b", rough=0.06, coat=1), "leaf": dict(color="#5d8a55", rough=0.6), "pot": dict(color="#c9b7a3", rough=0.8),
    "car": dict(color="#4d6379", rough=0.3, metal=0.6, coat=1), "art1": dict(color="#b98f68", rough=1), "art2": dict(color="#53708a", rough=1),
    "book1": dict(color="#8a4b3c", rough=0.8), "book2": dict(color="#3f5a6b", rough=0.8), "book3": dict(color="#d6c7a5", rough=0.85),
}
TILES = {"tile": ("#cdc6ba", "#aaa296", 0.6, 0.6, 0.24), "stone": ("#a0a3a6", "#7d8083", 0.6, 0.6, 0.3), "faience": ("#e4dfd6", "#c5bfb4", 1.2, 0.6, 0.16)}


class Matters:
    """Matières Cycles, créées à la demande."""

    def __init__(self, assets, tones=None):
        self.assets, self.made = assets, {}
        # Teintes du style choisi (src/components/styles-3d.ts).
        self.photo = {k: {**v, "tint": tones[k]} if k in tones else v for k, v in PHOTO.items()} if tones else PHOTO
        self.plain = {k: {**v, "color": tones[k]} if k in tones else v for k, v in PLAIN.items()} if tones else PLAIN
        with open(os.path.join(assets, "moyennes.json")) as f:
            self.means = json.load(f)

    def image(self, t, name, color):
        n = t.nodes.new("ShaderNodeTexImage")
        n.image = bpy.data.images.load(os.path.join(self.assets, name), check_existing=True)
        n.image.colorspace_settings.name = "sRGB" if color else "Non-Color"
        return n

    def get(self, name):
        if name not in self.made:
            self.made[name] = self.make(name)
        return self.made[name]

    def make(self, name):
        m = bpy.data.materials.new("app:" + name)
        m.use_nodes = True
        t = m.node_tree
        p = t.nodes["Principled BSDF"]
        out = t.nodes["Material Output"]
        link = t.links.new

        def node(kind, **inputs):
            n = t.nodes.new(kind)
            for k, v in inputs.items():
                n.inputs[k.replace("_", " ")].default_value = v
            return n

        def mix(blend, a, b, k=1.0):
            n = t.nodes.new("ShaderNodeMix")
            n.data_type, n.blend_type = "RGBA", blend
            n.inputs[0].default_value = k
            for socket, v in ((n.inputs[6], a), (n.inputs[7], b)):
                link(v, socket) if hasattr(v, "links") else setattr(socket, "default_value", v)
            return n.outputs[2]

        if name == "glass":
            # Vitrage mince : laisse passer la lumière sans caustiques, avec le reflet d'une vraie vitre.
            clear, shiny, k, f = node("ShaderNodeBsdfTransparent", Color=(0.94, 0.97, 0.96, 1)), node("ShaderNodeBsdfGlossy", Roughness=0.0), t.nodes.new("ShaderNodeMixShader"), node("ShaderNodeFresnel", IOR=1.5)
            # Face arrière : indice inversé, sinon la vitre devient un miroir vue de biais.
            back, ior = t.nodes.new("ShaderNodeNewGeometry"), node("ShaderNodeMapRange", To_Min=1.5, To_Max=1 / 1.5)
            link(back.outputs["Backfacing"], ior.inputs["Value"]), link(ior.outputs[0], f.inputs[0])
            link(f.outputs[0], k.inputs[0]), link(clear.outputs[0], k.inputs[1]), link(shiny.outputs[0], k.inputs[2]), link(k.outputs[0], out.inputs[0])
            return m
        if name == "lamp":
            p.inputs["Base Color"].default_value = (1, 0.95, 0.86, 1)
            p.inputs["Emission Color"].default_value = (1, 0.72, 0.43, 1)
            p.inputs["Emission Strength"].default_value = 6
            return m

        def finish(o, bump=None):
            r = o.get("bevel")
            normal = bump
            if r:
                b = node("ShaderNodeBevel", Radius=r)
                b.samples = 4
                if normal:
                    link(normal, b.inputs["Normal"])
                normal = b.outputs[0]
            if normal:
                link(normal, p.inputs["Normal"])

        if name in TILES:
            color, joint, w, h, rough = TILES[name]
            uv, brick = t.nodes.new("ShaderNodeTexCoord"), t.nodes.new("ShaderNodeTexBrick")
            brick.offset, brick.offset_frequency = 0, 1
            c = srgb(color)
            for k, v in dict(Color1=(*c, 1), Color2=(*[x * 0.955 for x in c], 1), Mortar=(*srgb(joint), 1), Scale=1, Mortar_Size=0.0013, Mortar_Smooth=0.4, Bias=0, Brick_Width=w, Row_Height=h).items():
                brick.inputs[k.replace("_", " ")].default_value = v
            link(uv.outputs["UV"], brick.inputs["Vector"])
            noise = node("ShaderNodeTexNoise", Scale=5, Detail=8, Roughness=0.62)
            link(uv.outputs["UV"], noise.inputs["Vector"])
            link(mix("SOFT_LIGHT", brick.outputs["Color"], noise.outputs["Color"], 0.05 if name == "faience" else 0.35), p.inputs["Base Color"])
            soft = node("ShaderNodeTexNoise", Scale=2.2, Detail=2)
            link(uv.outputs["UV"], soft.inputs["Vector"])
            wavy = node("ShaderNodeBump", Strength=0.05, Distance=0.004)
            deep = node("ShaderNodeBump", Strength=0.7, Distance=0.0012)
            deep.invert = True
            link(soft.outputs[0], wavy.inputs["Height"]), link(brick.outputs["Factor"] if "Factor" in brick.outputs else brick.outputs[1], deep.inputs["Height"]), link(wavy.outputs[0], deep.inputs["Normal"])
            p.inputs["Roughness"].default_value = rough
            finish({}, deep.outputs[0])
            return m

        o = self.photo.get(name)
        if o or name.startswith("paint:"):
            file = o["file"] if o else "mur"
            size = o["size"] if o else 2.2
            uv, place = t.nodes.new("ShaderNodeTexCoord"), t.nodes.new("ShaderNodeMapping")
            place.inputs["Scale"].default_value = (1 / size, 1 / (o or {}).get("high", size), 1)
            if o and o.get("turn"):
                place.inputs["Rotation"].default_value = (0, 0, math.pi / 2)
            link(uv.outputs["UV"], place.inputs["Vector"])
            bump = None
            if not o or "relief" in o:
                relief = self.image(t, (o or {}).get("like", file) + "-relief.jpg", False)
                link(place.outputs[0], relief.inputs["Vector"])
                bump = node("ShaderNodeNormalMap", Strength=o["relief"] if o else 0.28)
                link(relief.outputs[0], bump.inputs["Color"])
            if not o:
                p.inputs["Base Color"].default_value = (*srgb(name[6:]), 1)
                p.inputs["Roughness"].default_value = 0.78
                finish({}, bump.outputs[0])
                return m
            photo = self.image(t, file + "-couleur.jpg", True)
            link(place.outputs[0], photo.inputs["Vector"])
            color = photo.outputs[0]
            if o.get("cloth") and file != "tapis":
                # Tissu teint : la photo ne donne que les nuances du tissage.
                grey = t.nodes.new("ShaderNodeRGBToBW")
                link(color, grey.inputs[0])
                r, g, b = self.means[file]
                even = node("ShaderNodeMath")
                even.operation = "MULTIPLY"
                even.inputs[1].default_value = 0.72 / (0.2126 * r + 0.7152 * g + 0.0722 * b)
                link(grey.outputs[0], even.inputs[0])
                color = even.outputs[0]
            if "sat" in o or "gain" in o:
                hue = node("ShaderNodeHueSaturation", Saturation=o.get("sat", 1), Value=o.get("gain", 1))
                link(color, hue.inputs["Color"])
                color = hue.outputs[0]
            if "tint" in o:
                color = mix("MULTIPLY", color, (*rgb(o["tint"]), 1))
            link(color, p.inputs["Base Color"])
            p.inputs["Roughness"].default_value = o.get("rough", 0.9)
            if "gloss" in o:
                gloss, k = self.image(t, file + "-brillance.jpg", False), node("ShaderNodeMath")
                k.operation = "MULTIPLY"
                k.inputs[1].default_value = o["gloss"]
                link(place.outputs[0], gloss.inputs["Vector"]), link(gloss.outputs[0], k.inputs[0]), link(k.outputs[0], p.inputs["Roughness"])
            if o.get("cloth"):
                p.inputs["Sheen Weight"].default_value = 0.35
                p.inputs["Sheen Roughness"].default_value = 0.4
                p.inputs["Specular IOR Level"].default_value = 0.15
            relief = bump and bump.outputs[0]
            if o.get("cloth") and file != "tapis":
                # Un vrai tissu n'est jamais tendu : légers creux, trame un peu irrégulière.
                where = t.nodes.new("ShaderNodeTexCoord")
                soft, fine = node("ShaderNodeTexNoise", Scale=11, Detail=3), node("ShaderNodeTexNoise", Scale=420, Detail=2)
                sag, weave = node("ShaderNodeBump", Strength=0.35, Distance=0.004), node("ShaderNodeBump", Strength=0.5, Distance=0.0006)
                for n in (soft, fine):
                    link(where.outputs["UV"], n.inputs["Vector"])
                link(soft.outputs[0], sag.inputs["Height"]), link(fine.outputs[0], weave.inputs["Height"]), link(relief, sag.inputs["Normal"]), link(sag.outputs[0], weave.inputs["Normal"])
                relief = weave.outputs[0]
                link(mix("SOFT_LIGHT", mix("SOFT_LIGHT", color, soft.outputs[0], 0.3), fine.outputs[0], 0.45), p.inputs["Base Color"])
            finish(o, relief)
            if "through" in o:
                # Le jour passe au travers du rideau.
                lit, k = t.nodes.new("ShaderNodeBsdfTranslucent"), t.nodes.new("ShaderNodeMixShader")
                k.inputs[0].default_value = o["through"]
                link(color, lit.inputs["Color"]), link(p.outputs[0], k.inputs[1]), link(lit.outputs[0], k.inputs[2]), link(k.outputs[0], out.inputs[0])
            return m

        o = self.plain.get(name, dict(color="#cccccc", rough=0.8))
        p.inputs["Base Color"].default_value = (*rgb(o["color"]), 1)
        p.inputs["Roughness"].default_value = o["rough"]
        p.inputs["Metallic"].default_value = o.get("metal", 0)
        p.inputs["Coat Weight"].default_value = o.get("coat", 0)
        if o.get("grain"):
            uv, n = t.nodes.new("ShaderNodeTexCoord"), node("ShaderNodeTexNoise", Scale=90, Detail=6, Roughness=0.7)
            link(uv.outputs["UV"], n.inputs["Vector"])
            link(mix("SOFT_LIGHT", (*rgb(o["color"]), 1), n.outputs["Color"], 0.8), p.inputs["Base Color"])
        if name.startswith("book"):
            island, ramp = t.nodes.new("ShaderNodeNewGeometry"), t.nodes.new("ShaderNodeValToRGB")
            colors = ["#8a4b3c", "#e4dccb", "#3f5a6b", "#d6c7a5", "#2f3336", "#b9853f", "#efece4", "#5c6b52", "#9c9184", "#6d3140", "#cdd3d4", "#c2603f"]
            ramp.color_ramp.interpolation = "CONSTANT"
            for k, c in enumerate(colors):
                e = ramp.color_ramp.elements[k] if k < 2 else ramp.color_ramp.elements.new(k / len(colors))
                e.position, e.color = k / len(colors), (*srgb(c), 1)
            link(island.outputs["Random Per Island"], ramp.inputs[0]), link(ramp.outputs[0], p.inputs["Base Color"])
        finish(o)
        return m


def read(path):
    raw = gzip.open(path, "rb").read(300 << 20)
    n = struct.unpack_from("<I", raw)[0]
    head, at = json.loads(raw[4:4 + n]), 4 + n
    if head.get("version", 1) < 2:
        # Fichier d'avant les étages : une seule hauteur, posée au sol.
        head["rooms"] = [[*r, 0, head["height"]] for r in head["rooms"]]
        head["rugs"] = [[*r, 0] for r in head.get("rugs", [])]
    for m in head["meshes"]:
        m["data"] = []
        for k in (3, 3, 2):
            size = m["count"] * k * 4
            m["data"].append(np.frombuffer(raw, "<f4", m["count"] * k, at).reshape(-1, k))
            at += size
    # Le fichier vient d'un navigateur : aucun nom de modèle ne doit sortir du dossier des modèles.
    if any(not re.fullmatch(r"[a-z0-9-]{1,40}(#[a-z_]{1,30})?", p["name"]) for p in head["placed"]) or len(head["placed"]) > 5000:
        raise ValueError("modèle inconnu")
    if len(head.get("bulbs", [])) > 2000:
        raise ValueError("trop de lampes")
    return head


def link(o, group):
    group.objects.link(o)
    return o


def build(head, assets, sewn):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    tones = head.get("tones", {})
    matters = Matters(assets, tones)
    house, roof = bpy.data.collections.new("maison"), bpy.data.collections.new("toit")
    s.collection.children.link(house), s.collection.children.link(roof)
    for i, m in enumerate(head["meshes"]):
        pos, nor, uv = m["data"]
        n = m["count"]
        if not n:
            continue
        me = bpy.data.meshes.new(f"{m['matter']}-{i}")
        me.vertices.add(n), me.loops.add(n), me.polygons.add(n // 3)
        me.vertices.foreach_set("co", np.stack([pos[:, 0], -pos[:, 2], pos[:, 1]], 1).ravel())
        me.loops.foreach_set("vertex_index", np.arange(n, dtype=np.int32))
        me.polygons.foreach_set("loop_start", np.arange(0, n, 3, dtype=np.int32))
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", uv.ravel())
        me.update(calc_edges=True)
        me.polygons.foreach_set("use_smooth", np.ones(n // 3, dtype=bool))
        me.normals_split_custom_set(np.stack([nor[:, 0], -nor[:, 2], nor[:, 1]], 1).tolist())
        me.materials.append(matters.get(m["matter"]))
        if m["matter"].startswith("book"):
            # Un livre = un bloc soudé : chacun reçoit sa propre couleur.
            b = bmesh.new()
            b.from_mesh(me)
            bmesh.ops.remove_doubles(b, verts=b.verts, dist=2e-5)
            b.to_mesh(me)
            b.free()
            me.free_normals_split() if hasattr(me, "free_normals_split") else None
            me.polygons.foreach_set("use_smooth", np.zeros(len(me.polygons), dtype=bool))
        link(bpy.data.objects.new(me.name, me), roof if m["roof"] else house)
    for k, rug in enumerate(head.get("rugs", [])[:40]):
        fibres(rug, k, house, rgb(tones.get("rug", "#d8d0c3")))
    models = {}
    for p in head["placed"]:
        name = p["name"]
        if name not in models:
            models[name] = load(name, assets, sewn, matters)
        world = TURN @ Matrix([p["matrix"][k::4] for k in range(4)]) @ TURN.inverted()
        for me, local in models[name]:
            o = link(bpy.data.objects.new(name, me), roof if p["roof"] else house)
            o.matrix_world = world @ local
    return s, house, roof


def fibres(rug, seed, group, tint):
    """Tapis à poils courts : des fibres une par une."""
    x, y, w, d, angle, floor = rug
    rng, n = np.random.default_rng(seed), int(min(900_000, w * d * 150_000))
    u, v = rng.uniform(-w / 2, w / 2, n), rng.uniform(-d / 2, d / 2, n)
    a = math.radians(angle)
    # Repère du plan (y vers le bas), puis celui de Blender.
    px, py = x + u * math.cos(a) - v * math.sin(a), y + u * math.sin(a) + v * math.cos(a)
    # Les fibres penchent par touffes, comme après un passage.
    lean = 0.004 * np.sin(px * 9 + 2 * np.sin(py * 5)) + rng.normal(0, 0.0032, n), 0.004 * np.cos(py * 8 + px * 3) + rng.normal(0, 0.0032, n)
    high = rng.uniform(0.010, 0.0145, n)
    pts = np.empty((n, 3, 3), dtype=np.float32)
    for i, (k, z) in enumerate(((0, 0), (0.4, 0.62), (1, 1))):
        pts[:, i] = np.stack([px + lean[0] * k, -py + lean[1] * k, floor + 0.006 + high * z], 1)
    c = bpy.data.hair_curves.new(f"tapis-{seed}")
    c.add_curves([3] * n)
    c.position_data.foreach_set("vector", pts.ravel())
    c.attributes.new("radius", "FLOAT", "POINT").data.foreach_set("value", np.tile(np.array([0.0013, 0.0012, 0.0007], dtype=np.float32), n))
    # Laine écrue, avec les nuances d'un tissage à la main.
    band = 1 + 0.05 * np.sin(v * 55 + np.sin(u * 3)) + 0.04 * np.sin(v * 17)
    color = np.array(tint) * (rng.uniform(0.8, 1.1, n) * band)[:, None]
    c.attributes.new("teinte", "FLOAT_COLOR", "CURVE").data.foreach_set("color", np.concatenate([color, np.ones((n, 1))], 1).astype(np.float32).ravel())
    m = bpy.data.materials.new("fibres")
    m.use_nodes = True
    t = m.node_tree
    p, at = t.nodes["Principled BSDF"], t.nodes.new("ShaderNodeAttribute")
    at.attribute_name = "teinte"
    t.links.new(at.outputs["Color"], p.inputs["Base Color"])
    p.inputs["Roughness"].default_value, p.inputs["Specular IOR Level"].default_value, p.inputs["Sheen Weight"].default_value = 0.9, 0.1, 0.3
    c.materials.append(m)
    link(bpy.data.objects.new(c.name, c), group)


def load(name, assets, sewn, matters):
    name, _, only = name.partition("#")
    own, bought = os.path.join(sewn, name + ".glb"), os.path.join(assets, name, name + ".glb")
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=next((f for f in (own, bought) if os.path.exists(f)), bought[:-3] + "gltf"))
    bpy.context.view_layer.update()
    new = [o for o in bpy.data.objects if o not in before]
    parts = [(o.data, o.matrix_world.copy()) for o in new if o.type == "MESH" and o.name.split(".")[0].endswith(only)]
    if os.path.exists(own):
        for me, _ in parts:
            for k, m in enumerate(me.materials):
                me.materials[k] = matters.get(m.name.split(".")[0])
    else:
        pts = [w @ v.co for me, w in parts for v in me.vertices]
        lo, hi = [Vector(f(p[k] for p in pts) for k in range(3)) for f in (min, max)]
        shift = Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z))
        parts = [(me, shift @ w) for me, w in parts]
        for me, _ in parts:
            for m in me.materials:
                if m and "globe" in m.name:
                    b = m.node_tree.nodes["Principled BSDF"]
                    b.inputs["Emission Color"].default_value, b.inputs["Emission Strength"].default_value = (1, 0.72, 0.43, 1), 5
    for o in new:
        bpy.data.objects.remove(o)
    return parts


DUSK = (0.16, 0.27, 0.62, 1)  # heure bleue


def world(s, assets, inside, evening=False):
    """Dedans : le jardin photographié éclaire par les fenêtres. Vue d'ensemble : ciel doux de studio."""
    w = s.world or bpy.data.worlds.new("ciel")
    s.world = w
    w.use_nodes = True
    t = w.node_tree
    t.nodes.clear()
    out, sky = t.nodes.new("ShaderNodeOutputWorld"), t.nodes.new("ShaderNodeBackground")
    if inside:
        im, at, turn = t.nodes.new("ShaderNodeTexEnvironment"), t.nodes.new("ShaderNodeTexCoord"), t.nodes.new("ShaderNodeMapping")
        im.image = bpy.data.images.load(os.path.join(assets, "jardin.hdr"), check_existing=True)
        turn.inputs["Rotation"].default_value = (0, 0, GARDEN)
        t.links.new(at.outputs["Generated"], turn.inputs[0]), t.links.new(turn.outputs[0], im.inputs[0]), t.links.new(im.outputs[0], sky.inputs[0])
        sky.inputs[1].default_value = 0.6
        if evening:
            sky.inputs[0].default_value, sky.inputs[1].default_value = DUSK, 0.12
            t.links.remove(sky.inputs[0].links[0])
    else:
        # Fond clair à l'image, ciel plus doux pour l'éclairage.
        path, seen, mix = t.nodes.new("ShaderNodeLightPath"), t.nodes.new("ShaderNodeBackground"), t.nodes.new("ShaderNodeMixShader")
        sky.inputs[0].default_value, sky.inputs[1].default_value = (0.82, 0.9, 1, 1), 0.85
        seen.inputs[0].default_value, seen.inputs[1].default_value = (0.9, 0.93, 0.96, 1), 1.25
        if evening:
            sky.inputs[0].default_value, sky.inputs[1].default_value = DUSK, 0.1
            seen.inputs[0].default_value, seen.inputs[1].default_value = (0.05, 0.07, 0.12, 1), 0.3
        t.links.new(path.outputs["Is Camera Ray"], mix.inputs[0]), t.links.new(sky.outputs[0], mix.inputs[1]), t.links.new(seen.outputs[0], mix.inputs[2])
        t.links.new(mix.outputs[0], out.inputs[0])
        return
    t.links.new(sky.outputs[0], out.inputs[0])


GARDEN = math.pi / 2


def garden(s, head, assets):
    """Pelouse et massifs projetés sur un sol et un dôme : la perspective reste juste quand la caméra bouge."""
    x0, y0, x1, y1 = head["bounds"]
    mid = Vector(((x0 + x1) / 2, -(y0 + y1) / 2, 0))
    high, far = 2.6, 70
    rings, turns = 64, 96
    verts, faces = [], []
    for j in range(rings + 1):
        a = -math.pi / 2 + math.pi * j / rings
        for i in range(turns):
            b = 2 * math.pi * i / turns
            d = Vector((math.cos(a) * math.cos(b), math.cos(a) * math.sin(b), math.sin(a)))
            k = far if d.z >= -1e-6 else min(far, high / -d.z)
            verts.append(mid + Vector((0, 0, high - 0.07)) + d * k)
    for j in range(rings):
        for i in range(turns):
            a, b = j * turns + i, j * turns + (i + 1) % turns
            faces.append((a, a + turns, b + turns, b))
    me = bpy.data.meshes.new("jardin")
    me.from_pydata(verts, [], faces)
    if head.get("holes"):
        # Sous-sol : la pelouse s'arrête au bord de la maison, sinon elle le traverse.
        b = bmesh.new()
        b.from_mesh(me)
        for hx0, hy0, hx1, hy1 in head["holes"][:240]:
            for at, normal in (((hx0, 0, 0), (1, 0, 0)), ((hx1, 0, 0), (1, 0, 0)), ((0, -hy0, 0), (0, 1, 0)), ((0, -hy1, 0), (0, 1, 0))):
                bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], plane_co=at, plane_no=normal)
            inside = [f for f in b.faces if f.calc_center_median().z < 0.5 and hx0 < f.calc_center_median().x < hx1 and -hy1 < f.calc_center_median().y < -hy0]
            bmesh.ops.delete(b, geom=inside, context="FACES")
        b.to_mesh(me)
        b.free()
    m = bpy.data.materials.new("jardin")
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    geo, sub, turn, im, fresh, em, out = (t.nodes.new("ShaderNode" + k) for k in ("NewGeometry", "VectorMath", "Mapping", "TexEnvironment", "HueSaturation", "Emission", "OutputMaterial"))
    sub.operation = "SUBTRACT"
    sub.inputs[1].default_value = mid + Vector((0, 0, high - 0.07))
    turn.inputs["Rotation"].default_value = (0, 0, GARDEN)
    im.image = bpy.data.images.load(os.path.join(assets, "jardin.hdr"), check_existing=True)
    # Pelouse arrosée, et dehors moins éblouissant, comme un photographe équilibre ses poses.
    fresh.inputs["Hue"].default_value, fresh.inputs["Saturation"].default_value, fresh.inputs["Value"].default_value = 0.535, 1.35, 0.72
    em.inputs[1].default_value = 2.0
    if head.get("evening"):
        fresh.inputs["Saturation"].default_value = 0.6
        blue = t.nodes.new("ShaderNodeMix")
        blue.data_type, blue.blend_type, blue.inputs[0].default_value, blue.inputs[7].default_value = "RGBA", "MULTIPLY", 1, (0.2, 0.3, 0.56, 1)
        em.inputs[1].default_value = 0.2
    t.links.new(geo.outputs["Position"], sub.inputs[0]), t.links.new(sub.outputs[0], turn.inputs[0]), t.links.new(turn.outputs[0], im.inputs[0]), t.links.new(im.outputs[0], fresh.inputs["Color"]), t.links.new(fresh.outputs[0], em.inputs[0]), t.links.new(em.outputs[0], out.inputs[0])
    if head.get("evening"):
        t.links.new(fresh.outputs[0], blue.inputs[6]), t.links.new(blue.outputs[2], em.inputs[0])
    me.materials.append(m)
    o = link(bpy.data.objects.new("jardin", me), s.collection)
    # Seulement vu : l'éclairage vient du ciel, mieux échantillonné.
    o.visible_diffuse = o.visible_shadow = False
    return o


def shine(bulb, group, boost):
    """Partie lumineuse d'un luminaire allumé : elle éclaire vraiment la pièce. Rend le réglage de sa clarté à l'image."""
    shape, x, y, z, r, h, power, _ = bulb
    power *= boost
    b = bmesh.new()
    if shape == "globe":
        bmesh.ops.create_uvsphere(b, u_segments=32, v_segments=16, radius=r)
        area = 4 * math.pi * r * r
    elif shape == "drum":
        bmesh.ops.create_cone(b, cap_ends=True, segments=48, radius1=r, radius2=r, depth=h, matrix=Matrix.Translation((0, 0, h / 2)))
        area = 2 * math.pi * r * (h + r)
    elif shape == "dome":
        bmesh.ops.create_uvsphere(b, u_segments=32, v_segments=16, radius=r)
        bmesh.ops.delete(b, geom=[v for v in b.verts if v.co.z < -1e-5], context="VERTS")
        for v in b.verts:
            v.co.z *= h / r
        area = 2 * math.pi * r * r
    else:
        bmesh.ops.create_circle(b, cap_ends=True, segments=40, radius=r)
        area = 2 * math.pi * r * r
    me = bpy.data.meshes.new("ampoule")
    b.to_mesh(me)
    b.free()
    me.polygons.foreach_set("use_smooth", np.full(len(me.polygons), shape in ("globe", "dome")))
    m = bpy.data.materials.new("ampoule")
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    # Pour la pièce, toute la puissance ; à l'image, la clarté que garderait un photographe (voir `glow`) : plus vive au cœur, plus douce aux bords.
    path, em, seen, edge, k, at, axes, up, dim, mix, out = (t.nodes.new("ShaderNode" + n) for n in ("LightPath", "Emission", "Emission", "LayerWeight", "MapRange", "TexCoord", "SeparateXYZ", "FloatCurve", "Math", "MixShader", "OutputMaterial"))
    em.inputs[0].default_value, em.inputs[1].default_value = (1, 0.7, 0.41, 1), power / (math.pi * area)
    seen.inputs[0].default_value = (1, 0.7, 0.4, 1)
    edge.inputs[0].default_value = 0.5
    k.inputs["To Min"].default_value, k.inputs["To Max"].default_value = 1, 0.45
    # Abat-jour : l'ampoule est au milieu de la hauteur.
    curve = up.mapping.curves[0].points
    curve[0].location, curve[1].location = (0, 0.5), (1, 0.4)
    curve.new(0.5, 1)
    up.mapping.update()
    dim.operation = "MULTIPLY"
    level = t.nodes.new("ShaderNodeMath")
    level.operation = "MULTIPLY"
    t.links.new(at.outputs["Generated"], axes.inputs[0]), t.links.new(edge.outputs["Facing"], k.inputs["Value"]), t.links.new(k.outputs[0], dim.inputs[0])
    dim.inputs[1].default_value = 1
    if shape == "drum":
        t.links.new(axes.outputs["Z"], up.inputs["Value"]), t.links.new(up.outputs[0], dim.inputs[1])
    t.links.new(dim.outputs[0], level.inputs[0]), t.links.new(level.outputs[0], seen.inputs[1])
    t.links.new(path.outputs["Is Camera Ray"], mix.inputs[0]), t.links.new(em.outputs[0], mix.inputs[1]), t.links.new(seen.outputs[0], mix.inputs[2]), t.links.new(mix.outputs[0], out.inputs[0])
    me.materials.append(m)
    o = link(bpy.data.objects.new("ampoule", me), group)
    o.location = P((x, y, z))
    return level.inputs[1]


def lights(s, head, roof):
    data = bpy.data.lights.new("soleil", "SUN")
    evening = head.get("evening", False)
    data.energy, data.angle, data.color = 0 if evening else 5.5, math.radians(0.8), (1, 0.9, 0.77)
    # De jour aussi, les lampes restent allumées, comme sur une photo de magazine : elles comptent moins que le soleil mais réchauffent les coins.
    glows = [shine(b, roof if b[7] else s.collection, 1 if evening else 2) for b in head.get("bulbs", [])]
    sun = link(bpy.data.objects.new("soleil", data), s.collection)
    for x, y, z, r in [] if head.get("bulbs") else head["lamps"]:
        a = bpy.data.lights.new("plafonnier", "AREA")
        a.shape, a.size, a.energy, a.color = "DISK", r * 2, 5, (1, 0.82, 0.64)
        o = link(bpy.data.objects.new("plafonnier", a), roof)
        o.location = P((x, y - 0.004, z))
        o.visible_camera = False
    # Portails : disent au moteur par où entre le jour, l'image est propre bien plus vite.
    for x0, y0, x1, y1, z0, z1, side in head["windows"]:
        a = bpy.data.lights.new("portail", "AREA")
        a.shape = "RECTANGLE"
        a.cycles.is_portal = True
        o = link(bpy.data.objects.new("portail", a), roof)
        flat = side < 2
        a.size, a.size_y = (x1 - x0 if flat else y1 - y0), z1 - z0
        o.location = P(((x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2))
        inward = P(((0, 0, 1), (0, 0, -1), (1, 0, 0), (-1, 0, 0))[side])
        o.rotation_euler = inward.to_track_quat("-Z", "Z").to_euler()
    return sun, glows


def engine(s, samples, noise):
    s.render.engine = "CYCLES"
    c = s.cycles
    prefs = bpy.context.preferences.addons["cycles"].preferences
    c.device = "CPU"
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        gpus = [d for d in prefs.devices if d.type == kind]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == kind
            c.device = "GPU"
            break
    c.samples, c.adaptive_threshold, c.use_adaptive_sampling = samples, noise, True
    c.use_denoising, c.denoiser = True, "OPENIMAGEDENOISE"
    c.denoising_prefilter = "ACCURATE"
    c.denoising_use_gpu = c.device == "GPU"
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transparent_max_bounces, c.transmission_bounces = 12, 8, 6, 24, 8
    c.sample_clamp_indirect = 8
    c.caustics_reflective = c.caustics_refractive = False
    c.blur_glossy = 0.5
    s.render.use_persistent_data = True
    s.view_settings.view_transform = "AgX"
    s.view_settings.look = "AgX - Medium High Contrast"
    s.view_settings.use_white_balance, s.view_settings.white_balance_temperature = True, 5600


def aim(cam, position, look, lens=False):
    """`lens` : verticales droites, comme un objectif à décentrement de photographe d'architecture."""
    cam.location = P(position)
    cam.rotation_mode = "QUATERNION"
    d = P(look) - P(position)
    slope = d.z / max(1e-6, math.hypot(d.x, d.y))
    cam.data.shift_y = 0
    if lens and abs(slope) < 0.4:
        cam.data.shift_y = slope / (2 * math.tan(cam.data.angle_y / 2))
        d.z = 0
    cam.rotation_quaternion = d.to_track_quat("-Z", "Y")
    cam.data.dof.use_dof = lens
    cam.data.dof.focus_distance, cam.data.dof.aperture_fstop = max(1.2, d.length), 5.6


def hour(head, position, look):
    """Le photographe choisit son heure : le soleil entre de biais par la plus grande fenêtre de la pièce, vers ce qu'on regarde."""
    x, up, y = position
    room = next((r for r in head["rooms"] if r[4] <= up <= r[5] and r[0] - 0.05 <= x <= r[2] + 0.05 and r[1] - 0.05 <= y <= r[3] + 0.05), None)
    best = None
    for x0, y0, x1, y1, z0, z1, side in head["windows"] if room else []:
        if not room[4] <= (z0 + z1) / 2 <= room[5]:
            continue
        line, a0, a1 = ((y1, x0, x1), (y0, x0, x1), (x1, y0, y1), (x0, y0, y1))[side]
        wall = (room[1], room[3], room[0], room[2])[side]
        lo, hi = (room[0], room[2]) if side < 2 else (room[1], room[3])
        if abs(line - wall) < 0.05 and a0 > lo - 0.05 and a1 < hi + 0.05 and (best is None or (a1 - a0) * (z1 - z0) > best[0]):
            best = ((a1 - a0) * (z1 - z0), ((x0 + x1) / 2, (y0 + y1) / 2), side)
    if not best:
        return SUN
    _, at, side = best
    out = Vector(((0, -1), (0, 1), (-1, 0), (1, 0))[side])
    along = Vector((-out.y, out.x))
    to = Vector((look[0] - at[0], look[2] - at[1]))
    h = (out - along * (0.75 if to.dot(along) > 0 else -0.75)).normalized() * math.cos(math.radians(27))
    return Vector((h.x, -h.y, math.sin(math.radians(27))))


def develop(path, seed, film):
    """Ce que fait un vrai objectif : halo autour des fenêtres, bords un peu plus sombres, grain fin du capteur."""
    im = Image.open(path).convert("RGB")
    w, h = im.size
    small = im.resize((w // 4, h // 4), Image.BILINEAR).point(lambda v: max(0, v - 215) * 6)
    glow = small.filter(ImageFilter.GaussianBlur(w / 4 / 90)).resize((w, h), Image.BILINEAR)
    px = np.asarray(ImageChops.screen(im, glow.point(lambda v: int(v * 0.13)))).astype(np.float32)
    y, x = np.ogrid[-1:1:h * 1j, -1:1:w * 1j]
    px *= (1 - 0.13 * ((x * x + y * y) / 2) ** 1.6)[..., None].astype(np.float32)
    rng = np.random.default_rng(seed)
    grain = rng.standard_normal((h, w), dtype=np.float32)
    grain = (grain + np.roll(grain, 1, 0) + np.roll(grain, 1, 1)) / 1.73
    px += grain[..., None] * (1.6 if film else 1.9) * (1 - np.abs(px.mean(2, keepdims=True) / 255 - 0.4))
    Image.fromarray(np.clip(px + 0.5, 0, 255).astype(np.uint8)).save(path, quality=95, subsampling=0)


def expose(s, target=0.28):
    """Mesure la scène comme un appareil photo : petite image, puis réglage de l'exposition."""
    r, c = s.render, s.cycles
    kept = (r.resolution_x, r.resolution_y, c.samples, r.image_settings.file_format, r.filepath, c.use_denoising, s.view_settings.exposure)
    k = 160 / max(r.resolution_x, r.resolution_y)
    r.resolution_x, r.resolution_y, c.samples = max(16, round(r.resolution_x * k)), max(16, round(r.resolution_y * k)), 48
    r.image_settings.file_format = "OPEN_EXR"
    r.filepath = os.path.join(bpy.app.tempdir or "/tmp", "mesure.exr")
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(r.filepath)
    px = np.empty(len(im.pixels), dtype=np.float32)
    im.pixels.foreach_get(px)
    lum = px.reshape(-1, 4)[:, :3] @ np.array([0.2126, 0.7152, 0.0722])
    bpy.data.images.remove(im)
    r.resolution_x, r.resolution_y, c.samples, r.image_settings.file_format, r.filepath, c.use_denoising, _ = kept
    # Moyenne de la pièce, sans les fenêtres ; les murs clairs doivent rester clairs sans être brûlés.
    lum = np.sort(lum)[: int(len(lum) * 0.88)]
    middle, bright = target / max(1e-4, math.exp(np.log(lum + 1e-4).mean())), 0.95 / max(1e-4, lum[int(len(lum) * 0.9)])
    return float(np.clip(math.log2(math.sqrt(middle * bright)), -4, 7))


def follow(cam, shot, t, seconds, room):
    """Travelling d'un opérateur : départ et arrivée en douceur, et les tout petits mouvements d'une caméra sur stabilisateur."""
    t = 0.6 * t * t * (3 - 2 * t) + 0.4 * t
    sway = [k * math.sin(seconds * a + b) + k / 2 * math.sin(seconds * a * 2.3 + b * 2) for k, a, b in ((0.005, 1.1, 0), (0.004, 1.5, 1), (0.005, 0.9, 2))] if room else [0, 0, 0]
    at, look = ([u + (v - u) * t for u, v in zip(shot[p], shot[q])] for p, q in (("from", "to"), ("lookFrom", "lookTo")))
    aim(cam, [u + v for u, v in zip(at, sway)], [u - v for u, v in zip(look, sway)], room)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("scene"), a.add_argument("out")
    a.add_argument("--assets", default="assets"), a.add_argument("--sewn", default="tissus")
    a.add_argument("--quality", default="final", choices=QUALITY), a.add_argument("--part", default="0/1"), a.add_argument("--only", type=int)
    a.add_argument("--width", type=int), a.add_argument("--samples", type=int), a.add_argument("--frame", type=int)
    a = a.parse_args()
    q = dict(QUALITY[a.quality])
    head = read(a.scene)
    os.makedirs(a.out, exist_ok=True)
    s, house, roof = build(head, a.assets, a.sewn)
    sun, glows = lights(s, head, roof)
    lawn = garden(s, head, a.assets)
    ground = bpy.data.meshes.new("sol")
    ground.from_pydata([(-200, -200, -0.06), (200, -200, -0.06), (200, 200, -0.06), (-200, 200, -0.06)], [], [(0, 1, 2, 3)])
    ground = link(bpy.data.objects.new("sol", ground), s.collection)
    ground.is_shadow_catcher = False
    floor = bpy.data.materials.new("fond")
    floor.use_nodes = True
    floor.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.86, 0.89, 0.92, 1)
    floor.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 1
    ground.data.materials.append(floor)
    cam = link(bpy.data.objects.new("camera", bpy.data.cameras.new("camera")), s.collection)
    s.camera = cam
    cam.data.sensor_fit, cam.data.clip_start = "VERTICAL", 0.03
    kind = head["kind"]
    engine(s, a.samples or q[kind], q["noise"])
    evening = head.get("evening", False)
    if evening:
        # Entre le blanc des lampes et le bleu du dehors, comme une photo d'intérieur prise à la tombée du jour.
        s.view_settings.white_balance_temperature = 5100
    # Maison fermée, avec son toit : elle se regarde dans son jardin, pas sur un fond de studio.
    closed = head.get("closed", False)
    level, night = 0.15 if evening else 0.28, 0
    r = s.render
    r.image_settings.file_format, r.image_settings.quality = "JPEG", 94

    def scene_for(inside, position=None, look=None):
        sun.rotation_euler = (hour(head, position, look) if inside and look else SUN).to_track_quat("Z", "Y").to_euler()
        roof.hide_render = lawn.hide_render = not inside
        ground.hide_render = inside
        world(s, a.assets, inside, evening)

    def expose_for(room, sunny=False):
        # Façade au soleil : un photographe expose pour elle, pas pour l'ombre des arbres.
        s.view_settings.exposure = expose(s, 0.13 if sunny and not evening else level) - night if room else (2.5 if evening else 0.1)
        for g in glows:
            g.default_value = 3.4 / 2 ** s.view_settings.exposure

    def shoot(name, seed=None):
        t0 = time.time()
        r.filepath = os.path.join(a.out, name)
        bpy.ops.render.render(write_still=True)
        if seed is not None:
            develop(r.filepath, seed, kind == "film")
        print(json.dumps({"file": name, "seconds": round(time.time() - t0, 1), "device": s.cycles.device}), flush=True)

    part, parts = map(int, a.part.split("/"))
    if kind == "photo":
        e = head["eye"]
        scene_for(e["inside"], e["position"], e["look"])
        cam.data.angle = math.radians(e["fov"])
        x, up, y = e["position"]
        within = any(r[0] - 0.3 <= x <= r[2] + 0.3 and r[1] - 0.3 <= y <= r[3] + 0.3 and r[4] - 0.1 <= up <= r[5] + 0.1 for r in head["rooms"])
        if evening and not within:
            if closed:
                s.view_settings.white_balance_temperature = 7200
            night = 1.6 if closed else 1.1  # Du jardin, la nuit reste la nuit : ce sont les fenêtres qui éclairent.
        w = a.width or q["w"]
        # Format 3:2 ou 2:3, celui de la vue la plus proche.
        r.resolution_x, r.resolution_y = (w, round(w * 2 / 3)) if e["aspect"] >= 1 else (round(w * 2 / 3), w)
        # Vue du ciel : pas de décentrement, il couperait le bas de la maison.
        aim(cam, e["position"], e["look"], e["inside"] and (within or up < 4.5))
        expose_for(e["inside"], closed and not within)
        shoot("image.jpg", 1 if e["inside"] else None)
    elif kind == "visit":
        scene_for(True)
        cam.data.type, cam.data.panorama_type = "PANO", "EQUIRECTANGULAR"
        w = a.width or q["pano"]
        r.resolution_x, r.resolution_y = w, w // 2
        for i, stop in enumerate(head["stops"]):
            if i % parts != part or (a.only is not None and i != a.only):
                continue
            aim(cam, stop["at"], [stop["at"][0], stop["at"][1], stop["at"][2] - 1])
            expose_for(True)
            shoot(f"piece-{i}.jpg")
    else:
        w = a.width or q["fw"]
        r.resolution_x, r.resolution_y, r.fps = w, w * 9 // 16, q["fps"]
        s.cycles.use_animated_seed = True
        r.use_motion_blur, r.motion_blur_shutter = True, 0.5
        k = 0
        for i, shot in enumerate(head["shots"]):
            n, room = round((5 if shot["room"] else 4.5) * q["fps"]), shot["room"] is not None
            mine = [f for f in range(n) if (k + f) % parts == part and (a.only is None or i == a.only) and (a.frame is None or f == a.frame)]
            k += n
            if not mine:
                continue
            scene_for(room or closed, shot["from"], shot["lookFrom"])
            if evening and closed:
                s.view_settings.white_balance_temperature = 5100 if room else 7200
            night = 1.6 if evening and closed and not room else 0
            cam.data.angle = math.radians(shot["fov"])
            aim(cam, shot["from"], shot["lookFrom"], room)
            expose_for(room or closed, closed and not room)
            cam.animation_data_clear()
            for f in range(n):
                follow(cam, shot, f / (n - 1), f / q["fps"], room)
                cam.keyframe_insert("location", frame=f + 1), cam.keyframe_insert("rotation_quaternion", frame=f + 1)
            for f in mine:
                follow(cam, shot, f / (n - 1), f / q["fps"], room)
                s.frame_set(f + 1)
                shoot(f"plan-{i:02d}-{f:04d}.jpg", k + f if room else None)

if __name__ == "__main__":
    main()
