"""Vrais meubles du commerce en 3D : Amazon Berkeley Objects (© Amazon.com, CC BY 4.0, usage commercial permis avec mention).

    python meubles.py bruts/                      télécharge les modèles d'origine (serveur d'images)
    python meubles.py bruts/ ../public/3d         fabrique aussi les versions légères de l'application

Les modèles sont à leur taille réelle, en mètres. Changer un meuble : mettre une autre référence du catalogue ci-dessous.
"""
import concurrent.futures as cf
import csv
import gzip
import io
import os
import sys
import urllib.request

BASE = "https://amazon-berkeley-objects.s3.amazonaws.com/3dmodels/"
# Nom dans l'app -> référence du produit, triangles et largeur d'image de la version légère.
PRODUCTS = {
    "canape-3": ("B07BWK42L8", 14000, 1024), "canape-2": ("B07BWMQQDR", 12000, 1024), "canape-angle": ("B07B4MHRGP", 14000, 1024),
    "fauteuil": ("B07P6JTVZV", 10000, 1024), "lounge": ("B07HZ48ZRY", 9000, 1024), "chaise": ("B07TZRKLXL", 5000, 1024), "tabouret": ("B07TYTQPYN", 6000, 1024),
    "table-repas": ("B07B7BJK89", 3000, 1024), "table-basse": ("B07B7MQD5P", 6000, 1024), "meuble-tv": ("B072ZRPFJL", 5000, 1024), "buffet": ("B07B79WSKT", 8000, 1024),
    "lit-160": ("B075X2LMTC", 9000, 1024), "chevet": ("B07B4W2FFY", 5000, 1024), "commode": ("B075X2PC3L", 5000, 1024), "commode-haute": ("B07HSL4TS1", 12000, 1024), "bureau": ("B082DFL4JW", 5000, 1024), "chaise-bureau": ("B076N53WVF", 10000, 1024),
    "lampe-chevet": ("B0825CP3NS", 5000, 512), "lampe-bureau": ("B075WZVRWX", 7000, 512), "lampadaire": ("B0825D7RYW", 6000, 512), "suspension": ("B07HK85JV8", 24000, 512), "suspension-dome": ("B07HKCRWJH", 8000, 512),
    "vases": ("B0831PPZY6", 7000, 512), "vase-gres": ("B07B8TGC9Z", 5000, 512),
    "coussin-blanc": ("B07JKJSTVJ", 9000, 512), "coussin-sable": ("B07JKJSTYT", 4000, 1024), "tableau": ("B075HWJ4K7", 800, 1024), "tableau-large": ("B075HXSXNV", 800, 1024),
}


def get(path):
    with urllib.request.urlopen(BASE + path, timeout=300) as r:
        return r.read()


def download(out):
    """Un fichier par produit : bruts/nom/nom.glb. Déjà là : rien à faire."""
    todo = {n: p[0] for n, p in PRODUCTS.items() if not os.path.exists(f"{out}/{n}/{n}.glb")}
    if not todo:
        return
    where = {r["3dmodel_id"]: r["path"] for r in csv.DictReader(io.StringIO(gzip.decompress(get("metadata/3dmodels.csv.gz")).decode()))}

    def one(name):
        os.makedirs(f"{out}/{name}", exist_ok=True)
        data = get("original/" + where[todo[name]])
        with open(f"{out}/{name}/{name}.glb.part", "wb") as f:
            f.write(data)
        os.rename(f"{out}/{name}/{name}.glb.part", f"{out}/{name}/{name}.glb")
    with cf.ThreadPoolExecutor(6) as pool:
        list(pool.map(one, todo))


def light(source, target, triangles, width):
    """Version pour téléphone : moins de triangles, images réduites, même apparence."""
    import math

    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=source, merge_vertices=True)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    total = 0
    for o in meshes:
        o.data.calc_loop_triangles()
        total += len(o.data.loop_triangles)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        if total > triangles:
            m = o.modifiers.new("moins", "DECIMATE")
            m.ratio, m.use_collapse_triangulate = triangles / total, True
            bpy.ops.object.modifier_apply(modifier=m.name)
            o.data.normals_split_custom_set([(0, 0, 0)] * len(o.data.loops))
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(50))
        o.select_set(False)
    for i in bpy.data.images:
        if i.size[0] > width:
            i.scale(width, max(1, round(i.size[1] * width / i.size[0])))
    for k, m in enumerate(bpy.data.materials):
        m.name = f"{os.path.basename(target)[:-4]}-{k}"
    bpy.ops.export_scene.gltf(filepath=target, export_format="GLB", export_image_format="WEBP", export_image_quality=82, export_animations=False, export_yup=True)


if __name__ == "__main__":
    download(sys.argv[1])
    if len(sys.argv) > 2:
        for name in sys.argv[3:] or PRODUCTS:
            _, triangles, width = PRODUCTS[name]
            light(f"{sys.argv[1]}/{name}/{name}.glb", f"{sys.argv[2]}/{name}.glb", triangles, width)
            print(name, os.path.getsize(f"{sys.argv[2]}/{name}.glb") // 1000, "ko", flush=True)
