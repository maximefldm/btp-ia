import "server-only";
import { createHash } from "node:crypto";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { NodePgSession } from "drizzle-orm/node-postgres/session";
import { Pool, type PoolClient } from "pg";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { pool?: Pool };
const url = process.env.DATABASE_URL ?? "";
// Pooler Supabase : connexion chiffrée obligatoire. Son certificat est signé par l'autorité Supabase (absente du magasin système) :
// sans sslmode explicite dans l'URL, on chiffre sans vérifier la chaîne. Fournir DATABASE_CA_CERT (PEM) pour une vérification complète.
const supabase = /\.supabase\.(com|co)(:|\/|$)/.test(url) && !/[?&]sslmode=/.test(url);
const ssl = supabase
  ? process.env.DATABASE_CA_CERT
    ? { ca: process.env.DATABASE_CA_CERT.replace(/\\n/g, "\n") }
    : { rejectUnauthorized: false }
  : undefined;
// Attente bornée (30 s : plus court, une machine un instant figée renvoie des erreurs pour rien) : si toutes les connexions sont prises, la demande échoue au lieu de bloquer l'instance pour toujours.
// Serverless (Vercel) : peu de connexions par instance, le pooler mutualise.
const pool = globalForDb.pool ?? new Pool({ connectionString: url, max: process.env.VERCEL ? 5 : 10, connectionTimeoutMillis: 30_000, ssl });
// Requêtes préparées : la base garde leur plan au lieu de le recalculer à chaque appel. Refusées par le pooler partagé de Supabase :
// à activer (DATABASE_PREPARE=1) seulement avec le pooler dédié de l'offre Pro, une connexion directe ou PgBouncer 1.21+.
if (process.env.DATABASE_PREPARE === "1" && !globalForDb.pool)
  pool.on("connect", (client) => {
    const run = client.query.bind(client) as (...a: unknown[]) => unknown;
    client.query = ((q: string | { text: string; name?: string }, ...rest: unknown[]) =>
      run(typeof q === "object" && q.text && !q.name && Array.isArray(rest[0]) && rest[0].length ? { ...q, name: createHash("sha1").update(q.text).digest("base64url") } : q, ...rest)) as typeof client.query;
  });
// Connexion au repos coupée par la base : la réserve la remplace. Sans écoute, Node arrêterait toute l'instance.
if (!globalForDb.pool) pool.on("error", (e) => console.error("[db]", e.message));
// Une seule réserve par instance : Next.js charge ce fichier plusieurs fois, y compris en production.
globalForDb.pool = pool;

export const db = drizzle(pool, { schema });
export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// Session Drizzle montée à la main : drizzle(conn, { schema }) relirait les 140 tables à chaque transaction.
const { dialect } = db as unknown as { dialect: ConstructorParameters<typeof NodePgSession>[1] };
const relations = db._ as unknown as ConstructorParameters<typeof NodePgSession>[2];

/**
 * Réglage de RLS envoyé avec « begin », en un seul aller-retour (deux auparavant, à chaque lecture de chaque page).
 * Sans paramètre lié : seul un identifiant UUID vérifié entre dans le texte.
 */
async function inTransaction<T>(name: "app.company_id" | "app.system", value: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  // set_config et non « set local » : les statistiques de la base gardent une seule ligne, pas une par entreprise.
  const open = `begin; select set_config('${name}', '${value}', true)`;
  let readOnly = true;
  let closing: Promise<unknown> | undefined;
  // Drizzle ouvre et ferme lui-même la transaction : on complète son « begin », et une simple lecture n'attend pas la réponse au « commit ».
  const conn = {
    query: (q: string | { text: string }, ...rest: unknown[]) => {
      const text = typeof q === "string" ? q : q.text;
      if (text === "begin") return client.query(open);
      if (text === "commit" && readOnly) {
        closing = client.query("commit");
        return Promise.resolve({ rows: [], rowCount: 0 });
      }
      if (!/^\s*\(?\s*select\b/i.test(text)) readOnly = false;
      return (client.query as (...a: unknown[]) => unknown)(q, ...rest);
    },
  };
  try {
    return await new NodePgSession(conn as unknown as PoolClient, dialect, relations).transaction(fn as never);
  } finally {
    // La connexion ne resert qu'une fois la transaction refermée ; en cas d'échec, elle est jetée.
    if (closing) closing.then(() => client.release(), (e: Error) => { console.error("[db]", e.message); client.release(e); });
    else client.release();
  }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Exécute fn dans une transaction où la RLS PostgreSQL est bornée à l'entreprise.
 * Toutes les tables métier sont protégées par `company_id = current_setting('app.company_id')`.
 */
export async function withTenant<T>(companyId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID.test(companyId)) throw new Error("withTenant : identifiant d'entreprise invalide");
  return inTransaction("app.company_id", companyId, fn);
}

/** Contexte système (worker, jobs planifiés) : contourne la RLS. À n'utiliser que côté serveur de confiance. */
export async function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return inTransaction("app.system", "on", fn);
}
