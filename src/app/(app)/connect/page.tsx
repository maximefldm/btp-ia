import Link from "next/link";
import { connectPage } from "@/server/lib/connect-page";
import { listProducts } from "@/server/services/connect";
import { ConnectTabs, DeviceIcon } from "@/components/connect-parts";
import { Badge, Card, PageHeader } from "@/components/ui";
import { AVAILABILITY, FAMILIES, LINK_LEVEL, type Product } from "@/lib/connect-catalog";
import { euros } from "@/lib/format";
import type { DeviceCategory } from "@/lib/connect";

export const metadata = { title: "BTP IA Connect" };

const SHELVES: { title: string; hint: string; categories: DeviceCategory[] }[] = [
  { title: "Parler sans les mains", hint: "Patchs et casques reliés à l'assistant", categories: ["voice"] },
  { title: "Lunettes et 3D", hint: "Voir un plan, une consigne ou une maison en 3D", categories: ["glasses"] },
  { title: "Mesurer", hint: "Des cotes sans rien taper", categories: ["measure"] },
  { title: "Suivre le matériel et l'ambiance", hint: "Engins, température, bruit, poussières", categories: ["tracker", "sensor", "safety", "hub"] },
  { title: "Filmer et contrôler", hint: "Photos 360° et images thermiques", categories: ["camera"] },
];

function ProductCard({ p }: { p: Product }) {
  const a = p.link === "soon" ? LINK_LEVEL.soon : AVAILABILITY[p.offer.availability];
  return (
    <Link href={`/connect/products/${p.key}`} className="card press flex flex-col p-4 hover:border-line-2 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <span aria-hidden className="tile inline-flex h-14 w-14 items-center justify-center rounded-2xl"><DeviceIcon category={p.category} product={p.key} size={28} /></span>
        <Badge tone={a.tone}>{a.label}</Badge>
      </div>
      <h3 className="mt-3.5 text-base font-semibold">{p.name}</h3>
      <p className="mt-1 flex-1 text-sm text-ink-2">{p.tagline}</p>
      <div className="mt-3.5 flex items-baseline justify-between gap-2 border-t border-line pt-3 text-sm">
        <span className="font-semibold tabular-nums">{p.offer.priceCents != null ? `Environ ${euros(p.offer.priceCents)}` : p.link === "soon" ? "Pas encore en vente" : "Prix à la commande"}</span>
        <span className="text-accent">Découvrir</span>
      </div>
    </Link>
  );
}

export default async function ConnectPage() {
  const { ctx, see } = await connectPage();
  const products = await listProducts(ctx);
  return (
    <>
      <PageHeader title="BTP IA Connect" subtitle="Les appareils utiles sur un chantier, à commander et à relier à BTP IA." />
      <ConnectTabs current="/connect" see={see} />
      <div className="space-y-7">
        {SHELVES.map((s) => {
          const items = products.filter((p) => s.categories.includes(p.category));
          return items.length ? (
            <section key={s.title} aria-label={s.title}>
              <h2 className="text-lg font-semibold">{s.title}</h2>
              <p className="mb-3 text-sm text-muted">{s.hint}</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{items.map((p) => <ProductCard key={p.key} p={p} />)}</div>
            </section>
          ) : null;
        })}
        <p className="text-xs text-muted">Produits vendus et livrés par des revendeurs, dont le nom s&apos;affiche avant de commander. BTP IA peut toucher une commission. L&apos;ordre des produits n&apos;en dépend pas.</p>
        <Card title="Vous avez déjà des appareils ?">
          <p className="mb-3 text-sm text-ink-2">BTP IA ne vous enferme pas dans une marque. Voici ce qui peut se relier aujourd&apos;hui.</p>
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {FAMILIES.map((f) => (
              <li key={f.name} className="border-t border-line py-3 text-sm">
                <div className="flex items-start justify-between gap-3"><span className="font-semibold">{f.name}</span><Badge tone={LINK_LEVEL[f.state].tone}>{LINK_LEVEL[f.state].label}</Badge></div>
                <p className="mt-0.5 text-ink-2">{f.how}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
