"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { TASK_STATUS } from "@/lib/format";
import { queueAdd, queueAll, rejectedAll, rejectedRemove, type QueuedOp, type Rejected } from "@/lib/offline/store";
import { flush, loadSnapshot, refreshSnapshot, type Snapshot } from "@/lib/offline/sync";
import { FieldDocuments } from "./field-documents";

const hm = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const card = "rounded-[var(--radius-card)] border border-line bg-paper p-4";
const input = "w-full rounded-lg border border-line bg-paper px-3 py-2.5 text-base";
const primary = "press w-full rounded-lg bg-ink px-4 py-3 text-base font-medium text-white disabled:opacity-50";

/**
 * Espace terrain utilisable sans réseau : la journée est gardée sur le téléphone, chaque action part
 * dans une file locale et s'envoie dès que la connexion revient. Le serveur reste juge (permissions, règles).
 */
export function FieldApp() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [queue, setQueue] = useState<QueuedOp[]>([]);
  const [rejected, setRejected] = useState<Rejected[]>([]);
  const [online, setOnline] = useState(true);
  const [status, setStatus] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    setQueue(await queueAll());
    setRejected(await rejectedAll());
  }, []);

  const sync = useCallback(
    async (current: Snapshot | null) => {
      if (!navigator.onLine) return;
      const fresh = (await refreshSnapshot().catch(() => null)) ?? current;
      if (!fresh) {
        setStatus("Session expirée : reconnectez-vous pour envoyer vos saisies.");
        return;
      }
      const r = await flush(fresh.owner);
      if (!r.ok && r.reason === "auth") setStatus("Session expirée : reconnectez-vous pour envoyer vos saisies.");
      else if (!r.ok) setStatus("Envoi interrompu, nouvel essai automatique.");
      else {
        setStatus(null);
        if (r.sent) setSnap((await refreshSnapshot().catch(() => null)) ?? fresh);
        else setSnap(fresh);
      }
      await reload();
    },
    [reload],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      const local = (await loadSnapshot()) ?? null;
      if (!alive) return;
      setSnap(local);
      setOnline(navigator.onLine);
      await reload();
      setLoaded(true);
      await sync(local);
    })();
    const on = () => {
      setOnline(true);
      void loadSnapshot().then((s) => sync(s ?? null));
    };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    const timer = setInterval(() => navigator.onLine && void loadSnapshot().then((s) => sync(s ?? null)), 30_000);
    return () => {
      alive = false;
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
      clearInterval(timer);
    };
  }, [reload, sync]);

  const mine = useMemo(() => queue.filter((q) => q.owner === snap?.owner), [queue, snap]);
  const others = queue.length - mine.length;

  // État affiché = instantané serveur + actions encore en file (affichage optimiste).
  const openEntry = useMemo(() => {
    let e = snap?.openEntry ?? null;
    for (const q of mine) {
      if (q.kind === "clock_in") e = { siteId: q.payload.siteId, siteName: snap?.sites.find((s) => s.id === q.payload.siteId)?.name ?? null, startedAt: q.at };
      if (q.kind === "clock_out") e = null;
    }
    return e;
  }, [snap, mine]);
  const taskStatus = useMemo(() => {
    const m = new Map<string, string>();
    for (const q of mine) if (q.kind === "task_status") m.set(q.payload.taskId, q.payload.status);
    return m;
  }, [mine]);

  async function enqueue(op: Omit<QueuedOp, "id" | "owner" | "at">, done: string) {
    if (!snap) return;
    await queueAdd({ ...op, id: crypto.randomUUID(), owner: snap.owner, at: new Date().toISOString() } as QueuedOp);
    await reload();
    setNotice(navigator.onLine ? `${done}. Envoi en cours…` : `${done}. Envoi dès le retour du réseau.`);
    void sync(snap);
  }

  if (!loaded) return <p className="text-sm text-muted">Chargement…</p>;
  if (!snap) {
    return (
      <div className={card}>
        <p className="text-sm">{online ? "Préparation de votre journée…" : "Ouvrez cette page une première fois avec du réseau pour l'utiliser ensuite sans connexion."}</p>
      </div>
    );
  }

  const siteOptions = snap.sites.map((s) => (
    <option key={s.id} value={s.id}>
      {s.name}
    </option>
  ));
  const todayTasks = snap.tasks.filter((t) => (t.startDate ?? t.dueDate ?? snap.day) <= snap.day);
  const nextTasks = snap.tasks.filter((t) => (t.startDate ?? t.dueDate ?? snap.day) > snap.day).slice(0, 10);

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-sm" aria-live="polite">
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${online ? "border-line" : "border-[#f2d7a6] bg-[#fdf6e9]"}`}>
          <span aria-hidden className={`h-2 w-2 rounded-full ${online ? "bg-ok" : "bg-[#c98a1b]"}`} />
          {online ? "En ligne" : "Hors ligne"}
        </span>
        <span className="text-xs text-muted">Données du {new Date(snap.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
        {mine.length > 0 && <span className="text-xs font-medium">{mine.length} en attente d&apos;envoi</span>}
        {online && (
          <button type="button" onClick={() => void sync(snap)} className="ml-auto rounded-lg border border-line px-3 py-1.5 text-xs">
            Synchroniser
          </button>
        )}
      </div>
      {status && <p role="alert" className="rounded-lg border border-line bg-soft px-3 py-2 text-sm">{status}</p>}
      {notice && <p className="text-sm text-ok">{notice}</p>}

      {rejected.length > 0 && (
        <section className={card} aria-label="Saisies refusées">
          <h2 className="mb-2 text-sm font-semibold text-danger">Saisies refusées</h2>
          <ul className="space-y-2 text-sm">
            {rejected.map((r) => (
              <li key={r.id} className="flex items-start gap-2">
                <span className="flex-1">
                  {r.label} · {hm(r.at)}
                  <span className="block text-xs text-muted">{r.message}</span>
                </span>
                <button type="button" onClick={() => void rejectedRemove(r.id).then(reload)} className="text-xs underline">
                  Masquer
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {snap.user.canClock && (
        <section className={card} aria-labelledby="clock-title">
          <h2 id="clock-title" className="mb-3 text-sm font-semibold">Pointage</h2>
          {openEntry ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const breakMinutes = Number(new FormData(e.currentTarget).get("break") || 0);
                void enqueue({ kind: "clock_out", payload: { breakMinutes }, label: "Fin de pointage" }, "Fin de pointage enregistrée");
              }}
              className="space-y-3"
            >
              <p className="text-sm">
                En cours depuis <strong>{hm(openEntry.startedAt)}</strong>
                {openEntry.siteName ? ` sur ${openEntry.siteName}` : ""}
              </p>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-2">Pause (minutes)</span>
                <input name="break" type="number" min={0} max={600} defaultValue={60} inputMode="numeric" className={input} />
              </label>
              <button className={primary}>Terminer ma journée</button>
            </form>
          ) : snap.sites.length === 0 ? (
            <p className="text-sm text-muted">Aucun chantier ne vous est affecté.</p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                const siteId = String(fd.get("siteId"));
                const label = `Début de pointage, ${snap.sites.find((s) => s.id === siteId)?.name ?? "chantier"}`;
                const go = (lat?: number, lng?: number) => void enqueue({ kind: "clock_in", payload: { siteId, latitude: lat ?? null, longitude: lng ?? null }, label }, "Pointage démarré");
                if (fd.get("gps") && navigator.geolocation) navigator.geolocation.getCurrentPosition((p) => go(p.coords.latitude, p.coords.longitude), () => go(), { timeout: 8000, maximumAge: 60000 });
                else go();
              }}
              className="space-y-3"
            >
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-2">Chantier</span>
                <select name="siteId" required className={input}>
                  {siteOptions}
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="gps" /> Joindre ma position
              </label>
              <button className={primary}>Commencer</button>
            </form>
          )}
        </section>
      )}

      <section className={card} aria-labelledby="tasks-title">
        <h2 id="tasks-title" className="mb-3 text-sm font-semibold">Mes tâches du jour</h2>
        {todayTasks.length === 0 ? (
          <p className="text-sm text-muted">Rien de prévu aujourd&apos;hui.</p>
        ) : (
          <ul className="divide-y divide-line">
            {todayTasks.map((t) => {
              const st = taskStatus.get(t.id) ?? t.status;
              const site = snap.sites.find((s) => s.id === t.siteId)?.name;
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-2 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{t.title}</span>
                    <span className="text-xs text-muted">
                      {site ? `${site} · ` : ""}
                      {TASK_STATUS[st]?.label ?? st}
                    </span>
                  </span>
                  {st === "todo" && (
                    <button type="button" onClick={() => void enqueue({ kind: "task_status", payload: { taskId: t.id, status: "in_progress" }, label: `Tâche commencée : ${t.title}` }, "Tâche commencée")} className="rounded-lg border border-line px-3 py-2 text-sm">
                      Commencer
                    </button>
                  )}
                  {(st === "todo" || st === "in_progress" || st === "blocked") && (
                    <button type="button" onClick={() => void enqueue({ kind: "task_status", payload: { taskId: t.id, status: "done" }, label: `Tâche terminée : ${t.title}` }, "Tâche terminée")} className="rounded-lg bg-ink px-3 py-2 text-sm text-white">
                      Terminée
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {nextTasks.length > 0 && (
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-muted">À venir ({nextTasks.length})</summary>
            <ul className="mt-2 space-y-1">
              {nextTasks.map((t) => (
                <li key={t.id}>
                  {t.startDate ? new Date(t.startDate).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit" }) : ""} · {t.title}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <FieldDocuments snap={snap} online={online} />

      {snap.user.canPhoto && snap.sites.length > 0 && (
        <section className={card} aria-labelledby="photo-title">
          <h2 id="photo-title" className="mb-3 text-sm font-semibold">Photo de chantier</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const fd = new FormData(form);
              const file = fd.get("file");
              if (!(file instanceof File) || !file.size) return setNotice("Choisissez ou prenez une photo.");
              if (file.size > 25 * 1024 * 1024) return setNotice("Photo trop lourde (25 Mo maximum).");
              const siteId = String(fd.get("siteId"));
              const description = String(fd.get("description") ?? "").trim() || null;
              void enqueue({ kind: "photo", payload: { siteId, description, file, name: file.name || "photo.jpg" }, label: `Photo, ${snap.sites.find((s) => s.id === siteId)?.name ?? "chantier"}` }, "Photo enregistrée").then(() => form.reset());
            }}
            className="space-y-3"
          >
            <select name="siteId" aria-label="Chantier de la photo" className={input}>
              {siteOptions}
            </select>
            <input name="file" type="file" accept="image/*" capture="environment" aria-label="Photo" className="block w-full text-sm" />
            <input name="description" placeholder="Légende (facultatif)" maxLength={500} aria-label="Légende" className={input} />
            <button className={primary}>Ajouter la photo</button>
          </form>
        </section>
      )}

      {snap.user.canMessage && snap.sites.length > 0 && (
        <section className={card} aria-labelledby="msg-title">
          <h2 id="msg-title" className="mb-3 text-sm font-semibold">Message à l&apos;équipe du chantier</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const fd = new FormData(form);
              const body = String(fd.get("body") ?? "").trim();
              if (!body) return;
              const siteId = String(fd.get("siteId"));
              void enqueue({ kind: "message", payload: { siteId, body }, label: `Message : ${body.slice(0, 40)}` }, "Message enregistré").then(() => form.reset());
            }}
            className="space-y-3"
          >
            <select name="siteId" aria-label="Chantier du message" className={input}>
              {siteOptions}
            </select>
            <textarea name="body" rows={3} maxLength={4000} required aria-label="Message" placeholder="Ex. livraison reçue, il manque 2 sacs de colle" className={input} />
            <button className={primary}>Envoyer</button>
          </form>
        </section>
      )}

      {others > 0 && <p className="text-xs text-muted">{others} saisie(s) d&apos;un autre compte attendent sur ce téléphone : elles partiront quand ce compte se reconnectera.</p>}
    </div>
  );
}
