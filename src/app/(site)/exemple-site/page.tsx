import { EXAMPLES } from "@/components/artisan-site/examples";
import { LiveSite } from "@/components/artisan-site/live";

export const metadata = { title: "Exemple de site d'artisan", robots: { index: false } };

const LABELS: Record<string, string> = { construction: "Construction", couverture: "Couvreur", plomberie: "Plombier", electricite: "Électricien" };

export default async function ExamplePage({ searchParams }: { searchParams: Promise<{ metier?: string }> }) {
  const { metier } = await searchParams;
  const key = metier && Object.hasOwn(EXAMPLES, metier) ? metier : "construction";
  const e = EXAMPLES[key], at = (f: string) => `/site-artisan/${f}`;
  return (
    <>
      <nav aria-label="Exemples" className="as-examples">
        <span>Exemple, entreprise fictive</span>
        {Object.entries(LABELS).map(([k, l]) => <a key={k} href={`/exemple-site?metier=${k}`} aria-current={k === key ? "page" : undefined}>{l}</a>)}
      </nav>
      <LiveSite key={key} site={{ ...e, works: e.works.map((w) => ({ ...w, image: at(w.image), before: w.before && at(w.before) })) }} note="Site d'exemple : rien n'est envoyé. Sur un vrai site, la demande arrive dans BTP IA." />
    </>
  );
}
