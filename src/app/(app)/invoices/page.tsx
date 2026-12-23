import { redirect } from "next/navigation";
import Link from "next/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listInvoices } from "@/server/services/billing";
import { Badge, Card, Empty, LinkButton, PageHeader, Table, Td } from "@/components/ui";
import { INVOICE_KIND, INVOICE_STATUS, dateFr, euros, invoiceStatus } from "@/lib/format";

export const metadata = { title: "Factures" };

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ status?: string; overdue?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { status, overdue } = await searchParams;
  const rows = await listInvoices(ctx, { status, overdue: overdue === "1" });
  return (
    <>
      <PageHeader title="Factures" subtitle="Depuis un devis accepté, ou directement pour un petit dépannage." actions={can(ctx, "invoices.write") ? <LinkButton href="/invoices/new" variant="primary">Nouvelle facture</LinkButton> : null} />
      <Card>
        <form className="mb-4 flex flex-wrap gap-2">
          <select name="status" defaultValue={status ?? ""} className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Statut">
            <option value="">Toutes</option>
            {Object.entries(INVOICE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="overdue" value="1" defaultChecked={overdue === "1"} /> En retard</label>
          <button className="press rounded-lg border border-line px-3 py-2 text-sm">Filtrer</button>
        </form>
        {rows.length ? (
          <Table head={["Numéro", "Type", "Client", "Chantier", "Échéance", "TTC", "Reste dû", "Statut"]}>
            {rows.map(({ invoice: i, clientName, siteName }) => (
              <tr key={i.id} className="hover:bg-soft">
                <Td><Link href={`/invoices/${i.id}`} className="font-medium hover:underline">{i.number ?? "Brouillon"}</Link></Td>
                <Td>{INVOICE_KIND[i.kind]}</Td>
                <Td>{clientName}</Td>
                <Td>{siteName ?? "—"}</Td>
                <Td>{i.kind === "credit_note" ? "—" : dateFr(i.dueDate)}</Td>
                <Td className="tabular-nums">{euros(i.totalTtcCents)}</Td>
                <Td className="tabular-nums">{i.status === "draft" ? "—" : euros(i.totalTtcCents - i.paidCents - i.creditedCents)}</Td>
                <Td>
                  {["issued", "partially_paid"].includes(i.status) && i.kind !== "credit_note" && i.dueDate && i.dueDate < new Date().toISOString().slice(0, 10) ? <Badge tone="red">En retard</Badge> : <Badge tone={invoiceStatus(i).tone}>{invoiceStatus(i).label}</Badge>}
                </Td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Aucune facture.</Empty>}
      </Card>
    </>
  );
}
