"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CloudOff, RefreshCw, TriangleAlert } from "lucide-react";
import { setOwner } from "@/lib/offline/owner";
import { QUEUE_EVENT, kvGet, kvSet, queueAll, rejectedAll, rejectedRemove, type QueuedOp, type Rejected } from "@/lib/offline/store";
import { flush, refreshSnapshot, type SyncOutcome } from "@/lib/offline/sync";

const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
/** Une page ouverte est gardée à jour, une page préparée d'avance peut attendre. */
const VISITED = 2 * 60_000;
const PREPARED = 60 * 60_000;
/** Écart entre l'heure du serveur et l'ouverture : au-delà, la page vient de l'appareil et non du réseau. */
const FROM_DEVICE = 5 * 60_000;

async function keep(owner: string, urls: string[], maxAge: number) {
  const reg = await navigator.serviceWorker?.ready;
  reg?.active?.postMessage({ type: "keep", owner, urls, maxAge });
}

/**
 * État de la synchronisation, commun à toutes les pages : hors ligne et date des données, saisies en attente, refus.
 * Rien ne s'affiche quand tout est à jour. Prépare aussi les pages utiles sur un chantier sans réseau.
 */
export function OfflineBar({ owner, renderedAt, prepare }: { owner: string; renderedAt: string; prepare: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const [online, setOnline] = useState(true);
  const [dataAt, setDataAt] = useState(renderedAt);
  const [old, setOld] = useState(false);
  const [queue, setQueue] = useState<QueuedOp[]>([]);
  const [refused, setRefused] = useState<Rejected[]>([]);
  const [problem, setProblem] = useState<Exclude<SyncOutcome, { ok: true }>["reason"] | null>(null);
  const [busy, setBusy] = useState(false);
  const first = useRef(true);
  const field = pathname === "/field"; // l'espace Terrain affiche déjà son propre état et envoie sa file

  const reload = useCallback(async () => {
    setQueue((await queueAll()).filter((q) => q.owner === owner && q.kind !== "original"));
    setRefused((await rejectedAll()).filter((r) => !r.owner || r.owner === owner));
  }, [owner]);

  const send = useCallback(async () => {
    if (!navigator.onLine || !(await queueAll()).some((q) => q.owner === owner)) return;
    setBusy(true);
    const r = await flush(owner);
    setBusy(false);
    setProblem(r.ok ? null : r.reason);
    if (r.ok && r.sent) router.refresh();
  }, [owner, router]);

  useEffect(() => {
    setOwner(owner);
    return () => setOwner(null);
  }, [owner]);

  useEffect(() => {
    if (field) return;
    const quiet = () => void reload().catch(() => {});
    const attempt = () => void send().catch(() => {});
    const on = () => {
      setOnline(true);
      setOld(false);
      setDataAt(new Date().toISOString());
      router.refresh();
      attempt();
    };
    const off = () => setOnline(false);
    // Lu après l'affichage : le serveur ne connaît pas l'état du réseau de l'appareil.
    const start = setTimeout(() => {
      setOnline(navigator.onLine);
      quiet();
      attempt();
    }, 0);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener(QUEUE_EVENT, quiet);
    const timer = setInterval(attempt, 30_000);
    return () => {
      clearTimeout(start);
      clearInterval(timer);
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      window.removeEventListener(QUEUE_EVENT, quiet);
    };
  }, [field, reload, send, router]);

  // Date des données : celle du serveur à l'ouverture, puis celle de chaque page chargée avec du réseau.
  useEffect(() => {
    const opened = first.current;
    first.current = false;
    const t = setTimeout(() => {
      if (opened) setOld(Date.now() - new Date(renderedAt).getTime() > FROM_DEVICE);
      else if (navigator.onLine) {
        setOld(false);
        setDataAt(new Date().toISOString());
      }
      if (navigator.onLine) void keep(owner, [pathname + (search ? `?${search}` : "")], VISITED).catch(() => {});
    }, 0);
    return () => clearTimeout(t);
  }, [owner, pathname, search, renderedAt]);

  // Pages du chantier préparées une fois par heure, quand la page est au repos et que la connexion n'est pas comptée.
  const list = prepare.join("\n");
  useEffect(() => {
    const net = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (!list || !navigator.onLine || !("serviceWorker" in navigator) || net?.saveData || net?.effectiveType?.includes("2g")) return;
    const t = setTimeout(async () => {
      const last = await kvGet<{ owner: string; at: number }>("prepared").catch(() => undefined);
      if (last?.owner === owner && Date.now() - last.at < PREPARED) return;
      await kvSet("prepared", { owner, at: Date.now() }).catch(() => {});
      await refreshSnapshot().catch(() => null);
      await keep(owner, list.split("\n"), PREPARED).catch(() => {});
    }, 6000);
    return () => clearTimeout(t);
  }, [owner, list]);

  if (field) return null;
  const waiting = queue.length;
  const analyses = queue.filter((q) => q.kind === "form" && q.later).length;
  const stale = !online || old;
  if (!stale && !waiting && !refused.length) return null;
  const count = `${waiting} saisie${waiting > 1 ? "s" : ""} en attente`;
  return (
    <section aria-label="Synchronisation" className="mb-4 space-y-3">
      {(stale || waiting > 0) && (
        <div className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2" aria-live="polite">
            {stale ? <CloudOff size={18} className="shrink-0 text-warn" aria-hidden /> : <RefreshCw size={18} className="shrink-0 text-warn" aria-hidden />}
            <p className="min-w-0 flex-1">
              {stale && <><b className="font-semibold">{online ? "Page gardée sur l'appareil" : "Hors ligne"}</b> · données du {when(dataAt)}. </>}
              {waiting > 0 && <b className="font-semibold">{online && busy ? `Envoi de ${waiting} saisie${waiting > 1 ? "s" : ""}…` : online && analyses === waiting ? "Analyse en cours…" : `${count}.`}</b>}
              {problem === "auth" && online && waiting > 0 && " Session expirée : reconnectez-vous pour les envoyer."}
              {problem && problem !== "auth" && online && waiting > 0 && " Réseau instable, nouvel essai automatique."}
              {!online && !waiting && "Vos saisies partiront au retour du réseau."}
            </p>
            {online && (
              <button type="button" onClick={() => { if (old) router.refresh(); setOld(false); setDataAt(new Date().toISOString()); void send(); }} className="press rounded-lg border border-line-2 bg-paper px-3 py-1.5 text-[13px] font-medium">
                {waiting ? "Envoyer" : "Actualiser"}
              </button>
            )}
          </div>
          {waiting > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer font-medium text-accent">Voir ce qui attend</summary>
              <ul className="mt-2 space-y-1">{queue.map((q) => <li key={q.id} className="[overflow-wrap:anywhere]">{q.label} · {when(q.at)}</li>)}</ul>
            </details>
          )}
        </div>
      )}
      {refused.length > 0 && (
        <div role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-sm">
          <p className="flex items-center gap-2 font-semibold"><TriangleAlert size={18} className="shrink-0 text-danger" aria-hidden />{refused.length > 1 ? "Saisies refusées" : "Saisie refusée"}</p>
          <ul className="mt-2 space-y-2">
            {refused.map((r) => (
              <li key={r.id} className="flex items-start gap-3">
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><b className="font-semibold">{r.label}</b> · {when(r.at)}<span className="block">{r.message}</span></span>
                <button type="button" onClick={() => void rejectedRemove(r.id)} className="shrink-0 font-medium text-accent hover:underline">J&apos;ai vu</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
