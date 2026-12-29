import "server-only";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { withSystem } from "../db";
import { companies, memberships, users } from "../db/schema";
import { notify } from "../events/processor";
import { sendEmail } from "../integrations/email";
import { daysLeft, onTrial } from "../lib/trial";
import { offerOf } from "./sale-settings";
import { appUrl } from "./subscription-billing";
import { dateFr } from "@/lib/format";

const STAGES = [0, 1, 3, 7];

/** Rappels au patron 7, 3 et 1 jour avant la fin de l'essai, puis à la fin. Rien tant que la vente est fermée : l'accès ne s'arrête pas. */
export async function remindTrials() {
  if (!(await offerOf("subscription")).open) return;
  const rows = await withSystem((tx) =>
    tx.select({ id: companies.id, name: companies.name, end: companies.trialEndsAt, notice: companies.trialNotice }).from(companies)
      .where(and(eq(companies.status, "active"), onTrial, sql`${companies.trialEndsAt} < now() + interval '7 days'`, or(isNull(companies.trialNotice), sql`${companies.trialNotice} > 0`))).orderBy(companies.trialEndsAt).limit(200),
  );
  for (const c of rows) {
    const left = daysLeft(c.end!), stage = STAGES.find((s) => left <= s)!;
    const owners = await withSystem(async (tx) => {
      const [mine] = await tx.update(companies).set({ trialNotice: stage }).where(and(eq(companies.id, c.id), or(isNull(companies.trialNotice), sql`${companies.trialNotice} > ${stage}`))).returning({ id: companies.id });
      if (!mine) return [];
      const who = await tx.select({ id: users.id, name: users.name, email: users.email }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(and(eq(memberships.companyId, c.id), eq(memberships.role, "owner"), eq(memberships.status, "active")));
      // Lu aussi dans l'application des magasins : ni prix, ni achat, ni lien (D-046).
      await notify(tx, c.id, who.map((o) => o.id), { type: "billing.trial", title: stage ? `Votre essai se termine le ${dateFr(c.end)}` : "Votre essai est terminé", body: "Rien n'est effacé : vos chantiers, devis et factures restent enregistrés.", link: "/", priority: 1 });
      return who;
    });
    for (const o of owners)
      await sendEmail({
        to: o.email,
        onBehalfOf: c.id,
        subject: stage ? `Votre essai BTP IA se termine le ${dateFr(c.end)}` : "Votre essai BTP IA est terminé",
        text: `Bonjour ${o.name},\n\n${stage ? `L'essai gratuit de ${c.name} se termine le ${dateFr(c.end)}. Ensuite, l'accès s'arrête pour toute l'équipe jusqu'à l'abonnement.` : `L'essai gratuit de ${c.name} est terminé et l'accès est arrêté pour toute l'équipe.`} Rien n'est effacé : vous retrouvez tout dès que vous vous abonnez.\n\nChoisir une formule :\n${appUrl()}/settings/billing\n\nSi vous ne continuez pas, vous n'avez rien à payer. Vous pouvez télécharger vos données ou les faire effacer depuis la même page.\n\nL'équipe BTP IA`,
      }).catch((e) => console.error("[essai]", c.id, e));
  }
}

/** Ouverture de la vente : les essais déjà finis, ou presque, gardent encore quelques jours pour s'abonner. */
export const graceTrials = (tx: Parameters<Parameters<typeof withSystem>[0]>[0], end: Date) => tx.update(companies).set({ trialEndsAt: end, trialNotice: null }).where(and(onTrial, lt(companies.trialEndsAt, end)));
