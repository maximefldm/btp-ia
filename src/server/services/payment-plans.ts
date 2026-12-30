import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { clients, companies, invoices, onlinePayments, paymentPlans } from "../db/schema";
import { record } from "../events/record";
import { notify } from "../events/processor";
import type { Ctx } from "../permissions";
import { sendEmail } from "../integrations/email";
import { leaders } from "./auto-send";
import { cardPaymentsOpen, intentState, payLink, settle } from "./invoice-payments";
import { linkCtx } from "./signing";
import { stripe } from "./subscription-billing";
import { today } from "./_base";
import { RETRY_DAYS } from "@/lib/installments";
import { dueNow } from "@/lib/progress-billing";
import { addDays } from "@/lib/workdays";
import { dateFr, euros } from "@/lib/format";

/**
 * Facture payée en 2 ou 3 fois (D-072). L'entreprise accorde elle-même le délai, sans frais ni prêteur et en moins de 50 jours :
 * ce n'est pas un crédit. Les échéances sont débitées sur la carte du premier paiement, après l'accord du client.
 */
type Plan = typeof paymentPlans.$inferSelect;
const NOTICE_DAYS = 3;

export async function activePlan(tx: Tx, invoiceId: string, lock = false): Promise<Plan | null> {
  const q = tx.select().from(paymentPlans).where(and(eq(paymentPlans.invoiceId, invoiceId), eq(paymentPlans.status, "active")));
  return (await (lock ? q.for("update") : q))[0] ?? null;
}
const setPlan = (tx: Tx, id: string, v: Partial<Plan>) => tx.update(paymentPlans).set({ ...v, updatedAt: new Date() }).where(eq(paymentPlans.id, id));

/** Paiement reçu : le premier lance l'échéancier, les suivants le font avancer. */
export async function afterPlanPayment(tx: Tx, ctx: Ctx, planId: string, card: { customerId: string | null; paymentMethodId: string | null } | null): Promise<"started" | null> {
  const [plan] = await tx.select().from(paymentPlans).where(eq(paymentPlans.id, planId)).for("update");
  if (plan.status === "open" && card) {
    const [i] = await tx.select().from(invoices).where(eq(invoices.id, plan.invoiceId));
    if (!dueNow(i).cents) { await setPlan(tx, plan.id, { status: "done" }); return null; }
    if (!card.customerId || !card.paymentMethodId) {
      await setPlan(tx, plan.id, { status: "stopped" });
      await notify(tx, plan.companyId, await leaders(tx, plan.companyId), { type: "invoice_difficulty", title: `Facture ${i.number} : échéances à demander`, body: "Le premier paiement est reçu, mais la carte n'a pas pu être gardée. Envoyez le lien de paiement pour le reste.", link: `/invoices/${i.id}`, priority: 1 });
      return null;
    }
    await setPlan(tx, plan.id, { status: "active", ...card, nextOn: plan.parts[1].on });
    // Délai accordé : l'échéance de la facture devient celle du dernier paiement, sans relance d'ici là.
    await tx.update(invoices).set({ dueDate: plan.parts.at(-1)!.on }).where(eq(invoices.id, i.id));
    await record(tx, ctx, { type: "payment.plan_started", entityType: "invoice", entityId: i.id, payload: { parts: plan.parts, previousDueDate: i.dueDate } });
    return "started";
  }
  if (plan.status !== "active") return null;
  const next = plan.next + 1, part = plan.parts[next];
  await setPlan(tx, plan.id, part ? { next, nextOn: part.on, tries: 0 } : { next, nextOn: null, tries: 0, status: "done" });
  return null;
}

/** Fin de l'échéancier avant son terme : le reste redevient exigible. */
export async function stopPlanTx(tx: Tx, ctx: Ctx, plan: Plan) {
  await setPlan(tx, plan.id, { status: "stopped", nextOn: null });
  await tx.update(invoices).set({ dueDate: today() }).where(eq(invoices.id, plan.invoiceId));
  await record(tx, ctx, { type: "payment.plan_stopped", entityType: "invoice", entityId: plan.invoiceId, payload: { paidParts: plan.next } });
}

type Mail = "started" | "notice" | "retry" | "stopped";
/** Le client sait toujours ce qui va être débité, et quand. */
export async function planMail(planId: string, kind: Mail) {
  const [r] = await withSystem((tx) => tx.select({ plan: paymentPlans, i: invoices, c: clients, co: companies }).from(paymentPlans).innerJoin(invoices, eq(invoices.id, paymentPlans.invoiceId)).innerJoin(clients, eq(clients.id, invoices.clientId)).innerJoin(companies, eq(companies.id, invoices.companyId)).where(eq(paymentPlans.id, planId)));
  if (!r?.c.email) return;
  const { plan, i, co } = r, part = plan.parts[plan.next], link = payLink(i.id), due = dueNow(i).cents;
  const [subject, body] = {
    started: [`Vos paiements pour la facture ${i.number}`, `Votre premier paiement de ${euros(plan.parts[0].cents)} est reçu, merci.\n\nComme convenu, votre carte sera débitée :\n${plan.parts.slice(1).map((p) => `- le ${dateFr(p.on)} : ${euros(p.cents)}`).join("\n")}\n\nSans frais ni intérêts. Vous pouvez payer le reste plus tôt ici : ${link}`],
    notice: [`Prochain paiement le ${dateFr(plan.nextOn)}`, `Votre carte sera débitée de ${euros(Math.min(part?.cents ?? due, due))} le ${dateFr(plan.nextOn)} pour la facture ${i.number}, comme convenu.\n\nVous n'avez rien à faire. Votre carte a changé ? Payez le reste ici avant cette date : ${link}`],
    retry: [`Facture ${i.number} : votre paiement n'est pas passé`, `Votre banque a refusé le paiement de ${euros(Math.min(part?.cents ?? due, due))} pour la facture ${i.number}. Nous réessaierons le ${dateFr(plan.nextOn)}.\n\nVotre carte a changé ? Payez le reste ici : ${link}`],
    stopped: [`Facture ${i.number} : paiement à refaire`, `Votre banque a refusé une seconde fois le paiement prévu pour la facture ${i.number}. Votre carte ne sera plus débitée.\n\nIl reste ${euros(due)} à régler, ici : ${link}`],
  }[kind];
  const sent = await sendEmail({ to: r.c.email, companyId: co.id, requested: true, subject: `${subject} - ${co.name}`, text: `Bonjour,\n\n${body}\n\nUne question ? Répondez à ce message.\n\n${co.legalName || co.name}` });
  if (!sent.sent) console.error("[échéancier] email non parti", planId, kind, sent.reason);
}

/** Échéances du jour et annonces, de 8 h à 20 h. Chaque débit a une clé : une coupure ne peut pas débiter deux fois. */
export async function runPaymentPlans(hour = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: "Europe/Paris" }))) {
  if (!cardPaymentsOpen() || hour < 8 || hour >= 20) return;
  const day = today();
  const rows = await withSystem((tx) => tx.select({ id: paymentPlans.id }).from(paymentPlans).where(and(eq(paymentPlans.status, "active"), sql`(${paymentPlans.nextOn} <= ${day} or (${paymentPlans.nextOn} <= ${addDays(day, NOTICE_DAYS)} and ${paymentPlans.noticed} < ${paymentPlans.next}))`)).orderBy(asc(paymentPlans.updatedAt)).limit(25));
  for (const { id } of rows) await runPlan(id, day).catch((e) => console.error("[échéancier]", id, e));
}

async function runPlan(id: string, day: string) {
  const [p] = await withSystem((tx) => setPlan(tx, id, {}).returning()); // passe derrière les autres si elle échoue
  const ctx = await linkCtx(p.companyId, "paiement");
  const done = await withSystem(async (tx): Promise<Mail | { accountId: string; state: ReturnType<typeof intentState> } | null> => {
    // Même ordre de verrous que le reste des paiements : la facture d'abord.
    const [i] = await tx.select().from(invoices).where(eq(invoices.id, p.invoiceId)).for("update");
    const [plan] = await tx.select().from(paymentPlans).where(eq(paymentPlans.id, id)).for("update");
    if (plan.status !== "active") return null;
    const due = ["issued", "partially_paid"].includes(i.status) ? dueNow(i).cents : 0, amount = Math.min(plan.parts[plan.next].cents, due);
    if (amount < 50) { await setPlan(tx, id, { status: "done", nextOn: null }); return null; }
    if (plan.nextOn! > day) { await setPlan(tx, id, { noticed: plan.next }); return "notice"; }
    // Le client est en train de payer le reste lui-même : on attend.
    if ((await tx.select({ id: onlinePayments.id }).from(onlinePayments).where(and(eq(onlinePayments.invoiceId, i.id), inArray(onlinePayments.status, ["open", "processing"]))).limit(1)).length) return null;
    const pay = await stripe().paymentIntents.create({ amount, currency: "eur", customer: plan.customerId!, payment_method: plan.paymentMethodId!, off_session: true, confirm: true, description: `Facture ${i.number}, paiement ${plan.next + 1} sur ${plan.parts.length}`, metadata: { invoiceId: i.id } }, { stripeAccount: plan.accountId, idempotencyKey: `plan-${id}-${plan.next}-${plan.tries}` })
      .catch((e: { type?: string }) => { if (e.type === "StripeCardError") return null; throw e; });
    if (pay && (pay.status === "succeeded" || pay.status === "processing")) {
      await tx.insert(onlinePayments).values({ companyId: plan.companyId, invoiceId: i.id, accountId: plan.accountId, checkoutId: pay.id, paymentIntent: pay.id, amountCents: amount, planId: id });
      return { accountId: plan.accountId, state: intentState(pay) };
    }
    const again = plan.tries === 0;
    if (again) await setPlan(tx, id, { tries: 1, nextOn: addDays(day, RETRY_DAYS) });
    else await stopPlanTx(tx, ctx, plan);
    await notify(tx, plan.companyId, await leaders(tx, plan.companyId), { type: "invoice_difficulty", title: `Facture ${i.number} : échéance refusée`, body: again ? `La carte du client a refusé ${euros(amount)}. Nouvel essai le ${dateFr(addDays(day, RETRY_DAYS))}, le client est prévenu.` : `Second refus de ${euros(amount)}. L'échéancier est arrêté et le client a reçu le lien pour payer le reste.`, link: `/invoices/${i.id}`, priority: 1 });
    return again ? "retry" : "stopped";
  });
  if (typeof done === "string") await planMail(id, done);
  else if (done) await settle(done.state, done.accountId);
}
