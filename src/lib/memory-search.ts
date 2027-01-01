import { words } from "./findings";

interface Searchable { title: string; problem: string | null; solution: string | null; workType: string | null; site: string | null }

/** Leçons les plus proches d'une recherche. Même classement sur le serveur et, sans réseau, sur l'appareil. */
export function rankMemory<T extends Searchable>(rows: T[], q: string, limit = 30): T[] {
  const wanted = words(q);
  if (!wanted.length) return [];
  return rows
    .map((r) => {
      const title = words(`${r.title} ${r.workType ?? ""}`), all = words(`${r.title} ${r.problem ?? ""} ${r.solution ?? ""} ${r.workType ?? ""} ${r.site ?? ""}`);
      const hit = (l: string[]) => wanted.filter((w) => l.some((x) => x === w || (w.length > 4 && x.startsWith(w.slice(0, 5))))).length / wanted.length;
      return { r, s: hit(all) + hit(title) * 0.5 + (r.solution ? 0.2 : 0) };
    })
    .filter((x) => x.s >= 0.45)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.r);
}
