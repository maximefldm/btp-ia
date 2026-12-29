"use client";
import { websiteQuoteAction } from "@/app/_actions/website";
import type { SiteData } from "./data";
import { ArtisanSite } from "./site";

/** Site en ligne : les demandes arrivent chez l'artisan. Sans adresse (aperçu, exemple), rien ne part. */
export function LiveSite({ site, slug, note }: { site: SiteData; slug?: string; note?: string }) {
  return <ArtisanSite site={site} send={async (r) => (slug ? websiteQuoteAction(slug, r) : { ok: true, message: note ?? "" })} />;
}
