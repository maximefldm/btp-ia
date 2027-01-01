import "server-only";

const TOGETHER = 3; // connexions par instance en ligne
const BUDGET_MS = 60_000;

/**
 * Applique un contrôle à toutes les entreprises, trois à la fois, sans dépasser une minute : au-delà, la fonction en ligne
 * serait coupée. Ordre tiré au sort : quand tout ne tient pas dans un passage, ce ne sont jamais les mêmes qui attendent.
 */
export async function eachCompany<T extends { id: string }>(label: string, list: T[], fn: (c: T) => Promise<unknown>) {
  const rest = list.map((c) => ({ c, r: Math.random() })).sort((a, b) => a.r - b.r).map((x) => x.c);
  const end = Date.now() + BUDGET_MS;
  await Promise.all(
    Array.from({ length: TOGETHER }, async () => {
      for (let c = rest.pop(); c; c = rest.pop()) {
        await fn(c).catch((e) => console.error(`[${label}]`, c!.id, e));
        if (Date.now() > end) break;
      }
    }),
  );
  if (rest.length) console.warn(`[${label}] ${rest.length} entreprises remises au prochain passage`);
}
