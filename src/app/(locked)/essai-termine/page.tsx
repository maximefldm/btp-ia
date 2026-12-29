import { redirect } from "next/navigation";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import Link from "@/components/link";
import { requireCtxEvenLocked } from "@/server/auth/session";
import { adCampaigns, documents, invoices } from "@/server/db/schema";
import { nativeApp } from "@/server/lib/native";
import { read } from "@/server/services/_base";
import { companiesOf } from "@/server/services/accounts";
import { cancelClosureAction } from "@/app/_actions/privacy";
import { logoutAction, switchCompanyAction } from "@/app/_actions/auth";
import { ActionForm } from "@/components/action-form";
import { BillingPanel } from "@/components/billing-panel";
import { CloseCompany } from "@/components/close-company";
import { Card } from "@/components/ui";
import { dateFr, euros } from "@/lib/format";

export const metadata = { title: "Accès arrêté", robots: { index: false } };
const PAGE = 100;

/** Accès arrêté à la fin de l'essai : s'abonner, reprendre ses données ou les effacer. Rien n'est supprimé par le blocage. */
export default async function TrialEndedPage({ searchParams }: { searchParams: Promise<{ paiement?: string; p?: string }> }) {
  const ctx = await requireCtxEvenLocked();
  const { paiement, p } = await searchParams;
  // Retour de Stripe : la vérification reste visible, même si l'accès vient d'être rouvert.
  if (!ctx.locked && !paiement) redirect("/");
  const owner = ctx.role === "owner", native = await nativeApp(), page = Math.max(0, Math.min(500, Number(p) || 0));
  const others = (await companiesOf(ctx.userId)).filter((c) => c.id !== ctx.companyId);
  const mine = owner && ctx.locked ? await read(ctx, async (tx) => ({
    invoices: await tx.select({ id: invoices.id, number: invoices.number, title: invoices.title, ttc: invoices.totalTtcCents }).from(invoices).where(ne(invoices.status, "draft")).orderBy(desc(invoices.createdAt)).limit(PAGE + 1).offset(page * PAGE),
    docs: await tx.select({ id: documents.id, name: documents.name }).from(documents).where(isNull(documents.deletedAt)).orderBy(desc(documents.createdAt)).limit(PAGE + 1).offset(page * PAGE),
    ads: (await tx.select({ n: sql<number>`count(*)::int` }).from(adCampaigns).where(and(eq(adCampaigns.status, "active"), inArray(adCampaigns.channel, ["meta", "google"]))))[0].n,
  })) : null;
  const more = !!mine && (mine.invoices.length > PAGE || mine.docs.length > PAGE);
  const year = new Date().getFullYear();
  return (
    <main className="mx-auto max-w-4xl px-4 pb-12 pt-[calc(2rem+var(--safe-top))]">
      <header className="mb-6">
        <h1 className="text-3xl font-semibold tracking-tight">{ctx.locked ? (native ? "Accès en pause" : "Votre essai est terminé") : "Merci, votre accès est rouvert"}</h1>
        <p className="mt-2 max-w-2xl text-base">
          {!ctx.locked ? "Vous retrouvez tout comme avant." : !owner ? `L'accès de ${ctx.companyName} est arrêté pour le moment. Rien n'est effacé. ${ctx.role === "client" ? "Pour vos documents, contactez directement l'entreprise." : "Parlez-en au patron de l'entreprise."}`
            : native ? `L'accès de ${ctx.companyName} est en pause. Vos chantiers, devis, factures et photos sont conservés. Contactez l'assistance BTP IA.`
              : `Pour continuer avec ${ctx.companyName}, choisissez une formule. Vos chantiers, devis, factures et photos sont conservés : vous les retrouvez aussitôt.`}
        </p>
        {!ctx.locked && <Link href="/" className="press mt-4 inline-block rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white">Ouvrir BTP IA</Link>}
      </header>
      <div className="grid gap-4">
        {/* Dans l'application des magasins : ni essai, ni prix, ni achat, ni lien vers le site (D-046). */}
        {owner && !native && <BillingPanel ctx={ctx} paiement={paiement} />}
        {mine && (
          <>
            {mine.ads > 0 && <Card title="Vos publicités continuent"><p className="text-sm">{mine.ads} campagne(s) toujours en cours sur votre compte Meta ou Google. Arrêtez-les là-bas si vous ne continuez pas.</p></Card>}
            <Card title="Récupérer vos données">
              <p className="text-sm">Vous devez garder vos factures 10 ans et le journal des paiements 6 ans. Vos clients peuvent encore signer et payer avec les liens déjà reçus.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a href="/api/export/company" className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Toutes les données (fichier JSON)</a>
                {[year, year - 1].map((y) => <a key={y} href={`/api/export/payments?from=${y}-01-01&to=${y}-12-31`} className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm">Journal des paiements {y}</a>)}
              </div>
              {(mine.invoices.length > 0 || mine.docs.length > 0 || page > 0) && (
                <details className="mt-3 text-sm" open={page > 0}>
                  <summary className="cursor-pointer py-1 font-medium">Factures et documents, un par un</summary>
                  <ul className="mt-2 divide-y divide-line">
                    {mine.invoices.slice(0, PAGE).map((i) => <li key={i.id} className="flex justify-between gap-3 py-2"><a href={`/api/invoices/${i.id}/pdf?download=1`} className="min-w-0 underline [overflow-wrap:anywhere]">{i.number}, {i.title}</a><span className="shrink-0 tabular-nums">{euros(i.ttc)}</span></li>)}
                    {mine.docs.slice(0, PAGE).map((d) => <li key={d.id} className="py-2"><a href={`/api/documents/${d.id}`} target="_blank" rel="noopener" className="underline [overflow-wrap:anywhere]">{d.name}</a></li>)}
                  </ul>
                  <div className="mt-2 flex gap-4">{page > 0 && <Link href={`/essai-termine?p=${page - 1}`} className="underline">Page précédente</Link>}{more && <Link href={`/essai-termine?p=${page + 1}`} className="underline">Page suivante</Link>}</div>
                </details>
              )}
            </Card>
            {ctx.settings.closure ? (
              <Card title={`Fermeture prévue le ${dateFr(ctx.settings.closure.eraseOn)}`}><p className="text-sm">Ce jour-là, toutes les données de l&apos;entreprise seront effacées.</p><ActionForm action={cancelClosureAction} submit="Annuler la fermeture" variant="secondary" /></Card>
            ) : <CloseCompany name={ctx.companyName} />}
          </>
        )}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 px-1 text-sm">
          {others.length > 0 && (
            <form action={switchCompanyAction} className="flex gap-2">
              <select name="companyId" aria-label="Autre entreprise" className="rounded-lg border border-line bg-paper px-2 py-2">{others.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              <button className="press rounded-lg border border-line bg-paper px-3">Ouvrir</button>
            </form>
          )}
          <Link href="/assistance" className="underline">Assistance</Link>
          <Link href="/settings/security" className="underline">Mon compte et mes données personnelles</Link>
          <form action={logoutAction}><button className="underline">Se déconnecter</button></form>
        </div>
      </div>
    </main>
  );
}
