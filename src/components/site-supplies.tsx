import Link from "@/components/link";
import { Hammer, Truck } from "lucide-react";
import { Badge, Card } from "@/components/ui";
import { PO_STATUS_LABEL, dateFr, euros, qtyFr } from "@/lib/format";

type Order = { id: string; number: string; status: string; supplier: string; expectedDate: string | null; deliveredAt: Date | null; totalHtCents: number | null };
type Used = { id: string; name: string; unit: string; quantity: number };

/** Commandes, livraisons attendues, matériel sur place et fournitures sorties du stock pour ce chantier. */
export function SiteSupplies({ siteId, today, orders, equipment, used, canOrder }: { siteId: string; today: string; orders: Order[]; equipment: { id: string; name: string; reference?: string | null }[]; used: Used[]; canOrder: boolean }) {
  const pending = (o: Order) => ["approved", "ordered", "partially_delivered"].includes(o.status);
  return (
    <>
      <Card title="Commandes et livraisons" count={orders.length} icon={<Truck size={17} />} actions={canOrder && <Link href={`/purchases?site=${siteId}#nouvelle`} className="text-sm font-medium text-accent hover:underline">Commander</Link>}>
        {orders.length ? (
          <ul className="divide-y divide-line">
            {orders.map((o) => {
              const late = pending(o) && !!o.expectedDate && o.expectedDate < today;
              return (
                <li key={o.id} className="py-2 first:pt-0 last:pb-0">
                  <Link href={`/purchases/${o.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm hover:underline">
                    <span className="min-w-0 flex-1 basis-40"><span className="font-semibold">{o.supplier}</span> <span className="block text-[13px] text-ink-2">{o.number}{o.totalHtCents ? ` · ${euros(o.totalHtCents)} HT` : ""}</span></span>
                    <span className={`text-[13px] ${late ? "font-semibold text-danger" : "text-ink-2"}`}>{o.deliveredAt ? `livrée le ${dateFr(o.deliveredAt)}` : o.expectedDate ? `${late ? "en retard, " : ""}attendue le ${dateFr(o.expectedDate)}` : "sans date"}</span>
                    <Badge tone={PO_STATUS_LABEL[o.status]?.tone}>{PO_STATUS_LABEL[o.status]?.label}</Badge>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-ink-2">Aucune commande pour ce chantier.</p>
        )}
      </Card>
      <Card title="Matériel et fournitures" icon={<Hammer size={17} />} actions={<Link href="/stock" className="text-sm font-medium text-accent hover:underline">Stock</Link>}>
        {equipment.length + used.length === 0 && <p className="text-sm text-ink-2">Rien n&apos;est sorti du dépôt pour ce chantier.</p>}
        {equipment.length > 0 && (
          <>
            <p className="text-xs text-muted">Sur place</p>
            <ul className="mb-2 text-sm">{equipment.map((e) => <li key={e.id} className="py-0.5"><Link href={`/stock/${e.id}`} className="font-medium hover:underline">{e.name}</Link>{e.reference ? <span className="text-muted"> · {e.reference}</span> : null}</li>)}</ul>
          </>
        )}
        {used.length > 0 && (
          <>
            <p className="text-xs text-muted">Fournitures utilisées</p>
            <ul className="text-sm">{used.map((u) => <li key={u.id} className="flex justify-between gap-3 py-0.5"><Link href={`/stock/${u.id}`} className="min-w-0 truncate hover:underline">{u.name}</Link><span className="shrink-0 tabular-nums">{qtyFr(u.quantity)} {u.unit}</span></li>)}</ul>
          </>
        )}
      </Card>
    </>
  );
}
