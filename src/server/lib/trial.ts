import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { companies } from "../db/schema";

/**
 * Essai gratuit de 30 jours, sans carte (D-059, choix de FLORENCE). Ensuite l'accès s'arrête jusqu'à l'abonnement, pris sur le site.
 * companies.trial_ends_at vide : jamais bloqué (démo, contrôleurs des magasins, testeurs, comptes offerts).
 * Tant que la vente n'est pas ouverte (/admin/plans), personne n'est bloqué : il n'y aurait aucun moyen de payer.
 */
export const TRIAL_DAYS = 30;
/** Délai laissé aux essais déjà finis le jour où la vente ouvre. */
export const OPENING_DAYS = 7;
const DAY = 86_400_000;
export const inDays = (n: number) => new Date(Date.now() + n * DAY);
export const daysLeft = (end: Date) => Math.max(0, Math.ceil((end.getTime() - Date.now()) / DAY));

const LIVE = ["active", "trialing", "past_due"];
export const subscribed = (status: string | null | undefined) => !!status && LIVE.includes(status);
const hasSubscription = sql`exists (select 1 from subscriptions live where live.company_id = ${companies.id} and live.status in ('active', 'trialing', 'past_due'))`;
/** Essai limité, sans abonnement. */
export const onTrial = sql`(${companies.trialEndsAt} is not null and not ${hasSubscription})`;

const saleOpen = sql`exists (select 1 from connect_settings sale where sale.id = 'subscription' and sale.sales_open and sale.tax_rate_id is not null)`;
/** Entreprise dont l'accès est ouvert, pour les tâches de fond (contexte système) : rien ne tourne pour une entreprise bloquée. */
export const companyOpen = () =>
  and(eq(companies.status, "active"), process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET ? sql`not (${onTrial} and ${companies.trialEndsAt} <= now() and ${saleOpen})` : undefined);
