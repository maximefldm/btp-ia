import "server-only";
import { AppError } from "../lib/errors";

/**
 * Appels d'offres publics : API officielle du BOAMP (DILA), données ouvertes sous Licence Ouverte 2.0, sans clé.
 * Lecture seule. La réponse se dépose sur le profil d'acheteur indiqué dans l'avis : aucune API publique de dépôt.
 */

const API = () => process.env.BOAMP_API_URL ?? "https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records";
const PAGE = 100;
const MAX_PAGES = 5;

export interface Tender {
  id: string;
  title: string;
  buyer: string | null;
  departments: string[];
  labels: string[];
  publishedAt: Date | null;
  deadlineAt: Date | null;
  url: string;
}
interface Row { idweb?: string; objet?: string; nomacheteur?: string; code_departement?: string | string[]; descripteur_libelle?: string | string[]; dateparution?: string; datelimitereponse?: string; url_avis?: string }

const arr = (v: string | string[] | null | undefined) => (Array.isArray(v) ? v : v ? [v] : []);
const date = (v?: string | null) => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};
/** Le BOAMP écrit « 7 » pour l'Ardèche et « 20A » pour la Corse-du-Sud : on interroge les deux écritures. */
const spellings = (d: string) => (/^0\d$/.test(d) ? [d, d[1]] : /^2[AB]$/.test(d) ? [d, `20${d[1]}`] : [d]);
const normal = (d: string) => (/^\d$/.test(d) ? `0${d}` : d.replace(/^20([AB])$/, "2$1"));

/** Avis de marchés de travaux parus depuis `since` dans ces départements. Les codes doivent être validés par l'appelant. */
export async function boampTenders(departments: string[], since: Date): Promise<Tender[]> {
  const codes = departments.flatMap(spellings).map((d) => `code_departement = "${d}"`).join(" or ");
  const where = `dateparution >= date'${since.toISOString().slice(0, 10)}' and type_marche = "TRAVAUX" and nature_libelle = "Avis de marché" and (${codes})`;
  const out: Tender[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({ where, order_by: "idweb desc", limit: String(PAGE), offset: String(page * PAGE), select: "idweb,objet,nomacheteur,code_departement,descripteur_libelle,dateparution,datelimitereponse,url_avis" });
    const res = await fetch(`${API()}?${q}`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!res) throw new AppError("Le BOAMP est injoignable pour le moment : nouvel essai automatique plus tard", "invalid");
    if (!res.ok) throw new AppError(res.status === 429 ? "Le BOAMP limite les recherches pour aujourd'hui : nouvel essai automatique plus tard" : `Le BOAMP ne répond pas (${res.status})`, "invalid");
    const rows = ((await res.json()) as { results?: Row[] }).results ?? [];
    for (const r of rows) {
      if (!r.idweb || !r.objet) continue;
      out.push({
        id: r.idweb,
        title: r.objet,
        buyer: r.nomacheteur ?? null,
        departments: arr(r.code_departement).map(normal),
        labels: arr(r.descripteur_libelle),
        publishedAt: date(r.dateparution),
        deadlineAt: date(r.datelimitereponse),
        url: r.url_avis && /^https?:\/\/([\w-]+\.)*boamp\.fr\//.test(r.url_avis) ? r.url_avis.replace(/^http:/, "https:") : `https://www.boamp.fr/pages/avis/?q=idweb:%22${encodeURIComponent(r.idweb)}%22`,
      });
    }
    if (rows.length < PAGE) break;
  }
  return out;
}
