/**
 * Essai d'un vrai appel sur l'Android simulé, application fermée et téléphone verrouillé par un code.
 * Un collègue appelle depuis Chrome. Seul le message de Google est remplacé (RingTest, version de développement).
 * Lancé par essai.sh après les parcours, compte de démonstration connecté.
 */
import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const APP = "fr.btpia.app";
const adb = (...a) => execFileSync("adb", a, { encoding: "utf8", maxBuffer: 1e8 });
const sh = (c) => adb("shell", c);
const sql = (q) => execFileSync("psql", ["postgres://btp:btp@localhost:5432/btp", "-v", "ON_ERROR_STOP=1", "-Atqc", `begin; select set_config('app.system','on',true); ${q}; commit`], { encoding: "utf8" }).trim().split("\n").slice(1).join("\n");
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const shot = (name) => writeFileSync(`${out}/${name}.png`, execFileSync("adb", ["exec-out", "screencap", "-p"], { maxBuffer: 1e8 }));
const front = () => sh("dumpsys activity activities | grep -m1 -E 'topResumedActivity|ResumedActivity'").trim();
const locked = () => /mDreamingLockscreen=true|isKeyguardShowing=true|mKeyguardShowing=true|showing=true/.test(sh("dumpsys window | grep -E 'mDreamingLockscreen|KeyguardShowing' ; dumpsys window policy | grep -A3 KeyguardServiceDelegate"));
/** L'application s'affiche par-dessus l'écran de verrouillage, au lieu d'être cachée derrière. */
const overLock = () => /occluded=true|KeyguardOccluded=true/i.test(sh("dumpsys window policy; dumpsys window | grep -i occluded; true"));
function check(what, ok, extra = "") {
  console.log(ok ? "OK   " : "ECHEC", what, extra);
  if (!ok) throw new Error(what);
}
async function until(what, fn, ms = 30_000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(500)) if (await fn()) return check(what, true);
  check(what, false);
}
async function find(label) {
  for (let i = 0; i < 12; i++, await wait(700)) {
    sh("rm -f /sdcard/e.xml; uiautomator dump /sdcard/e.xml >/dev/null 2>&1 || true");
    const m = sh("cat /sdcard/e.xml 2>/dev/null || true").match(new RegExp(`content-desc="${label}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`));
    if (m) return m;
  }
  throw new Error(`Bouton introuvable : ${label}`);
}
async function tap(label) {
  const m = await find(label);
  sh(`input tap ${(+m[1] + +m[3]) / 2} ${(+m[2] + +m[4]) / 2}`);
}

// Un collègue ouvrier de l'entreprise de démonstration, avec sa session.
const [company, demoUser] = sql("select m.company_id, m.user_id from memberships m join users u on u.id=m.user_id where u.email='demo@btp-pro.fr'").split("|");
const [user, member] = [randomUUID(), randomUUID()];
const token = randomBytes(32).toString("base64url");
sql(`insert into users(id,email,name,password_hash) values('${user}','essai-${user}@x.example','Karim Benali','x');
 insert into memberships(id,company_id,user_id,role,status) values('${member}','${company}','${user}','worker','active');
 insert into sessions(user_id,company_id,token_hash,mfa_passed,expires_at) values('${user}','${company}','${createHash("sha256").update(token).digest("hex")}',true,now()+interval '1 day')`);

/** Même calcul que src/server/lib/call-key.ts. */
const key = (id) => {
  const body = [demoUser, company, Date.now() + 120_000].join("_");
  return `${body}.${createHmac("sha256", process.env.APP_SECRET ?? "essai-essai-essai-essai-essai-essai-essai").update(`call:${id}:${body}`).digest("base64url").slice(0, 32)}`;
};

for (const p of ["RECORD_AUDIO", "POST_NOTIFICATIONS", "CAMERA"]) sh(`pm grant ${APP} android.permission.${p}`);
sh(`appops set ${APP} USE_FULL_SCREEN_INTENT allow`);
sh("locksettings set-pin 1234");
/** Application fermée et téléphone verrouillé, écran éteint. */
async function sleepPhone(open) {
  sh("input keyevent WAKEUP");
  await wait(1000);
  if (locked()) {
    // Après une conversation, l'application est restée devant : on déverrouille pour en sortir, comme une personne.
    sh("wm dismiss-keyguard");
    await wait(1500);
    sh("input text 1234; input keyevent ENTER");
    await wait(2500);
  }
  if (open) shot(open);
  sh("input keyevent HOME");
  await wait(2000);
  for (let i = 0; i < 10 && sh(`pidof ${APP} || true`).trim(); i++, await wait(1000)) sh(`am kill ${APP}`);
  sh("input keyevent POWER");
  await wait(2500);
  check("téléphone verrouillé, application fermée", locked() && !sh(`pidof ${APP} || true`).trim());
}

const browser = await chromium.launch({ channel: "chrome", args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--no-sandbox"] });
let failed = false;
try {
  const ctx = await browser.newContext({ permissions: ["microphone", "camera"] });
  await ctx.addCookies([{ name: "btp_session", value: token, url: "http://localhost:3000" }]);
  await ctx.addInitScript(() => {
    const R = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends R {
      constructor(...a) {
        super(...a);
        window.__pc = this;
      }
    };
  });
  const page = await ctx.newPage();
  await page.goto("http://localhost:3000/messages/appels");
  const heard = () => page.evaluate(async () => { let n = 0; (await window.__pc.getStats()).forEach((r) => { if (r.type === "inbound-rtp" && r.kind === "audio") n += r.packetsReceived; }); return n; });
  const ring = async () => {
    await page.getByRole("button", { name: /^Appeler Marc/ }).first().click();
    await page.getByText("Ça sonne").waitFor({ timeout: 20_000 });
    const id = sql(`select id from calls where caller_membership_id='${member}' order by created_at desc limit 1`);
    sh(`am broadcast -n ${APP}/.RingTest --es id ${id} --es name 'Karim Benali' --es key ${key(id)} --ez video false`);
    await until("écran d'appel sur le téléphone verrouillé", () => front().includes("RingActivity"));
    return id;
  };

  await sleepPhone();
  await ring();
  await find("Refuser");
  shot("appel-1-sonne");
  await tap("Refuser");
  await page.getByText("Appel refusé").waitFor({ timeout: 15_000 });
  check("refus vu par l'appelant", true);
  await page.getByRole("button", { name: "Fermer" }).click();

  await sleepPhone();
  await ring();
  await tap("Répondre");
  await wait(700);
  shot("appel-2-decroche");
  await page.getByRole("button", { name: "Caméra", exact: true }).waitFor({ timeout: 45_000 });
  check("conversation établie sans déverrouiller", locked());
  await wait(3000);
  shot("appel-3-parle");
  check("écran d'appel visible pendant la conversation, téléphone verrouillé", overLock());
  const before = await heard();
  sh("input keyevent POWER");
  await wait(8000);
  const after = await heard();
  check("écran éteint, la voix continue", after - before > 200, `${after - before} paquets en 8 s`);
  sh("input keyevent WAKEUP");
  await wait(1500);
  shot("appel-4-ecran-rallume");
  check("écran d'appel de retour quand on rallume", overLock());
  await page.getByRole("button", { name: "Raccrocher" }).click();
  await wait(1500);
  shot("appel-5-fini");
  await until("après l'appel, le téléphone est de nouveau verrouillé", () => locked() && !overLock(), 15_000);
  await wait(1000);
  shot("appel-6-verrouille");
  check("service d'appel arrêté", !sh(`dumpsys activity services ${APP}`).includes("CallService"));

  // L'appelant renonce.
  await sleepPhone("appel-7-deverrouille");
  const id = await ring();
  await page.getByRole("button", { name: "Fermer" }).click({ timeout: 1000 }).catch(() => {});
  await page.getByRole("button", { name: "Raccrocher" }).click();
  sh(`am broadcast -n ${APP}/.RingTest --es type fin --es id ${id}`);
  await until("l'écran d'appel se ferme quand l'appelant renonce", () => !front().includes("RingActivity"), 8000);
} catch (e) {
  failed = true;
  console.log("::error::Essai d'appel :", e.message);
  shot("appel-echec");
  console.log(front());
  console.log(sh("dumpsys window policy | grep -A14 KeyguardServiceDelegate; true"));
  console.log(sh("logcat -d -t 1500").split("\n").filter((l) => /BTPIA|AndroidRuntime|fr\.btpia|chromium|CallStyle|Capacitor/.test(l)).slice(-80).join("\n"));
} finally {
  sh("locksettings clear --old 1234 || true");
  await browser.close();
}
process.exit(failed ? 1 : 0);
