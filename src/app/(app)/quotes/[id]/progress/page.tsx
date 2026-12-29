import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { situationBoard } from "@/server/services/progress-billing";
import { ActionForm } from "@/components/action-form";
import { SituationEditor } from "@/components/situation-editor";
import { Progress } from "@/components/charts";
import { Badge, Card, Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { retentionDateAction } from "@/app/_actions/finance";
import { dateFr, euros, invoiceStatus } from "@/lib/format";

export const metadata = { title: "Situations de travaux" };

export default async function SituationsPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const b = await situationBoard(ctx, id);
  const done = Object.values(b.billed).reduce((s, v) => s + v, 0);
  const pct = b.quote.totalHtCents ? (done / b.quote.totalHtCents) * 100 : 0;
  const write = can(ctx, "invoices.write");
  return (
    <>
      <PageHeader title="Situations de travaux" subtitle={<>Devis <Link href={`/quotes/${id}`} className="hover:underline">{b.quote.number}</Link> · {b.quote.title} · {b.client.name}</>} actions={<LinkButton href={`/quotes/${id}`}>Voir le devis</LinkButton>} />
      <Card className="mb-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span><strong className="text-lg tabular-nums">{euros(done)}</strong> facturés sur {euros(b.quote.totalHtCents)} HT</span>
          <span className="tabular-nums">{pct.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} % facturé{b.site ? ` · chantier à ${b.site.progress} %` : ""}</span>
        </div>
        <Progress value={pct} className="mt-2 w-full" label={`${Math.round(pct)} % facturé`} />
      </Card>
      {b.blocked && <p className="mb-4 rounded-lg border border-line bg-soft px-3 py-2 text-sm">{b.blocked}</p>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card title={b.blocked ? "Avancement facturé" : `Situation n° ${Math.max(0, ...b.situations.map((s) => s.n)) + 1}`}>
          <SituationEditor key={b.situations.length} quoteId={id} lines={b.lines} billed={b.billed} deposits={b.deposits} depositsUsed={b.depositsUsed} retentionRate={b.retention.rate} siteProgress={b.site?.progress ?? null} reverseCharge={b.quote.reverseCharge} locked={!!b.blocked || !write} />
        </Card>
        <div className="space-y-4">
          <Card title="Situations faites">
            {b.situations.length ? (
              <ul className="divide-y divide-line text-sm">
                {b.situations.map((s) => (
                  <li key={s.id}>
                    <Link href={`/invoices/${s.id}`} className="block py-2 hover:underline">
                      <span className="flex items-center justify-between gap-2"><span className="font-medium">N° {s.n} · {Math.round(s.percent)} %</span><span className="tabular-nums">{euros(s.totalTtcCents)}</span></span>
                      <span className="mt-0.5 flex items-center gap-2 text-xs text-muted"><Badge tone={invoiceStatus(s).tone}>{invoiceStatus(s).label}</Badge>{s.number ?? "Brouillon"}{s.issueDate ? ` · ${dateFr(s.issueDate)}` : ""}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Aucune pour l&apos;instant. Vous facturez au fur et à mesure, sans attendre la fin du chantier.</p>}
          </Card>
          {b.retention.heldCents > 0 && (
            <Card title="Retenue de garantie">
              <div className="text-xl font-semibold tabular-nums">{euros(b.retention.heldCents)}</div>
              <p className="mt-1 text-xs text-muted">{b.retention.dueDate ? `À réclamer à partir du ${dateFr(b.retention.dueDate)}. BTP IA vous préviendra ce jour-là.` : "Gardés par le client jusqu'à un an après la réception des travaux. Indiquez la date de réception pour ne pas l'oublier."}</p>
              {write && (
                <ActionForm action={retentionDateAction} submit="Enregistrer la date" variant="secondary" className="mt-3 space-y-2">
                  <input type="hidden" name="quoteId" value={id} />
                  <Select label="Événement" name="mode" options={[{ value: "reception", label: "Réception des travaux (+ 1 an)" }, { value: "release", label: "Libérée plus tôt (caution, accord)" }]} />
                  <Field label="Date" name="date" type="date" required />
                </ActionForm>
              )}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
