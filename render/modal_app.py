"""Serveur d'images sur Modal : une carte graphique s'allume pour un calcul, puis s'éteint. Aucun coût entre deux demandes.

Publié par .github/workflows/serveur-images.yml (étapes : BTP_Project/RENDU_SERVEUR.md). À la main :

    pip install modal && modal token new
    modal secret create btp-images RENDER_SECRET=<une longue clé au hasard>
    modal deploy render/modal_app.py
"""
import os
import subprocess

import modal

GPU, REGION = os.environ.get("BTP_GPU", "L40S"), os.environ.get("BTP_REGION") or None
PARTS = {"photo": 1, "visit": 2, "film": 8}
app = modal.App("btp-images")
disk = modal.Volume.from_name("btp-images", create_if_missing=True, version=2)
here = os.path.dirname(os.path.abspath(__file__))


def run(*command):
    subprocess.run(["python", *command], check=True)


# Matières, modèles et tissus sont préparés une fois, à la construction.
image = (
    modal.Image.debian_slim(python_version="3.13")
    .apt_install("ffmpeg", "libxrender1", "libxi6", "libxkbcommon0", "libsm6", "libgl1", "libegl1", "libgomp1")
    .pip_install("bpy==5.3.1", "pillow")
    .env({"JOBS": "/disk/jobs", "ASSETS": "/assets", "SEWN": "/tissus", "PYTHONPATH": "/render"})
    .add_local_dir(here, "/render", copy=True, ignore=["__pycache__"])
    .run_function(run, args=("/render/matieres.py", "/assets", "4k"), cpu=2, memory=4096)
    .run_function(run, args=("/render/tissus.py", "/tissus/"), cpu=8, memory=16384)
)
common = dict(image=image, volumes={"/disk": disk}, secrets=[modal.Secret.from_name("btp-images")])


@app.function(**common, gpu=GPU, region=REGION, cpu=4, memory=16384, timeout=3600, max_containers=8, scaledown_window=20)
def part(job, which):
    import serveur
    disk.reload()
    seconds = serveur.compute(job, which)
    disk.commit()
    return seconds


@app.function(**common, region=REGION, cpu=4, timeout=5400, max_containers=4)
def whole(job, kind):
    import serveur
    disk.reload()
    try:
        serveur.write(job, status="running")
        disk.commit()
        n = PARTS[kind]
        seconds = sum(part.starmap([(job, f"{i}/{n}") for i in range(n)]))
        disk.reload()
        serveur.finish(job, kind, seconds)
    except Exception as e:  # noqa: BLE001
        serveur.fail(job, e)
    disk.commit()


@app.function(**common, region=REGION, timeout=300, max_containers=3, scaledown_window=60)
@modal.concurrent(max_inputs=20)
@modal.wsgi_app()
def web():
    import serveur
    os.makedirs(serveur.JOBS, exist_ok=True)
    return serveur.make_app(launch=lambda job, kind: whole.spawn(job, kind), sync=disk.reload, saved=disk.commit)
