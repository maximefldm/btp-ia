import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { Pool } from "pg";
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
// Une seule réserve par instance : Next.js charge ce fichier plusieurs fois, y compris en production.
globalForDb.pool = pool;

export const db = drizzle(pool, { schema });
export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Exécute fn dans une transaction où la RLS PostgreSQL est bornée à l'entreprise.
 * Toutes les tables métier sont protégées par `company_id = current_setting('app.company_id')`.
 */
export async function withTenant<T>(companyId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.company_id', ${companyId}, true)`);
    return fn(tx);
  });
}

/** Contexte système (worker, jobs planifiés) : contourne la RLS. À n'utiliser que côté serveur de confiance. */
export async function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.system', 'on', true)`);
    return fn(tx);
  });
}
