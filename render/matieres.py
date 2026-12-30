"""Matières et modèles du serveur d'images : photos et objets Poly Haven (CC0), vrais meubles (meubles.py), marbre fait par nous.

    python matieres.py dossier/ [4k]
"""
import concurrent.futures as cf
import json
import os
import sys
import urllib.request

import numpy as np
from PIL import Image, ImageStat

import meubles

Image.MAX_IMAGE_PIXELS = None
AGENT = {"User-Agent": "asset-fetch"}
# Nom dans l'app -> nom chez Poly Haven.
TEXTURES = {"parquet": "laminate_floor_02", "chene": "white_oak_veneer", "terrasse": "wood_floor_deck", "beton": "white_plaster_02", "lin": "rough_linen", "laine": "poly_wool_herringbone", "tapis": "curly_teddy_natural", "mur": "beige_wall_001", "tuile": "clay_roof_tiles_03", "ardoise": "roof_slates_03"}
MODELS = {"plante": "potted_plant_01", "plante-basse": "potted_plant_02", "succulente": "potted_plant_04", "vase": "ceramic_vase_04", "poires": "food_pears_asian_01", "planche": "wooden_cutting_board", "coupe": "wooden_bowl_01",
          # Objets du quotidien, seulement sur les images calculées.
          "vin": "wine_bottles_01", "bol": "wooden_bowl_02", "citron": "lemon", "nettoyant": "multi_cleaner_bottle", "poele": "brass_pan_01", "reveil": "alarm_clock_01", "crayons": "stationery_supplies"}
SKY = "pretoria_gardens"
SLATE = 2.275 / 3  # part gardée de la photo d'ardoise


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
    if name == "ardoise":
        # Le haut de la photo montre un faîtage : seules 22 rangées entières sont gardées, le motif se répète sans trait.
        for end in ("couleur", "relief", "brillance"):
            path = f"{out}/{name}-{end}.jpg"
            im = Image.open(path)
            if im.width == im.height:
                im.crop((0, round(im.height * (1 - SLATE)), im.width, im.height)).save(path, quality=94)
    if name == "tuile" and not os.path.exists(f"{out}/tuile-sombre-couleur.jpg"):
        # Tuile anthracite : même relief, nuances gardées à moitié.
        g = np.asarray(Image.open(f"{out}/{name}-couleur.jpg").convert("L")).astype(np.float32)
        g = 1 + (g / g.mean() - 1) * 0.55
        Image.fromarray(np.clip(g[..., None] * np.array([64, 67, 72], np.float32), 0, 255).astype(np.uint8)).save(f"{out}/tuile-sombre-couleur.jpg", quality=94)
    lin = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    image = Image.open(f"{out}/{name}-couleur.jpg").convert("RGB").resize((256, 256))
    return name, [round(lin(v / 255), 4) for v in ImageStat.Stat(image).mean]


def marble(path, n):
    """Marbre blanc veiné de gris et d'or : ondes déformées par un bruit fractal, raccord parfait d'un bord à l'autre."""
    if os.path.exists(path):
        return
    rng = np.random.default_rng(4)
    x, y = (v.astype(np.float32) for v in np.meshgrid(np.arange(n) / n, np.arange(n) / n))
    k = np.hypot(*np.meshgrid(np.fft.fftfreq(n) * n, np.fft.fftfreq(n) * n))
    k[0, 0] = 1

    def noise(p):
        # Bruit tiré à basse fréquence d'abord : même dessin quelle que soit la taille de l'image.
        s, c = np.zeros((n, n), complex), min(n, 1024) // 2
        z = rng.standard_normal((1024, 1024)) + 1j * rng.standard_normal((1024, 1024))
        ix = np.r_[0:c, -c:0]
        s[np.ix_(ix, ix)] = z[np.ix_(ix, ix)]
        s *= k ** -p
        s[0, 0] = 0
        v = np.fft.ifft2(s).real
        return (v / v.std()).astype(np.float32)

    def vein(a, b, bend, warp, width):
        return np.exp(-np.abs(np.sin(2 * np.pi * (a * x + b * y) + bend * warp)) / width)
    warp, fine = noise(2.0), noise(1.8)
    main, thin = np.clip(0.62 + 0.45 * noise(2.2), 0, 1), np.clip(0.25 + 0.45 * noise(2.0), 0, 1)
    line, web, halo = vein(1, 1, 0.85, warp, 0.035) * main, vein(2, 1, 1.3, fine, 0.02) * thin, vein(1, 1, 0.85, warp, 0.3) * main
    gold = np.clip(line * noise(2.0), 0, 1)
    c = np.array([243, 241, 237], np.float32) - np.clip(noise(2.4), -1.5, 2)[..., None] * 2.2
    for v, by in ((halo, (24, 25, 26)), (line, (74, 76, 78)), (web, (52, 57, 66)), (gold, (-6, 12, 46))):
        c = c - v[..., None] * np.array(by, np.float32)
    Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)).save(path, quality=93)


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
        rest.append(pool.submit(meubles.download, out))
        for r in rest:
            r.result()
        marble(f"{out}/marbre-couleur.jpg", 4096 if size == "4k" else 2048)
        with open(f"{out}/moyennes.json", "w") as f:
            json.dump(dict(m.result() for m in means), f)
