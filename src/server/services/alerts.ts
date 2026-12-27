import "server-only";
import { and, asc, desc, eq, isNull, notInArray, or, sql } from "drizzle-orm";
import type { Tx } from "../db";
import { alerts } from "../db/schema";
import { accessibleSiteIds, can, siteFilter, type Ctx } from "../permissions";
import type { Permission } from "../permissions/catalog";
import { record } from "../events/record";
import { notFound } from "../lib/errors";
import { mutate, read } from "./_base";
import { canSeeCash } from "./cash";

/** Alertes qui citent des montants ou des affaires commerciales : visibles seulement avec le droit correspondant. */
const NEEDS: Record<string, Permission> = {
  invoice_overdue: "invoices.read",
  notice_expired: "invoices.read",
  claim_limit: "invoices.read",
  quote_followup: "quotes.read",
  quote_renewal: "quotes.read",
  absence_proof: "absences.write",
  certification: "team.write",
  building_care: "sites.write",
  opportunity_followup: "clients.write",
  budget: "field.site.budget",
  cost_risk: "field.site.budget",
  expense_unusual: "expenses.read",
  findings: "sites.write",
  extra_work: "sites.write",
  device_threshold: "devices.read",
  device_alarm: "devices.read",
  device_moved: "devices.read",
  device_silent: "devices.read",
  device_battery: "devices.read",
};

/** Alertes ouvertes que la personne a le droit de voir : ses chantiers, et ses droits sur les montants. */
export async function openAlerts(tx: Tx, ctx: Ctx, opts: { id?: string; siteId?: string; limit?: number } = {}) {
  const ids = can(ctx, "sites.read") ? await accessibleSiteIds(tx, ctx, "sites.read") : [];
  const hidden = Object.entries(NEEDS).filter(([, perm]) => !can(ctx, perm)).map(([type]) => type);
  if (!canSeeCash(ctx)) hidden.push("cash_low"); // cite le solde de l'entreprise
  return tx
    .select()
    .from(alerts)
    .where(
      and(
        eq(alerts.status, "open"),
        ids === null ? undefined : or(can(ctx, "finance.read") ? isNull(alerts.siteId) : sql`false`, siteFilter(alerts.siteId, ids)),
        hidden.length ? notInArray(alerts.type, hidden) : undefined,
        opts.id ? eq(alerts.id, opts.id) : undefined,
        opts.siteId ? eq(alerts.siteId, opts.siteId) : undefined,
      ),
    )
    .orderBy(asc(alerts.severity), desc(alerts.lastSeenAt))
    .limit(opts.limit ?? 50);
}

export const listOpenAlerts = (ctx: Ctx) => read(ctx, (tx) => openAlerts(tx, ctx));

/** Traite une alerte : seulement si la personne la voit. */
export const setAlertStatus = (ctx: Ctx, id: string, status: "resolved" | "dismissed" | "acknowledged") =>
  mutate(ctx, async (tx) => {
    const [seen] = await openAlerts(tx, ctx, { id });
    if (!seen) throw notFound("Alerte");
    const [a] = await tx.update(alerts).set({ status, resolvedAt: status === "acknowledged" ? null : new Date() }).where(eq(alerts.id, id)).returning();
    await record(tx, ctx, { type: `alert.${status}`, entityType: "alert", entityId: id, audit: true });
    return a;
  });
