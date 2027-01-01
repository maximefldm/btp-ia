import Link from "@/components/link";
import { notFound } from "next/navigation";
import { CircleCheck, CircleX, TriangleAlert } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { orNotFound } from "@/server/lib/page";
import { AppError } from "@/server/lib/errors";
import { canCapacity, capacityFor, capacitySetup } from "@/server/services/capacity";
import { listQuotes } from "@/server/services/billing";
import { ActionForm } from "@/components/action-form";
import { PickList } from "@/components/check";
import { Card, Empty, Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { saveCapacityAction } from "@/app/_actions/followup";
import { TRADES, TRADE_KEYS } from "@/lib/watch";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Capacité de l'entreprise" };
const ICON = {
  ok: <CircleCheck size={20} className="shrink-0 text-ok" aria-label="Bon" />,
  warn: <TriangleAlert size={20} className="shrink-0 text-warn" aria-label="À régler" />,
  bad: <CircleX size={20} className="shrink-0 text-danger" aria-label="Bloquant" />,
};
type Params = { quote?: string; hours?: string; crew?: string; start?: string; end?: string; trade?: string; title?: string; sale?: string; eq?: string | string[] };
const nb = (s?: string) => { const n = Number((s ?? "").replace(/[\s\u202f]/g, "").replace(",", ".")); return s && Number.isFinite(n) ? n : null; };

export default async function CapacityPage({ searchParams }: { searchParams: Promise<Params> }) {
  const ctx = await requireCtx();
  if (!canCapacity(ctx)) notFound();
  const p = await searchParams;
  const setup = await orNotFound(capacitySetup(ctx, p.quote || null));
  const quotes = can(ctx, "quotes.read") ? (await listQuotes(ctx, {})).map((x) => x.quote).filter((q) => ["draft", "sent"].includes(q.status)) : [];
  const asked = nb(p.hours) !== null;
  const inputs = {
    quoteId: p.quote || null, title: p.title ?? setup.inputs.title, hours: nb(p.hours) ?? setup.inputs.hours ?? 0, crew: nb(p.crew) ?? setup.inputs.crew, start: p.start || setup.inputs.start, mustEnd: p.end || null,
    trade: ((asked ? p.trade : setup.inputs.trade) || null) as (typeof TRADE_KEYS)[number] | null,
    equipment: asked ? [p.eq ?? []].flat() : setup.needed, saleCents: nb(p.sale) !== null ? Math.round(nb(p.sale)! * 100) : setup.inputs.saleCents,
  };
  let error: string | null = null;
  const report = inputs.hours > 0 ? await capacityFor(ctx, inputs).catch((e) => { if (!(e instanceof AppError)) throw e; error = e.message; return null; }) : null;
  const max = report ? Math.max(...report.weeks.map((w) => w.free), 1) : 1;
  return (
    <>
      <PageHeader title="Capacité de l'entreprise" subtitle="Peut-on prendre ce chantier, quand, et avec qui ?" actions={<LinkButton href="/simulations">Simulations</LinkButton>} />
      <div className="grid items-start gap-4 lg:grid-cols-[340px_1fr]">
        <Card title="Le chantier">
          {quotes.length > 0 && (
            <form className="mb-4 flex items-end gap-2 border-b border-line pb-4">
              <Select label="Partir d'un devis" name="quote" defaultValue={p.quote ?? ""} className="min-w-0 flex-1" options={[{ value: "", label: "— Saisie libre —" }, ...quotes.map((q) => ({ value: q.id, label: `${q.number} ${q.title}` }))]} />
              <button className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium">Charger</button>
            </form>
          )}
          <form key={p.quote ?? "libre"} className="space-y-2">
            {p.quote && <input type="hidden" name="quote" value={p.quote} />}
            <Field label="Nom" name="title" defaultValue={inputs.title} maxLength={200} />
            <div className="grid grid-cols-2 gap-2">
              <Field label="Heures de travail" name="hours" inputMode="decimal" required defaultValue={inputs.hours || ""} />
              <Field label="Personnes" name="crew" type="number" min={1} max={100} defaultValue={inputs.crew} />
              <Field label="Début voulu" name="start" type="date" defaultValue={inputs.start} />
              <Field label="Fin exigée" name="end" type="date" defaultValue={inputs.mustEnd ?? ""} />
            </div>
            <Select label="Métier" name="trade" defaultValue={inputs.trade ?? ""} options={[{ value: "", label: "Tous" }, ...TRADE_KEYS.filter((k) => k !== "renovation").map((k) => ({ value: k, label: TRADES[k].label }))]} />
            {setup.equipment.length > 0 && <PickList label="Matériel nécessaire" name="eq" selected={inputs.equipment} options={setup.equipment.map((e) => ({ value: e.id, label: e.name }))} />}
            <button className="press w-full rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">Calculer</button>
          </form>
        </Card>
        <div className="space-y-4">
          {error && <p role="alert" className="card p-4 text-sm font-medium text-danger">{error}</p>}
          {!report && !error && <Empty>Indiquez les heures de travail, ou partez d&apos;un devis.</Empty>}
          {report && <>
            <section className="card flex items-start gap-3 p-5">
              {ICON[report.verdict.tone]}
              <div className="min-w-0"><p className="text-lg font-semibold leading-snug">{report.verdict.text}</p><p className="mt-1 text-sm">{report.title}, du {dateFr(report.plan.start)} au {dateFr(report.plan.end)}</p></div>
            </section>
            <div className="grid gap-4 xl:grid-cols-2">
              {report.answers.map((a) => (
                <section key={a.question} className="card p-4">
                  <h2 className="text-[13px] text-ink-2">{a.question}</h2>
                  <p className="mt-1 flex items-start gap-2 font-semibold">{ICON[a.tone]}<span>{a.answer}</span></p>
                  {a.details.length > 0 && <ul className="mt-2 space-y-1 text-sm">{a.details.map((d) => <li key={d}>{d}</li>)}</ul>}
                  {a.href && <Link href={a.href} className="mt-2 inline-block text-sm font-medium text-accent hover:underline">Voir</Link>}
                </section>
              ))}
            </div>
            {report.weeks.length > 0 && (
              <Card title="Heures libres de l'équipe, par semaine">
                <ul className="space-y-1.5 text-sm">{report.weeks.map((w) => <li key={w.from} className="grid grid-cols-[5.5rem_1fr_3.5rem] items-center gap-2"><span className={w.inside ? "font-semibold" : undefined}>{dateFr(w.from).slice(0, 5)}</span><span className="h-2.5 overflow-hidden rounded-full bg-soft"><span className={`block h-full rounded-full ${w.inside ? "bg-serie-1" : "bg-line-2"}`} style={{ width: `${(w.free / max) * 100}%` }} /></span><span className="text-right tabular-nums">{w.free} h</span></li>)}</ul>
                <p className="mt-3 text-[13px] text-ink-2">En couleur : les semaines de ce chantier.</p>
              </Card>
            )}
            {report.unknown.length > 0 && <Card title="Pas connu"><ul className="list-disc space-y-0.5 pl-5 text-sm">{report.unknown.map((u) => <li key={u}>{u}</li>)}</ul></Card>}
            {can(ctx, "finance.read") && <ActionForm action={saveCapacityAction} submit="Garder cette réponse" variant="secondary"><input type="hidden" name="inputs" value={JSON.stringify(inputs)} /></ActionForm>}
            <p className="text-[13px] text-ink-2">{report.basis}</p>
          </>}
        </div>
      </div>
    </>
  );
}
