import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { orNotFound, requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { listTakeoffs } from "@/server/services/takeoffs";
import { Card, Empty, LinkButton, PageHeader, Table, Td } from "@/components/ui";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Métrés" };

export default async function TakeoffsPage() {
  const ctx = await requireCtx();
  requirePage(ctx, "quotes.read");
  const rows = await orNotFound(listTakeoffs(ctx));
  return (
    <>
      <PageHeader title="Métrés" subtitle="Entrez les dimensions, BTP IA calcule les quantités et prépare le devis." actions={<><LinkButton href="/quotes">Devis</LinkButton>{can(ctx, "quotes.write") && <LinkButton href="/quotes/takeoffs/new" variant="primary">Nouveau métré</LinkButton>}</>} />
      <Card>
        {rows.length ? (
          <Table head={["Nom", "Chantier", "Ouvrages", "Date", "Devis"]}>
            {rows.map(({ t, siteName }) => (
              <tr key={t.id} className="hover:bg-soft">
                <Td><Link href={`/quotes/takeoffs/${t.id}`} className="font-medium hover:underline">{t.name}</Link>{t.items.some((i) => i.check) && <span className="ml-2 text-xs text-warn">à vérifier</span>}</Td>
                <Td>{siteName ?? "—"}</Td>
                <Td>{t.items.length}</Td>
                <Td>{dateFr(t.createdAt)}</Td>
                <Td>{t.quoteId ? <Link href={`/quotes/${t.quoteId}`} className="text-accent hover:underline">Voir le devis</Link> : "—"}</Td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Aucun métré. L&apos;IA peut aussi le préparer à partir d&apos;un plan PDF.</Empty>}
      </Card>
    </>
  );
}
