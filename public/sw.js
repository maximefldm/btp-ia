/* Service worker BTP IA : ce qui reste utilisable sans réseau.
 * - ressources statiques versionnées de Next : cache d'abord ;
 * - pages de la liste KEEP : gardées une fois affichées ou préparées, pour un seul compte à la fois, 7 jours au plus ;
 * - navigation : réseau d'abord, repli sur la page gardée, puis sur la liste des pages disponibles ;
 * - aucune réponse d'API ni aucun document n'est mis en cache. */
const STATIC = "btp-static-v3";
const PAGES = "btp-pages-v3";
/** Pages consultables sans réseau (chemin sans paramètres). Une nouvelle page s'ajoute à la fin. */
const KEEP = [
  /^\/field$/,
  /^\/connect\/measure$/,
  /^\/controle$/,
  /^\/sites\/[\w-]+\/controle$/,
  /^\/memoire$/,
  /^\/simulations\/chantier$/,
  /^\/finance\/simulateur$/,
  /^\/automations$/,
  /^\/sites\/[\w-]+\/quality$/,
  /^\/materiaux$/,
  /^\/sites\/[\w-]+\/cloture$/,
  /^\/risques$/,
  /^\/litiges(\/[\w-]+)?$/,
  /^\/vigie$/,
  /^\/simulations\/capacite$/,
  /^\/purchases\/comparer(\/[\w-]+)?$/,
  /^\/capture$/,
  /^\/sites\/[\w-]+\/jumeau$/,
  /^\/passeports\/[\w-]+$/,
  /^\/sites\/[\w-]+\/photos$/,
  /^\/a-surveiller$/,
];
/** Sans la version exacte demandée, la page sans paramètres convient : elle n'affiche rien de trompeur. */
const ANY_QUERY = ["/field", "/connect/measure", "/memoire", "/capture"];
const ANY_QUERY_PATH = /^\/sites\/[\w-]+\/jumeau$/;
const OWNER = "/__proprietaire";
const MAX_AGE = 7 * 86400_000;
const MAX_PAGES = 80;

const kept = (path) => KEEP.some((r) => r.test(path));
const age = (res) => Date.now() - Number(res.headers.get("x-btp-at") || 0);
// Change à chaque effacement : une préparation commencée avant ne doit rien réécrire après.
let epoch = 0;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(STATIC).then((c) => c.addAll(["/offline.html", "/icon.svg"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== STATIC && k !== PAGES).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

function clearPages() {
  epoch++;
  return caches.delete(PAGES);
}

self.addEventListener("message", (e) => {
  if (e.data === "clear-pages") e.waitUntil(clearPages());
  else if (e.data && e.data.type === "keep") e.waitUntil(keep(e.data));
});

/** Garde une page avec sa date et son titre, pour l'expiration et la liste des pages disponibles. */
async function put(cache, key, res) {
  const html = await res.text();
  const headers = new Headers(res.headers);
  headers.set("x-btp-at", String(Date.now()));
  headers.set("x-btp-title", encodeURIComponent((/<title>([^<]*)/.exec(html) || [])[1] || key));
  await cache.put(key, new Response(html, { status: 200, headers }));
  return html;
}

/** Scripts et styles cités par une page préparée sans avoir été ouverte. */
async function keepAssets(html) {
  const cache = await caches.open(STATIC);
  const urls = new Set([...html.matchAll(/static\/(?:chunks|css|media)\/[\w./~%()[\]-]+?\.(?:js|css|woff2)/g)].map((m) => `/_next/${m[0]}`));
  await Promise.all(
    [...urls].map(async (u) => {
      if (await cache.match(u)) return;
      const res = await fetch(u).catch(() => null);
      if (res && res.ok) await cache.put(u, res);
    }),
  );
}

/** Prépare des pages pour un compte. Un autre compte ou une autre entreprise efface d'abord ce qui était gardé. */
async function keep({ owner, urls, maxAge }) {
  let cache = await caches.open(PAGES);
  const known = await cache.match(OWNER);
  if (!known || (await known.text()) !== owner) {
    await clearPages();
    cache = await caches.open(PAGES);
    await cache.put(OWNER, new Response(owner));
  }
  const started = epoch;
  for (const u of urls) {
    const url = new URL(u, self.location.origin);
    if (url.origin !== self.location.origin || !kept(url.pathname)) continue;
    const key = url.pathname + url.search;
    const old = await cache.match(key);
    if (old && age(old) < maxAge) continue;
    const res = await fetch(key, { credentials: "same-origin" }).catch(() => null);
    if (!res) return; // plus de réseau : on reprendra plus tard
    if (started !== epoch) return;
    if (res.redirected) {
      if (["/login", "/signup"].includes(new URL(res.url).pathname)) return clearPages(); // session fermée ou retirée
      continue;
    }
    if (res.ok) {
      const html = await put(cache, key, res);
      await keepAssets(html);
    } else if (res.status < 500) await cache.delete(key); // droit retiré ou fiche supprimée
    if (started !== epoch) return void (await caches.delete(PAGES));
  }
  const all = (await Promise.all((await cache.keys()).map(async (k) => ({ k, res: await cache.match(k) })))).filter((x) => x.res && new URL(x.k.url).pathname !== OWNER).sort((a, b) => age(a.res) - age(b.res));
  await Promise.all(all.filter((x, i) => i >= MAX_PAGES || age(x.res) > MAX_AGE).map((x) => cache.delete(x.k)));
}

async function saved(cache, key) {
  const res = await cache.match(key);
  return res && age(res) <= MAX_AGE ? res : null;
}

/** Connexion perdue un instant (application rouverte, passage du Wi-Fi à la 4G) : deux nouveaux essais avant la page gardée. */
async function navigate(req) {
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

async function offlinePage(url) {
  const cache = await caches.open(PAGES);
  const hit = (await saved(cache, url.pathname + url.search)) || ((ANY_QUERY.includes(url.pathname) || ANY_QUERY_PATH.test(url.pathname)) && (await saved(cache, url.pathname))) || (url.pathname === "/" && (await saved(cache, "/field")));
  if (hit) return hit;
  const page = await caches.match("/offline.html", { cacheName: STATIC });
  const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const rows = [];
  for (const k of await cache.keys()) {
    const u = new URL(k.url);
    const res = u.pathname === OWNER || u.searchParams.has("tab") ? null : await saved(cache, u.pathname + u.search);
    if (res) rows.push(`<li><a href="${esc(u.pathname + u.search)}">${esc(decodeURIComponent(res.headers.get("x-btp-title")).replace(/&#?\w+;/g, (x) => ENTITIES[x] || " ").replace(" · BTP IA", ""))}</a></li>`);
  }
  const html = (await page.text()).replace("<!--pages-->", rows.length ? `<h2>Disponible sans réseau</h2><ul>${rows.join("")}</ul>` : "");
  return new Response(html, { headers: page.headers });
}
const ENTITIES = { "&amp;": "&", "&#x27;": "'", "&quot;": '"', "&lt;": "<", "&gt;": ">" };

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(STATIC).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  if (req.mode === "navigate") {
    const started = epoch;
    e.respondWith(
      navigate(req)
        .then((res) => {
          if (res.ok && !res.redirected && kept(url.pathname)) {
            const copy = res.clone();
            e.waitUntil(caches.open(PAGES).then((c) => (started === epoch ? put(c, url.pathname + url.search, copy) : undefined)));
          }
          return res;
        })
        .catch(() => offlinePage(url)),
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
