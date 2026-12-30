/** Une couleur par chantier, la même partout et d'un jour à l'autre. Teintes lisibles sur fond sombre comme sur fond clair. */
const HUES = ["#5b8def", "#e08a3c", "#2fa974", "#c25bb0", "#d6a419", "#2aa7b8", "#e0605e", "#8a6fe8", "#7a9b2e", "#b5724a"];
/** `ids` : les chantiers affichés ensemble ; chacun garde sa couleur, sauf si deux tombent sur la même. */
export function siteColors(ids: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  const used = new Set<number>();
  for (const id of [...new Set(ids)].sort()) {
    let n = [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length;
    if (used.size < HUES.length) while (used.has(n)) n = (n + 1) % HUES.length;
    used.add(n);
    out[id] = HUES[n];
  }
  return out;
}
