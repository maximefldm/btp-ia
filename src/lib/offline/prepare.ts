import { kvGet, kvSet } from "./store";
import { vault } from "./vault";

/**
 * Prépare l'appareil pour travailler sans réseau : pages et documents que la personne a le droit d'ouvrir (api/offline/pages),
 * chargés par le service worker qui les chiffre. Seul ce qui a changé est repris, par petits lots pour ne pas gêner la page ouverte.
 */
interface Listed { owner: string; pages: { url: string; v: string; hours: number }[]; documents: { id: string; name: string; size: number }[] }
type Known = Record<string, { v: string; at: number }>;
export interface Progress { done: number; total: number; what: "pages" | "documents" }
export type Prepared = { ok: true; pages: number; documents: number } | { ok: false; reason: "busy" | "network" | "session" | "unsupported" };

export const PREPARE_EVENT = "btp:prepared";
const HOUR = 3600_000;
/** Au-delà, une page de 7 jours disparaîtrait avant d'être reprise. */
const REFRESH = 5 * 24 * HOUR;

/** Réponse du service worker, avec un délai : il peut être arrêté par le téléphone en plein travail. */
export async function ask<T>(message: Record<string, unknown>, timeout = 180_000): Promise<T | null> {
  const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
  const sw = reg?.active;
  if (!sw) return null;
  return new Promise((ok) => {
    const { port1, port2 } = new MessageChannel();
    const t = setTimeout(() => ok(null), timeout);
    port1.onmessage = (e) => {
      clearTimeout(t);
      ok(e.data as T);
    };
    sw.postMessage(message, [port2]);
  });
}
type Kept = Record<string, "kept" | "gone" | string> & { stop?: "network" | "session" };

/** Garde des pages précises tout de suite (page ouverte, fiche qui vient de changer). */
export const keepNow = (owner: string, urls: string[], maxAge: number) => ask<Kept>({ type: "keep", owner, urls, maxAge });

type Net = { saveData?: boolean; effectiveType?: string; type?: string };
const net = () => (navigator as Navigator & { connection?: Net }).connection;
export const metered = () => !!net()?.saveData || !!net()?.effectiveType?.includes("2g");
/** Documents gardés d'avance : partout, en Wi-Fi seulement (réglage de départ), ou jamais. */
export type DocsRule = "all" | "wifi" | "none";
export const docsRule = () => (localStorage.getItem("btp-docs-hors-ligne") as DocsRule | null) ?? "wifi";
export const setDocsRule = (r: DocsRule) => localStorage.setItem("btp-docs-hors-ligne", r);

let touched = 0;
if (typeof window !== "undefined") for (const e of ["pointerdown", "pointermove", "keydown", "wheel", "touchmove"]) window.addEventListener(e, () => (touched = Date.now()), { passive: true, capture: true });
/** La personne passe d'abord : on attend 4 secondes sans geste. Au bout de 30 secondes on avance quand même d'un pas, sinon rien ne serait jamais prêt. */
async function quiet() {
  const until = Date.now() + 30_000;
  while (Date.now() < until && (Date.now() - touched < 4000 || document.documentElement.hasAttribute("data-loading"))) await new Promise((ok) => setTimeout(ok, 500));
}

/** `all` : tout reprendre maintenant, à la demande de la personne. */
export async function prepare(owner: string, opts: { all?: boolean; onProgress?: (p: Progress) => void } = {}): Promise<Prepared> {
  if (!("serviceWorker" in navigator) || !navigator.locks) return { ok: false, reason: "unsupported" };
  return navigator.locks.request("btp-prepare", { ifAvailable: true }, async (lock): Promise<Prepared> => {
    if (!lock) return { ok: false, reason: "busy" };
    const res = await fetch("/api/offline/pages", { credentials: "same-origin" }).catch(() => null);
    if (!res) return { ok: false, reason: "network" };
    if (res.status === 401) return { ok: false, reason: "session" };
    if (!res.ok) return { ok: false, reason: "network" };
    const list = (await res.json()) as Listed;
    if (list.owner !== owner) return { ok: false, reason: "session" };
    // Le serveur vient de répondre pour ce compte : le délai de 7 jours repart.
    await vault.use(owner, true);
    const known = (await kvGet<Known>("prepared")) ?? {};
    const now = Date.now();
    const due = list.pages.filter((p) => { const k = known[p.url]; return opts.all || !k || k.v !== p.v || now - k.at > Math.min(p.hours * HOUR, REFRESH); });
    let done = 0;
    const lot = opts.all ? 3 : 1;
    for (let i = 0; i < due.length; i += lot) {
      if (!opts.all) await quiet();
      opts.onProgress?.({ done, total: due.length, what: "pages" });
      const part = due.slice(i, i + lot);
      const r = await ask<Kept>({ type: "keep", owner, urls: part.map((p) => p.url), maxAge: opts.all ? 60_000 : 0 });
      if (!r || r.stop) return { ok: false, reason: r?.stop ?? "network" };
      for (const p of part) if (r[p.url]) known[p.url] = { v: p.v, at: Date.now() };
      await kvSet("prepared", known);
      done += part.length;
      if (!opts.all) await new Promise((ok) => setTimeout(ok, 250)); // la page ouverte passe d'abord
    }
    // Pages sorties de la liste : chantier terminé, droit retiré.
    const listed = new Set(list.pages.map((p) => p.url));
    for (const u of Object.keys(known)) if (!listed.has(u)) delete known[u];
    await kvSet("prepared", known);

    const rule = docsRule();
    const wifi = !net()?.type || net()?.type === "wifi" || net()?.type === "ethernet";
    let docs = 0;
    if (rule === "all" || (rule === "wifi" && wifi) || (opts.all && rule !== "none"))
      for (let i = 0; i < list.documents.length; i += 2) {
        if (!opts.all) await quiet();
        opts.onProgress?.({ done: i, total: list.documents.length, what: "documents" });
        const r = await ask<Kept>({ type: "files", owner, urls: list.documents.slice(i, i + 2).map((d) => `/api/documents/${d.id}`) });
        if (!r || r.stop) return { ok: false, reason: "network" };
        docs += Object.values(r).filter((x) => x === "kept").length;
      }
    // La maison en 3D : une seule fois, et seulement si la personne a des plans.
    if (list.pages.some((p) => p.url.startsWith("/sites/drawings/")) && (rule === "all" || (rule === "wifi" && wifi))) {
      const cache = await caches.open("btp-public-v1");
      for (const f of (process.env.MODELS_3D ?? "").split(",").filter(Boolean)) {
        if (await cache.match(`/3d/${f}`)) continue;
        if (!opts.all) await quiet();
        const res = await fetch(`/3d/${f}`, { priority: "low" }).catch(() => null);
        if (!res) return { ok: false, reason: "network" };
        await res.arrayBuffer(); // le service worker en garde la copie au passage
      }
    }
    await kvSet("prepared-at", { at: new Date().toISOString(), pages: list.pages.length, documents: docs });
    await ask({ type: "tidy" });
    window.dispatchEvent(new Event(PREPARE_EVENT));
    return { ok: true, pages: list.pages.length, documents: docs };
  });
}
