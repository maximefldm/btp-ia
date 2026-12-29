import "server-only";
import { z } from "zod";
import webpush from "web-push";
import { and, asc, eq, inArray } from "drizzle-orm";
import { withSystem } from "../db";
import { notificationPreferences, notifications, pushSubscriptions } from "../db/schema";
import type { Ctx } from "../permissions";
import { mutate, parse } from "./_base";
import { apnsConfigured, fcmConfigured, sendApns, sendFcm } from "../lib/device-push";
import { inQuiet, QUIET } from "./notification-prefs";

/**
 * Notifications Web Push (application installée sur Android, iOS 16.4+ et navigateurs de bureau).
 * Clés VAPID : `npx web-push generate-vapid-keys`, puis VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:...).
 * Le contenu est chiffré de bout en bout par le protocole Web Push ; on n'y met que le titre, un extrait et le lien.
 */
const webConfigured = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
/** Au moins un canal prêt : navigateur, application iPhone ou application Android. */
export const pushConfigured = () => webConfigured() || apnsConfigured() || fcmConfigured();
export const nativePushReady = () => ({ ios: apnsConfigured(), android: fcmConfigured() });
export const vapidPublicKey = () => (webConfigured() ? process.env.VAPID_PUBLIC_KEY! : null);

let ready = false;
function setup() {
  if (!ready) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || `mailto:support@${new URL(process.env.APP_URL || "https://localhost").hostname}`, process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
    ready = true;
  }
}

/** Téléphone avec l'application installée : l'adresse donnée par Apple ou Google, sans clé de chiffrement propre. */
const DEVICE = /^(apns:[0-9a-f]{64,200}|fcm:[\w:-]{50,900})$/i;
const deviceInput = z.object({ endpoint: z.string().regex(DEVICE, "Appareil invalide") }).transform((d) => ({ endpoint: d.endpoint, keys: { p256dh: "", auth: "" } }));
const webInput = z.object({
  endpoint: z.url().max(1000).refine((u) => u.startsWith("https://"), "Point d'accès invalide"),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

export async function savePushSubscription(ctx: Ctx, input: unknown, userAgent: string | null) {
  const s = parse(z.union([deviceInput, webInput]), input);
  // Un appareil = un abonnement : s'il servait à un autre compte, il change de propriétaire.
  await withSystem((tx) => tx.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, s.endpoint)));
  return mutate(ctx, (tx) =>
    tx.insert(pushSubscriptions).values({ companyId: ctx.companyId, userId: ctx.userId, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, userAgent: userAgent?.slice(0, 300) ?? null }),
  );
}

export async function removePushSubscription(ctx: Ctx, endpoint: string) {
  await mutate(ctx, (tx) => tx.delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, endpoint), eq(pushSubscriptions.userId, ctx.userId))));
}

/** Boucle du worker : envoie les notifications en attente vers les appareils abonnés. */
export async function deliverPendingPush(limit = 100) {
  const pending = await withSystem((tx) => tx.select().from(notifications).where(eq(notifications.pushStatus, "pending")).orderBy(asc(notifications.createdAt)).limit(limit));
  if (!pending.length) return 0;
  const mark = (ids: string[], status: "sent" | "skipped") => (ids.length ? withSystem((tx) => tx.update(notifications).set({ pushStatus: status }).where(inArray(notifications.id, ids))) : null);
  if (!pushConfigured()) {
    await mark(pending.map((n) => n.id), "skipped");
    return 0;
  }
  if (webConfigured()) setup();
  const userIds = [...new Set(pending.map((n) => n.userId))];
  const [subs, quiet] = await Promise.all([
    withSystem((tx) => tx.select().from(pushSubscriptions).where(inArray(pushSubscriptions.userId, userIds))),
    withSystem((tx) => tx.select().from(notificationPreferences).where(and(eq(notificationPreferences.type, QUIET), inArray(notificationPreferences.userId, userIds)))),
  ]);
  const h = Number(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false }).format(new Date()));
  const sentIds: string[] = [];
  const skippedIds: string[] = [];
  const gone = new Set<string>();
  let sent = 0;
  for (const n of pending) {
    const q = quiet.find((x) => x.userId === n.userId && x.companyId === n.companyId);
    // Plage calme : pas de vibration la nuit, la notification reste visible dans l'application.
    if (n.priority > 1 && q && inQuiet(h, q.quietFrom, q.quietTo)) {
      skippedIds.push(n.id);
      continue;
    }
    const targets = subs.filter((s) => s.userId === n.userId && s.companyId === n.companyId && !gone.has(s.id));
    if (!targets.length) {
      skippedIds.push(n.id);
      continue;
    }
    const payload = JSON.stringify({ title: n.title, body: n.body?.slice(0, 180) ?? "", link: n.link ?? "/notifications", tag: n.type });
    let ok = false;
    for (const s of targets) {
      const device = s.endpoint.match(/^(apns|fcm):(.+)$/);
      if (device) {
        if (!(device[1] === "apns" ? apnsConfigured() : fcmConfigured())) continue;
        const r = await (device[1] === "apns" ? sendApns : sendFcm)(device[2], { title: n.title, body: n.body?.slice(0, 180) ?? "", link: n.link ?? "/notifications", tag: n.type, urgent: n.priority === 1 });
        if (r === "sent") ok = true;
        else if (r === "gone") gone.add(s.id);
        continue;
      }
      if (!webConfigured()) continue;
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 24 * 3600, urgency: n.priority === 1 ? "high" : "normal" });
        ok = true;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) gone.add(s.id); // abonnement expiré ou retiré
        else console.error("[push]", code ?? (e as Error).message);
      }
    }
    (ok ? sentIds : skippedIds).push(n.id);
    if (ok) sent++;
  }
  await mark(sentIds, "sent");
  await mark(skippedIds, "skipped");
  if (gone.size) await withSystem((tx) => tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, [...gone])));
  if (sentIds.length) {
    const used = [...new Set(subs.filter((s) => !gone.has(s.id) && pending.some((n) => sentIds.includes(n.id) && n.userId === s.userId)).map((s) => s.id))];
    if (used.length) await withSystem((tx) => tx.update(pushSubscriptions).set({ lastUsedAt: new Date() }).where(inArray(pushSubscriptions.id, used)));
  }
  return sent;
}
