import Link from "@/components/link";
import clsx from "clsx";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listAppointments, parisParts, proposeSlots } from "@/server/services/appointments";
import { listTasks } from "@/server/services/tasks";
import { listSites } from "@/server/services/sites";
import { listClients } from "@/server/services/clients";
import { listWorkers } from "@/server/services/workers";
import { Asks } from "@/components/asks";
import { dayChoices } from "@/lib/ask-quick";
import { ActionForm } from "@/components/action-form";
import { Check } from "@/components/check";
import { autoSendOf } from "@/lib/auto-send";
import { Card, Field, PageHeader, Select } from "@/components/ui";
import { createAppointmentAction, deleteAppointmentAction } from "@/app/_actions/appointments";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Calendrier" };

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const todayParis = () => parisParts(new Date()).day;
const ok = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
const hh = (v?: string) => (v && /^\d{2}:\d{2}$/.test(v) ? v : undefined);

export default async function CalendarPage({ searchParams }: { searchParams: Promise<{ week?: string; day?: string; start?: string; end?: string; duration?: string; w?: string | string[]; site?: string }> }) {
  const ctx = await requireCtx();
  if (!can(ctx, "tasks.read")) return <PageHeader title="Calendrier" subtitle="Vous n'avez pas accès au planning." />;
  const p = await searchParams;
  const today = todayParis();
  const base = Date.parse(`${ok(p.week) ?? today}T12:00:00Z`);
  const monday = base - ((new Date(base).getUTCDay() + 6) % 7) * 86_400_000;
  const days = Array.from({ length: 7 }, (_, i) => iso(monday + i * 86_400_000));
  const writer = can(ctx, "tasks.write");
  const chosen = (Array.isArray(p.w) ? p.w : p.w ? [p.w] : []).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 10);
  const duration = Math.min(Math.max(Number(p.duration) || 0, 0), 600);
  const [appts, tasks, sites, workers, slots, clients] = await Promise.all([
    listAppointments(ctx, { from: days[0], to: days[6] }),
    listTasks(ctx, { from: days[0], to: days[6] }),
    can(ctx, "sites.read") ? listSites(ctx, {}) : Promise.resolve([]),
    can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : Promise.resolve([]),
    duration ? proposeSlots(ctx, { durationMinutes: duration, workerIds: chosen }) : Promise.resolve(null),
    writer && can(ctx, "clients.read") ? listClients(ctx, { limit: 500 }) : Promise.resolve([]),
  ]);
  const reminding = autoSendOf(ctx.settings).appointment.on;
  const workerName = new Map(workers.map((w) => [w.id, `${w.firstName} ${w.lastName}`.trim()]));
  const siteOpts = sites.filter((s) => !["cancelled", "archived"].includes(s.status)).map((s) => ({ value: s.id, label: s.name }));
  const workerOpts = workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() }));
  const nav = (d: number) => `/planning/calendar?week=${iso(monday + d * 86_400_000)}`;
  const prefill = (s: { day: string; start: string; end: string }) => `/planning/calendar?week=${s.day}&day=${s.day}&start=${s.start}&end=${s.end}${chosen.map((w) => `&w=${w}`).join("")}${p.site ? `&site=${p.site}` : ""}#nouveau`;

  return (
    <>
      <PageHeader
        title="Calendrier"
        subtitle={`Semaine du ${dateFr(days[0])} · rendez-vous et tâches`}
        actions={
          <>
            <Link href={nav(-7)} aria-label="Semaine précédente" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">←</Link>
            <Link href="/planning/calendar" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Cette semaine</Link>
            <Link href={nav(7)} aria-label="Semaine suivante" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">→</Link>
            <Link href="/planning" className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Planning équipes</Link>
          </>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          {days.map((d) => {
            const dayAppts = appts.filter(({ a }) => parisParts(a.startsAt).day === d);
            const dayTasks = tasks.filter((t) => (t.startDate ?? t.dueDate ?? "") <= d && (t.dueDate ?? t.startDate ?? "") >= d && !["done", "validated", "cancelled"].includes(t.status));
            return (
              <section key={d} aria-label={dateFr(d, { weekday: "long", day: "numeric", month: "long" })} className={clsx("rounded-xl border bg-paper p-2 sm:min-h-40", d === today ? "border-accent" : "border-line")}>
                <h2 className={clsx("mb-2 text-xs font-semibold", d === today ? "text-accent" : "text-muted")}>{dateFr(d, { weekday: "short", day: "2-digit", month: "2-digit" })}</h2>
                <ul className="space-y-1.5 text-xs">
                  {dayAppts.map(({ a, siteName, clientName }) => (
                    <li key={a.id} className="rounded-md bg-brand px-2 py-1.5 text-brand-ink">
                      <div className="font-medium">{parisParts(a.startsAt).time}–{parisParts(a.endsAt).time} · {a.title}</div>
                      <div className="opacity-75">{[siteName, clientName, a.location].filter(Boolean).join(" · ")}</div>
                      {a.workerIds.length > 0 && <div className="opacity-75">{a.workerIds.map((w) => workerName.get(w) ?? "?").join(", ")}</div>}
                      {a.remindClient && <div className="opacity-75">{a.remindedAt ? "Client prévenu" : "Le client sera prévenu"}</div>}
                      {writer && (
                        <ActionForm action={deleteAppointmentAction} submit="Annuler" variant="secondary" className="mt-1 [&_button]:px-2 [&_button]:py-0.5 [&_button]:text-[11px] [&_p]:text-white">
                          <input type="hidden" name="id" value={a.id} />
                        </ActionForm>
                      )}
                    </li>
                  ))}
                  {dayTasks.slice(0, 6).map((t) => (
                    <li key={t.id} className="truncate rounded-md border border-line px-2 py-1" title={t.title}>
                      {t.canOpenSite ? <Link href={`/sites/${t.siteId}`} className="hover:underline">{t.title}</Link> : t.title}
                    </li>
                  ))}
                  {dayTasks.length > 6 && <li className="text-muted">+ {dayTasks.length - 6} tâche(s)</li>}
                </ul>
              </section>
            );
          })}
        </div>
        {writer && (
          <div className="space-y-4">
            <Card title="Trouver un créneau">
              <form className="space-y-2">
                <input type="hidden" name="week" value={days[0]} />
                <Select label="Durée" name="duration" defaultValue={String(duration || 60)} options={[30, 60, 90, 120, 180, 240].map((m) => ({ value: String(m), label: m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ""}` }))} />
                {workerOpts.length > 0 && <Select label="Avec (facultatif)" name="w" multiple defaultValue={chosen} options={workerOpts} />}
                <button className="press rounded-lg border border-line bg-paper px-3 py-2 text-sm">Chercher</button>
              </form>
              {slots && (
                <ul className="mt-3 space-y-1 text-sm">
                  {slots.length === 0 ? (
                    <li className="text-muted">Aucun créneau libre sur les deux prochaines semaines.</li>
                  ) : (
                    slots.map((s) => (
                      <li key={`${s.day}${s.start}`}>
                        <Link href={prefill(s)} className="hover:underline">{dateFr(s.day, { weekday: "long", day: "numeric", month: "long" })}, {s.start}–{s.end}</Link>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </Card>
            <Card title="Nouveau rendez-vous">
              <div id="nouveau" />
              <ActionForm action={createAppointmentAction} hideSubmit>
                <Asks key={`${p.day}${p.start}`} submit="Créer le rendez-vous" asks={[
                  { q: "Quel rendez-vous ?", bare: true, quick: [{ name: "title", options: ["Visite technique", "Réunion de chantier", "Remise du devis", "Réception des travaux"].map((x) => ({ value: x, label: x })), go: true }], fields: <Field label="Objet" name="title" required maxLength={200} placeholder="Visite technique…" /> },
                  { q: "Quand ?", quick: [{ name: "day", options: dayChoices(today) }], fields: <><Field label="Jour" name="day" type="date" required defaultValue={ok(p.day) ?? today} className="sm:col-span-2" /><Field label="Début" name="start" type="time" required defaultValue={hh(p.start) ?? "09:00"} /><Field label="Fin" name="end" type="time" required defaultValue={hh(p.end) ?? "10:00"} /></> },
                  { q: "Avec qui ?", fields: <div className="space-y-3 sm:col-span-2">{siteOpts.length > 0 && <Select label="Chantier" name="siteId" defaultValue={p.site ?? ""} options={[{ value: "", label: "Aucun" }, ...siteOpts]} />}{clients.length > 0 && <Select label="Client" name="clientId" defaultValue="" options={[{ value: "", label: "Celui du chantier" }, ...clients.map((c) => ({ value: c.id, label: c.name }))]} />}{workerOpts.length > 0 && <Select label="Intervenants" name="workerIds" multiple defaultValue={chosen} options={workerOpts} />}</div> },
                  { q: "Où, et que faut-il savoir ?", why: "Rien n'est obligatoire.", fields: <div className="space-y-3 sm:col-span-2"><Field label="Lieu" name="location" maxLength={300} /><Field label="Notes" name="notes" maxLength={2000} /><Check name="remindClient" label="Prévenir le client avant le rendez-vous" /><p className="text-sm text-ink-2">{reminding ? "Il verra l'objet, l'heure et le lieu, jamais les notes." : "Aucun rappel ne part pour l'instant : la direction doit l'activer dans Automatisations."}</p></div> },
                ]} />
              </ActionForm>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
