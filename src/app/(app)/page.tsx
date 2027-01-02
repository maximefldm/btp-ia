import { redirect } from "next/navigation";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { overview, recentNotifications } from "@/server/services/dashboard";
import { onboardingStatus } from "@/server/services/onboarding";
import { getProvider } from "@/server/ai/providers";
import { can, canScan } from "@/server/permissions";
import { Avatar, Badge, Card, Empty, Money } from "@/components/ui";
import { Decisions, HomeHero, type HomeDecision } from "@/components/home-hero";
import { VoiceCommand } from "@/components/voice-command";
import { siteForecasts } from "@/server/services/forecast";
import { currentEntry, hoursOf, listTime } from "@/server/services/time";
import { clockInAction } from "@/app/_actions/time";
import { setTaskStatusAction } from "@/app/_actions/core";
import { ActionForm } from "@/components/action-form";
import { DASHBOARD_WIDGETS } from "@/server/services/accounts";
import { listAppointments, parisParts } from "@/server/services/appointments";
import { monthlySeries, periodSummary } from "@/server/services/finance";
import { PALETTE, Progress, Timeline } from "@/components/charts";
import { Check, Clock, Maximize, Navigation, Pencil } from "lucide-react";
import { LinkIcon } from "@/components/nav";
import { Site3D } from "@/components/site-3d";
import { sitePlan } from "@/server/services/drawings";
import { grantOf } from "@/server/permissions";
import { saveDashboardLayoutAction } from "@/app/_actions/admin";
import { siteCovers } from "@/server/services/documents";
import { photoFor } from "@/lib/modules";
import { TASK_STATUS, dateFr, euros0 } from "@/lib/format";
import { openNudge } from "@/server/services/nudges";
import { autoActivity } from "@/server/services/automations";

export const metadata = { title: "Accueil" };

const NUMBERS = ["", "Un", "Deux", "Trois", "Quatre", "Cinq", "Six", "Sept", "Huit", "Neuf", "Dix"];

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ chantier?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { chantier } = await searchParams;
  const hidden = new Set(ctx.dashboardHidden ?? []);
  const show = (k: string) => !hidden.has(k);
  const today = parisParts(new Date()).day;
  const in7 = new Date(Date.parse(`${today}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 8)}01`;
  const fullFinance = grantOf(ctx, "finance.read")?.scope === "all";
  const [o, setup, appts, month, series, auto, forecasts, recent, clock, todayTime, nudge] = await Promise.all([
    overview(ctx),
    can(ctx, "admin.settings") && !ctx.settings.onboarding?.completed ? onboardingStatus(ctx) : Promise.resolve(null),
    show("appointments") && can(ctx, "tasks.read") ? listAppointments(ctx, { from: today, to: in7 }) : Promise.resolve([]),
    show("finance") && fullFinance ? periodSummary(ctx, monthStart, today).catch(() => null) : Promise.resolve(null),
    fullFinance ? monthlySeries(ctx, 1).catch(() => null) : Promise.resolve(null),
    show("automations") && can(ctx, "automations.read") ? autoActivity(ctx, 7).catch(() => null) : Promise.resolve(null),
    can(ctx, "sites.read") ? siteForecasts(ctx) : Promise.resolve([]),
    recentNotifications(ctx),
    can(ctx, "time.write") ? currentEntry(ctx) : Promise.resolve(null),
    show("teams") && can(ctx, "team.read") && can(ctx, "time.read") ? listTime(ctx, { from: today, to: today }) : Promise.resolve([]),
    can(ctx, "admin.settings") && can(ctx, "ai.use") ? openNudge(ctx).catch(() => null) : Promise.resolve(null),
  ]);
  const cur = series?.at(-1);
  const hour = Number(parisParts(new Date()).time.slice(0, 2));
  const canAsk = can(ctx, "ai.use");

  // Un chantier est en retard s'il l'est déjà, ou si son rythme actuel le fait finir après la date prévue.
  const lateDays = new Map(forecasts.filter((f) => ["late", "both"].includes(f.risk)).map((f) => [f.siteId, f.lateDays]));
  const isLate = (id: string) => lateDays.has(id) || o.lateSites.some((s) => s.id === id);
  const running = o.activeSites.filter((s) => s.status !== "paused");
  const late = running.filter((s) => isLate(s.id));
  const unpaid = o.unpaidInvoices.reduce((n, i) => n + i.remaining, 0);
  const lateOf = (d: string) => { const n = Math.round((Date.parse(today) - Date.parse(d)) / 86_400_000); return `${n} jour${n > 1 ? "s" : ""}`; };
  const overdueTasks = o.todayTasks.filter((t) => t.dueDate && t.dueDate < today).length;
  const mySite = ctx.workerId && !fullFinance ? (running.find((s) => s.status !== "planned" && (!s.startDate || s.startDate <= today) && (!s.endDate || s.endDate >= today)) ?? running[0]) : undefined;
  const nextAppt = appts[0];

  // Vue 3D : le chantier choisi en haut de page, sinon le premier en cours. Son plan s'il existe, sinon une image d'exemple.
  const shown = o.activeSites.find((s) => s.id === chantier) ?? running.find((s) => s.status !== "planned") ?? running[0];
  const canPlans = ctx.role !== "subcontractor" && can(ctx, "documents.read");
  const [plan, covers] = await Promise.all([
    shown && canPlans && show("sites") ? sitePlan(ctx, shown.id).catch(() => undefined) : undefined,
    siteCovers(ctx, o.activeSites.map((s) => s.id)).catch(() => new Map<string, string>()),
  ]);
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

  const siteOf = (id?: string | null) => o.activeSites.find((s) => s.id === id);
  // La photo du chantier s'il en a une, sinon une illustration choisie d'après ses mots.
  const cover = (id?: string | null, ...words: (string | null | undefined)[]) => (id && covers.get(id)) || photoFor(siteOf(id)?.name, ...words);

  const ready = canAsk && !!getProvider();
  const decisions: HomeDecision[] = [
    ...(show("alerts") ? o.alerts.filter((a) => a.severity <= 2).map((a) => ({ key: a.id, tone: a.severity === 1 ? ("red" as const) : ("amber" as const), name: siteOf(a.siteId)?.name ?? ctx.companyName, photo: cover(a.siteId, a.title), title: a.title, detail: a.body, ask: ready ? a.suggestion?.text : undefined, label: ready && a.suggestion?.text ? "Trouver une solution" : a.siteId ? "Voir le chantier" : "Voir", href: a.siteId ? `/sites/${a.siteId}` : "/a-surveiller" })) : []),
    ...(show("invoices") ? o.unpaidInvoices.map((i) => ({ key: i.id, tone: "red" as const, name: i.clientName ?? i.siteName ?? `Facture ${i.number}`, photo: cover(i.siteId, i.siteName), title: `${euros0(i.remaining)} en retard de ${lateOf(i.dueDate)}`, detail: `Facture ${i.number}, à payer avant le ${dateFr(i.dueDate, { day: "numeric", month: "long" })}`, ask: ready ? `Prépare la relance de la facture ${i.number}${i.clientName ? ` de ${i.clientName}` : ""}.` : undefined, label: ready ? "Préparer la relance" : "Relancer", href: `/invoices/${i.id}` })) : []),
    ...(show("orders") && can(ctx, "stock.write") ? o.pendingOrders.filter((p) => p.status === "requested" || p.status === "approved" || (p.expectedDate && p.expectedDate < o.date)).map((p) => ({ key: p.id, tone: "amber" as const, name: `Commande ${p.number}`, photo: "/site-artisan/briques-p.webp", title: p.status === "requested" ? "Une commande à valider" : p.status === "approved" ? "Une commande à passer" : "Une livraison en retard", detail: p.status === "requested" ? "Elle attend votre accord." : p.status === "approved" ? "Validée, à envoyer au fournisseur." : `Elle était attendue le ${dateFr(p.expectedDate)}.`, href: `/purchases/${p.id}`, label: "Ouvrir la commande" })) : []),
    ...(show("quotes") ? o.quotesToFollow.map((q) => ({ key: q.id, tone: "amber" as const, name: q.clientName ?? q.title, photo: cover(null, q.title), title: `Devis de ${euros0(q.totalHtCents)} sans réponse`, detail: q.title, ask: ready ? `Prépare la relance du devis ${q.number}${q.clientName ? ` de ${q.clientName}` : ""}.` : undefined, label: ready ? "Préparer la relance" : "Relancer", href: `/quotes/${q.id}` })) : []),
  ];
  // Message que l'assistant a écrit de lui-même, pas encore ouvert.
  const tip: HomeDecision[] = nudge ? [{ key: nudge.id, tone: "amber", name: "Votre assistant vous a écrit", photo: cover(null, "bureau", nudge.title), title: nudge.title, detail: nudge.body, href: nudge.link!, label: "Lire et répondre" }] : [];
  const pending: HomeDecision[] = show("decisions") ? o.pendingActions.map((p) => ({ key: p.id, tone: "amber", name: "Préparé par l'assistant", photo: cover(typeof p.input.siteId === "string" ? p.input.siteId : null, p.summary), title: p.summary, pending: p.id })) : [];
  // Un ouvrier ne voit que ce qu'on lui a préparé ; les alertes sont sur les pages des chantiers.
  const toDecide = mySite ? pending : [...decisions.filter((d) => d.tone === "red"), ...pending, ...tip, ...decisions.filter((d) => d.tone === "amber")];

  const brief = (
    <>
      {running.length > 0 && !mySite && (late.length === 0 ? "Vos chantiers avancent bien. " : late.length === running.length ? "Vos chantiers prennent du retard. " : `${NUMBERS[late.length] ?? late.length} chantier${late.length > 1 ? "s prennent" : " prend"} du retard. `)}
      {toDecide.length > 0 ? <><b>{toDecide.length === 1 ? "Une décision vous attend" : `${NUMBERS[toDecide.length] ?? toDecide.length} décisions vous attendent`}</b>.</> : mySite ? "Bonne journée." : "Rien n'attend votre décision."}
    </>
  );
  const timeline = o.activeSites.slice(0, 8).map((s) => ({ id: s.id, name: s.name, detail: s.city ?? s.reference, href: `/sites/${s.id}`, start: s.startDate, end: s.endDate, progress: s.progress, late: isLate(s.id), note: lateDays.get(s.id) ? `${s.progress} %, ${lateDays.get(s.id)} j de retard prévus` : s.startDate && s.startDate > today ? `Débute le ${dateFr(s.startDate, { day: "numeric", month: "short" })}` : undefined }));
  const quiet = "press inline-flex items-center gap-1.5 rounded-lg border border-line-2 bg-paper px-3 py-1.5 text-[13px] font-medium hover:bg-soft";

  const figures: { label: string; value: React.ReactNode; note: string; tone?: string; href: string }[] = [
    ...(cur ? [{ label: `Facturé en ${dateFr(today, { month: "long" })}`, value: <Money>{euros0(cur.invoicedHtCents)}</Money>, note: month && month.invoicedHtCents > 0 ? `${euros0(month.grossMarginOnInvoicedCents)} de marge` : "hors taxes", tone: month && month.invoicedHtCents > 0 ? (month.grossMarginOnInvoicedCents < 0 ? "text-danger" : "text-ok") : undefined, href: "/finance" }] : []),
    ...(series ? [{ label: "Impayés", value: <Money>{euros0(unpaid)}</Money>, note: unpaid ? `${o.unpaidInvoices.length} facture${o.unpaidInvoices.length > 1 ? "s" : ""} en retard` : "rien en retard", tone: unpaid ? "text-danger" : "text-ok", href: "/invoices?overdue=1" }] : []),
    ...(can(ctx, "sites.read") ? [{ label: "Chantiers en cours", value: running.length, note: late.length ? `${late.length} en retard` : running.length ? "dans les temps" : "aucun pour l'instant", tone: late.length ? "text-warn" : running.length ? "text-ok" : undefined, href: "/sites" }] : []),
    nextAppt
      ? { label: `${parisParts(nextAppt.a.startsAt).day === today ? "Aujourd'hui" : dateFr(parisParts(nextAppt.a.startsAt).day, { weekday: "long", day: "numeric" })}, ${parisParts(nextAppt.a.startsAt).time}`, value: nextAppt.a.title, note: nextAppt.siteName ?? "Prochain rendez-vous", href: "/planning/calendar" }
      : { label: "Tâches du jour", value: o.todayTasks.length, note: overdueTasks ? `${overdueTasks} en retard` : "à jour", tone: overdueTasks ? "text-danger" : "text-ok", href: "/planning" },
  ];
  const autoCount = auto ? auto.runsDone + auto.alerts + auto.agentTasks + auto.other : 0;
  // Ce que l'application a fait toute seule, en mots simples.
  const did = auto ? ([[auto.alerts, "alerte repérée", "alertes repérées"], [auto.runsDone, "automatisation menée au bout", "automatisations menées au bout"], [auto.agentTasks, "travail de l'assistant terminé", "travaux de l'assistant terminés"], [auto.other, "relance ou message traité", "relances et messages traités"]] as const).filter(([n]) => n > 0) : [];
  const done = autoCount > 0 && auto && !mySite && (
    <Card title="Fait pour vous cette semaine" icon={null} actions={<Link href="/automations" className="text-[13px] text-ink-2 hover:text-ink">Tout voir</Link>}>
      <ul className="space-y-2.5">
        {did.map(([n, one, many]) => <li key={one} className="flex items-center gap-3"><span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"><Check size={16} /></span><span><b className="font-semibold tabular-nums">{n}</b> {n > 1 ? many : one}</span></li>)}
      </ul>
      {auto.toApprove > 0 && <Link href="/automations" className="press mt-4 flex h-11 items-center justify-center rounded-xl bg-brand font-semibold text-brand-ink">{auto.toApprove} à valider</Link>}
    </Card>
  );

  return (
    <>
      <HomeHero
        greeting={hour >= 18 ? "Bonsoir" : "Bonjour"}
        name={ctx.userName.split(" ")[0]}
        brief={brief}
        assistant={canAsk}
        can={[can(ctx, "quotes.write") && "quotes", can(ctx, "sites.write") && "sites", can(ctx, "tasks.write") && can(ctx, "team.read") && "team", can(ctx, "invoices.read") && can(ctx, "clients.read") && "money", mySite && can(ctx, "messaging.write") && can(ctx, "time.write") && "field"].filter((x) => !!x) as string[]}
      />

      {canAsk && <VoiceCommand scan={canScan(ctx)} />}

      {setup && setup.done < setup.total && (
        <Link href={ctx.settings.guide?.finished ? "/setup?vue=liste" : "/decouvrir"} className="card mb-4 flex items-center gap-3 px-4 py-3 text-sm hover:bg-soft md:mx-auto md:mb-8 md:max-w-[60rem]">
          <span className="min-w-0 flex-1"><span className="font-medium">Terminer la configuration</span> · {setup.done}/{setup.total} étapes</span>
          <Progress value={(setup.done / setup.total) * 100} className="hidden w-28 sm:block" label="Configuration" />
          <span className="font-medium text-accent">Continuer</span>
        </Link>
      )}

      <div className="md:hidden">
        {mySite && (
          <section className="card mb-4 overflow-hidden">
            <Link href={`/sites/${mySite.id}`} className="photo relative block h-40">
              {/* eslint-disable-next-line @next/next/no-img-element -- photo du chantier, servie après contrôle des droits. */}
              <img src={cover(mySite.id)} alt="" className="h-full w-full object-cover" />
              <span className="absolute inset-x-4 bottom-3 z-1 text-white"><span className="block text-sm">Votre chantier</span><span className="block text-xl font-semibold leading-tight">{mySite.name}</span></span>
            </Link>
            <div className="p-4">
            <p className="text-sm text-ink-2">{[mySite.address, mySite.city].filter(Boolean).join(", ") || mySite.reference}</p>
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

      </div>

      <div className="md:mx-auto md:max-w-[60rem]">
        {toDecide.length > 0 && <Decisions items={toDecide.slice(0, 9)} total={Math.min(toDecide.length, 9)} />}
        {show("stats") && !mySite && figures.length > 0 && (
          <section aria-label="En bref" className="figures card mb-4 grid grid-cols-2 overflow-hidden md:mb-14 lg:grid-cols-4">
            {figures.map((f) => (
              <Link key={f.label} href={f.href} className="press min-w-0 px-4 py-3.5 hover:bg-soft md:px-6 md:py-5">
                <span className="block truncate text-[13px] text-ink-2 md:text-[15px]">{f.label}</span>
                <strong className="mt-0.5 block truncate text-2xl font-semibold leading-tight tracking-[-0.035em] tabular-nums md:text-[1.9rem]">{f.value}</strong>
                <span className={`mt-0.5 block truncate text-[13px] md:text-[15px] ${f.tone ?? "text-ink-2"}`}>{f.note}</span>
              </Link>
            ))}
          </section>
        )}
      </div>

      <div className="space-y-4 pb-28 md:hidden">
        {done}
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

      {/* ---------- Ordinateur : la journée en détail ---------- */}
      <div className="hidden md:block">
        <div className="grid items-start gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            {show("sites") && shown && canPlans && (
              <Card title={<span>{shown.name} en 3D {shown.city && <span className="ml-1.5 text-sm font-normal text-ink-2">{shown.city}</span>}</span>} actions={plan ? <Link href={`${planHref}?vue=3d`} className={quiet}><Maximize size={15} aria-hidden />Agrandir</Link> : can(ctx, "documents.write") && <Link href={planHref} className={quiet}><Pencil size={15} aria-hidden />Dessiner son plan</Link>}>
                {running.length > 1 && (
                  <nav aria-label="Chantier affiché" className="module-tabs -mt-1 mb-3.5 flex gap-2 overflow-x-auto text-sm">
                    {running.slice(0, 6).map((s) => <Link key={s.id} href={`/?chantier=${s.id}`} scroll={false} aria-current={s.id === shown.id || undefined} className={`press shrink-0 rounded-xl border px-3 py-1.5 font-medium ${s.id === shown.id ? "border-accent bg-accent-soft" : "border-line-2 text-ink-2 hover:text-ink"}`}>{s.name}</Link>)}
                  </nav>
                )}
                <div className="relative h-[clamp(20rem,58vh,34rem)] overflow-hidden rounded-[14px] border border-line bg-soft">
                  <Site3D plan={plan && { id: plan.id, version: plan.version, data: plan.data }} name={shown.name} />
                </div>
                <div className="mt-3.5 flex items-center gap-4 text-sm tabular-nums"><b className="font-semibold">{shown.progress} % réalisé</b><Progress value={shown.progress} color={isLate(shown.id) ? PALETTE.danger : undefined} className="h-2! flex-1" /><span className="text-ink-2">{shown.endDate ? `Fin prévue le ${dateFr(shown.endDate, { day: "numeric", month: "long" })}` : "Fin à préciser"}</span></div>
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
            {done}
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
