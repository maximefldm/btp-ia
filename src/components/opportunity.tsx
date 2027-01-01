import Link from "@/components/link";
import { ActionForm } from "@/components/action-form";
import { Badge, Field, Select } from "@/components/ui";
import { OPEN_STAGES, STAGES, type Stage } from "@/lib/opportunities";
import { dateFr, euros0 } from "@/lib/format";
import { deleteOpportunityAction, moveOpportunityAction, saveOpportunityAction } from "@/app/_actions/crm";

export type Opportunity = { id: string; clientId: string; clientName: string; title: string; stage: Stage; amountCents: number | null; probability: number; nextAction: string | null; nextActionOn: string | null; lostReason: string | null; quoteId: string | null; quoteNumber: string | null; late: boolean };

const stageOptions = Object.entries(STAGES).map(([value, s]) => ({ value, label: s.label }));

export function OpportunityFields({ o, clientId, clients }: { o?: Opportunity; clientId?: string; clients?: { id: string; name: string }[] }) {
  return (
    <>
      {o && <input type="hidden" name="id" value={o.id} />}
      {clients ? <Select label="Client ou prospect" name="clientId" required options={clients.map((c) => ({ value: c.id, label: c.name }))} /> : <input type="hidden" name="clientId" value={o?.clientId ?? clientId} />}
      <Field label="Projet" name="title" required maxLength={200} defaultValue={o?.title} placeholder="Extension de 30 m²" />
      <div className="grid grid-cols-2 gap-2">
        <Select label="Étape" name="stage" defaultValue={o?.stage ?? "qualify"} options={stageOptions} />
        <Field label="Montant estimé (€ HT)" name="amount" inputMode="decimal" defaultValue={o?.amountCents != null ? String(o.amountCents / 100).replace(".", ",") : ""} />
        <Field label="Prochaine action" name="nextAction" maxLength={300} defaultValue={o?.nextAction ?? ""} placeholder="Rappeler" />
        <Field label="Le" name="nextActionOn" type="date" defaultValue={o?.nextActionOn ?? ""} />
      </div>
      {o && (
        <div className="grid grid-cols-2 gap-2">
          <Field label="Chances de signer (%)" name="probability" type="number" min={0} max={100} defaultValue={o.probability} />
          <Field label="Raison si perdue" name="lostReason" maxLength={500} defaultValue={o.lostReason ?? ""} />
        </div>
      )}
    </>
  );
}

export function OpportunityCard({ o, canEdit, canQuote, showClient }: { o: Opportunity; canEdit: boolean; canQuote: boolean; showClient?: boolean }) {
  const next = OPEN_STAGES[OPEN_STAGES.indexOf(o.stage) + 1];
  const open = OPEN_STAGES.includes(o.stage);
  return (
    <article className="rounded-xl border border-line bg-paper p-3 text-sm">
      <div className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-semibold tracking-normal [overflow-wrap:anywhere]">{o.title}</h3>
        {!showClient && <Badge tone={STAGES[o.stage].tone}>{STAGES[o.stage].label}</Badge>}
      </div>
      {showClient && <Link href={`/clients/${o.clientId}`} className="text-[13px] text-ink-2 hover:underline">{o.clientName}</Link>}
      <p className="mt-1 tabular-nums"><span className="font-semibold">{o.amountCents ? `${euros0(o.amountCents)} HT` : "Montant à estimer"}</span>{open && <span className="text-ink-2"> · {o.probability} % de chances</span>}</p>
      {open && (o.nextAction || o.nextActionOn) && <p className={`mt-1 text-[13px] ${o.late ? "font-semibold text-danger" : "text-ink-2"}`}>{o.nextAction ?? "À suivre"}{o.nextActionOn ? `, le ${dateFr(o.nextActionOn)}` : ""}</p>}
      {o.stage === "lost" && o.lostReason && <p className="mt-1 text-[13px] text-ink-2">{o.lostReason}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] [&_form>div:last-child]:mt-0">
        {o.quoteId && o.quoteNumber ? <Link href={`/quotes/${o.quoteId}`} className="font-medium text-accent hover:underline">Devis {o.quoteNumber}</Link> : open && canQuote ? <Link href={`/quotes/new?clientId=${o.clientId}&opportunityId=${o.id}`} className="font-medium text-accent hover:underline">Faire le devis</Link> : null}
        {canEdit && next && !o.quoteId && next !== "negotiation" && (
          <ActionForm action={moveOpportunityAction} hideSubmit><input type="hidden" name="id" value={o.id} /><button name="stage" value={next} className="text-accent hover:underline">Passer à « {STAGES[next].label} »</button></ActionForm>
        )}
      </div>
      {canEdit && (
        <details className="mt-1.5">
          <summary className="cursor-pointer text-[13px] text-ink-2">Modifier</summary>
          <ActionForm action={saveOpportunityAction} className="mt-2 space-y-2"><OpportunityFields o={o} /></ActionForm>
          <ActionForm action={deleteOpportunityAction} submit="Supprimer" variant="danger"><input type="hidden" name="id" value={o.id} /></ActionForm>
        </details>
      )}
    </article>
  );
}
