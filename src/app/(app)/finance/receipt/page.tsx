import { requireCtx } from "@/server/auth/session";
import { can, grantOf, requirePerm } from "@/server/permissions";
import { listSites } from "@/server/services/sites";
import { listSuppliers } from "@/server/services/stock";
import { ReceiptForm } from "@/components/receipt-form";
import { Card, LinkButton, PageHeader } from "@/components/ui";

export const metadata = { title: "Ajouter un ticket" };

export default async function ReceiptPage({ searchParams }: { searchParams: Promise<{ siteId?: string }> }) {
  const ctx = await requireCtx();
  requirePerm(ctx, "expenses.write");
  const { siteId } = await searchParams;
  const [sites, suppliers] = await Promise.all([listSites(ctx, {}), can(ctx, "stock.read") ? listSuppliers(ctx) : []]);
  return (
    <>
      <PageHeader title="Ajouter un ticket" subtitle="Prenez le ticket ou la facture en photo : la dépense se remplit toute seule, vous vérifiez, c'est rangé." actions={can(ctx, "finance.read") ? <LinkButton href="/finance">Finances</LinkButton> : null} />
      <Card className="mx-auto max-w-4xl">
        <ReceiptForm sites={sites.filter((s) => s.status !== "archived").map((s) => ({ id: s.id, name: s.name }))} suppliers={suppliers.map((s) => ({ id: s.id, name: s.name }))} siteId={siteId ?? null} siteRequired={grantOf(ctx, "expenses.write")?.scope !== "all"} />
      </Card>
    </>
  );
}
