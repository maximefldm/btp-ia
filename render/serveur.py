"""Serveur d'images de BTP IA : reçoit une scène, lance scene.py, rend les images. Une seule clé (RENDER_SECRET), connue de l'application.

    RENDER_SECRET=... JOBS=/data/jobs ASSETS=/data/assets SEWN=/data/tissus python serveur.py 8080

    POST   /jobs/<uuid>?kind=photo|visit|film   corps : fichier de scène
    GET    /jobs/<uuid>                         état, avancement, fichiers, secondes de calcul
    GET    /jobs/<uuid>/<fichier>               image ou film (lecture par morceaux acceptée)
    DELETE /jobs/<uuid>

Essai rapide sans carte graphique : QUALITY=draft RENDER_ARGS="--width 480 --samples 8".
Marche sur n'importe quelle machine avec une carte NVIDIA ; modal_app.py en fait un service qui ne tourne, et ne coûte, que pendant un calcul.
"""
import glob
import hmac
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from urllib.parse import parse_qs
from wsgiref.simple_server import WSGIServer, make_server

HERE = os.path.dirname(os.path.abspath(__file__))
JOBS, ASSETS, SEWN = os.environ.get("JOBS", "jobs"), os.environ.get("ASSETS", "assets"), os.environ.get("SEWN", "tissus")
QUALITY = os.environ.get("QUALITY", "final")
KINDS, LIMIT = ("photo", "visit", "film"), 16 << 20
turn = threading.Lock()


def write(job, **state):
    path = os.path.join(JOBS, job, "etat.json")
    old = json.load(open(path)) if os.path.exists(path) else {}
    with open(path + ".part", "w") as f:
        json.dump({**old, **state}, f)
    os.replace(path + ".part", path)


def compute(job, part="0/1"):
    """Calcule une part des images et rend les secondes de machine utilisées."""
    d, t0 = os.path.join(JOBS, job), time.time()
    r = subprocess.run([sys.executable, os.path.join(HERE, "scene.py"), f"{d}/scene.gz", d, "--assets", ASSETS, "--sewn", SEWN, "--quality", QUALITY, "--part", part, *os.environ.get("RENDER_ARGS", "").split()], capture_output=True, text=True)
    if r.returncode or "Traceback" in r.stderr:
        raise RuntimeError(r.stderr[-1500:])
    return time.time() - t0


def film(job):
    """Assemble les plans avec un fondu d'une demi-seconde."""
    d = os.path.join(JOBS, job)
    shots = sorted({os.path.basename(f)[:7] for f in glob.glob(f"{d}/plan-*.jpg")})
    if not shots:
        raise RuntimeError("aucune image")
    fps = 8 if QUALITY == "draft" else 25
    sizes = [len(glob.glob(f"{d}/{s}-*.jpg")) / fps for s in shots]
    args, chain, last, at = [], [], "0:v", 0.0
    for s in shots:
        args += ["-framerate", str(fps), "-i", f"{d}/{s}-%04d.jpg"]
    for i in range(1, len(shots)):
        at += sizes[i - 1] - 0.5
        chain.append(f"[{last}][{i}:v]xfade=transition=fade:duration=0.5:offset={at:.3f}[v{i}]")
        last = f"v{i}"
    chain.append(f"[{last}]format=yuv420p[out]" if len(shots) > 1 else "[0:v]format=yuv420p[out]")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *args, "-filter_complex", ";".join(chain), "-map", "[out]", "-c:v", "libx264", "-crf", "18", "-preset", "slow", "-movflags", "+faststart", f"{d}/film.mp4"], check=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", str(min(5, sum(sizes) / 2)), "-i", f"{d}/film.mp4", "-frames:v", "1", "-q:v", "3", f"{d}/affiche.jpg"], check=True)
    for f in glob.glob(f"{d}/plan-*.jpg"):
        os.remove(f)


def finish(job, kind, seconds):
    if kind == "film":
        film(job)
    write(job, status="done", seconds=round(seconds, 1), files=sorted(f for f in os.listdir(os.path.join(JOBS, job)) if f.endswith((".jpg", ".mp4"))))


def fail(job, error):
    print("échec", job, error, file=sys.stderr, flush=True)
    write(job, status="failed")


def here(job, kind):
    """Lancement sur cette machine, un calcul à la fois."""
    def work():
        with turn:
            try:
                write(job, status="running")
                finish(job, kind, compute(job))
            except Exception as e:  # noqa: BLE001
                fail(job, e)
    threading.Thread(target=work, daemon=True).start()


def make_app(launch=here, sync=lambda: None, saved=lambda: None):
    def app(env, start):
        def reply(code, data=b"", kind="application/json", **head):
            body = data if isinstance(data, bytes) else json.dumps(data).encode()
            start({200: "200 OK", 201: "201 Created", 206: "206 Partial Content", 400: "400 Bad Request", 401: "401 Unauthorized", 404: "404 Not Found", 409: "409 Conflict", 413: "413 Payload Too Large", 416: "416 Range Not Satisfiable"}[code], [("Content-Type", kind), ("Content-Length", str(len(body))), *((k.replace("_", "-"), v) for k, v in head.items())])
            return [body]

        secret = os.environ.get("RENDER_SECRET", "")
        if len(secret) < 24 or not hmac.compare_digest(env.get("HTTP_AUTHORIZATION", "").encode(), f"Bearer {secret}".encode()):
            return reply(401)
        m = re.fullmatch(r"/jobs/([0-9a-f-]{36})(?:/([a-z0-9-]{1,40}\.(?:jpg|mp4)))?", env["PATH_INFO"])
        if not m:
            return reply(404)
        job, name = m.groups()
        d, method = os.path.join(JOBS, job), env["REQUEST_METHOD"]
        if method == "POST" and not name:
            kind = parse_qs(env.get("QUERY_STRING", "")).get("kind", [""])[0]
            size = int(env.get("CONTENT_LENGTH") or 0)
            if kind not in KINDS or not size:
                return reply(400)
            if size > LIMIT:
                return reply(413)
            try:
                os.makedirs(d)
            except FileExistsError:
                return reply(409)
            with open(f"{d}/scene.gz", "wb") as f:
                f.write(env["wsgi.input"].read(size))
            write(job, status="queued", kind=kind)
            saved()
            launch(job, kind)
            return reply(201, {"id": job})
        sync()
        if not os.path.isdir(d):
            return reply(404)
        if method == "DELETE" and not name:
            shutil.rmtree(d)
            saved()
            return reply(200, {})
        if method != "GET":
            return reply(400)
        if not name:
            state = json.load(open(f"{d}/etat.json"))
            return reply(200, {**state, "images": len(glob.glob(f"{d}/p*-*.jpg"))})
        path = os.path.join(d, name)
        if not os.path.exists(path):
            return reply(404)
        size, kind = os.path.getsize(path), mimetypes.guess_type(name)[0]
        want = re.fullmatch(r"bytes=(\d+)-(\d*)", env.get("HTTP_RANGE", ""))
        with open(path, "rb") as f:
            if not want:
                return reply(200, f.read(), kind, Accept_Ranges="bytes")
            a, b = int(want[1]), min(int(want[2] or size - 1), size - 1)
            if a > b:
                return reply(416, Content_Range=f"bytes */{size}")
            f.seek(a)
            return reply(206, f.read(b - a + 1), kind, Accept_Ranges="bytes", Content_Range=f"bytes {a}-{b}/{size}")
    return app


if __name__ == "__main__":
    os.makedirs(JOBS, exist_ok=True)
    from socketserver import ThreadingMixIn
    server = type("Serveur", (ThreadingMixIn, WSGIServer), {"daemon_threads": True})
    make_server("", int(sys.argv[1]) if len(sys.argv) > 1 else 8080, make_app(), server).serve_forever()
