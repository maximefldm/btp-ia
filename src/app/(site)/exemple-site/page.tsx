import { EXAMPLES } from "@/components/artisan-site/examples";
import { LiveSite } from "@/components/artisan-site/live";

export const metadata = { title: "Exemple de site d'artisan", robots: { index: false } };

const LABELS: Record<string, string> = { plomberie: "Plombier", couverture: "Couvreur", electricite: "Électricien", construction: "Construction" };

export default async function ExamplePage({ searchParams }: { searchParams: Promise<{ metier?: string }> }) {
  const { metier } = await searchParams;
  const key = metier && Object.hasOwn(EXAMPLES, metier) ? metier : "plomberie";
  const e = EXAMPLES[key];
  return (
    <>
      <nav aria-label="Exemples" className="as-examples">
        <span>Exemple, entreprise fictive</span>
        {Object.entries(LABELS).map(([k, l]) => <a key={k} href={`/exemple-site?metier=${k}`} aria-current={k === key ? "page" : undefined}>{l}</a>)}
      </nav>
      <LiveSite key={key} site={e} note="Site d'exemple : rien n'est envoyé. Sur un vrai site, la demande arrive dans BTP IA." />
    </>
  );
}
