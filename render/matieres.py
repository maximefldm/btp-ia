"""Photos de matières et modèles du serveur d'images, pris chez Poly Haven (CC0) en haute définition.

    python matieres.py dossier/ [4k]
"""
import concurrent.futures as cf
import json
import os
import sys
import urllib.request

from PIL import Image, ImageStat

Image.MAX_IMAGE_PIXELS = None
AGENT = {"User-Agent": "asset-fetch"}
# Nom dans l'app -> nom chez Poly Haven.
TEXTURES = {"parquet": "laminate_floor_02", "chene": "oak_veneer_01", "terrasse": "wood_floor_deck", "beton": "white_plaster_02", "lin": "rough_linen", "laine": "poly_wool_herringbone", "tapis": "curly_teddy_natural", "mur": "beige_wall_001"}
MODELS = {"fauteuil": "modern_arm_chair_01", "lounge": "mid_century_lounge_chair", "table-basse": "modern_coffee_table_01", "meuble-tv": "modern_wooden_cabinet", "plante": "potted_plant_01", "plante-basse": "potted_plant_02", "chaise": "dining_chair_02", "chevet": "side_table_01", "succulente": "potted_plant_04", "suspension": "modern_ceiling_lamp_01", "vase": "ceramic_vase_04", "vase-haut": "ceramic_vase_01", "poires": "food_pears_asian_01", "planche": "wooden_cutting_board", "coupe": "wooden_bowl_01",
          # Objets du quotidien, seulement sur les images calculées.
          "vin": "wine_bottles_01", "bol": "wooden_bowl_02", "citron": "lemon", "nettoyant": "multi_cleaner_bottle", "poele": "brass_pan_01", "reveil": "alarm_clock_01", "lampe-bureau": "desk_lamp_arm_01", "crayons": "stationery_supplies"}
SKY = "suburban_garden"


def files(name):
    with urllib.request.urlopen(urllib.request.Request(f"https://api.polyhaven.com/files/{name}", headers=AGENT), timeout=60) as r:
        return json.load(r)


def save(url, path):
    if os.path.exists(path):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=300) as r, open(path + ".part", "wb") as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)
    os.rename(path + ".part", path)


def texture(out, size, name, source):
    maps = files(source)
    for key, end in (("Diffuse", "couleur"), ("nor_gl", "relief"), ("Rough", "brillance")):
        save(maps[key][size]["jpg"]["url"], f"{out}/{name}-{end}.jpg")
    lin = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    image = Image.open(f"{out}/{name}-couleur.jpg").convert("RGB").resize((256, 256))
    return name, [round(lin(v / 255), 4) for v in ImageStat.Stat(image).mean]


def model(out, size, name, source):
    g = files(source)["gltf"][size]["gltf"]
    save(g["url"], f"{out}/{name}/{name}.gltf")
    for path, f in g["include"].items():
        save(f["url"], f"{out}/{name}/{path}")


if __name__ == "__main__":
    out, size = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "4k"
    os.makedirs(out, exist_ok=True)
    with cf.ThreadPoolExecutor(6) as pool:
        means = [pool.submit(texture, out, size, n, s) for n, s in TEXTURES.items()]
        rest = [pool.submit(model, out, "2k" if size == "4k" else size, n, s) for n, s in MODELS.items()]
        rest.append(pool.submit(lambda: save(files(SKY)["hdri"]["8k" if size == "4k" else size]["hdr"]["url"], f"{out}/jardin.hdr")))
        for r in rest:
            r.result()
        with open(f"{out}/moyennes.json", "w") as f:
            json.dump(dict(m.result() for m in means), f)
