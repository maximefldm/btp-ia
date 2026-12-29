import "server-only";
import { z } from "zod";
import { and, asc, eq, inArray } from "drizzle-orm";
import { withSystem } from "../db";
import { companies, notificationPreferences, notifications, users } from "../db/schema";
import { sendEmail } from "../integrations/email";
import { type Ctx } from "../permissions";
import { parse, read, mutate } from "./_base";
import { NOTIFICATION_CATEGORIES } from "../../lib/notification-types";

/** Préférences personnelles (dans l'entreprise courante) : catégories × canal, plage horaire sans email. */
export const QUIET = "*"; // ligne globale : plage horaire

export async function getPreferences(ctx: Ctx) {
  const rows = await read(ctx, (tx) => tx.select().from(notificationPreferences).where(eq(notificationPreferences.userId, ctx.userId)));
  const quiet = rows.find((r) => r.type === QUIET);
  return {
    categories: NOTIFICATION_CATEGORIES.map((c) => {
      const r = rows.find((x) => x.type === c.key);
      return { key: c.key, label: c.label, inApp: r?.inApp ?? true, email: r?.email ?? false, push: r?.push ?? true };
    }),
    quietFrom: quiet?.quietFrom ?? null,
    quietTo: quiet?.quietTo ?? null,
  };
}

const hour = z.number().int().min(0).max(23).nullable();
const prefsInput = z.object({
  categories: z.array(z.object({ key: z.enum(NOTIFICATION_CATEGORIES.map((c) => c.key) as [string, ...string[]]), inApp: z.boolean(), email: z.boolean(), push: z.boolean().default(true) })),
  quietFrom: hour,
  quietTo: hour,
});

export async function savePreferences(ctx: Ctx, input: z.input<typeof prefsInput>) {
  const d = parse(prefsInput, input);
  return mutate(ctx, async (tx) => {
    for (const c of [...d.categories.map((c) => ({ type: c.key, inApp: c.inApp, email: c.email, push: c.push, quietFrom: null, quietTo: null })), { type: QUIET, inApp: true, email: false, push: true, quietFrom: d.quietFrom, quietTo: d.quietTo }]) {
      await tx
        .insert(notificationPreferences)
        .values({ companyId: ctx.companyId, userId: ctx.userId, ...c })
        .onConflictDoUpdate({ target: [notificationPreferences.companyId, notificationPreferences.userId, notificationPreferences.type], set: { inApp: c.inApp, email: c.email, push: c.push, quietFrom: c.quietFrom, quietTo: c.quietTo } });
    }
  });
}

export const inQuiet = (h: number, from: number | null, to: number | null) => from !== null && to !== null && from !== to && (from < to ? h >= from && h < to : h >= from || h < to);

/**
 * Worker : envoie les copies email en attente, hors plage horaire de chacun (sauf urgences).
 * Sans service email configuré, les copies sont marquées « skipped » : rien n'est prétendu envoyé.
 */
export async function deliverPendingEmails(limit = 50) {
  const pending = await withSystem((tx) =>
    tx
      .select({ n: notifications, email: users.email, name: users.name, company: companies.name })
      .from(notifications)
      .innerJoin(users, eq(users.id, notifications.userId))
      .innerJoin(companies, eq(companies.id, notifications.companyId))
      .where(eq(notifications.emailStatus, "pending"))
      .orderBy(asc(notifications.createdAt))
      .limit(limit),
  );
  if (!pending.length) return 0;
  const quiet = await withSystem((tx) =>
    tx
      .select()
      .from(notificationPreferences)
      .where(and(eq(notificationPreferences.type, QUIET), inArray(notificationPreferences.userId, [...new Set(pending.map((p) => p.n.userId))]))),
  );
  const h = Number(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false }).format(new Date()));
  let sent = 0;
  for (const p of pending) {
    const q = quiet.find((x) => x.userId === p.n.userId && x.companyId === p.n.companyId);
    if (p.n.priority > 1 && q && inQuiet(h, q.quietFrom, q.quietTo)) continue;
    const link = p.n.link ? `${process.env.APP_URL ?? ""}${p.n.link}` : null;
    const r = await sendEmail({
      to: p.email,
      onBehalfOf: p.n.companyId,
      subject: `${p.company} : ${p.n.title}`,
      text: [`Bonjour ${p.name},`, "", p.n.title, p.n.body ?? "", link ? `\nOuvrir : ${link}` : "", "", "Vous recevez cet email selon vos préférences de notifications BTP IA (Paramètres → Notifications)."].join("\n"),
    });
    await withSystem((tx) => tx.update(notifications).set({ emailStatus: r.sent ? "sent" : "skipped", emailedAt: new Date() }).where(eq(notifications.id, p.n.id)));
    if (r.sent) sent++;
  }
  return sent;
}
