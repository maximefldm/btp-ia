import "server-only";
import { z } from "zod";
import type { FoundCompany } from "@/lib/signup";

const BASE = () => process.env.COMPANY_SEARCH_URL ?? "https://recherche-entreprises.api.gouv.fr";
const answer = z.object({
  results: z.array(
    z.object({
      nom_complet: z.string(),
      activite_principale: z.string().nullish(),
      siege: z.object({ siret: z.string().regex(/^\d{14}$/), adresse: z.string().nullish(), libelle_commune: z.string().nullish() }),
    }).nullable().catch(null),
  ),
});
/** L'annuaire écrit tout en capitales. « SARL MARTIN ET FILS » devient « SARL Martin et Fils » : dans un nom, les mots de 4 lettres ou moins peuvent être des sigles. */
const title = (s: string, sigles = 0) =>
  s.replace(/\p{L}+/gu, (w, at: number) => (w !== w.toUpperCase() ? w : at && !/\d $/.test(s.slice(0, at)) && /^(DE|DU|DES|LA|LE|LES|ET|FILS|AU|AUX|EN|SUR|SOUS)$/.test(w) ? w.toLowerCase() : w.length > sigles ? w[0] + w.slice(1).toLowerCase() : w));

/** Annuaire public des entreprises (État, sans clé, 7 appels par seconde). Panne ou refus : liste vide, la saisie libre suffit. */
export async function searchCompanies(q: string): Promise<FoundCompany[]> {
  try {
    const res = await fetch(`${BASE()}/search?q=${encodeURIComponent(q)}&etat_administratif=A&page=1&per_page=4`, { signal: AbortSignal.timeout(3000), next: { revalidate: 86_400 } });
    if (!res.ok) return [];
    return answer.parse(await res.json()).results.flatMap((r) =>
      r ? [{ name: title(r.nom_complet.replace(/^(.*) \((.+)\)$/, (all, a: string, b: string) => (a.includes(b) ? a : all)), 4).slice(0, 200), siret: r.siege.siret, address: title(r.siege.adresse ?? "").slice(0, 300), city: title(r.siege.libelle_commune ?? ""), naf: r.activite_principale ?? "" }] : [],
    );
  } catch {
    return [];
  }
}
