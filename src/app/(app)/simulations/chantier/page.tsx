import { requireCtx } from "@/server/auth/session";
import { orNotFound, requirePage } from "@/server/lib/page";
import { presignFor, quotesToSimulate } from "@/server/services/presign";
import { PresignSimulator } from "@/components/presign-simulator";
import { LinkButton, PageHeader } from "@/components/ui";

export const metadata = { title: "Simuler avant de signer" };

export default async function PresignPage({ searchParams }: { searchParams: Promise<{ quote?: string; equipe?: string; debut?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "finance.read");
  const { quote, equipe, debut } = await searchParams;
  const [setup, choices] = await Promise.all([orNotFound(presignFor(ctx, quote || null)), quotesToSimulate(ctx)]);
  // Équipe et date dites à l'assistant.
  const crew = Number(equipe), inputs = { ...setup.inputs, ...(crew >= 1 && crew <= 200 && { crew: Math.round(crew) }), ...(debut && /^\d{4}-\d{2}-\d{2}$/.test(debut) && { startDate: debut }) };
  return (
    <>
      <PageHeader title="Simuler avant de signer" subtitle={setup.quote ? `Devis ${setup.quote.number} · ${setup.client}` : "Durée, équipe, coûts et marge d'un chantier, avant de vous engager."} actions={setup.quote ? <LinkButton href={`/quotes/${setup.quote.id}`}>Voir le devis</LinkButton> : <LinkButton href="/simulations">Simulations</LinkButton>} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <label className="block min-w-0 flex-1 sm:max-w-md">
          <span className="mb-1 block text-xs font-medium text-ink-2">Partir d&apos;un devis</span>
          <select name="quote" defaultValue={setup.quote?.id ?? ""} className="w-full rounded-lg border border-line-2 bg-paper px-3 py-2 text-sm">
            <option value="">Sans devis</option>
            {setup.quote && !choices.some((c) => c.id === setup.quote!.id) && <option value={setup.quote.id}>{setup.quote.number} · {setup.quote.title}</option>}
            {choices.map((c) => <option key={c.id} value={c.id}>{c.number} · {c.title} ({c.client})</option>)}
          </select>
        </label>
        <button className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium">Reprendre ses chiffres</button>
      </form>
      <PresignSimulator key={setup.quote?.id ?? "libre"} setup={{ ...setup, inputs }} />
    </>
  );
}
