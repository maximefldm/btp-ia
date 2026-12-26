"""Essai du serveur en ligne : une image d'exemple, sa durée et son coût. RENDER_URL=... RENDER_SECRET=... python essai.py image.jpg"""
import json
import os
import sys
import time
import urllib.request
import uuid

URL, PRICE = os.environ["RENDER_URL"].rstrip("/"), 0.00064
JOB = f"/jobs/{uuid.uuid4()}"


def call(path, data=None, method=None):
    r = urllib.request.Request(URL + path, data, {"Authorization": f"Bearer {os.environ['RENDER_SECRET']}"}, method=method)
    return urllib.request.urlopen(r, timeout=120).read()


with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "exemple.gz"), "rb") as f:
    call(f"{JOB}?kind=photo", f.read())
start, state = time.time(), {"status": "queued"}
while state["status"] not in ("done", "failed"):
    if time.time() - start > 1800:
        sys.exit("::error::Pas de résultat après 30 minutes")
    time.sleep(5)
    state = json.loads(call(JOB))
if state["status"] == "failed":
    sys.exit("::error::Le calcul de l'image d'essai a échoué : voir les journaux dans Modal")
with open(sys.argv[1], "wb") as f:
    f.write(call(f"{JOB}/{state['files'][0]}"))
call(JOB, method="DELETE")
print(f"::notice title=Image d'essai::{state['seconds']:.0f} s de carte graphique, environ {state['seconds'] * PRICE:.2f} $, attente totale {time.time() - start:.0f} s")
