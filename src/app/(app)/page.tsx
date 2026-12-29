import { redirect } from "next/navigation";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { overview, recentNotifications } from "@/server/services/dashboard";
import { onboardingStatus } from "@/server/services/onboarding";
import { getProvider } from "@/server/ai/providers";
import { speechConfigured } from "@/server/ai/speech";
import { trustGroups } from "@/server/ai/executor";
import { can } from "@/server/permissions";
import { Avatar, Badge, Card, Empty, Money, Stat } from "@/components/ui";
import { AskButton, HomeHero } from "@/components/home-hero";
import { VoiceCommand } from "@/components/voice-command";
import { siteForecasts } from "@/server/services/forecast";
import { currentEntry, hoursOf, listTime } from "@/server/services/time";
import { clockInAction } from "@/app/_actions/time";
import { setTaskStatusAction } from "@/app/_actions/core";
import { ActionForm } from "@/components/action-form";
import { DASHBOARD_WIDGETS, myPreferences } from "@/server/services/accounts";
import { listAppointments, parisParts } from "@/server/services/appointments";
import { monthlySeries, periodSummary } from "@/server/services/finance";
import { AreaChart, Legend, MiniBars, monthLabel, PALETTE, Progress, SiteDots, Sparkline, Timeline, Trend } from "@/components/charts";
import { Clock, Maximize, Navigation, Pencil, Sparkles } from "lucide-react";
import { LinkIcon } from "@/components/nav";
import { Site3D } from "@/components/site-3d";
import { AskBar } from "@/components/topbar";
import { sitePlan } from "@/server/services/drawings";
import { grantOf } from "@/server/permissions";
import { saveDashboardLayoutAction } from "@/app/_actions/admin";
import { PendingAction } from "@/components/pending-actions";
import { TASK_STATUS, actionLabel, dateFr, dateTimeFr, euros, euros0 } from "@/lib/format";
import { autoActivity } from "@/server/services/automations";

export const metadata = { title: "Accueil" };

/** Montants de synthèse : sans les centimes. */

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ mois?: string; chantier?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { mois, chantier } = await searchParams;
  const prefs = await myPreferences(ctx);
  const hidden = new Set(prefs.dashboardHidden ?? []);
  const show = (k: string) => !hidden.has(k);
  const today = parisParts(new Date()).day;
  const in7 = new Date(Date.parse(`${today}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 8)}01`;
  const fullFinance = grantOf(ctx, "finance.read")?.scope === "all";
  const months = [3, 6, 12].find((n) => String(n) === mois) ?? 6;
  const [o, setup, appts, month, series, auto, forecasts, recent, clock, todayTime] = await Promise.all([
    overview(ctx),
    can(ctx, "admin.settings") && !ctx.settings.onboarding?.completed ? onboardingStatus(ctx) : Promise.resolve(null),
    show("appointments") && can(ctx, "tasks.read") ? listAppointments(ctx, { from: today, to: in7 }) : Promise.resolve([]),
    show("finance") && fullFinance ? periodSummary(ctx, monthStart, today).catch(() => null) : Promise.resolve(null),
    fullFinance ? monthlySeries(ctx, months).catch(() => null) : Promise.resolve(null),
    show("automations") && can(ctx, "automations.read") ? autoActivity(ctx, 7).catch(() => null) : Promise.resolve(null),
    can(ctx, "sites.read") ? siteForecasts(ctx) : Promise.resolve([]),
    recentNotifications(ctx),
    can(ctx, "time.write") ? currentEntry(ctx) : Promise.resolve(null),
    show("teams") && can(ctx, "team.read") && can(ctx, "time.read") ? listTime(ctx, { from: today, to: today }) : Promise.resolve([]),
  ]);
  const cur = series?.at(-1);
  const prev = series?.at(-2);
  const hour = Number(parisParts(new Date()).time.slice(0, 2));
  const canAsk = can(ctx, "ai.use");
  const voice = canAsk ? { ready: !!getProvider(), server: speechConfigured(), leader: ctx.role === "owner", confidence: { groups: trustGroups(ctx), trust: ctx.trust } } : null;

  // Un chantier est en retard s'il l'est déjà, ou si son rythme actuel le fait finir après la date prévue.
  const lateDays = new Map(forecasts.filter((f) => ["late", "both"].includes(f.risk)).map((f) => [f.siteId, f.lateDays]));
  const isLate = (id: string) => lateDays.has(id) || o.lateSites.some((s) => s.id === id);
  const running = o.activeSites.filter((s) => s.status !== "paused");
  const late = running.filter((s) => isLate(s.id));
  const urgent = o.alerts.filter((a) => a.severity === 1);
  const unpaid = o.unpaidInvoices.reduce((n, i) => n + i.remaining, 0);
  const oldest = o.unpaidInvoices[0]?.dueDate;
  const daysLate = oldest ? Math.round((Date.parse(today) - Date.parse(oldest)) / 86_400_000) : 0;
  const overdueTasks = o.todayTasks.filter((t) => t.dueDate && t.dueDate < today).length;
  const mySite = ctx.workerId && !series ? (running.find((s) => s.status !== "planned" && (!s.startDate || s.startDate <= today) && (!s.endDate || s.endDate >= today)) ?? running[0]) : undefined;
  const nextAppt = appts[0];

  // Vue 3D : le chantier choisi en haut de page, sinon le premier en cours. Son plan s'il existe, sinon une image d'exemple.
  const shown = o.activeSites.find((s) => s.id === chantier) ?? running.find((s) => s.status !== "planned") ?? running[0];
  const canPlans = ctx.role !== "subcontractor" && can(ctx, "documents.read");
  const plan = shown && canPlans && show("sites") ? await sitePlan(ctx, shown.id).catch(() => undefined) : undefined;
  const planHref = plan ? `/sites/drawings/${plan.id}` : `/sites/drawings${shown ? `?siteId=${shown.id}` : ""}`;

  // Qui a pointé aujourd'hui, où et combien d'heures (jusqu'à maintenant si la journée est en cours).
  const team = new Map<string, { id: string; name: string; site: string | null; hours: number; open: boolean }>();
  for (const t of todayTime) {
    if (t.entry.status === "rejected") continue;
    const w = team.get(t.entry.workerId) ?? { id: t.entry.workerId, name: t.workerName, site: t.siteName, hours: 0, open: false };
    w.hours += t.hours ?? hoursOf({ ...t.entry, endedAt: new Date() }) ?? 0;
    w.open ||= !t.entry.endedAt;
    team.set(w.id, w);
  }
  const away = o.absentToday.map((w) => ({ id: w.workerId, name: `${w.firstName} ${w.lastName}`, off: true }));
  const free = o.availableWorkers.filter((w) => !team.has(w.id)).map((w) => ({ id: w.id, name: `${w.firstName} ${w.lastName}`, off: false }));

  const brief = [
    running.length > 0 && <b key="s">{late.length === 0 ? (running.length === 1 ? "Votre chantier est dans les temps." : `Vos ${running.length} chantiers sont dans les temps.`) : late.length === running.length ? (running.length === 1 ? "Votre chantier prend du retard." : `Vos ${running.length} chantiers prennent du retard.`) : `${running.length - late.length} chantier${running.length - late.length > 1 ? "s" : ""} sur ${running.length} dans les temps.`} </b>,
    urgent.length > 0 && <span key="a">{urgent[0].title}{urgent.length > 1 ? ` et ${urgent.length - 1} autre${urgent.length > 2 ? "s" : ""} urgence${urgent.length > 2 ? "s" : ""}` : ""}. </span>,
    unpaid > 0 && <span key="u"><b>{euros0(unpaid)}</b> attendent d&apos;être payés depuis {daysLate} jour{daysLate > 1 ? "s" : ""}.</span>,
  ].filter(Boolean);

  type Decision = { key: string; tone: "red" | "amber"; title: string; detail?: string | null; ask?: string; href?: string; label?: string };
  const decisions: Decision[] = [
    ...(show("alerts") ? o.alerts.filter((a) => a.severity <= 2).map((a) => ({ key: a.id, tone: a.severity === 1 ? ("red" as const) : ("amber" as const), title: a.title, detail: a.body, ask: a.suggestion?.text, href: a.siteId ? `/sites/${a.siteId}` : undefined, label: "Voir le chantier" })) : []),
    ...(show("invoices") ? o.unpaidInvoices.map((i) => ({ key: i.id, tone: "red" as const, title: `Facture ${i.number} impayée`, detail: `${euros(i.remaining)}, échue le ${dateFr(i.dueDate)}`, href: `/invoices/${i.id}`, label: "Relancer" })) : []),
    ...(show("orders") && can(ctx, "stock.write") ? o.pendingOrders.filter((p) => p.status === "requested" || p.status === "approved" || (p.expectedDate && p.expectedDate < o.date)).map((p) => ({ key: p.id, tone: "amber" as const, title: `Commande ${p.number}`, detail: p.status === "requested" ? "À valider" : p.status === "approved" ? "Validée, à passer au fournisseur" : `Livraison attendue le ${dateFr(p.expectedDate)}`, href: `/purchases/${p.id}`, label: "Ouvrir" })) : []),
    ...(show("quotes") ? o.quotesToFollow.map((q) => ({ key: q.id, tone: "amber" as const, title: `Devis ${q.number} sans réponse`, detail: `${q.title}, ${euros(q.totalHtCents)} HT`, href: `/quotes/${q.id}`, label: "Relancer" })) : []),
  ].sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "red" ? -1 : 1));
  const pending = show("decisions") ? o.pendingActions : [];
  const toDecide = pending.length + decisions.length;
  // Les actions préparées par l'assistant d'abord (trois au plus), puis les alertes, sans dépasser `max` lignes.
  const decisionList = (max: number) => {
    const room = Math.max(max - Math.min(pending.length, 3), 0);
    return (
    <>
      {pending.length > 0 && <div className="divide-y divide-line border-b border-line pb-1">{pending.slice(0, 3).map((p) => <PendingAction key={p.id} id={p.id} summary={p.summary} agent={p.agent} />)}</div>}
      <ul className="divide-y divide-line">
        {decisions.slice(0, room).map((d) => (
          <li key={d.key} className="flex gap-3 py-3 first:pt-1 last:pb-0">
            <span aria-hidden className={`w-1 shrink-0 rounded-full ${d.tone === "red" ? "bg-danger" : "bg-warn"}`} />
            <div className="min-w-0">
              <div className="text-sm font-semibold">{d.title}</div>
              {d.detail && <div className="text-[13px] text-ink-2">{d.detail}</div>}
              <div className="mt-2 flex flex-wrap gap-2">
                {d.ask && canAsk && <AskButton text={d.ask}>Demander une solution</AskButton>}
                {d.href && <Link href={d.href} className="press inline-flex items-center rounded-lg border border-line px-3 py-1.5 text-[13px] font-medium hover:bg-soft">{d.label}</Link>}
              </div>
            </div>
          </li>
        ))}
      </ul>
      {max > 0 && toDecide > max && <Link href="/notifications" className="mt-3 block text-[13px] text-muted hover:text-ink">et {toDecide - Math.min(pending.length, 3) - Math.min(decisions.length, room)} de plus</Link>}
    </>
    );
  };
  const timeline = o.activeSites.slice(0, 8).map((s) => ({ id: s.id, name: s.name, detail: s.city ?? s.reference, href: `/sites/${s.id}`, start: s.startDate, end: s.endDate, progress: s.progress, late: isLate(s.id), note: lateDays.get(s.id) ? `${s.progress} %, ${lateDays.get(s.id)} j de retard prévus` : s.startDate && s.startDate > today ? `Débute le ${dateFr(s.startDate, { day: "numeric", month: "short" })}` : undefined }));
  const activity = series ? [{ key: "inv", label: "Facturé HT", color: PALETTE.revenue }, { key: "exp", label: "Dépenses HT", color: PALETTE.expenses }] : [];
  const cell = "block px-4 py-3";
  const quiet = "press inline-flex items-center gap-1.5 rounded-lg border border-line-2 bg-paper px-3 py-1.5 text-[13px] font-medium hover:bg-soft";

  return (
    <>
      <HomeHero
        greeting={hour >= 18 ? "Bonsoir" : "Bonjour"}
        name={ctx.userName.split(" ")[0]}
        date={dateFr(o.date, { weekday: "long", day: "numeric", month: "long" })}
        brief={brief.length ? brief : "Rien d'urgent pour l'instant."}
        quote={can(ctx, "quotes.write")}
        view3d={canPlans ? (plan ? `${planHref}?vue=3d` : planHref) : undefined}
      />

      {voice && <VoiceCommand {...voice} />}

      {setup && setup.done < setup.total && (
        <Link href="/setup" className="card mb-4 flex items-center gap-3 px-4 py-3 text-sm hover:bg-soft">
          <span className="min-w-0 flex-1"><span className="font-medium">Terminer la configuration</span> · {setup.done}/{setup.total} étapes</span>
          <Progress value={(setup.done / setup.total) * 100} className="hidden w-28 sm:block" label="Configuration" />
          <span className="font-medium text-accent">Continuer</span>
        </Link>
      )}

      {/* ---------- Téléphone : synthèse, puis ce qui vient d'arriver ---------- */}
      <div className="space-y-4 md:hidden">
        {mySite && (
          <section className="card p-4">
            <p className="text-[13px] text-ink-2">Votre chantier</p>
            <Link href={`/sites/${mySite.id}`} className="mt-0.5 block text-xl font-semibold leading-tight">{mySite.name}</Link>
            <p className="mt-0.5 text-sm text-ink-2">{[mySite.address, mySite.city].filter(Boolean).join(", ") || mySite.reference}</p>
            <div className="mt-3 flex items-center gap-3 text-sm tabular-nums"><Progress value={mySite.progress} color={isLate(mySite.id) ? PALETTE.danger : undefined} className="flex-1" />{mySite.progress} %</div>
            <div className="mt-3.5 flex gap-2 [&>*]:flex-1">
              {can(ctx, "time.write") && (clock ? (
                <Link href="/time" className="press flex h-13 items-center justify-center gap-2 rounded-xl bg-ink font-semibold text-on-ink"><Clock size={19} aria-hidden />Depuis {parisParts(clock.entry.startedAt).time}</Link>
              ) : (
                <ActionForm action={clockInAction} hideSubmit className="[&>div:last-child]:mt-0">
                  <input type="hidden" name="siteId" value={mySite.id} />
                  <button className="press flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-ink font-semibold text-on-ink"><Clock size={19} aria-hidden />Je suis arrivé</button>
                </ActionForm>
              ))}
              {mySite.address && <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent([mySite.address, mySite.postalCode, mySite.city].filter(Boolean).join(" "))}`} target="_blank" rel="noopener noreferrer" className="press flex h-13 items-center justify-center gap-2 rounded-xl border border-line-2 font-semibold"><Navigation size={18} aria-hidden />Y aller</a>}
            </div>
          </section>
        )}

        {show("stats") && !mySite && (
          <section aria-label="Synthèse" className="card overflow-hidden [&_strong]:block [&_strong]:text-2xl [&_strong]:font-semibold [&_strong]:leading-tight [&_strong]:tracking-[-0.035em] [&_strong]:tabular-nums">
            {cur && series && (
              <Link href="/finance" className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
                <span><span className="text-[13px] text-ink-2">Facturé ce mois</span><strong className="text-[1.9rem]!"><Money>{euros0(cur.invoicedHtCents)}</Money></strong><Trend current={cur.invoicedHtCents} previous={prev?.invoicedHtCents ?? 0} /></span>
                <Sparkline values={series.map((m) => m.invoicedHtCents)} width={132} height={56} label="Facturé HT sur 6 mois" />
              </Link>
            )}
            <div className="grid grid-cols-2 divide-x divide-line">
              <Link href="/sites" className={cell}><span className="text-[13px] text-ink-2">Chantiers en cours</span><strong>{running.length}</strong><span className={`text-xs ${late.length ? "font-medium text-danger" : running.length ? "text-ok" : "text-muted"}`}>{late.length ? `${late.length} en retard` : running.length ? "dans les temps" : "aucun affecté"}</span></Link>
              {series ? (
                <Link href="/invoices?overdue=1" className={cell}><span className="text-[13px] text-ink-2">Impayés</span><strong className={unpaid ? "text-danger" : ""}><Money>{euros0(unpaid)}</Money></strong><span className="text-xs text-muted">{unpaid ? `depuis ${daysLate} jours` : "rien en retard"}</span></Link>
              ) : (
                <Link href="/planning" className={cell}><span className="text-[13px] text-ink-2">Tâches du jour</span><strong>{o.todayTasks.length}</strong><span className="text-xs text-muted">{overdueTasks ? `${overdueTasks} en retard` : "à jour"}</span></Link>
              )}
            </div>
            <div className="grid grid-cols-2 divide-x divide-line border-t border-line [&_strong]:text-lg!">
              <Link href="/planning/calendar" className={cell}><span className="text-[13px] text-ink-2">Prochain rendez-vous</span><strong>{nextAppt ? `${parisParts(nextAppt.a.startsAt).day === today ? "Aujourd'hui" : dateFr(parisParts(nextAppt.a.startsAt).day, { weekday: "short", day: "numeric" })}, ${parisParts(nextAppt.a.startsAt).time}` : "Aucun"}</strong><span className="block truncate text-xs text-muted">{nextAppt?.a.title ?? "dans les 7 jours"}</span></Link>
              <Link href={can(ctx, "team.read") ? "/team" : "/planning"} className={cell}><span className="text-[13px] text-ink-2">Équipe</span><strong>{o.absentToday.length ? `${o.absentToday.length} absent${o.absentToday.length > 1 ? "s" : ""}` : "Au complet"}</strong><span className="block truncate text-xs text-muted">{o.absentToday.map((a) => a.firstName).join(", ") || (o.availableWorkers.length ? `${o.availableWorkers.length} disponible${o.availableWorkers.length > 1 ? "s" : ""}` : "aujourd'hui")}</span></Link>
            </div>
          </section>
        )}

        {mySite && show("tasks") && (
          <Card title={`Mes tâches (${o.todayTasks.length})`} icon={null}>
            {o.todayTasks.length ? (
              <ul className="divide-y divide-line">
                {o.todayTasks.slice(0, 6).map((t) => (
                  <li key={t.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                    {can(ctx, "tasks.write") && (
                      <ActionForm action={setTaskStatusAction} hideSubmit className="shrink-0 [&>div:last-child]:mt-0"><input type="hidden" name="taskId" value={t.id} /><button name="status" value="done" aria-label={`Marquer « ${t.title} » comme faite`} className="press -m-2 flex h-11 w-11 items-center justify-center"><span className="h-6.5 w-6.5 rounded-lg border-2 border-muted" /></button></ActionForm>
                    )}
                    <span className="min-w-0 flex-1"><Link href={`/planning/tasks/${t.id}`} className="block font-semibold hover:underline">{t.title}</Link><span className={`text-[13px] ${t.dueDate && t.dueDate < today ? "text-danger" : "text-ink-2"}`}>à finir le {dateFr(t.dueDate, { day: "numeric", month: "long" })}</span></span>
                    {!can(ctx, "tasks.write") && <Badge tone={TASK_STATUS[t.status]?.tone}>{TASK_STATUS[t.status]?.label}</Badge>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-ink-2">Rien de prévu aujourd&apos;hui.</p>}
          </Card>
        )}

        {(mySite ? pending.length : toDecide) > 0 && <Card title={`À décider (${mySite ? pending.length : toDecide})`} icon={null}>{decisionList(mySite ? 0 : 3)}</Card>}

        <Card title="Notifications" icon={null} actions={<Link href="/notifications" className="text-[13px] text-muted">Tout voir</Link>}>
          {recent.length ? (
            <ul className="divide-y divide-line">
              {recent.map((n) => (
                <li key={n.id} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className="tile relative flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-[11px]"><LinkIcon href={n.link ?? ""} size={19} />{!n.readAt && <span role="img" aria-label="Non lu" className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-badge" />}</span>
                  <Link href={n.link ?? "/notifications"} className="min-w-0 flex-1"><span className="block text-sm font-semibold">{n.title}</span>{n.body && <span className="line-clamp-2 text-[13px] text-ink-2">{n.body}</span>}</Link>
                  <span className="shrink-0 text-xs text-muted">{parisParts(n.createdAt).day === today ? parisParts(n.createdAt).time : dateFr(n.createdAt, { day: "numeric", month: "short" })}</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-ink-2">Rien de nouveau.</p>}
        </Card>
      </div>

      {/* ---------- Ordinateur ---------- */}
      <div className="hidden space-y-4 md:block">
        {show("stats") && (
          <div className={`grid grid-cols-2 gap-4 ${series ? "lg:grid-cols-3 xl:grid-cols-5" : "lg:grid-cols-3"}`}>
            {cur && series && <Stat label="Facturé ce mois" value={euros0(cur.invoicedHtCents)} hint={prev ? `${euros0(prev.invoicedHtCents)} en ${monthLabel(prev.month)}` : undefined} visual={<MiniBars values={series.slice(-6).map((m) => m.invoicedHtCents)} label="Facturé des derniers mois" />} />}
            {month && <Stat label="Marge du mois" value={euros0(month.grossMarginOnInvoicedCents)} hint={month.invoicedHtCents > 0 ? <span className={month.grossMarginOnInvoicedCents < 0 ? "text-danger" : "text-ok"}>{Math.round((month.grossMarginOnInvoicedCents / month.invoicedHtCents) * 100)} % du facturé</span> : "rien de facturé"} />}
            {series && <Stat label="Impayés en retard" value={euros0(unpaid)} hint={unpaid ? <span className="text-danger">{o.unpaidInvoices.length} facture{o.unpaidInvoices.length > 1 ? "s" : ""}, {daysLate} jours</span> : "aucune facture"} />}
            <Stat label="Chantiers en cours" value={running.length} hint={late.length ? <span className="text-warn">{late.length} en retard</span> : running.length ? <span className="text-ok">dans les temps</span> : "aucun"} visual={running.length > 0 && <SiteDots late={late.length} total={running.length} />} />
            {o.waitingQuotes ? <Stat label="Devis en attente" value={euros0(o.waitingQuotes.htCents)} hint={o.waitingQuotes.n ? `${o.waitingQuotes.n} devis, ${o.waitingQuotes.clients} client${o.waitingQuotes.clients > 1 ? "s" : ""}` : "aucun devis envoyé"} /> : <Stat label="Tâches du jour" value={o.todayTasks.length} hint={overdueTasks ? <span className="text-danger">{overdueTasks} en retard</span> : "à jour"} />}
          </div>
        )}

        <div className="grid items-start gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {show("sites") && shown && canPlans && (
              <Card title={<span>{shown.name} en 3D {shown.city && <span className="ml-1.5 text-sm font-normal text-ink-2">{shown.city}</span>}</span>} actions={plan ? <Link href={`${planHref}?vue=3d`} className={quiet}><Maximize size={15} aria-hidden />Agrandir</Link> : can(ctx, "documents.write") && <Link href={planHref} className={quiet}><Pencil size={15} aria-hidden />Dessiner son plan</Link>}>
                <div className="relative h-[clamp(20rem,58vh,34rem)] overflow-hidden rounded-[14px] border border-line bg-soft">
                  <Site3D plan={plan && { id: plan.id, version: plan.version, data: plan.data }} name={shown.name} />
                </div>
                <div className="mt-3.5 flex items-center gap-4 text-sm tabular-nums"><b className="font-semibold">{shown.progress} % réalisé</b><Progress value={shown.progress} color={isLate(shown.id) ? PALETTE.danger : undefined} className="h-2! flex-1" /><span className="text-ink-2">{shown.endDate ? `Fin prévue le ${dateFr(shown.endDate, { day: "numeric", month: "long" })}` : "Fin à préciser"}</span></div>
              </Card>
            )}
            {show("finance") && series && (
              <Card title="Activité" icon={null} actions={
                <nav aria-label="Période" className="flex rounded-[11px] border border-line bg-canvas p-0.5 text-[13px]">
                  {[3, 6, 12].map((n) => <Link key={n} href={n === 6 ? "/" : `/?mois=${n}`} scroll={false} aria-current={n === months ? "true" : undefined} className={`rounded-md px-2.5 py-1 ${n === months ? "bg-accent-soft font-semibold" : "text-ink-2 hover:text-ink"}`}>{n === 12 ? "1 an" : `${n} mois`}</Link>)}
                </nav>
              }>
                <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                  <div><span className="text-3xl font-semibold tracking-[-0.035em] tabular-nums"><Money>{euros0(series.reduce((n, m) => n + m.invoicedHtCents, 0))}</Money></span> <span className="text-sm text-ink-2">facturés, {euros0(series.reduce((n, m) => n + m.expensesHtCents, 0))} dépensés</span></div>
                  <Legend series={activity} />
                </div>
                <AreaChart data={series.map((m) => ({ month: m.month, values: { inv: m.invoicedHtCents, exp: m.expensesHtCents } }))} series={activity} />
              </Card>
            )}
            {show("sites") && (
              <Card title="Chantiers" icon={null} actions={<Link href="/planning/gantt" className="text-[13px] text-muted hover:text-ink">Planning détaillé</Link>}>
                {timeline.some((t) => t.start || t.end) ? (
                  <><Timeline rows={timeline} today={today} /><p className="mt-3 text-xs text-muted">La partie pleine est le travail fait. En rouge, les chantiers qui finiront en retard au rythme actuel.</p></>
                ) : <Empty>{o.activeSites.length ? "Donnez des dates à vos chantiers pour les voir ici." : "Aucun chantier actif."}</Empty>}
              </Card>
            )}
            {show("tasks") && (
              <Card title={`Tâches du jour (${o.todayTasks.length})`} icon={null} actions={<Link href="/planning" className="text-[13px] text-muted hover:text-ink">Planning</Link>}>
                {o.todayTasks.length ? (
                  <ul className="divide-y divide-line">
                    {o.todayTasks.slice(0, 8).map((t) => (
                      <li key={t.id} className="flex items-center gap-3 py-2 text-sm first:pt-0 last:pb-0">
                        <span className="min-w-0 flex-1"><Link href={`/planning/tasks/${t.id}`} className="font-semibold hover:underline">{t.title}</Link> <span className="text-ink-2">· {t.siteName ?? "Hors chantier"}</span></span>
                        <span className={`text-[13px] tabular-nums ${t.dueDate && t.dueDate < today ? "font-medium text-danger" : "text-ink-2"}`}>{dateFr(t.dueDate, { day: "numeric", month: "short" })}</span>
                        <Badge tone={TASK_STATUS[t.status]?.tone}>{TASK_STATUS[t.status]?.label}</Badge>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-ink-2">Rien de prévu aujourd&apos;hui.</p>}
              </Card>
            )}
          </div>

          <div className="space-y-4">
            <Card title={canAsk ? "Assistant" : "À décider"} count={toDecide || undefined} icon={null} actions={canAsk && <Link href="/assistant" className="text-[13px] text-muted hover:text-ink">Ouvrir</Link>}>
              <p className="flex items-center gap-3 border-b border-line pb-3.5 text-sm"><span aria-hidden className="tile flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"><Sparkles size={19} /></span><span><b className="block font-semibold">{toDecide ? `${toDecide} décision${toDecide > 1 ? "s vous attendent" : " vous attend"}` : "Rien n'attend votre décision"}</b><span className="text-ink-2">{toDecide ? "Les plus urgentes d'abord." : "Tout est à jour."}</span></span></p>
              {toDecide > 0 && <div className="pt-1">{decisionList(5)}</div>}
              {canAsk && <AskBar placeholder="Posez une question" className="mt-4" />}
            </Card>
            {show("appointments") && appts.length > 0 && (
              <Card title="Prochains rendez-vous" icon={null} actions={<Link href="/planning/calendar" className="text-[13px] text-muted hover:text-ink">Calendrier</Link>}>
                <ul className="divide-y divide-line text-sm">
                  {appts.slice(0, 5).map(({ a, siteName }) => (
                    <li key={a.id} className="flex gap-3 py-2 first:pt-0 last:pb-0"><span className="w-20 shrink-0 text-ink-2">{dateFr(parisParts(a.startsAt).day, { weekday: "short", day: "numeric" })}<span className="block text-xs">{parisParts(a.startsAt).time}</span></span><span className="min-w-0"><span className="font-semibold">{a.title}</span>{siteName && <span className="block text-[13px] text-ink-2">{siteName}</span>}</span></li>
                  ))}
                </ul>
              </Card>
            )}
            {show("teams") && can(ctx, "team.read") && (
              <Card title="Équipe aujourd'hui" icon={null} actions={<Link href="/planning/load" className="text-[13px] text-muted hover:text-ink">Charge</Link>}>
                {team.size + away.length + free.length ? (
                  <ul className="divide-y divide-line text-sm">
                    {[...team.values()].slice(0, 8).map((w) => (
                      <li key={w.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                        <Avatar name={w.name} size={34} />
                        <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{w.name}</span><span className="block truncate text-[13px] text-ink-2">{w.site ?? "Hors chantier"}</span></span>
                        <span className="w-20 text-right tabular-nums">{Math.floor(Math.round(w.hours * 60) / 60)} h {String(Math.round(w.hours * 60) % 60).padStart(2, "0")}<Progress value={(w.hours / 8) * 100} color={PALETTE.revenue} className="mt-1.5 h-1! w-full" label={w.open ? "Journée en cours" : "Journée terminée"} /></span>
                      </li>
                    ))}
                    {[...away, ...free.slice(0, 6)].map((w) => <li key={w.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"><Avatar name={w.name} size={34} /><span className="flex-1 font-semibold">{w.name}</span><Badge tone={w.off ? "red" : "gray"}>{w.off ? "Absent" : "Sans chantier"}</Badge></li>)}
                  </ul>
                ) : <p className="text-sm text-ink-2">Personne n&apos;a pointé pour l&apos;instant.</p>}
              </Card>
            )}
            {show("automations") && auto && (
              <Card title="Fait pour vous cette semaine" icon={null} actions={<Link href="/automations" className="text-[13px] text-muted hover:text-ink">Voir</Link>}>
                <p className="text-sm text-ink-2"><b className="font-semibold text-ink">{auto.runsDone + auto.alerts + auto.agentTasks + auto.other}</b> actions automatiques{auto.toApprove > 0 && <>, <b className="font-semibold text-warn">{auto.toApprove} à valider</b></>}</p>
                {auto.recent.length > 0 && <ul className="mt-2 space-y-1 text-[13px]">{auto.recent.slice(0, 3).map((r) => <li key={r.id} className="flex gap-2"><span className="min-w-0 flex-1 truncate">{r.name}</span><span className="text-muted">{dateTimeFr(r.createdAt)}</span></li>)}</ul>}
              </Card>
            )}
            {show("agents") && o.aiActivity.length > 0 && (
              <Card title="Activité des agents IA" icon={null}>
                <ul className="space-y-1 text-[13px]">{o.aiActivity.slice(0, 5).map((a) => <li key={a.id} className="flex gap-2"><span className="min-w-0 flex-1 truncate">{actionLabel(a.action)}</span><span className="text-muted">{dateTimeFr(a.createdAt)}</span></li>)}</ul>
              </Card>
            )}
          </div>
        </div>
      </div>

      <details className="mt-6 hidden text-sm md:block">
        <summary className="cursor-pointer text-muted">Personnaliser ce tableau de bord</summary>
        <ActionForm action={saveDashboardLayoutAction} className="mt-3 grid gap-2 sm:grid-cols-3">
          {DASHBOARD_WIDGETS.map((w) => (
            <label key={w.key} className="flex items-center gap-2">
              <input type="checkbox" name="widgets" value={w.key} defaultChecked={show(w.key)} /> {w.label}
            </label>
          ))}
        </ActionForm>
      </details>
    </>
  );
}
