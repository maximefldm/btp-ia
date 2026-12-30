import Link from "@/components/link";
import { connectPage } from "@/server/lib/connect-page";
import { listProducts } from "@/server/services/connect";
import { storefront } from "@/server/services/connect-shop";
import { ConnectTabs, ProductImage } from "@/components/connect-parts";
import { Badge, Card, PageHeader } from "@/components/ui";
import { AVAILABILITY, cheaperThan, FAMILIES, LINK_LEVEL, type ShopProduct } from "@/lib/connect-catalog";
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

function ProductCard({ p, cheaper, from }: { p: ShopProduct; cheaper: boolean; /** Prix de la meilleure alternative moins chère. */ from?: number }) {
  const a = p.link === "soon" ? LINK_LEVEL.soon : AVAILABILITY[p.availability];
  return (
    <Link href={`/connect/products/${p.key}`} className="card press flex flex-col overflow-hidden p-0 hover:border-line-2">
      <div className="relative">
        <ProductImage p={p} className="aspect-[4/3] w-full" />
        {cheaper && <span className="absolute left-3 top-3 rounded-full bg-[#15764b] px-3 py-1 text-[13px] font-semibold text-white shadow">Moins cher</span>}
      </div>
      <div className="flex flex-1 flex-col p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-base font-semibold">{p.name}</h3>
        <Badge tone={a.tone}>{a.label}</Badge>
      </div>
      <p className="mt-1 flex-1 text-sm text-ink-2">{p.tagline}</p>
      {from !== undefined && <p className="mt-2.5 text-sm font-medium text-ok">Existe en moins cher, dès {euros(from)} HT</p>}
      <div className="mt-3.5 flex items-baseline justify-between gap-2 border-t border-line pt-3 text-sm">
        <span className="font-semibold tabular-nums">{p.link === "soon" ? "Pas encore en vente" : p.price ? `${euros(p.price.htCents)} HT` : "Prix sur demande"}</span>
        <span className="text-accent">Découvrir</span>
      </div>
      </div>
    </Link>
  );
}

const VIEWS = [{ key: "", label: "Par usage" }, { key: "prix", label: "Du moins cher au plus cher" }, { key: "petits-prix", label: "Les choix moins chers" }];
const rank = (p: ShopProduct) => (p.link === "soon" ? 2e9 : p.price?.htCents ?? 1e9);

export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ voir?: string }> }) {
  const { see, shop } = await connectPage();
  const { voir: voirAsked } = await searchParams;
  const voir = VIEWS.find((x) => x.key === voirAsked)?.key ?? "";
  const [products, { open }] = await Promise.all([listProducts(), storefront()]);
  const better = new Set(products.flatMap((p) => cheaperThan(p, products).map((x) => x.key)));
  const card = (p: ShopProduct) => <ProductCard key={p.key} p={p} cheaper={better.has(p.key)} from={cheaperThan(p, products)[0]?.price?.htCents} />;
  const byPrice = products.filter((p) => voir !== "petits-prix" || better.has(p.key)).sort((a, b) => rank(a) - rank(b));
  return (
    <>
      <PageHeader title="BTP IA Connect" subtitle={shop ? "Les appareils utiles sur un chantier, à commander et à relier à BTP IA." : "Les appareils de chantier à relier à BTP IA."} />
      <ConnectTabs current="/connect" see={see} />
      <div className="space-y-7">
        {shop && (
          <nav aria-label="Trier les appareils" className="flex flex-wrap gap-2">
            {VIEWS.map((x) => <Link key={x.key} href={x.key ? `/connect?voir=${x.key}` : "/connect"} scroll={false} aria-current={x.key === voir ? "true" : undefined} className={`press rounded-full border px-3.5 py-2 text-sm ${x.key === voir ? "border-accent-line bg-accent-soft font-semibold" : "border-line bg-paper text-ink-2 hover:bg-soft"}`}>{x.label}{x.key === "petits-prix" && ` (${better.size})`}</Link>)}
          </nav>
        )}
        {shop && voir && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{byPrice.map(card)}</div>}
        {shop && !voir && SHELVES.map((s) => {
          // Les appareils en photo d'abord : ce sont eux qui donnent envie d'ouvrir le rayon.
          const items = products.filter((p) => s.categories.includes(p.category)).sort((a, b) => Number(!!b.photo) - Number(!!a.photo));
          return items.length ? (
            <section key={s.title} aria-label={s.title}>
              <h2 className="text-lg font-semibold">{s.title}</h2>
              <p className="mb-3 text-sm text-muted">{s.hint}</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{items.map(card)}</div>
            </section>
          ) : null;
        })}
        {shop && <p className="text-xs text-muted">{open ? "Produits vendus par BTP IA, livrés chez vous ou sur le chantier." : "Produits vendus par BTP IA. Le paiement n'est pas encore ouvert : vous pouvez déjà faire vos demandes."}</p>}
        <Card title={shop ? "Vous avez déjà des appareils ?" : "Ce qui peut se relier"}>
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
