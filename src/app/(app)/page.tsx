import { redirect } from "next/navigation";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { overview } from "@/server/services/dashboard";
import { onboardingStatus } from "@/server/services/onboarding";
import { getProvider } from "@/server/ai/providers";
import { speechConfigured } from "@/server/ai/speech";
import { trustGroups } from "@/server/ai/executor";
import { can } from "@/server/permissions";
import { Avatar, Badge, Card, Empty, Stat } from "@/components/ui";
import { HomeHero } from "@/components/home-hero";
import { ActionForm } from "@/components/action-form";
import { DASHBOARD_WIDGETS, myPreferences } from "@/server/services/accounts";
import { listAppointments, parisParts } from "@/server/services/appointments";
import { monthlySeries, periodSummary } from "@/server/services/finance";
import { Gauge, MonthBars, PALETTE, Progress, Sparkline, Trend, siteColor } from "@/components/charts";
import { AlertTriangle, CircleDollarSign, HardHat, ListTodo, Wallet } from "lucide-react";
import { grantOf } from "@/server/permissions";
import { saveDashboardLayoutAction } from "@/app/_actions/admin";
import { PendingAction } from "@/components/pending-actions";
import { SITE_STATUS, TASK_STATUS, actionLabel, dateFr, datesFr, dateTimeFr, euros } from "@/lib/format";
import { autoActivity } from "@/server/services/automations";

export const metadata = { title: "Centre de contrôle" };

export default async function Dashboard() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const prefs = await myPreferences(ctx);
  const hidden = new Set(prefs.dashboardHidden ?? []);
  const show = (k: string) => !hidden.has(k);
  const today = parisParts(new Date()).day;
  const in7 = new Date(Date.parse(`${today}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 8)}01`;
  const fullFinance = grantOf(ctx, "finance.read")?.scope === "all";
  const [o, setup, appts, month, series, auto] = await Promise.all([
    overview(ctx),
    can(ctx, "admin.settings") && !ctx.settings.onboarding?.completed ? onboardingStatus(ctx) : Promise.resolve(null),
    show("appointments") && can(ctx, "tasks.read") ? listAppointments(ctx, { from: today, to: in7 }) : Promise.resolve([]),
    show("finance") && fullFinance ? periodSummary(ctx, monthStart, today).catch(() => null) : Promise.resolve(null),
    fullFinance ? monthlySeries(ctx, 6).catch(() => null) : Promise.resolve(null),
    show("automations") && can(ctx, "automations.read") ? autoActivity(ctx, 7).catch(() => null) : Promise.resolve(null),
  ]);
  const inv = series?.map((m) => m.invoicedHtCents) ?? [];
  const cur = series?.at(-1);
  const prev = series?.at(-2);
  const urgent = o.alerts.filter((a) => a.severity === 1);
  return (
    <>
      <HomeHero
        greeting={Number(parisParts(new Date()).time.slice(0, 2)) >= 18 ? "Bonsoir" : "Bonjour"}
        name={ctx.userName.split(" ")[0]}
        date={dateFr(o.date, { weekday: "long", day: "numeric", month: "long" })}
        ai={can(ctx, "ai.use")}
        voice={{ ready: !!getProvider(), server: speechConfigured(), leader: ctx.role === "owner", confidence: { groups: trustGroups(ctx), trust: ctx.trust } }}
        questions={can(ctx, "finance.read") ? ["Quels chantiers sont en retard ?", "Quelles factures relancer ?", "Résume ma journée"] : ["Quelles sont mes tâches du jour ?", "Signaler un problème sur un chantier", "Il me manque du matériel"]}
        links={[
          ...(can(ctx, "quotes.write") ? [{ href: "/quotes/new", label: "Nouveau devis" }] : []),
          ...(can(ctx, "sites.write") ? [{ href: "/sites/new", label: "Nouveau chantier" }] : []),
          ...(can(ctx, "tasks.read") ? [{ href: "/planning", label: "Planning" }] : []),
          ...(ctx.role !== "subcontractor" && can(ctx, "documents.read") ? [{ href: "/sites/drawings", label: "Plans et 3D" }] : []),
        ]}
      />

      {setup && setup.done < setup.total && (
        <Link href="/setup" className="mb-4 flex items-center gap-3 card px-4 py-3 text-sm hover:bg-soft">
          <span className="flex-1">
            <span className="font-medium">Terminer la configuration</span> · {setup.done}/{setup.total} étapes. L&apos;assistant peut s&apos;en charger avec vous.
          </span>
          <span className="font-semibold">Continuer →</span>
        </Link>
      )}

      {show("decisions") && o.pendingActions.length > 0 && (
        <Card title={`Décisions à prendre (${o.pendingActions.length})`} className="mb-4 border-[#f3e1bf]">
          <div className="divide-y divide-line">
            {o.pendingActions.map((p) => (
              <PendingAction key={p.id} id={p.id} summary={p.summary} agent={p.agent} />
            ))}
          </div>
        </Card>
      )}

      {show("stats") && <div className={`stats mb-4 grid-cols-2 max-lg:[&>:last-child:nth-child(odd)]:col-span-2 ${series ? "lg:grid-cols-3 xl:grid-cols-5" : "lg:grid-cols-4"}`}>
        {series && cur && (
          <Stat label="Facturé ce mois" icon={<CircleDollarSign size={17} aria-hidden />} value={euros(cur.invoicedHtCents)} visual={<Sparkline values={inv} label="Facturé HT sur 6 mois" />} hint={<Trend current={cur.invoicedHtCents} previous={prev?.invoicedHtCents ?? 0} />} />
        )}
        <Stat label="Chantiers actifs" icon={<HardHat size={17} aria-hidden />} value={o.activeSites.length} hint={o.lateSites.length ? <span className="text-danger">{o.lateSites.length} en retard</span> : <span className="text-ok">aucun retard</span>} />
        <Stat label="Tâches du jour" icon={<ListTodo size={17} aria-hidden />} value={o.todayTasks.length} visual={o.todayTasks.length ? <Progress className="w-16" value={(o.todayTasks.filter((t) => t.status === "done" || t.status === "validated").length / o.todayTasks.length) * 100} color={PALETTE.ok} label="Tâches du jour terminées" /> : undefined} hint={`${o.todayTasks.filter((t) => t.status === "blocked").length} bloquée(s)`} />
        <Stat label="Alertes urgentes" icon={<AlertTriangle size={17} aria-hidden />} value={urgent.length} tone={urgent.length ? "danger" : "ok"} />
        <Stat label="Impayés en retard" icon={<Wallet size={17} aria-hidden />} value={o.unpaidInvoices.length ? euros(o.unpaidInvoices.reduce((s, i) => s + i.remaining, 0)) : "0"} tone={o.unpaidInvoices.length ? "danger" : undefined} hint={`${o.unpaidInvoices.length} facture(s)`} />
      </div>}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
        {show("alerts") && <Card title="Alertes">
          {o.alerts.length ? (
            <ul className="divide-y divide-line">
              {o.alerts.map((a) => (
                <li key={a.id} className="flex items-start gap-3 py-2.5">
                  <Badge tone={a.severity === 1 ? "red" : a.severity === 2 ? "amber" : "gray"}>{a.severity === 1 ? "Urgent" : a.severity === 2 ? "Important" : "Info"}</Badge>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{a.title}</div>
                    {a.body && <div className="text-[13px] text-ink-2">{a.body}</div>}
                    {a.suggestion?.text && <div className="mt-1.5 border-l-2 border-brand pl-2.5 text-[13px]">{a.suggestion.text}</div>}
                  </div>
                  {a.siteId && (
                    <Link href={`/sites/${a.siteId}`} className="text-xs text-muted hover:text-ink">
                      Chantier →
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Aucune alerte ouverte.</Empty>
          )}
        </Card>}
        {show("sites") && <Card title="Chantiers en cours" actions={<Link href="/sites" className="text-xs text-muted hover:text-ink">Tout voir</Link>}>
          {o.activeSites.length ? (
            <ul className="divide-y divide-line">
              {o.activeSites.slice(0, 10).map((s) => (
                <li key={s.id}>
                  <Link href={`/sites/${s.id}`} className="flex items-center gap-3 py-2.5 hover:bg-soft">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{s.name}</div>
                      <div className="text-[13px] text-ink-2">
                        {s.reference} · {s.city ?? "—"} · {datesFr(s.startDate, s.endDate)}
                      </div>
                    </div>
                    <span className="hidden items-center gap-1.5 whitespace-nowrap text-xs tabular-nums text-muted sm:flex">
                      <Progress value={s.progress} color={siteColor(s)} />
                      {s.progress} %
                    </span>
                    <Badge tone={SITE_STATUS[s.status]?.tone}>{SITE_STATUS[s.status]?.label ?? s.status}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Aucun chantier actif.</Empty>
          )}
        </Card>}
        {show("tasks") && <Card title="Tâches du jour" actions={<Link href="/planning" className="text-xs text-muted hover:text-ink">Planning</Link>}>
          {o.todayTasks.length ? (
            <ul className="space-y-2">
              {o.todayTasks.slice(0, 12).map((t) => (
                <li key={t.id} className="text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold">{t.title}</span>
                    <Badge tone={TASK_STATUS[t.status]?.tone}>{TASK_STATUS[t.status]?.label}</Badge>
                  </div>
                  <div className="text-[13px] text-ink-2">{t.siteName ?? "Hors chantier"} · échéance {dateFr(t.dueDate)}</div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Rien de prévu aujourd&apos;hui.</Empty>
          )}
        </Card>}
        {show("finance") && month && (
          <Card title="Rentabilité du mois" actions={<Link href="/finance" className="text-xs text-muted hover:text-ink">Finances</Link>}>
            <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
            <dl className="grid min-w-56 flex-1 grid-cols-2 gap-2 text-sm">
              <dt className="text-muted">Facturé HT</dt><dd className="text-right tabular-nums">{euros(month.invoicedHtCents)}</dd>
              <dt className="text-muted">Encaissé</dt><dd className="text-right tabular-nums">{euros(month.collectedCents)}</dd>
              <dt className="text-muted">Dépenses + MO</dt><dd className="text-right tabular-nums">{euros(month.expensesHtCents + month.laborCostCents)}</dd>
              <dt className="font-medium">Marge sur facturé</dt><dd className={`text-right font-medium tabular-nums ${month.grossMarginOnInvoicedCents < 0 ? "text-danger" : ""}`}>{euros(month.grossMarginOnInvoicedCents)}</dd>
            </dl>
            {month.invoicedHtCents > 0 && (
              <div className="mx-auto">
                <Gauge ratio={(month.expensesHtCents + month.laborCostCents) / month.invoicedHtCents} label="coûts / facturé" />
              </div>
            )}
            </div>
            {series && (
              <div className="mt-3">
                <MonthBars height={130} data={series.map((m) => ({ month: m.month, values: { inv: m.invoicedHtCents, exp: m.expensesHtCents } }))} series={[{ key: "inv", label: "Facturé HT", color: PALETTE.revenue }, { key: "exp", label: "Dépenses HT", color: PALETTE.expenses }]} />
              </div>
            )}
          </Card>
        )}
        </div>
        <div className="space-y-4">
        {show("teams") && <Card title="Équipes aujourd'hui">
          <div className="mb-2 text-sm font-semibold">Absents</div>
          {o.absentToday.length ? o.absentToday.map((a) => <div key={a.workerId} className="flex items-center gap-2.5 py-1 text-sm"><Avatar name={`${a.firstName} ${a.lastName}`} size={28} />{a.firstName} {a.lastName}</div>) : <div className="text-sm text-muted">Personne</div>}
          <div className="mb-2 mt-4 text-sm font-semibold">Disponibles</div>
          {o.availableWorkers.length ? o.availableWorkers.map((w) => <div key={w.id} className="flex items-center gap-2.5 py-1 text-sm"><Avatar name={`${w.firstName} ${w.lastName}`} size={28} />{w.firstName} {w.lastName}</div>) : <div className="text-sm text-muted">Aucun</div>}
        </Card>}
        {show("appointments") && appts.length > 0 && (
          <Card title="Prochains rendez-vous" actions={<Link href="/planning/calendar" className="text-xs text-muted hover:text-ink">Calendrier</Link>}>
            <ul className="space-y-1.5 text-sm">
              {appts.slice(0, 8).map(({ a, siteName }) => (
                <li key={a.id}>
                  <span className="text-muted">{dateFr(parisParts(a.startsAt).day, { weekday: "short", day: "2-digit", month: "2-digit" })} {parisParts(a.startsAt).time}</span> · {a.title}
                  {siteName && <span className="text-xs text-muted"> · {siteName}</span>}
                </li>
              ))}
            </ul>
          </Card>
        )}
        {show("invoices") && o.unpaidInvoices.length > 0 && (
          <Card title="Factures impayées">
            {o.unpaidInvoices.map((i) => (
              <Link key={i.id} href={`/invoices/${i.id}`} className="flex items-center gap-3 py-1.5 text-sm hover:bg-soft">
                <span className="min-w-0 flex-1"><span className="block font-semibold">{i.number}</span><span className="text-[13px] text-danger">échue le {dateFr(i.dueDate)}</span></span>
                <span className="font-semibold tabular-nums">{euros(i.remaining)}</span>
              </Link>
            ))}
          </Card>
        )}
        {show("quotes") && o.quotesToFollow.length > 0 && (
          <Card title="Devis à relancer">
            {o.quotesToFollow.map((q) => (
              <Link key={q.id} href={`/quotes/${q.id}`} className="flex items-center gap-3 py-1.5 text-sm hover:bg-soft">
                <span className="min-w-0 flex-1"><span className="block font-semibold">{q.title}</span><span className="text-[13px] text-ink-2">{q.number}</span></span>
                <span className="font-semibold tabular-nums">{euros(q.totalHtCents)}</span>
              </Link>
            ))}
          </Card>
        )}
        {show("orders") && o.pendingOrders.length > 0 && (
          <Card title="Commandes et livraisons" actions={<Link href="/purchases" className="text-xs text-muted hover:text-ink">Commandes</Link>}>
            <ul className="space-y-1 text-sm">
              {o.pendingOrders.slice(0, 8).map((po) => (
                <li key={po.id}>
                  <Link href={`/purchases/${po.id}`} className="hover:underline">{po.number}</Link>
                  <span className="text-xs text-muted"> · {po.status === "requested" ? "à valider" : po.status === "approved" ? "à passer" : `livraison ${po.expectedDate ? `le ${dateFr(po.expectedDate)}` : "sans date"}`}</span>
                  {po.expectedDate && po.expectedDate < o.date && ["ordered", "partially_delivered"].includes(po.status) && <Badge tone="red">En retard</Badge>}
                </li>
              ))}
            </ul>
          </Card>
        )}
        {show("agents") && o.aiActivity.length > 0 && (
          <Card title="Activité des agents IA">
            <ul className="space-y-1 text-xs">
              {o.aiActivity.map((a) => (
                <li key={a.id} className="flex gap-2">
                  <span className="text-muted">{dateTimeFr(a.createdAt)}</span>
                  <span>{actionLabel(a.action)}</span>
                  {a.agent && <span className="text-muted">({a.agent})</span>}
                </li>
              ))}
            </ul>
          </Card>
        )}
        {show("automations") && auto && (
          <Card title="Fait automatiquement (7 derniers jours)">
            <div className="mb-3 grid grid-cols-3 gap-2 text-center">
              <div><div className="text-lg font-semibold">{auto.runsDone}</div><div className="text-xs text-muted">automatisations</div></div>
              <div><div className="text-lg font-semibold">{auto.alerts}</div><div className="text-xs text-muted">alertes levées</div></div>
              <div><div className="text-lg font-semibold">{auto.agentTasks + auto.other}</div><div className="text-xs text-muted">actions des agents</div></div>
            </div>
            {auto.toApprove > 0 && <p className="mb-2 text-xs text-[#8a6d2f]">{auto.toApprove} en attente de votre validation</p>}
            <ul className="space-y-1 text-xs">
              {auto.recent.map((r) => (
                <li key={r.id} className="flex gap-2">
                  <span className="text-muted">{dateTimeFr(r.createdAt)}</span>
                  <span className="flex-1">{r.name}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">
              {o.activeAutomations.length} automatisations actives
              {auto.monitorAt ? ` · dernière surveillance ${dateTimeFr(auto.monitorAt)}` : ""} ·{" "}
              <Link href="/automations" className="text-accent hover:underline">tout voir</Link>
            </p>
          </Card>
        )}
        </div>
      </div>

      <details className="mt-6 text-sm">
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
