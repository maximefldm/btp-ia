import "server-only";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { withTenant, type Tx } from "../db";
import { numberSequences } from "../db/schema";
import type { Ctx } from "../permissions";
import { AppError } from "../lib/errors";

/** Lecture bornée à l'entreprise (RLS). */
export const read = <T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>) => withTenant(ctx.companyId, fn);

/** Écriture bornée à l'entreprise, puis déclenchement asynchrone des réactions (automatisations, alertes). */
export async function mutate<T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const out = await withTenant(ctx.companyId, fn);
  // Import différé : évite un cycle de modules (processeur → automatisations → outils → services).
  void import("../events/processor").then((m) => m.kickEventProcessor());
  return out;
}

export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const r = schema.safeParse(input);
  if (!r.success) {
    const msg = r.error.issues.map((i) => `${i.path.join(".") || "champ"} : ${i.message}`).join(" ; ");
    throw new AppError(`Données invalides : ${msg}`, "invalid");
  }
  return r.data;
}

/**
 * Validation d'une mise à jour partielle : seuls les champs envoyés sont gardés.
 * Sans cela, les valeurs par défaut du schéma (ex. affectations = []) écraseraient les données existantes.
 */
export function parsePartial<S extends z.ZodObject>(schema: S, input: unknown): Partial<z.infer<S>> {
  const data = parse(schema.partial(), input) as Record<string, unknown>;
  const sent = input && typeof input === "object" ? input as Record<string, unknown> : {};
  return Object.fromEntries(Object.entries(data).filter(([k]) => sent[k] !== undefined)) as Partial<z.infer<S>>;
}

// Briques de validation communes
export const zId = z.uuid();
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date attendue AAAA-MM-JJ");
export const zText = (max = 500) => z.string().trim().min(1).max(max);
export const zOptText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
export const zEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email())
  .nullish()
  .or(z.literal("").transform(() => null));
export const zCents = z.number().int().min(-1_000_000_000).max(1_000_000_000);

/** Numérotation séquentielle sans trou, verrouillée par ligne (FOR UPDATE via upsert). */
export async function nextNumber(tx: Tx, companyId: string, kind: string, prefix: string) {
  const year = new Date().getFullYear();
  const [row] = await tx
    .insert(numberSequences)
    .values({ companyId, kind, year, lastValue: 1 })
    .onConflictDoUpdate({
      target: [numberSequences.companyId, numberSequences.kind, numberSequences.year],
      set: { lastValue: sql`${numberSequences.lastValue} + 1` },
    })
    .returning({ v: numberSequences.lastValue });
  return `${prefix}-${year}-${String(row.v).padStart(4, "0")}`;
}

export const today = () => new Date().toISOString().slice(0, 10);
