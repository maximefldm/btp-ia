import { redirect } from "next/navigation";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { PAGE_SIZE } from "@/server/services/_base";
import { can } from "@/server/permissions";
import { listInvoices, receivables } from "@/server/services/billing";
import { Badge, Card, Empty, LinkButton, PageHeader, Pager, Table, Td } from "@/components/ui";
import { dueNow } from "@/lib/progress-billing";
import { INVOICE_KIND, INVOICE_STATUS, dateFr, euros, euros0, invoiceStatus } from "@/lib/format";
import { Breakdown, PALETTE } from "@/components/charts";

export const metadata = { title: "Factures" };

const isLate = (i: Parameters<typeof dueNow>[0]) => {
  const d = dueNow(i);
  return d.cents > 0 && !!d.since && d.since < new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
};

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; overdue?: string; page?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  requirePage(ctx, "invoices.read");
  const { q, status, overdue, page: pageParam } = await searchParams;
  const page = Math.max(1, Math.trunc(Number(pageParam)) || 1);
  const [found, open] = await Promise.all([listInvoices(ctx, { q, status, overdue: overdue === "1", page }), receivables(ctx)]);
  const aging = ([["due", "Pas encore échu", PALETTE.revenue], ["d30", "Retard jusqu'à 30 jours", PALETTE.expenses], ["d60", "De 31 à 60 jours", "color-mix(in srgb, var(--color-danger) 65%, var(--color-paper))"], ["more", "Plus de 60 jours", PALETTE.danger]] as const).map(([k, label, color]) => {
    const b = open.find((o) => o.bucket === k);
    return { label, color, value: b?.cents ?? 0, text: euros0(b?.cents ?? 0), detail: b ? `${b.count} facture${b.count > 1 ? "s" : ""}` : "aucune facture" };
  });
  const dueTotal = aging.reduce((s, a) => s + a.value, 0);
  const rows = found.slice(0, PAGE_SIZE);
  return (
    <>
      <PageHeader title="Factures" subtitle="Depuis un devis accepté, ou directement pour un petit dépannage." actions={can(ctx, "invoices.write") ? <LinkButton href="/invoices/new" variant="primary">Nouvelle facture</LinkButton> : null} />
      {dueTotal > 0 && (
        <Card title={`À encaisser : ${euros0(dueTotal)}`} icon={null} className="mb-4" actions={aging.slice(1).some((a) => a.value > 0) && overdue !== "1" && <LinkButton href="/invoices?overdue=1">Voir les retards</LinkButton>}>
          <Breakdown label="Reste à encaisser selon le retard" parts={aging} />
        </Card>
      )}
      <Card>
        <form className="mb-4 flex flex-wrap gap-2">
          <input name="q" type="search" aria-label="Rechercher une facture" defaultValue={q} placeholder="Numéro, objet, client" className="min-w-60 flex-1 rounded-lg border border-line px-3 py-2 text-sm" />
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
                  {["issued", "partially_paid"].includes(i.status) && i.kind !== "credit_note" && isLate(i) ? <Badge tone="red">En retard</Badge> : <Badge tone={invoiceStatus(i).tone}>{invoiceStatus(i).label}</Badge>}
                </Td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Aucune facture.</Empty>}
        <Pager path="/invoices" params={{ q, status, overdue }} page={page} more={found.length > PAGE_SIZE} />
      </Card>
    </>
  );
}
