"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CloudOff, RefreshCw, TriangleAlert } from "lucide-react";
import { setOwner, setSeen } from "@/lib/offline/owner";
import { keepNow, metered, prepare } from "@/lib/offline/prepare";
import { QUEUE_EVENT, kvGet, kvSet, openVault, queueAll, queueRemove, rejectedAll, rejectedRemove, type ActionOp, type QueuedOp, type Rejected } from "@/lib/offline/store";
import { flush, refreshSnapshot, SENT_EVENT, type SyncOutcome } from "@/lib/offline/sync";
import { DeviceLock } from "./device-lock";
import { ConflictCard } from "./offline-conflicts";

const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
/** Une page ouverte est gardée à jour ; la préparation de fond vérifie toutes les 20 minutes ce qui a changé. */
const VISITED = 10 * 60_000;
const CHECK = 20 * 60_000;
/** Écart entre l'heure du serveur et l'ouverture : au-delà, la page vient de l'appareil et non du réseau. */
const FROM_DEVICE = 5 * 60_000;

/**
 * État de la synchronisation, commun à toutes les pages : hors ligne et date des données, saisies en attente, choix à faire, refus.
 * Rien ne s'affiche quand tout est à jour. Prépare aussi l'appareil pour travailler sans réseau.
 * `data-btp-owner` est la marque du compte : sans elle, le service worker ne garde pas la page (public/sw.js).
 */
export function OfflineBar(props: { owner: string; renderedAt: string }) {
  return (
    <>
      <span hidden data-btp-owner={props.owner} />
      <Bar {...props} />
      <DeviceLock owner={props.owner} />
    </>
  );
}

function Bar({ owner, renderedAt }: { owner: string; renderedAt: string }) {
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

  // Clé de l'appareil prête avant tout le reste. Une page venue du serveur à l'instant fait repartir le délai de 7 jours.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    void openVault(owner, navigator.onLine && Math.abs(Date.now() - Date.parse(renderedAt)) < FROM_DEVICE)
      .catch(() => false)
      .then(() => alive && (setOwner(owner), setReady(true)));
    return () => {
      alive = false;
      setOwner(null);
    };
    // Une seule fois par compte : les pages suivantes passent par `setSeen`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner]);
  useEffect(() => setSeen(renderedAt), [renderedAt]);

  useEffect(() => {
    if (!ready) return;
    if (field) {
      const look = () => void reload().catch(() => {});
      look();
      window.addEventListener(QUEUE_EVENT, look);
      return () => window.removeEventListener(QUEUE_EVENT, look);
    }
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
  }, [ready, field, reload, send, router]);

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
      if (ready && navigator.onLine) void keepNow(owner, [pathname + (search ? `?${search}` : "")], VISITED).catch(() => {});
    }, 0);
    return () => clearTimeout(t);
  }, [ready, owner, pathname, search, renderedAt]);

  // Une saisie enregistrée : la copie de la page ouverte est refaite aussitôt, les autres au prochain passage.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const again = () => {
      clearTimeout(t);
      t = setTimeout(() => void keepNow(owner, [window.location.pathname + window.location.search], 0).catch(() => {}), 2500);
    };
    window.addEventListener(SENT_EVENT, again);
    return () => {
      clearTimeout(t);
      window.removeEventListener(SENT_EVENT, again);
    };
  }, [owner]);

  // Terrain d'abord, sans attendre la préparation : on y termine son pointage sans réseau.
  useEffect(() => {
    if (ready && navigator.onLine) void keepNow(owner, ["/field"], 2 * 3600_000).catch(() => {});
  }, [ready, owner]);

  // Préparation de fond : page au repos, connexion non comptée.
  useEffect(() => {
    if (!ready || !("serviceWorker" in navigator)) return;
    const run = async () => {
      if (!navigator.onLine || metered() || document.visibilityState !== "visible") return;
      const last = await kvGet<number>("checked").catch(() => undefined);
      if (last && Date.now() - last < CHECK) return;
      await kvSet("checked", Date.now()).catch(() => {});
      await refreshSnapshot().catch(() => null);
      const r = await prepare(owner).catch(() => null);
      if (r && !r.ok && r.reason === "network") await kvSet("checked", Date.now() - CHECK + 3 * 60_000).catch(() => {}); // reprise trois minutes plus tard
    };
    const t = setTimeout(run, 6000);
    const every = setInterval(run, 5 * 60_000);
    return () => {
      clearTimeout(t);
      clearInterval(every);
    };
  }, [ready, owner]);

  const conflicts = queue.filter((q): q is ActionOp => q.kind === "action" && !!q.conflict);
  // La carte est en haut de la page : ce bouton y mène, où que la personne soit.
  const call = conflicts.length > 0 && <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="press fixed inset-x-0 bottom-[calc(6rem+var(--safe-bottom))] z-40 mx-auto w-fit rounded-full bg-ink px-5 py-3 text-sm font-semibold text-on-ink shadow-lg md:bottom-28">{conflicts.length > 1 ? `${conflicts.length} choix à faire` : "Un choix à faire"}</button>;
  const choices = conflicts.map((op) => <ConflictCard key={op.id} op={op} onDone={() => { void reload(); router.refresh(); }} />);
  if (field) return choices.length ? <section aria-label="Choix à faire" className="mb-4 space-y-3">{choices}{call}</section> : null;
  const pending = queue.filter((q) => !(q.kind === "action" && q.conflict));
  const waiting = pending.length;
  const analyses = queue.filter((q) => q.kind === "form" && q.later).length;
  const stale = !online || old;
  if (!stale && !waiting && !refused.length && !choices.length) return null;
  const count = `${waiting} saisie${waiting > 1 ? "s" : ""} en attente`;
  return (
    <section aria-label="Synchronisation" className="mb-4 space-y-3">
      {choices}
      {call}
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
              <ul className="mt-2 divide-y divide-warn-line">{pending.map((q) => <Waiting key={q.id} op={q} />)}</ul>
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
                {r.redo && <button type="button" onClick={async () => { await kvSet("refill", r.redo); await rejectedRemove(r.id); window.location.assign(r.redo!.page); }} className="shrink-0 font-semibold text-accent hover:underline">Corriger</button>}
                <button type="button" onClick={() => void rejectedRemove(r.id)} className="shrink-0 font-medium text-accent hover:underline">J&apos;ai vu</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Une saisie qui attend le réseau. La retirer l'efface de l'appareil : deux appuis. */
function Waiting({ op }: { op: QueuedOp }) {
  const [sure, setSure] = useState(false);
  return (
    <li className="flex items-center gap-3 py-2">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{op.label} · {when(op.at)}</span>
      <button type="button" onClick={() => (sure ? void queueRemove(op.id) : setSure(true))} onBlur={() => setSure(false)} className={`shrink-0 font-medium ${sure ? "text-danger" : "text-accent"} hover:underline`}>{sure ? "Confirmer" : "Retirer"}</button>
    </li>
  );
}
