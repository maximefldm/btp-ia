import Link from "next/link";
import { notFound } from "next/navigation";
import { Search } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { LESSON_KIND, canSeeRecord, companyRecord, searchMemory } from "@/server/services/memory-bank";
import { listSites } from "@/server/services/sites";
import { ActionForm } from "@/components/action-form";
import { Tabs } from "@/components/tabs";
import { Badge, Card, Empty, Field, PageHeader, Select, Stat, Table, Td, TextArea } from "@/components/ui";
import { removeLessonAction, saveLessonAction } from "@/app/_actions/insights";
import { dateFr, euros } from "@/lib/format";

export const metadata = { title: "Mémoire de l'entreprise" };

const gap = (r: { mid: number } | null) => (r ? `${r.mid >= 1 ? "+" : "−"}${Math.abs(Math.round((r.mid - 1) * 100))} %` : "—");
const pair = (planned: number | null, actual: number | null, f: (n: number) => string) => (planned == null && actual == null ? "—" : `${planned == null ? "?" : f(planned)} → ${actual == null ? "?" : f(actual)}`);

export default async function MemoryPage({ searchParams }: { searchParams: Promise<{ q?: string; tab?: string; type?: string; site?: string }> }) {
  const ctx = await requireCtx();
  if (["client", "subcontractor"].includes(ctx.role) || !can(ctx, "sites.read")) notFound();
  const sp = await searchParams;
  const manager = canSeeRecord(ctx);
  const tab = sp.tab === "bilan" && manager ? "bilan" : "solutions";
  const q = sp.q?.slice(0, 300) ?? "";
  const rows = tab === "solutions" ? await searchMemory(ctx, q) : [];
  const sites = tab === "solutions" && manager ? await listSites(ctx, {}) : [];
  const r = tab === "bilan" ? await companyRecord(ctx, sp.type) : null;
  const n = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
  return (
    <>
      <PageHeader title="Mémoire de l'entreprise" subtitle="Ce que vos chantiers vous ont appris. Visible seulement dans votre entreprise." />
      {manager && <Tabs label="Mémoire" current={tab} items={[{ key: "solutions", href: "/memoire", label: "Problèmes et solutions" }, { key: "bilan", href: "/memoire?tab=bilan", label: "Bilan des chantiers" }]} />}

      {tab === "solutions" && (
        <div className={manager ? "grid items-start gap-4 lg:grid-cols-[1fr_340px]" : undefined}>
          <div className="space-y-4">
            <form role="search" className="card flex items-center gap-2 p-2.5">
              <Search size={18} className="ml-1.5 shrink-0 text-muted" aria-hidden />
              <input name="q" defaultValue={q} aria-label="Chercher dans la mémoire" placeholder="Ex. infiltration, carrelage qui se décolle…" className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-sm outline-none" />
              <button className="press rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">Chercher</button>
            </form>
            <Card title={q ? `Pour « ${q} »` : "Dernières leçons"}>
              {rows.length ? (
                <ul className="divide-y divide-line">
                  {rows.map((x) => (
                    <li key={`${x.type}${x.id}`} className="py-3.5 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center gap-2"><Badge tone={x.solution ? "green" : "gray"}>{x.kind}</Badge>{x.workType && <span className="text-[13px] text-ink-2">{x.workType}</span>}</div>
                      <h3 className="mt-1.5 font-semibold tracking-normal">{x.title}</h3>
                      {x.problem && <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink-2 [overflow-wrap:anywhere]">{x.problem}</p>}
                      {x.solution ? <p className="mt-1.5 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]"><b className="font-semibold">Solution :</b> {x.solution}</p> : <p className="mt-1.5 text-sm">Aucune solution notée.</p>}
                      <p className="mt-1 text-[13px] text-ink-2">{x.siteId && x.site ? <><Link href={`/sites/${x.siteId}`} className="text-accent hover:underline">{x.site}</Link> · </> : null}{x.author ? `${x.author}, ` : ""}{dateFr(x.at)}</p>
                      {x.type === "lesson" && x.mine && (
                        <ActionForm action={removeLessonAction} hideSubmit className="[&>div]:mt-1"><input type="hidden" name="id" value={x.id} /><button className="text-[13px] font-medium text-accent hover:underline">Retirer</button></ActionForm>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <Empty>{q ? "Rien de proche dans vos chantiers passés." : "Notez une première leçon, ou écrivez la solution quand vous réglez un incident."}</Empty>}
            </Card>
          </div>
          {manager && (
            <Card title="Noter une leçon">
              <ActionForm action={saveLessonAction} submit="Garder en mémoire" className="space-y-3">
                <Select label="Sujet" name="kind" options={Object.entries(LESSON_KIND).map(([value, label]) => ({ value, label }))} />
                <Field label="En une phrase" name="title" required maxLength={200} />
                <TextArea label="Ce qui s'est passé" name="problem" rows={2} maxLength={4000} />
                <TextArea label="Ce qu'il faut refaire ou éviter" name="solution" rows={3} required maxLength={4000} />
                <Select label="Chantier" name="siteId" defaultValue={sites.some((s) => s.id === sp.site) ? sp.site : ""} options={[{ value: "", label: "Aucun en particulier" }, ...sites.map((s) => ({ value: s.id, label: s.name }))]} />
                <Field label="Type de travaux" name="workType" maxLength={120} hint="Vide : celui du chantier" />
              </ActionForm>
            </Card>
          )}
        </div>
      )}

      {r && (
        <div className="space-y-4">
          {r.types.length > 1 && <Tabs label="Type de travaux" current={sp.type ?? ""} items={[{ key: "", href: "/memoire?tab=bilan", label: "Tous les travaux" }, ...r.types.map((t) => ({ key: t, href: `/memoire?tab=bilan&type=${encodeURIComponent(t)}`, label: t }))]} />}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Chantiers terminés" value={r.sites.length} />
            <Stat label="Écart de durée" value={gap(r.ratios.days)} tone={r.ratios.days && r.ratios.days.mid > 1.1 ? "danger" : undefined} hint={r.ratios.days ? `sur ${r.ratios.days.n} chantier${r.ratios.days.n > 1 ? "s" : ""}` : "dates réelles à renseigner"} />
            <Stat label="Écart d'heures" value={gap(r.ratios.hours)} tone={r.ratios.hours && r.ratios.hours.mid > 1.1 ? "danger" : undefined} hint={r.ratios.hours ? `sur ${r.ratios.hours.n} chantier${r.ratios.hours.n > 1 ? "s" : ""}` : "heures prévues et pointées à renseigner"} />
            {r.money && <Stat label="Écart de coût" value={gap(r.ratios.cost)} tone={r.ratios.cost && r.ratios.cost.mid > 1.1 ? "danger" : undefined} hint={r.ratios.cost ? `sur ${r.ratios.cost.n} chantier${r.ratios.cost.n > 1 ? "s" : ""}` : "coûts à renseigner"} />}
          </div>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {r.overruns && (
              <Card title="Pourquoi le budget dépasse">
                {r.overruns.causes.length ? (
                  <>
                    <p className="mb-2 text-sm">{r.overruns.over} chantier{r.overruns.over > 1 ? "s" : ""} sur {r.overruns.measured} {r.overruns.over > 1 ? "ont" : "a"} dépassé {r.overruns.over > 1 ? "leur" : "son"} budget. Ce qu&apos;on y retrouve :</p>
                    <ul className="divide-y divide-line text-sm">{r.overruns.causes.map((c) => <li key={c.key} className="flex justify-between gap-3 py-2"><b className="font-semibold">{c.label}</b><span className="tabular-nums">{c.sites.length} sur {r.overruns!.over}</span></li>)}</ul>
                  </>
                ) : <Empty>{r.overruns.measured ? "Aucun dépassement constaté." : "Pas encore de chantier terminé avec budget et coûts."}</Empty>}
              </Card>
            )}
            {r.suppliers.length > 0 && (
              <Card title="Fournisseurs">
                <Table head={["Fournisseur", "À l'heure", "Retard moyen", "Commandes"]}>
                  {r.suppliers.slice(0, 15).map((s) => <tr key={s.id}><Td className="font-medium">{s.name}</Td><Td className={`tabular-nums ${s.onTimeRate != null && s.onTimeRate < 0.7 ? "font-semibold text-danger" : ""}`}>{s.onTimeRate == null ? "—" : `${Math.round(s.onTimeRate * 100)} %`}</Td><Td className="tabular-nums">{s.lateDays == null ? "—" : `${n(s.lateDays)} j`}</Td><Td className="tabular-nums">{s.orders}{s.incomplete ? `, dont ${s.incomplete} incomplète${s.incomplete > 1 ? "s" : ""}` : ""}</Td></tr>)}
                </Table>
              </Card>
            )}
          </div>
          {r.yields.length > 0 && (
            <Card title="Vos vrais temps de pose">
              <Table head={["Travail", "Constaté", "Prévu", "Chantiers"]}>
                {r.yields.map((y) => <tr key={`${y.label}${y.unit}`}><Td className="font-medium">{y.label}</Td><Td className="font-semibold tabular-nums">{y.hoursPerUnit.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} h / {y.unit}</Td><Td className="tabular-nums">{y.plannedPerUnit ? `${y.plannedPerUnit.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} h / ${y.unit}` : "—"}</Td><Td className="tabular-nums">{y.n}</Td></tr>)}
              </Table>
            </Card>
          )}
          <Card title="Chantiers terminés, prévu → réel">
            {r.sites.length ? (
              <Table head={["Chantier", "Jours ouvrés", "Heures", ...(r.money ? ["Coût", "Marge"] : [])]}>
                {r.sites.slice(0, 60).map((s) => (
                  <tr key={s.id}>
                    <Td><Link href={`/sites/${s.id}`} className="font-medium hover:underline">{s.name}</Link>{s.workType && <span className="block text-[13px] text-ink-2">{s.workType}</span>}</Td>
                    <Td className="tabular-nums">{pair(s.plannedDays, s.actualDays, String)}</Td>
                    <Td className="tabular-nums">{pair(s.plannedHours, s.actualHours, (v) => `${n(v)} h`)}</Td>
                    {r.money && <Td className="tabular-nums">{pair(s.plannedCostCents, s.actualCostCents, euros)}</Td>}
                    {r.money && <Td className={`tabular-nums ${s.saleCents && s.actualCostCents && s.actualCostCents > s.saleCents ? "font-semibold text-danger" : ""}`}>{s.saleCents && s.actualCostCents ? `${Math.round((1 - s.actualCostCents / s.saleCents) * 100)} %` : "—"}</Td>}
                  </tr>
                ))}
              </Table>
            ) : <Empty>Aucun chantier terminé pour l&apos;instant.</Empty>}
          </Card>
        </div>
      )}
    </>
  );
}
