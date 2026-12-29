import type { Metadata } from "next";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { LiveSite } from "@/components/artisan-site/live";
import { publicWebsite } from "@/server/services/websites";
import { appUrl } from "@/server/services/subscription-billing";

type Props = { params: Promise<{ slug: string }> };
/** Un nom avec un point est un nom de domaine (src/proxy.ts) : les adresses chez nous n'en ont jamais. */
const load = cache((slug: string) => publicWebsite(slug.includes(".") ? { domain: slug } : { slug }));
const home = (r: { slug: string; domain: string | null }) => (r.domain ? `https://${r.domain}` : `${appUrl()}/s/${r.slug}`);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await load((await params).slug);
  if (!r) return { title: "Site introuvable", robots: { index: false } };
  const { site } = r, title = `${site.name}${site.trade ? `, ${site.trade.toLowerCase()}` : ""} à ${site.city}`;
  const base = r.domain ? `https://${r.domain}` : appUrl();
  return {
    title: { absolute: title }, description: site.intro, metadataBase: new URL(base), alternates: { canonical: home(r) }, robots: { index: true, follow: true },
    // Rien de BTP IA dans l'onglet ni sur l'écran d'accueil du visiteur.
    icons: { icon: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="${site.brand}"/><path d="M6 16 16 7l10 9v10H6z" fill="#fff"/></svg>`)}` },
    manifest: null, appleWebApp: { capable: false, title: site.name },
    openGraph: { type: "website", locale: "fr_FR", siteName: site.name, title, description: site.intro, url: home(r), images: site.works.slice(0, 1).map((w) => w.image) },
  };
}

export default async function ArtisanPage({ params }: Props) {
  const slug = (await params).slug, r = await load(slug);
  if (!r) return slug.includes(".") ? redirect(appUrl()) : notFound();
  const { site } = r;
  // Fiche lue par les moteurs de recherche. Pas de note : Google refuse celles qu'une entreprise affiche sur elle-même.
  const card = { "@context": "https://schema.org", "@type": "HomeAndConstructionBusiness", name: site.name, description: site.intro, url: home(r), telephone: site.phone, email: site.email, address: { "@type": "PostalAddress", streetAddress: site.address, addressLocality: site.city, addressCountry: "FR" }, areaServed: site.area, image: site.works.slice(0, 3).map((w) => new URL(w.image, home(r)).href) };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(card).replace(/</g, "\\u003c") }} />
      <LiveSite site={site} slug={r.slug} />
    </>
  );
}
