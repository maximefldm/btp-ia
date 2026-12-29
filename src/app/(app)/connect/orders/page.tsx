import Link from "@/components/link";
import { connectPage } from "@/server/lib/connect-page";
import { listOrders } from "@/server/services/connect";
import { ConnectTabs } from "@/components/connect-parts";
import { Badge, Card, Empty, PageHeader, Table, Td } from "@/components/ui";
import { ORDER_STATUS } from "@/lib/connect";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Commandes Connect" };

export default async function OrdersPage() {
  const { ctx, see } = await connectPage("purchasing.request");
  const orders = await listOrders(ctx);
  return (
    <>
      <PageHeader title="Commandes Connect" subtitle="Du besoin à l'appareil relié." />
      <ConnectTabs current="/connect/orders" see={see} />
      <Card>
        {orders.length ? (
          <Table head={["Produit", "Étape", "Chantier", "Demandé par", "Date"]}>
            {orders.map(({ o, siteName, by }) => (
              <tr key={o.id}>
                <Td><Link href={`/connect/orders/${o.id}`} className="font-medium hover:underline">{o.productName}{o.quantity > 1 && ` × ${o.quantity}`}</Link></Td>
                <Td><Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge></Td>
                <Td>{siteName ?? "Toute l'entreprise"}</Td>
                <Td>{by ?? "—"}</Td>
                <Td>{dateFr(o.createdAt)}</Td>
              </tr>
            ))}
          </Table>
        ) : <Empty>Aucune commande. Choisissez un produit dans le catalogue.</Empty>}
      </Card>
    </>
  );
}
