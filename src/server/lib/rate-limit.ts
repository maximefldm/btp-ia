import "server-only";
import { lt, sql } from "drizzle-orm";
import { db } from "../db";
import { rateLimits } from "../db/schema";
import { sha256 } from "./crypto";

/**
 * Limiteur de débit partagé (PostgreSQL) : fonctionne avec plusieurs instances de l'application.
 * Compteur à fenêtre fixe, incrément atomique. En cas de panne de la base, la requête est laissée passer
 * (la base étant indisponible, l'action échouera de toute façon).
 */
export async function rateLimit(key: string, max: number, windowMs: number): Promise<boolean> {
  try {
    const reset = new Date(Date.now() + windowMs);
    const [row] = await db
      .insert(rateLimits)
      .values({ key: sha256(key), count: 1, resetAt: reset })
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`case when ${rateLimits.resetAt} < now() then 1 else ${rateLimits.count} + 1 end`,
          resetAt: sql`case when ${rateLimits.resetAt} < now() then excluded.reset_at else ${rateLimits.resetAt} end`,
        },
      })
      .returning({ count: rateLimits.count });
    return row.count <= max;
  } catch (e) {
    console.error("[rate-limit]", e);
    return true;
  }
}

/** Purge des compteurs expirés (worker). */
export const purgeRateLimits = () => db.delete(rateLimits).where(lt(rateLimits.resetAt, new Date()));
