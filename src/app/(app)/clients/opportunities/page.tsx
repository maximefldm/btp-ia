import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { clientChoices } from "@/server/services/clients";
import { listOpportunities, seesOpportunities } from "@/server/services/crm";
import { ActionForm } from "@/components/action-form";
import { OpportunityCard, OpportunityFields } from "@/components/opportunity";
import { Card, LinkButton, PageHeader, Stat } from "@/components/ui";
import { OPEN_STAGES, STAGES } from "@/lib/opportunities";
import { euros0 } from "@/lib/format";
import { saveOpportunityAction } from "@/app/_actions/crm";

export const metadata = { title: "Opportunités" };

export default async function OpportunitiesPage() {
  const ctx = await requireCtx();
  requirePage(ctx, "clients.read");
  if (!seesOpportunities(ctx)) redirect("/clients");
  const edit = can(ctx, "clients.write");
  const quote = can(ctx, "quotes.write");
  const [rows, clients] = await Promise.all([listOpportunities(ctx), edit ? clientChoices(ctx) : []]);
  const open = rows.filter((o) => OPEN_STAGES.includes(o.stage));
  const year = String(new Date().getFullYear());
  const closed = rows.filter((o) => o.closedAt && o.closedAt.toISOString().startsWith(year));
  const won = closed.filter((o) => o.stage === "won");
  const sum = (list: typeof rows) => list.reduce((n, o) => n + (o.amountCents ?? 0), 0);
  const late = open.filter((o) => o.late).length;
  return (
    <>
      <PageHeader
        title="Opportunités"
        subtitle="Vos projets en discussion, jusqu'à la signature"
        actions={<LinkButton href="/clients">Clients</LinkButton>}
        stats={
          <>
            <Stat label="En discussion" value={euros0(sum(open))} hint={`${open.length} projet${open.length > 1 ? "s" : ""}, montants HT`} />
            <Stat label="Prévision pondérée" value={euros0(open.reduce((n, o) => n + ((o.amountCents ?? 0) * o.probability) / 100, 0))} hint="montant × chances de signer" />
            <Stat label={`Signé en ${year}`} value={euros0(sum(won))} hint={closed.length ? `${Math.round((won.length / closed.length) * 100)} % de projets gagnés` : "aucun projet clos"} tone={won.length ? "ok" : undefined} />
            <Stat label="Actions en retard" value={late} hint={late ? "à faire maintenant" : "rien en retard"} tone={late ? "danger" : undefined} />
          </>
        }
      />
      {edit && clients.length > 0 && (
        <details className="mb-4 rounded-card border border-line bg-paper p-4">
          <summary className="cursor-pointer text-sm font-semibold text-accent">Nouvelle opportunité</summary>
          <ActionForm action={saveOpportunityAction} submit="Ajouter" className="mt-3 max-w-xl space-y-3"><OpportunityFields clients={clients} /></ActionForm>
        </details>
      )}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {OPEN_STAGES.map((s) => {
          const list = open.filter((o) => o.stage === s);
          return (
            <section key={s} aria-label={STAGES[s].label} className="min-w-0 rounded-card bg-soft p-2.5">
              <h2 className="mb-2 flex items-baseline justify-between px-1 text-sm font-semibold"><span>{STAGES[s].label} <span className="font-normal text-muted">{list.length}</span></span><span className="text-[13px] font-normal tabular-nums text-ink-2">{list.length ? euros0(sum(list)) : ""}</span></h2>
              <div className="space-y-2">{list.map((o) => <OpportunityCard key={o.id} o={o} canEdit={edit} canQuote={quote} showClient />)}</div>
              {!list.length && <p className="px-1 pb-1 text-[13px] text-muted">Aucun projet</p>}
            </section>
          );
        })}
      </div>
      {closed.length > 0 && (
        <Card title={`Clos en ${year}`} count={closed.length} className="mt-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{closed.map((o) => <div key={o.id}><OpportunityCard o={o} canEdit={edit} canQuote={false} /></div>)}</div>
        </Card>
      )}
    </>
  );
}
