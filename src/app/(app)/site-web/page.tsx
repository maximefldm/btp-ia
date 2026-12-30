import Link from "@/components/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { buyWebsiteAction, createWebsiteAction, publishWebsiteAction } from "@/app/_actions/website";
import { isStock } from "@/components/artisan-site/data";
import { ActionForm } from "@/components/action-form";
import { Check } from "@/components/check";
import { Badge, Card, LinkButton, PageHeader } from "@/components/ui";
import { WebsiteEditor } from "@/components/website-editor";
import { dateFr, euros } from "@/lib/format";
import { WEBSITE_PRICE_HT } from "@/lib/website";
import { requireCtx } from "@/server/auth/session";
import { nativeApp } from "@/server/lib/native";
import { can } from "@/server/permissions";
import { adPhotos } from "@/server/services/ads";
import { canWebsite, getWebsite, hasGoogleReviews, missingFor, websiteOffer } from "@/server/services/websites";

export const metadata = { title: "Mon site web" };

const EXAMPLES = [["construction", "Construction"], ["couverture", "Couverture"], ["plomberie", "Plomberie"], ["electricite", "Électricité"]];
const INCLUDED = [
  ["Votre réactivité dès l'arrivée", "Délai de réponse, urgences, horaires et devis gratuit : le visiteur sait tout de suite s'il peut compter sur vous."],
  ["Votre expérience en avant", "Vos années de métier et votre façon de travailler se voient dès l'arrivée. Le site compte les années tout seul."],
  ["De grandes photos", "Les vôtres, prises sur vos chantiers. En attendant, le site démarre avec de vraies photos de votre métier."],
  ["Des demandes de devis", "Le visiteur choisit ses travaux et laisse son numéro. Sa demande arrive dans votre Prospection et vous êtes prévenu."],
  ["Vos chantiers en avant et après", "Le visiteur compare les deux photos en glissant le doigt."],
  ["Un service par écran", "Chaque service a sa grande photo, qui glisse sur la précédente quand le visiteur descend."],
  ["Un site que vous changez vous-même", "Textes, photos, couleur et téléphone se modifient ici, quand vous voulez."],
];

export default async function WebsitePage({ searchParams }: { searchParams: Promise<{ paiement?: string }> }) {
  const ctx = await requireCtx();
  if (!canWebsite(ctx) || (await nativeApp())) notFound();
  const { paiement } = await searchParams;
  const w = await getWebsite(ctx);
  const ht = euros(WEBSITE_PRICE_HT).replace(",00", ""), ttc = euros(Math.round(WEBSITE_PRICE_HT * 1.2)).replace(",00", "");
  const conditions = (
    <ul className="space-y-1.5 text-sm">
      <li><b>{ht} HT, payés une seule fois</b> ({ttc} TTC). Pas d&apos;abonnement pour le site.</li>
      <li>L&apos;hébergement est compris tant que vous êtes abonné à BTP IA.</li>
      <li>L&apos;adresse, par exemple dupont-toiture.fr, est offerte la première année et mise à votre nom. Vous la renouvelez ensuite à vos frais.</li>
      <li>Si vous quittez BTP IA, vous gardez l&apos;adresse. Le site, lui, n&apos;est plus hébergé.</li>
    </ul>
  );

  if (!w) return (
    <>
      <PageHeader title="Mon site web" subtitle="Un site à votre nom, avec vos photos, vos services et vos avis. Vos clients vous appellent ou demandent un devis en un geste." />
      <Card className="mb-4">
        <div className="grid items-center gap-6 lg:grid-cols-[1.35fr_1fr]">
          <a href="/exemple-site?metier=plomberie" target="_blank" className="press block overflow-hidden rounded-xl"><Image src="/site-artisan/apercu.webp" alt="Site d'exemple d'un plombier à Annecy" width={1440} height={810} unoptimized priority className="h-auto w-full" /></a>
          <div>
            <h2 className="text-2xl font-semibold">{ht} HT, une seule fois</h2>
            <p className="mt-2 text-sm">Créez votre site et regardez-le tout de suite, sans payer. Vous payez seulement pour le mettre en ligne.</p>
            <ActionForm action={createWebsiteAction} submit="Créer mon site" className="mt-4" />
            <p className="mt-5 text-sm font-medium">Voir un exemple</p>
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-2 text-sm">{EXAMPLES.map(([k, l]) => <a key={k} href={`/exemple-site?metier=${k}`} target="_blank" className="py-1 underline">{l}</a>)}</p>
          </div>
        </div>
      </Card>
      <Card title="Ce que vous avez" className="mb-4"><dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">{INCLUDED.map(([t, d]) => <div key={t}><dt className="font-semibold">{t}</dt><dd className="mt-1 text-sm text-ink-2">{d}</dd></div>)}</dl></Card>
      <Card title="Prix et hébergement">{conditions}</Card>
    </>
  );

  const [offer, photos, missing, hasReviews] = await Promise.all([websiteOffer(), adPhotos(ctx, [w.content.hero, ...w.content.services.map((s) => s.photo), ...w.content.photos.flatMap((p) => [p.id, p.beforeId ?? ""])].filter((x) => !isStock(x))), missingFor(ctx, w), hasGoogleReviews(ctx)]);
  const address = w.domain ? `https://${w.domain}` : `/s/${w.slug}`;
  return (
    <>
      <PageHeader title="Mon site web" subtitle={w.published ? <>En ligne depuis le {dateFr(w.publishedAt)} : <a href={address} target="_blank" className="underline">{w.domain ?? "voir le site"}</a></> : "Pas encore visible du public"} actions={<LinkButton href="/site-web/apercu" variant="secondary">Voir l&apos;aperçu</LinkButton>} />
      {paiement === "ok" && !w.paidAt && <p role="status" className="mb-4 rounded-lg bg-soft p-3 text-sm">Paiement reçu, confirmation en cours. Rechargez la page dans une minute.</p>}
      {paiement === "annule" && !w.paidAt && <p role="status" className="mb-4 rounded-lg bg-soft p-3 text-sm">Paiement abandonné. Rien n&apos;a été débité, votre site est gardé.</p>}
      <Card title={w.paidAt ? "Mise en ligne" : "Payer et mettre en ligne"} className="mb-4" actions={<Badge tone={w.published ? "green" : w.paidAt ? "amber" : "gray"}>{w.published ? "En ligne" : w.paidAt ? "Payé, pas en ligne" : "Brouillon"}</Badge>}>
        {missing.length > 0 && <p className="mb-3 text-sm">Avant la mise en ligne, il manque : <b>{missing.join(", ")}</b>. {missing.some((m) => /SIRET|adresse/.test(m)) && <Link href="/settings/entreprise" className="underline">Ouvrir les paramètres de l&apos;entreprise</Link>}</p>}
        {w.paidAt ? (
          <>
            <p className="text-sm">Payé le {dateFr(w.paidAt)}.{w.domain ? "" : w.content.wantedDomain ? ` Nous nous occupons de l'adresse ${w.content.wantedDomain}. En attendant, le site répond à son adresse provisoire.` : " Indiquez plus bas l'adresse que vous souhaitez."}</p>
            <ActionForm action={publishWebsiteAction} submit={w.published ? "Retirer le site" : "Mettre en ligne"} variant={w.published ? "secondary" : "primary"}><input type="hidden" name="on" value={w.published ? "0" : "1"} /></ActionForm>
          </>
        ) : (
          <>
            {conditions}
            {offer.open ? (
              <ActionForm action={buyWebsiteAction} submit={`Payer ${ttc} TTC`} className="mt-4"><Check name="terms" value="1" label={<>J&apos;accepte les <a href={offer.termsUrl!} target="_blank" rel="noopener noreferrer" className="underline">conditions de vente</a> de {offer.seller}</>} /></ActionForm>
            ) : <p className="mt-4 text-sm font-medium">Le paiement n&apos;est pas encore ouvert. Préparez votre site dès maintenant, il est gardé.</p>}
          </>
        )}
      </Card>
      <WebsiteEditor content={w.content} photos={photos} hasReviews={hasReviews} hasAi={can(ctx, "ai.use")} />
    </>
  );
}
