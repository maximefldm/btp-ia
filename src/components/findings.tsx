import Link from "@/components/link";
import type { FindingRow } from "@/server/services/findings";
import { decideFindingAction, planFindingAction, quoteFindingAction } from "@/app/_actions/insights";
import { CERTAINTY, FINDING_STATUS, SEVERITY, estimateTotals } from "@/lib/findings";
import { choiceClass } from "@/lib/choice";
import { dateFr, euros } from "@/lib/format";
import { ActionForm } from "./action-form";
import { Check } from "./check";
import { Choices } from "./choices";
import { Badge, Empty, Field, Select, TextArea } from "./ui";

/** Points relevés : ce qui ne va pas, la preuve, la proposition, puis la décision d'une personne. */
export function FindingList({ rows, showSite, can, workers = [], empty }: { rows: FindingRow[]; showSite?: boolean; can: { plan: boolean; quote: boolean }; workers?: { value: string; label: string }[]; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((f) => {
        const open = f.status === "open" || f.status === "confirmed";
        const total = f.estimate ? estimateTotals(f.estimate) : null;
        return (
          <li key={f.id} id={`point-${f.id}`} className="scroll-mt-20 py-4 first:pt-0 last:pb-0 target:bg-soft">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={CERTAINTY[f.certainty].tone}>{CERTAINTY[f.certainty].label}</Badge>
              {f.severity !== 2 && <Badge tone={f.severity === 1 ? "red" : "gray"}>{SEVERITY[f.severity]}</Badge>}
              {f.status !== "open" && <Badge tone={FINDING_STATUS[f.status].tone}>{FINDING_STATUS[f.status].label}</Badge>}
              {f.source === "ai" && <Badge tone="blue">Repéré par l&apos;IA</Badge>}
              {showSite && <Link href={`/sites/${f.siteId}/controle`} className="text-[13px] text-ink-2 hover:underline">{f.siteName}</Link>}
            </div>
            <h3 className="mt-1.5 text-lg font-semibold leading-snug [overflow-wrap:anywhere]">{f.title}</h3>
            <p className="mt-1 text-[15px] [overflow-wrap:anywhere]">{f.explanation}</p>
            {f.evidence.length > 0 && (
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {f.evidence.map((e, i) => (
                  <li key={i} className="min-w-0 rounded-lg bg-soft px-3 py-2 text-sm">
                    {e.href ? <Link href={e.href} className="font-medium text-accent hover:underline [overflow-wrap:anywhere]">{e.label}</Link> : <span className="font-medium">{e.label}</span>}
                    {e.value && <span className="block text-[13px] text-ink-2 [overflow-wrap:anywhere]">{e.value}</span>}
                  </li>
                ))}
              </ul>
            )}
            {f.estimate && total && (
              <p className="mt-2 text-sm">
                <b className="font-semibold">{f.estimate.lines.some((l) => !l.quantity) ? `${euros(f.estimate.lines[0].unitPriceCents)} / ${f.estimate.lines[0].unit}` : `Environ ${euros(total.saleCents)} HT`}</b>
                {f.estimate.hours != null && <> · {f.estimate.hours.toLocaleString("fr-FR")} h</>}
                <span className="block text-[13px] text-ink-2">{f.estimate.basis}</span>
              </p>
            )}
            {f.kind === "extra_work" && !f.estimate && open && <p className="mt-2 text-[13px] text-ink-2">Pas de prix proche dans votre base : à chiffrer.</p>}
            {f.proposal && open && <p className="ask-line mt-3 rounded-xl px-3.5 py-2.5 text-sm"><b className="font-semibold">Ce que je vous conseille : </b>{f.proposal}</p>}
            {f.quoteId && <p className="mt-2 text-sm">{f.quoteStatus === "accepted" ? "Avenant signé" : "Avenant préparé"} : <Link href={`/quotes/${f.quoteId}`} className="font-medium text-accent hover:underline">{f.quoteNumber}</Link></p>}
            {f.taskId && <p className="mt-1 text-sm"><Link href={`/planning/tasks/${f.taskId}`} className="font-medium text-accent hover:underline">Voir la tâche</Link></p>}
            {f.decidedAt && <p className="mt-1 text-[13px] text-ink-2">{f.decidedByName ? `${FINDING_STATUS[f.status].label} par ${f.decidedByName}` : "Réglé, la cause a disparu"} le {dateFr(f.decidedAt)}{f.decisionNote && f.decidedByName ? ` : ${f.decisionNote}` : ""}</p>}

            {open ? (
              <Choices
                before={f.kind === "extra_work" && !f.quoteId && can.quote && (
                  <ActionForm action={quoteFindingAction} hideSubmit className="[&>div]:mt-0">
                    <input type="hidden" name="id" value={f.id} /><button className={`${choiceClass("brand")} w-full`}>Préparer l&apos;avenant</button>
                  </ActionForm>
                )}
                after={
                  <ActionForm action={decideFindingAction} offline={{ form: "finding_decide", label: f.title }} hideSubmit className="grid gap-2 sm:flex sm:flex-wrap [&>div]:mt-0">
                    <input type="hidden" name="id" value={f.id} /><input type="hidden" name="seen" value={f.status} />
                    <button name="action" value="dismiss" className={choiceClass()}>{f.kind === "extra_work" ? "C'était prévu au devis" : "Ce n'est pas un problème"}</button>
                    {f.status === "open" && <button name="action" value="confirm" className={choiceClass()}>{f.kind === "extra_work" ? "C'est bien en plus" : "C'est vrai, à traiter"}</button>}
                  </ActionForm>
                }
                items={[
                  { key: "done", label: "C'est réglé", icon: "check", tone: "ok", panel: (
                    <ActionForm action={decideFindingAction} offline={{ form: "finding_decide", label: `Réglé : ${f.title}` }} submit="C'est réglé">
                      <input type="hidden" name="id" value={f.id} /><input type="hidden" name="seen" value={f.status} />
                      <input type="hidden" name="action" value="resolve" />
                      <TextArea label="Comment ? (facultatif)" name="note" rows={2} maxLength={2000} />
                      <div className="mt-2"><Check name="remember" label="Garder la solution pour les prochains chantiers" /></div>
                    </ActionForm>) },
                  ...(can.plan && !f.taskId ? [{ key: "plan", label: "Confier à quelqu'un", icon: "person" as const, tone: f.kind === "extra_work" ? "plain" as const : "brand" as const, panel: (
                    <ActionForm action={planFindingAction} offline={{ form: "finding_plan", label: `Tâche à créer : ${f.title}` }} submit="Confier">
                      <input type="hidden" name="id" value={f.id} />
                      <div className="grid grid-cols-2 gap-3">
                        {workers.length > 0 && <Select label="À qui ?" name="workerId" options={[{ value: "", label: "Plus tard" }, ...workers]} />}
                        <Field label="Avant le" name="dueDate" type="date" />
                      </div>
                    </ActionForm>) }] : []),
                ]}
              />
            ) : (
              <ActionForm action={decideFindingAction} offline={{ form: "finding_decide", label: f.title }} hideSubmit className="mt-2">
                <input type="hidden" name="id" value={f.id} /><input type="hidden" name="seen" value={f.status} />
                <button name="action" value="reopen" className={choiceClass()}>Rouvrir</button>
              </ActionForm>
            )}
          </li>
        );
      })}
    </ul>
  );
}
