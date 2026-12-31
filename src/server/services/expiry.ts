import "server-only";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { withSystem } from "../db";
import { companies, memberships, subscriptions, users } from "../db/schema";
import { sendEmail } from "../integrations/email";
import { onTrial } from "../lib/trial";
import { offerOf } from "./sale-settings";
import { appUrl } from "./subscription-billing";
import { dateFr } from "@/lib/format";
import { ERASE_NOTICE_DAYS, KEEP_DAYS } from "@/lib/terms";

const DAY = 86_400_000;
/** Fin de l'essai, ou de l'abonnement s'il y en a eu un après. */
const endedAt = sql<string>`greatest(${companies.trialEndsAt}, (select old.current_period_end from subscriptions old where old.company_id = ${companies.id}))`;
/** Sans abonnement et arrêtée depuis assez longtemps. Jamais les comptes sans fin d'essai (démo, testeurs, comptes offerts). */
const stopped = (days: number) => and(eq(companies.status, "active"), onTrial, sql`${endedAt} < now() - make_interval(days => ${days})`);
/** Effacement programmé par l'application : il ne vaut plus si l'entreprise s'est abonnée ou si son essai a été prolongé. */
export const autoClosureValid = sql`(${companies.settings}->'closure'->>'auto' is null or (${stopped(KEEP_DAYS - 1)}))`;

/**
 * Article 1.11 des conditions : un compte arrêté est gardé 12 mois, puis effacé, avec un email un mois avant.
 * L'email parti programme la fermeture ; l'effacement lui-même est fait par eraseClosedCompanies (privacy.ts). Aucun email parti : rien n'est programmé.
 */
export async function expireCompanies() {
  await withSystem((tx) => tx.update(companies).set({ settings: sql`${companies.settings} || '{"closure":null}'::jsonb` })
    .where(and(isNotNull(sql`${companies.settings}->'closure'->>'auto'`), sql`(${stopped(KEEP_DAYS - ERASE_NOTICE_DAYS - 1)}) is not true`)));
  // Vente fermée : l'accès n'a pas été coupé, l'essai n'est donc pas fini.
  if (!process.env.EMAIL_PROVIDER || !(await offerOf("subscription")).open) return;
  const due = await withSystem((tx) => tx.select({ id: companies.id, name: companies.name, end: endedAt, sub: subscriptions.id }).from(companies).leftJoin(subscriptions, eq(subscriptions.companyId, companies.id))
    .where(and(stopped(KEEP_DAYS - ERASE_NOTICE_DAYS), isNull(sql`${companies.settings}->'closure'->>'eraseOn'`))).limit(50));
  for (const c of due) {
    const on = new Date(Math.max(new Date(c.end).getTime() + KEEP_DAYS * DAY, Date.now() + (ERASE_NOTICE_DAYS + 1) * DAY));
    const owners = await withSystem((tx) => tx.select({ id: users.id, name: users.name, email: users.email }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(and(eq(memberships.companyId, c.id), eq(memberships.role, "owner"), eq(memberships.status, "active"))));
    let told: string | null = null;
    for (const o of owners) {
      const r = await sendEmail({ to: o.email, onBehalfOf: c.id, subject: `Vos données BTP IA seront effacées le ${dateFr(on)}`, text: `Bonjour ${o.name},\n\n${c.sub ? "L'abonnement" : "L'essai gratuit"} de ${c.name} est terminé depuis le ${dateFr(c.end)}. Comme prévu dans les conditions, toutes les données de l'entreprise seront effacées le ${dateFr(on)}, sans retour possible.\n\nAvant cette date, téléchargez ce que vous devez garder : factures (10 ans) et journal des paiements (6 ans). Vous pouvez aussi annuler l'effacement ou reprendre BTP IA au même endroit :\n${appUrl()}/settings/billing\n\nL'équipe BTP IA` }).catch(() => null);
      if (r?.sent) told ??= o.id;
      else console.error("[fin de compte] email non parti", c.id);
    }
    if (told) await withSystem((tx) => tx.update(companies).set({ settings: sql`${companies.settings} || ${JSON.stringify({ closure: { eraseOn: on.toISOString().slice(0, 10), requestedBy: told, auto: true } })}::jsonb` }).where(and(eq(companies.id, c.id), isNull(sql`${companies.settings}->'closure'->>'eraseOn'`))));
  }
}
