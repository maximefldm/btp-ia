import "server-only";
import { can, type Ctx } from "../permissions";
import { activeSiteNames } from "../services/sites";
import { listStock } from "../services/stock";
import { listWorkers } from "../services/workers";

/** Chantiers, personnes et matériels proposés dans la fiche d'un appareil, selon les droits. */
export async function deviceChoices(ctx: Ctx) {
  const [sites, workers, equipment] = await Promise.all([
    can(ctx, "sites.read") ? activeSiteNames(ctx) : [],
    can(ctx, "team.read") ? listWorkers(ctx, { activeOnly: true }) : [],
    can(ctx, "stock.read") ? listStock(ctx, { kind: "equipment" }) : [],
  ]);
  return {
    sites: sites.map((s) => ({ value: s.id, label: s.name })),
    workers: workers.map((w) => ({ value: w.id, label: `${w.firstName} ${w.lastName}`.trim() })),
    equipment: equipment.map((e) => ({ value: e.item.id, label: e.item.name })),
  };
}
