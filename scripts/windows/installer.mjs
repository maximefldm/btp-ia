/** Installe BTP IA dans un navigateur Chromium neuf, l'ouvre et vérifie : node scripts/windows/installer.mjs <navigateur> <adresse> [secondes d'affichage] */
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [exe, base, stay = "0", ...flags] = process.argv.slice(2);
const profile = mkdtempSync(join(tmpdir(), "btpia-"));
// Les commandes d'installation ne passent que par ce canal, pas par un port.
const nav = spawn(exe, [`--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--remote-debugging-pipe", ...flags, "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
let buf = "", n = 0;
const waits = new Map();
nav.stdio[4].on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\0")) >= 0; ) {
    const m = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    const w = waits.get(m.id);
    if (!w) continue;
    waits.delete(m.id);
    if (m.error) w.no(new Error(`${w.method} : ${m.error.message}`));
    else w.ok(m.result);
  }
});
const send = (method, params = {}, sessionId) =>
  new Promise((ok, no) => {
    waits.set(++n, { ok, no, method });
    nav.stdio[3].write(JSON.stringify({ id: n, method, params, sessionId }) + "\0");
    setTimeout(() => no(new Error(`${method} : pas de réponse`)), 40_000).unref();
  });
const pause = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
let code = 0;
try {
  console.log((await send("Browser.getVersion")).product);
  // Une vraie visite d'abord : le navigateur doit proposer l'installation de lui-même, c'est ce que le bouton attend.
  const { targetId } = await send("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  await send("Page.enable", {}, sessionId);
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "addEventListener('beforeinstallprompt',()=>{window.__offre=true})" }, sessionId);
  await send("Page.navigate", { url: `${base}/` }, sessionId);
  await pause(10);
  const look = async (expression, s = sessionId) => (await send("Runtime.evaluate", { expression, returnByValue: true }, s)).result.value;
  console.log("Page visitée :", await look("location.pathname + ' ' + document.title"), "| proposition d'installation :", await look("!!window.__offre"));
  console.log("Obstacles :", JSON.stringify((await send("Page.getInstallabilityErrors", {}, sessionId)).installabilityErrors));
  const manifestId = `${base}/field`;
  // Pas « / » : sans compte, elle redirige, et une installation par adresse n'accepte pas de redirection.
  await send("PWA.install", { manifestId, installUrlOrBundleUrl: `${base}/signup` });
  // Ce que la fenêtre d'installation règle quand une personne clique.
  await send("PWA.changeAppUserSettings", { manifestId, displayMode: "standalone" });
  console.log("Installée");
  await send("Target.closeTarget", { targetId });
  await send("PWA.launch", { manifestId });
  await pause(8);
  const page = (await send("Target.getTargets")).targetInfos.find((t) => t.type === "page" && t.url.startsWith(base));
  if (!page) throw new Error("Aucune fenêtre ouverte");
  const { sessionId: s2 } = await send("Target.attachToTarget", { targetId: page.targetId, flatten: true });
  const mode = await look("matchMedia('(display-mode: standalone)').matches", s2);
  console.log("Ouverte :", await look("location.pathname + ' ' + document.title", s2), "| fenêtre d'application :", mode);
  if (!mode) throw new Error("Ouverte dans un onglet, pas dans sa fenêtre");
  await pause(Number(stay));
} catch (e) {
  console.error("ECHEC", e.message);
  code = 1;
}
nav.kill();
process.exit(code);
