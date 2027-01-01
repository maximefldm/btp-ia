import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { listTemplates } from "@/server/services/quote-templates";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, LinkButton, PageHeader } from "@/components/ui";
import { euros0, roundCents } from "@/lib/format";
import { addStarterTemplatesAction } from "@/app/_actions/billing";

export const metadata = { title: "Modèles de devis" };

export default async function TemplatesPage() {
  const ctx = await requireCtx();
  requirePage(ctx, "quotes.write");
  const rows = await listTemplates(ctx);
  return (
    <>
      <PageHeader title="Modèles de devis" subtitle="Vos trames prêtes à reprendre. Modifier un modèle ne change pas les devis déjà faits." actions={<LinkButton href="/quotes">Devis</LinkButton>} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((t) => {
          const total = t.lines.reduce((n, l) => n + roundCents(l.quantity * l.unitPriceCents), 0);
          const missing = t.lines.filter((l) => !l.unitPriceCents).length;
          return (
            <Card key={t.id} title={t.name}>
              <p className="text-sm text-ink-2">{t.lines.length} ligne{t.lines.length > 1 ? "s" : ""}{total ? ` · ${euros0(total)} HT` : ""}</p>
              {missing > 0 && <p className="mt-1"><Badge tone="amber">{missing} prix à compléter</Badge></p>}
              <p className="mt-2 line-clamp-2 text-[13px] text-ink-2">{t.lines.slice(0, 4).map((l) => l.label).join(", ")}</p>
              <div className="mt-3 flex flex-wrap gap-2"><LinkButton href={`/quotes/new?template=${t.id}`} variant="primary">Faire un devis</LinkButton><LinkButton href={`/quotes/templates/${t.id}`}>Modifier</LinkButton></div>
            </Card>
          );
        })}
        <Card title="Ajouter un modèle">
          <p className="text-sm text-ink-2">Ouvrez un <Link href="/quotes" className="text-accent hover:underline">devis</Link> qui vous plaît, puis « Enregistrer comme modèle ».</p>
          <ActionForm action={addStarterTemplatesAction} submit="Ajouter les trames de départ" variant="secondary" className="mt-3">
            <p className="text-sm text-ink-2">Ou partez des postes habituels du bâtiment (salle de bains, peinture, électricité, toiture…), sans prix : vous mettez les vôtres.</p>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
