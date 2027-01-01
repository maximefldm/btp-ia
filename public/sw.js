/* Service worker BTP IA : ce qui reste utilisable sans réseau.
 * - ressources statiques versionnées de Next : cache d'abord ; images publiques de l'application : cache, puis mise à jour ;
 * - pages de l'application : gardées chiffrées une fois affichées ou préparées, telles que le serveur les a rendues pour CE compte ;
 * - photos, plans et documents affichés ou préparés : gardés chiffrés aussi ;
 * - navigation : réseau d'abord, page gardée si le réseau manque ou traîne, puis liste des pages disponibles ;
 * - un seul compte à la fois, 7 jours au plus sans contact avec le serveur (vault.js). Aucune autre réponse d'API n'est gardée. */
importScripts("/vault.js");
const vault = self.btpVault;
const STATIC = "btp-static-v4";
const PUBLIC = "btp-public-v1";
const PAGES = "btp-pages-v4";
const FILES = "btp-files-v1";
const SHELL = ["/offline.html", "/vault.js", "/icon.svg"];
/** Jamais gardées : secrets, paiements, administration. Tout le reste l'est, si la page porte la marque du compte ouvert. */
const NEVER = /^\/(admin|login|signup|onboarding|api|settings\/(security|payments|billing|connections))(\/|$)/;
const MAX_AGE = 7 * 86400_000;
const MAX_PAGES = 400;
const MAX_FILES = 1500;
const MAX_FILE_BYTES = 20_000_000;
const MAX_FILES_BYTES = 400_000_000;
/** Réseau qui traîne : au-delà, la page gardée s'affiche. */
const PATIENCE = 6000;

const age = (res) => Date.now() - Number(res.headers.get("x-btp-at") || 0);
// Change à chaque effacement : une préparation commencée avant ne doit rien réécrire après.
let epoch = 0;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(STATIC).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => ![STATIC, PUBLIC, PAGES, FILES].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

function clearAll() {
  epoch++;
  return vault.forget();
}

self.addEventListener("message", (e) => {
  const d = e.data;
  const port = e.ports[0];
  if (d === "clear-pages") e.waitUntil(clearAll());
  else if (d && d.type === "keep") e.waitUntil(keep(d).catch(() => ({})).then((r) => port && port.postMessage(r)));
  else if (d && d.type === "files") e.waitUntil(keepFiles(d).catch(() => ({})).then((r) => port && port.postMessage(r)));
  else if (d && d.type === "tidy") e.waitUntil(tidyStatic().then(() => port && port.postMessage({}), () => port && port.postMessage({})));
});

// ---------- Chiffrement ----------
/** Clé du compte ouvert. Délai dépassé : tout est effacé. */
async function openKey() {
  const owner = await vault.current().catch(() => null);
  if (!owner) return {};
  if (vault.expired(await vault.get(owner))) {
    await clearAll();
    return {};
  }
  return { owner, key: await vault.key(owner) };
}
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
const b64 = (u) => btoa(String.fromCharCode(...u));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const te = new TextEncoder();
const td = new TextDecoder();

async function seal(key, bytes, headers, title) {
  const h = new Headers();
  // La politique de sécurité et le type viennent du serveur ; le reste (cookies, tailles) ne sert plus.
  for (const n of ["content-type", "content-security-policy", "content-disposition", "x-frame-options", "x-content-type-options", "referrer-policy", "permissions-policy"]) if (headers.get(n)) h.set(n === "content-type" || n === "content-disposition" ? `x-btp-${n}` : n, headers.get(n));
  const zip = self.CompressionStream && !/^(image|video|audio)\/|pdf|zip/.test(headers.get("content-type") || "");
  if (zip) bytes = await pipe(bytes, new CompressionStream("gzip"));
  const box = await vault.encrypt(key, bytes);
  h.set("x-btp-at", String(Date.now()));
  h.set("x-btp-size", String(box.length));
  if (zip) h.set("x-btp-zip", "1");
  // Le nom d'un document est une donnée personnelle, comme le titre d'une page.
  if (title) h.set("x-btp-t", b64(await vault.encrypt(key, te.encode(title))));
  if (h.has("x-btp-content-disposition")) h.set("x-btp-content-disposition", b64(await vault.encrypt(key, te.encode(headers.get("content-disposition")))));
  return new Response(box, { status: 200, headers: h });
}
async function unsealBytes(key, res) {
  const bytes = await vault.decrypt(key, await res.arrayBuffer());
  return res.headers.has("x-btp-zip") ? pipe(bytes, new DecompressionStream("gzip")) : bytes;
}
async function unseal(key, res) {
  const h = new Headers();
  for (const [k, v] of res.headers) if (!k.startsWith("x-btp-")) h.set(k, v);
  h.set("content-type", res.headers.get("x-btp-content-type") || "text/html; charset=utf-8");
  h.set("cache-control", "no-store");
  const cd = res.headers.get("x-btp-content-disposition");
  if (cd) h.set("content-disposition", td.decode(await vault.decrypt(key, unb64(cd))));
  return new Response(await unsealBytes(key, res), { status: 200, headers: h });
}

// ---------- Pages ----------
/** Garde une page si elle porte la marque du compte ouvert : la page d'un autre compte, ou publique, n'est jamais gardée. */
async function put(cache, path, html, headers, { owner, key }) {
  if (NEVER.test(path) || !html.includes(`data-btp-owner="${owner}"`)) return false;
  const text = (x) => x.replace(/<!--.*?-->/g, "").replace(/<[^>]*>/g, " ").replace(/&#?\w+;/g, (e) => ENTITIES[e] || " ").replace(/\s+/g, " ").trim();
  const read = (re) => text((re.exec(html) || [])[1] || "");
  // Une fiche porte son propre nom (« Rénovation maison Lambert »), avec sa ligne de détail, plutôt que « Chantier ».
  const one = /\/[0-9a-f-]{36}/.test(path);
  const name = (one && read(/<h1[^>]*>(.*?)<\/h1>/s)) || read(/<title>([^<]*)/).replace(" · BTP IA", "") || path;
  const title = [name, one ? read(/<\/h1>\s*<div class="mt-1 text-sm text-muted">(.*?)<\/div>/s).slice(0, 90) : ""].filter(Boolean).join("\n");
  await cache.put(path, await seal(key, te.encode(html), headers, title));
  return true;
}

const ASSET = /static\/(?:chunks|css|media)\/[\w./~%()[\]-]+?\.(?:js|css|woff2)/g;
const found = (text) => [...new Set([...text.matchAll(ASSET)].map((m) => `/_next/${m[0]}`))];
const cites = new Map();
/** Scripts et styles d'une page, et ceux que ces scripts chargent plus tard (3D, lecteur de plans). */
async function keepAssets(html, fetchMissing = true) {
  const cache = await caches.open(STATIC);
  const seen = new Set();
  let wave = found(html);
  while (wave.length) {
    const next = new Set();
    for (let i = 0; i < wave.length; i += 6)
      await Promise.all(
        wave.slice(i, i + 6).map(async (u) => {
          seen.add(u);
          let list = cites.get(u);
          let res = list ? null : await cache.match(u);
          if (!list && !res && fetchMissing) {
            res = await fetch(u).catch(() => null);
            if (!res || !res.ok) return;
            await cache.put(u, res.clone());
          }
          if (!list) cites.set(u, (list = res && u.endsWith(".js") ? found(await res.text()) : []));
          list.forEach((x) => seen.has(x) || next.add(x));
        }),
      );
    wave = [...next].filter((u) => !seen.has(u));
  }
  return seen;
}

/** Après une mise en ligne, les scripts que plus aucune page gardée ne cite sont effacés. */
async function tidyStatic() {
  const { key } = await openKey();
  if (!key) return;
  const pages = await caches.open(PAGES);
  const used = new Set();
  for (const k of await pages.keys()) {
    const res = await pages.match(k);
    if (res) for (const u of await keepAssets(td.decode(await unsealBytes(key, res)), false)) used.add(u);
  }
  if (!used.size) return;
  const cache = await caches.open(STATIC);
  for (const k of await cache.keys()) {
    const u = new URL(k.url).pathname;
    if (!u.startsWith("/_next/") || used.has(u)) continue;
    const res = await cache.match(k);
    if (res && Date.now() - Date.parse(res.headers.get("date") || 0) > 86400_000) await cache.delete(k);
  }
}

/**
 * Prépare des pages pour un compte. Réponse : l'état de chaque adresse, `kept`, `gone` (droit retiré, fiche supprimée),
 * ou `stop` pour toutes les suivantes (réseau perdu, session fermée).
 */
async function keep({ owner, urls, maxAge }) {
  const out = {};
  if ((await vault.current()) !== owner) return out;
  const ctx = await openKey();
  if (!ctx.key) return out;
  const cache = await caches.open(PAGES);
  const started = epoch;
  for (const u of urls) {
    const url = new URL(u, self.location.origin);
    if (url.origin !== self.location.origin || NEVER.test(url.pathname)) continue;
    const path = url.pathname + url.search;
    const old = await cache.match(path);
    if (old && age(old) < maxAge) {
      out[u] = "kept";
      continue;
    }
    // Préparée, pas lue : les messages d'une conversation gardée d'avance restent « non lus ».
    const res = await fetch(path, { credentials: "same-origin", headers: { "x-btp-keep": "1" }, priority: "low", signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (!res || started !== epoch) return { ...out, stop: "network" }; // on reprendra plus tard
    if (res.redirected) {
      if (/^\/(login|signup)/.test(new URL(res.url).pathname)) {
        await clearAll(); // session fermée ou retirée
        return { ...out, stop: "session" };
      }
      await cache.delete(path);
      out[u] = "gone";
    } else if (res.ok) {
      const html = await res.text();
      const ok = await put(cache, path, html, res.headers, ctx);
      if (ok) {
        await keepAssets(html);
        // Miniatures affichées par la page : une galerie sans ses photos ne sert à rien.
        const thumbs = [...new Set([...html.matchAll(/\/api\/documents\/[\w-]+\?size=thumb/g)].map((m) => m[0]))].slice(0, 40);
        if (thumbs.length) await keepFiles({ owner, urls: thumbs });
      }
      out[u] = ok ? "kept" : "gone";
    } else if (res.status < 500 && res.status !== 429) {
      await cache.delete(path);
      out[u] = "gone";
    }
    if (started !== epoch) return void (await clearAll());
  }
  await trim(cache, MAX_PAGES, Infinity);
  return out;
}

/** Les plus anciennes copies partent d'abord. */
async function trim(cache, count, bytes) {
  const all = (await Promise.all((await cache.keys()).map(async (k) => ({ k, res: await cache.match(k) })))).filter((x) => x.res).sort((a, b) => age(a.res) - age(b.res));
  let total = 0;
  await Promise.all(all.filter((x, i) => ((total += Number(x.res.headers.get("x-btp-size"))) > bytes) || i >= count || age(x.res) > MAX_AGE).map((x) => cache.delete(x.k)));
}

const fresh = (res) => (res && age(res) <= MAX_AGE ? res : null);
/** Page exacte, sinon la même sans ses filtres : elle montre alors toute la liste. */
async function savedPage(url) {
  const cache = await caches.open(PAGES);
  return fresh(await cache.match(url.pathname + url.search)) || fresh(await cache.match(url.pathname));
}

// Un passage entre deux pages vient d'échouer : la page gardée s'ouvre sans refaire attendre.
let slowUntil = 0;
/** Connexion perdue un instant (application rouverte, passage du Wi-Fi à la 4G) : deux nouveaux essais avant la page gardée. */
async function network(req) {
  for (const wait of [400, 1200]) {
    try {
      return await fetch(req.clone());
    } catch (e) {
      if (!navigator.onLine) throw e;
      await new Promise((ok) => setTimeout(ok, wait));
    }
  }
  return fetch(req);
}

const SECTIONS = { "": "Accueil", field: "Terrain", sites: "Chantiers", planning: "Planning", team: "Équipe", time: "Pointage", messages: "Messages", inbox: "Messages reçus", clients: "Clients", quotes: "Devis", invoices: "Factures", documents: "Documents", stock: "Stock", purchases: "Achats", materiaux: "Matériaux", finance: "Argent", connect: "Matériel connecté", "a-surveiller": "À surveiller", controle: "Contrôle", risques: "Risques", litiges: "Litiges", passeports: "Passeports", capture: "Montrer et dire", settings: "Paramètres" };

async function offlinePage(url) {
  const { key } = await openKey();
  if (key) {
    const hit = await savedPage(url).catch(() => null);
    if (hit) return unseal(key, hit);
    // Fiche d'un document jamais ouverte, mais fichier gardé : il s'ouvre directement.
    const doc = /^\/documents\/([\w-]+)$/.exec(url.pathname);
    if (doc && (await savedFile(new URL(`/api/documents/${doc[1]}`, url)).catch(() => null))) return Response.redirect(`/api/documents/${doc[1]}`, 302);
  }
  const page = await caches.match("/offline.html", { cacheName: STATIC });
  const groups = new Map();
  if (key) {
    const cache = await caches.open(PAGES);
    const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    for (const k of await cache.keys()) {
      const u = new URL(k.url);
      const res = u.search ? null : fresh(await cache.match(k));
      if (!res) continue;
      const title = td.decode(await vault.decrypt(key, unb64(res.headers.get("x-btp-t"))));
      const s = SECTIONS[u.pathname.split("/")[1]] || "Autres pages";
      groups.set(s, [...(groups.get(s) || []), `<!--${esc(title)}--><li><a href="${esc(u.pathname)}">${esc(title.split("\n")[0])}${title.includes("\n") ? `<small>${esc(title.split("\n")[1])}</small>` : ""}</a></li>`]);
    }
  }
  const names = [...new Set(Object.values(SECTIONS)), "Autres pages"].filter((s) => groups.has(s));
  const html = (await page.text()).replace("<!--pages-->", () => names.map((s) => `<section><h2>${s}</h2><ul>${groups.get(s).sort().join("")}</ul></section>`).join(""));
  return new Response(html, { headers: page.headers });
}
const ENTITIES = { "&amp;": "&", "&#x27;": "'", "&quot;": '"', "&lt;": "<", "&gt;": ">" };

async function navigate(e, req, url) {
  const started = epoch;
  const live = network(req);
  live.catch(() => {});
  // Réponse gardée pour plus tard, même si la personne regarde déjà l'ancienne copie.
  e.waitUntil(
    live
      .then(async (res) => {
        if (!res.ok || res.redirected || NEVER.test(url.pathname) || !/text\/html/.test(res.headers.get("content-type") || "")) return;
        const copy = res.clone();
        const ctx = await openKey();
        const html = ctx.key ? await copy.text() : "";
        if (html && started === epoch) await put(await caches.open(PAGES), url.pathname + url.search, html, copy.headers, ctx);
      })
      .catch(() => {}),
  );
  const impatient = Date.now() < slowUntil ? 0 : PATIENCE;
  const late = new Promise((ok) => setTimeout(ok, impatient)).then(async () => {
    const { key } = await openKey();
    const hit = key && !NEVER.test(url.pathname) && (await savedPage(url));
    return hit ? unseal(key, hit) : live;
  });
  try {
    return await Promise.race([live, late]);
  } catch {
    return offlinePage(url);
  }
}

// ---------- Photos, plans, documents ----------
const FILE = /^\/api\/(documents\/[\w-]+|tiles\/.+)$/;
const fileKey = (url) => url.pathname + (url.searchParams.get("size") ? `?size=${url.searchParams.get("size")}` : "");
const small = (res) => res.status === 200 && !/^(video|audio)\//.test(res.headers.get("content-type") || "") && Number(res.headers.get("content-length") || 0) <= MAX_FILE_BYTES;
let added = 0;

async function putFile(k, res, { key }) {
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length > MAX_FILE_BYTES) return;
  const cache = await caches.open(FILES);
  await cache.put(k, await seal(key, bytes, res.headers));
  if (++added % 100 === 0) await trim(cache, MAX_FILES, MAX_FILES_BYTES);
}
async function savedFile(url) {
  const { key } = await openKey();
  if (!key) return null;
  const cache = await caches.open(FILES);
  // Autre taille de la même photo plutôt que rien.
  const keys = [fileKey(url), ...(url.pathname.startsWith("/api/tiles") ? [] : ["?size=view", "?size=thumb", ""].slice(url.searchParams.has("size") ? 0 : 2).map((s) => url.pathname + s))];
  for (const k of keys) {
    const res = fresh(await cache.match(k));
    if (res) return unseal(key, res);
  }
  return null;
}
async function file(e, req, url) {
  const started = epoch;
  let res;
  try {
    res = await fetch(req);
  } catch (err) {
    const hit = await savedFile(url).catch(() => null);
    if (hit) return hit;
    throw err;
  }
  if ([403, 404, 410].includes(res.status)) e.waitUntil(caches.open(FILES).then((c) => c.delete(fileKey(url))));
  else if (small(res) && !req.headers.has("range")) {
    const copy = res.clone();
    e.waitUntil(
      (async () => {
        const old = await (await caches.open(FILES)).match(fileKey(url));
        const ctx = old && age(old) < 86400_000 ? {} : await openKey();
        if (ctx.key && started === epoch) await putFile(fileKey(url), copy, ctx);
        else await copy.body?.cancel();
      })().catch(() => {}),
    );
  }
  return res;
}
/** Plans et documents des chantiers en cours, demandés par la page (réglage « Cet appareil »). */
async function keepFiles({ owner, urls }) {
  const out = {};
  const ctx = await openKey();
  if (!ctx.key || ctx.owner !== owner) return out;
  const cache = await caches.open(FILES);
  for (const u of urls) {
    const url = new URL(u, self.location.origin);
    if (url.origin !== self.location.origin || !FILE.test(url.pathname)) continue;
    const old = await cache.match(fileKey(url));
    if (old && age(old) < 5 * 86400_000) {
      out[u] = "kept";
      continue;
    }
    const res = await fetch(url.pathname + url.search, { credentials: "same-origin" }).catch(() => null);
    if (!res) return { ...out, stop: "network" };
    if (res.ok && small(res)) {
      await putFile(fileKey(url), res, ctx);
      out[u] = "kept";
    } else if (res.status < 500 && res.status !== 429) {
      await cache.delete(fileKey(url));
      out[u] = "gone";
    }
  }
  await trim(cache, MAX_FILES, MAX_FILES_BYTES);
  return out;
}

/**
 * Script d'un calcul en arrière-plan (carte, 3D) : il lit ses réglages dans la fin de sa propre adresse. Une réponse qui porte
 * déjà une adresse, venue du cache ou du réseau, la remplace sans cette fin, et la carte restait vide. Sans adresse, tout est gardé.
 */
const asWorker = (req, res) => (/worker/.test(req.destination) && res.ok ? new Response(res.body, { status: 200, headers: res.headers }) : res);
async function cacheFirst(req) {
  return asWorker(req, await fromStatic(req));
}
async function fromStatic(req) {
  const hit = await caches.match(req, { cacheName: STATIC });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    const copy = res.clone();
    void caches.open(STATIC).then((c) => c.put(req, copy));
  }
  return res;
}
/** Images et modèles publics de l'application (3D, emojis, catalogue) : la copie d'abord, sa mise à jour ensuite. */
async function publicAsset(e, req) {
  const cache = await caches.open(PUBLIC);
  const hit = await cache.match(req);
  const live = fetch(req).then(async (res) => {
    if (res.status === 200) await cache.put(req, res.clone());
    return res;
  });
  if (!hit) return live;
  e.waitUntil(live.catch(() => {}));
  return hit;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) return e.respondWith(cacheFirst(req));
  if (req.mode === "navigate") return e.respondWith(FILE.test(url.pathname) ? file(e, req, url) : navigate(e, req, url));
  if (SHELL.includes(url.pathname)) return e.respondWith(fetch(req).catch(() => caches.match(url.pathname, { cacheName: STATIC })));
  if (FILE.test(url.pathname)) return e.respondWith(file(e, req, url));
  if (/^\/(3d|emojis|connect|captures|icon|icone)[/\w.-]*\.(?:glb|webp|png|jpe?g|svg|hdr|ktx2|avif)$/.test(url.pathname) && !req.headers.has("range")) return e.respondWith(publicAsset(e, req));
  // Passage d'une page à l'autre dans l'application : un réseau qui traîne laisse la place à la page gardée.
  if (req.headers.get("rsc") === "1" && !req.headers.has("next-router-prefetch")) {
    e.respondWith(
      (async () => {
        const live = fetch(req);
        live.catch(() => {});
        const late = new Promise((ok) => setTimeout(ok, PATIENCE)).then(async () => ((await savedPage(url)) ? "late" : live));
        const r = await Promise.race([live, late]);
        if (r !== "late") return r;
        slowUntil = Date.now() + 10_000;
        return Response.error();
      })(),
    );
  }
});

// Notifications push : titre, extrait et lien seulement (le détail s'ouvre dans l'application, après connexion).
self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: "BTP IA", body: e.data ? e.data.text() : "" };
  }
  // Téléphone déclaré perdu ou accès retiré : ce qui était gardé ici disparaît, même application fermée.
  if (d.wipe) e.waitUntil(vault.forget());
  // Application fermée : une pastille sur son icône. Ouverte, elle affiche elle-même le nombre exact.
  if (self.navigator.setAppBadge) e.waitUntil(self.clients.matchAll({ type: "window" }).then((l) => (l.length ? undefined : self.navigator.setAppBadge())).catch(() => {}));
  e.waitUntil(self.registration.showNotification(d.title || "BTP IA", { body: d.body || "", icon: "/icone-192.png", badge: "/icon.svg", tag: d.tag, data: { link: d.link || "/notifications" }, ...(d.call ? { requireInteraction: true, renotify: true, vibrate: [600, 300, 600, 300, 600, 300, 600] } : {}) }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const raw = (e.notification.data && e.notification.data.link) || "/notifications";
  // Lien interne uniquement.
  const target = new URL(raw.startsWith("/") && !raw.startsWith("//") ? raw : "/notifications", self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if (c.url.startsWith(self.location.origin) && "focus" in c) return c.navigate(target).then((w) => (w || c).focus());
      return self.clients.openWindow(target);
    }),
  );
});
