import Link from "@/components/link";
import clsx from "clsx";
import { requireCtx } from "@/server/auth/session";
import { can, grantOf } from "@/server/permissions";
import { listBankLines } from "@/server/services/bank";
import { ActionForm } from "@/components/action-form";
import { Card, Empty, PageHeader, Table, Td } from "@/components/ui";
import { autoMatchAction, importStatementAction, matchBankLineAction, unmatchBankLineAction } from "@/app/_actions/bank";
import { dateFr, euros } from "@/lib/format";

export const metadata = { title: "Rapprochement bancaire" };

const TABS = [
  { key: "unmatched", label: "À rapprocher" },
  { key: "matched", label: "Rapprochées" },
  { key: "ignored", label: "Écartées" },
];

export default async function BankPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const ctx = await requireCtx();
  if (!can(ctx, "payments.write") || grantOf(ctx, "finance.read")?.scope !== "all") return <PageHeader title="Rapprochement bancaire" subtitle="Réservé aux personnes qui gèrent la trésorerie." />;
  const { status, counts, lines, openInvoices } = await listBankLines(ctx, { status: (await searchParams).status });
  return (
    <>
      <PageHeader title="Rapprochement bancaire" subtitle="Importez le relevé de la banque : chaque virement reçu est associé à sa facture, chaque débit à sa dépense." />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          <nav className="flex gap-1 text-sm" aria-label="Filtre">
            {TABS.map((t) => (
              <Link key={t.key} href={`/finance/bank?status=${t.key}`} aria-current={status === t.key ? "page" : undefined} className={clsx("rounded-lg px-3 py-1.5", status === t.key ? "bg-brand text-brand-ink" : "border border-line bg-paper")}>
                {t.label} {counts[t.key] ? <span className="opacity-70">({counts[t.key]})</span> : null}
              </Link>
            ))}
          </nav>
          <Card className="p-0">
            {lines.length === 0 ? (
              <div className="p-5"><Empty>{status === "unmatched" ? "Rien à rapprocher. Importez un relevé pour commencer." : "Aucune opération."}</Empty></div>
            ) : (
              <Table head={["Date", "Libellé", "Montant", status === "unmatched" ? "Associer à" : "Associée à"]}>
                {lines.map(({ line, suggestions, invoiceNumber, expenseLabel }) => (
                  <tr key={line.id}>
                    <Td className="whitespace-nowrap">{dateFr(line.bookedOn)}</Td>
                    <Td className="max-w-72 break-words">{line.label}</Td>
                    <Td className={clsx("whitespace-nowrap text-right tabular-nums", line.amountCents > 0 ? "text-ok" : "")}>{euros(line.amountCents)}</Td>
                    <Td>
                      {status === "unmatched" ? (
                        <ActionForm action={matchBankLineAction} submit="Valider" variant="secondary" className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="lineId" value={line.id} />
                          <select name="target" aria-label="Associer l'opération" className="max-w-64 rounded-lg border border-line bg-paper px-2 py-1.5 text-xs" defaultValue={suggestions[0] ? `${suggestions[0].kind}:${suggestions[0].id}` : "ignore"}>
                            {suggestions.length > 0 && (
                              <optgroup label="Proposées">
                                {suggestions.map((s) => <option key={s.id} value={`${s.kind}:${s.id}`}>{s.exact ? "✓ " : ""}{s.text}</option>)}
                              </optgroup>
                            )}
                            {line.amountCents > 0 && openInvoices.length > 0 && (
                              <optgroup label="Autres factures en attente">
                                {openInvoices.filter((o) => !suggestions.some((s) => s.id === o.value)).map((o) => <option key={o.value} value={`invoice:${o.value}`}>{o.label}</option>)}
                              </optgroup>
                            )}
                            <option value="ignore">Écarter (frais, virement interne…)</option>
                          </select>
                        </ActionForm>
                      ) : (
                        <div className="flex items-center gap-2 text-xs">
                          <span>{invoiceNumber ? `Facture ${invoiceNumber}` : expenseLabel ? `Dépense : ${expenseLabel}` : "Écartée"}</span>
                          {!line.paymentId && (
                            <ActionForm action={unmatchBankLineAction} submit="Annuler" variant="secondary">
                              <input type="hidden" name="lineId" value={line.id} />
                            </ActionForm>
                          )}
                        </div>
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Importer un relevé">
            <ActionForm action={importStatementAction} submit="Importer" className="space-y-2">
              <input type="file" name="file" accept=".csv,.ofx,.qfx,text/csv" required aria-label="Relevé bancaire" className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-paper file:px-3 file:py-1.5 file:text-sm" />
            </ActionForm>
            <p className="mt-2 text-xs text-muted">Export CSV ou OFX de l&apos;espace bancaire (colonnes date, libellé, montant ou débit / crédit). Les opérations déjà importées sont reconnues et ne sont pas dupliquées.</p>
          </Card>
          {status === "unmatched" && (counts.unmatched ?? 0) > 0 && (
            <Card title="Rapprochement automatique">
              <ActionForm action={autoMatchAction} submit="Lancer" variant="secondary" />
              <p className="mt-2 text-xs text-muted">Ne valide que les cas sûrs : montant exact et numéro de facture ou nom du client présents dans le libellé. Le reste vous est proposé ligne par ligne.</p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
