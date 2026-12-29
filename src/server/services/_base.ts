import "server-only";
import { z } from "zod";
import { inArray, sql } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { withTenant, type Tx } from "../db";
import { numberSequences } from "../db/schema";
import type { Ctx } from "../permissions";
import { AppError, notFound } from "../lib/errors";

// Messages de validation en français.
z.config(z.locales.fr());
const FIELD: Record<string, string> = {
  name: "Nom", title: "Titre", label: "Désignation", quantity: "Quantité", unit: "Unité", unitPriceCents: "Prix unitaire", unitCostCents: "Coût unitaire", vatRate: "TVA", lines: "Lignes",
  clientId: "Client", siteId: "Chantier", supplierId: "Fournisseur", workerId: "Intervenant", workerIds: "Intervenants", email: "Email", phone: "Téléphone", address: "Adresse", city: "Ville", postalCode: "Code postal",
  siret: "SIRET", vatNumber: "N° de TVA", startDate: "Date de début", endDate: "Date de fin", dueDate: "Échéance", expectedDate: "Livraison", validUntil: "Date de validité", spentOn: "Date", paidOn: "Date", date: "Date",
  amountCents: "Montant", amountHtCents: "Montant HT", vatCents: "TVA", budgetCents: "Budget", salePriceCents: "Prix de vente", purchasePriceCents: "Prix d'achat", hourlyCostCents: "Coût horaire",
  firstName: "Prénom", lastName: "Nom", description: "Description", notes: "Notes", password: "Mot de passe", companyName: "Nom de l'entreprise", category: "Catégorie", reason: "Motif", body: "Message", subject: "Objet", marginBp: "Marge", sellerSiret: "SIRET", termsUrl: "Lien des conditions de vente", terms: "Conditions de vente", url: "Lien",
};
/** Nom lisible du champ en erreur, avec le numéro de ligne s'il y en a un. */
const fieldName = (path: PropertyKey[]) => {
  const last = [...path].reverse().find((p) => typeof p === "string") as string | undefined;
  const row = path.find((p) => typeof p === "number") as number | undefined;
  return `${row != null ? `Ligne ${row + 1}, ` : ""}${last ? (FIELD[last] ?? last) : "Champ"}`;
};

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
    const empty = (i: z.core.$ZodIssue) => i.code === "too_small" && i.origin === "string" && Number(i.minimum) === 1;
    const msg = [...new Set(r.error.issues.map((i) => `${fieldName(i.path)} : ${empty(i) || (i.code === "invalid_format" && i.format === "uuid") ? "à renseigner" : i.code === "too_big" && i.origin !== "string" ? `${Number(i.maximum).toLocaleString("fr-FR")} maximum` : i.message}`))].slice(0, 4).join(" ; ");
    throw new AppError(msg, "invalid");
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

/**
 * Une fiche citée par son identifiant doit exister dans l'entreprise : la lecture passe par la RLS.
 * Une clé étrangère seule accepterait la fiche d'une autre entreprise, car PostgreSQL la vérifie sans RLS.
 */
export async function assertRefs(tx: Tx, table: PgTable & { id: AnyPgColumn }, ids: (string | null | undefined)[], label: string) {
  const wanted = [...new Set(ids.filter((i): i is string => !!i))];
  if (!wanted.length) return;
  const found = await tx.select({ id: table.id }).from(table as PgTable).where(inArray(table.id, wanted));
  if (found.length !== wanted.length) throw notFound(label);
}

/** Numérotation séquentielle sans trou, verrouillée par ligne (FOR UPDATE via upsert). */
export async function nextNumber(tx: Tx, companyId: string, kind: string, prefix: string) {
  const year = Number(today().slice(0, 4));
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

/** Date du jour en France (le serveur est en UTC : entre minuit et 2 h, il est encore la veille). */
export const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

/** Pagination des listes : une ligne de plus que la page est lue pour savoir s'il y a une suite. */
export const PAGE_SIZE = 50;
export const pageWindow = (page: number | undefined, max: number) =>
  page ? { limit: PAGE_SIZE + 1, offset: (Math.min(page, 10_000) - 1) * PAGE_SIZE } : { limit: max, offset: 0 };
