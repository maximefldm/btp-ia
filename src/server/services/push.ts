import "server-only";
import { createECDH, hkdfSync } from "node:crypto";
import { z } from "zod";
import { after } from "next/server";
import webpush from "web-push";
import { and, asc, eq, inArray, like } from "drizzle-orm";
import { withSystem } from "../db";
import { calls, memberships, notificationPreferences, notifications, pushSubscriptions } from "../db/schema";
import type { Ctx } from "../permissions";
import { mutate, parse } from "./_base";
import { apnsConfigured, fcmConfigured, sendApns, sendFcm, type PushNote } from "../lib/device-push";
import { inQuiet, QUIET } from "./notification-prefs";
import { categoryOf } from "../../lib/notification-types";
import { RING_SECONDS } from "../../lib/calls";

/**
 * Notifications Web Push (application installée sur Android, iOS 16.4+ et navigateurs de bureau).
 * Clés VAPID facultatives : `npx web-push generate-vapid-keys`, puis VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:...).
 * Le contenu est chiffré de bout en bout par le protocole Web Push ; on n'y met que le titre, un extrait et le lien.
 */
const vapid = (() => {
  let keys: { publicKey: string; privateKey: string } | null | undefined;
  return () => (keys === undefined ? (keys = loadVapid()) : keys);
})();
/**
 * Sans clés fournies, elles sont déduites du secret de l'application : toujours les mêmes, rien à saisir ni à garder.
 * Changer APP_SECRET ou saisir d'autres clés oblige chaque appareil à réactiver ses notifications.
 */
function loadVapid() {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, APP_SECRET } = process.env;
  if (publicKey && privateKey) return { publicKey, privateKey };
  if (!APP_SECRET || APP_SECRET.length < 32) return null;
  const secret = Buffer.from(hkdfSync("sha256", APP_SECRET, "", "btp-ia web-push vapid", 32));
  const pair = createECDH("prime256v1");
  pair.setPrivateKey(secret);
  return { publicKey: pair.getPublicKey("base64url"), privateKey: secret.toString("base64url") };
}
const webConfigured = () => !!vapid();
/** Au moins un canal prêt : navigateur, application iPhone ou application Android. */
export const pushConfigured = () => webConfigured() || apnsConfigured() || fcmConfigured();
export const nativePushReady = () => ({ ios: apnsConfigured(), android: fcmConfigured() });
export const vapidPublicKey = () => vapid()?.publicKey ?? null;

let ready = false;
function setup() {
  if (!ready) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || `mailto:support@${new URL(process.env.APP_URL || "https://localhost").hostname}`, vapid()!.publicKey, vapid()!.privateKey);
    ready = true;
  }
}

/** Téléphone avec l'application installée : l'adresse donnée par Apple ou Google, sans clé de chiffrement propre. */
const DEVICE = /^((?:apns|voip):[0-9a-f]{64,200}|fcm:[\w:-]{50,900})$/i;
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

/** Envoie une notification à des appareils. Les abonnements morts sont ajoutés à `gone`. true si au moins un appareil l'a reçue. */
async function sendAll(targets: (typeof pushSubscriptions.$inferSelect)[], n: PushNote, gone: Set<string>) {
  const payload = JSON.stringify({ title: n.title, body: n.body, link: n.link, tag: n.tag, call: !!n.ringSeconds });
  const results = await Promise.all(
    targets.map(async (s) => {
      const device = s.endpoint.match(/^(apns|voip|fcm):(.+)$/);
      if (device) {
        const [, kind, token] = device;
        // Chaque notification du canal des appels doit afficher un appel, sinon Apple le coupe : rien d'autre n'y passe.
        if (kind === "voip" ? !n.call : n.callEnd && kind !== "fcm") return false;
        if (!(kind === "fcm" ? fcmConfigured() : apnsConfigured())) return false;
        const r = await (kind === "fcm" ? sendFcm(token, n) : sendApns(token, n, kind === "voip"));
        if (r === "gone") gone.add(s.id);
        return r === "sent";
      }
      if (!webConfigured() || n.callEnd) return false;
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: n.ringSeconds ?? 24 * 3600, urgency: n.urgent ? "high" : "normal" });
        return true;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) gone.add(s.id); // abonnement expiré ou retiré
        else console.error("[push]", code ?? (e as Error).message);
        return false;
      }
    }),
  );
  return results.some(Boolean);
}

/** Appareils déconnectés à distance : le navigateur efface ce qu'il gardait pour le hors ligne, même application fermée (public/sw.js). */
export function pushWipe(subs: (typeof pushSubscriptions.$inferSelect)[]) {
  const web = webConfigured() ? subs.filter((s) => s.endpoint.startsWith("https://")) : [];
  if (!web.length) return;
  setup();
  const payload = JSON.stringify({ wipe: true, title: "Appareil déconnecté", body: "Les données gardées sur cet appareil ont été effacées.", link: "/login", tag: "wipe" });
  const send = () => Promise.all(web.map((s) => webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 7 * 86400, urgency: "high" }).catch(() => null)));
  try {
    after(send); // la personne n'attend pas la réponse des téléphones
  } catch {
    void send(); // hors d'une page (worker)
  }
}

/** Fait sonner tout de suite les appareils d'une personne, sans passer par la file : un appel n'attend pas. */
export async function pushRing(companyId: string, userId: string, n: Omit<PushNote, "urgent">) {
  if (!pushConfigured()) return false;
  if (webConfigured()) setup();
  const { subs, prefs } = await withSystem(async (tx) => ({
    subs: await tx.select().from(pushSubscriptions).where(and(eq(pushSubscriptions.companyId, companyId), eq(pushSubscriptions.userId, userId))),
    prefs: await tx.select().from(notificationPreferences).where(and(eq(notificationPreferences.companyId, companyId), eq(notificationPreferences.userId, userId), inArray(notificationPreferences.type, [QUIET, categoryOf("call")]))),
  }));
  const quiet = prefs.find((p) => p.type === QUIET);
  if (prefs.some((p) => p.type !== QUIET && !p.push) || (quiet && inQuiet(parisHour(), quiet.quietFrom, quiet.quietTo))) return false;
  const gone = new Set<string>();
  // iPhone : l'écran d'appel remplace la simple notification.
  const voip = subs.some((s) => s.endpoint.startsWith("voip:"));
  const ok = await sendAll(voip ? subs.filter((s) => !s.endpoint.startsWith("apns:")) : subs, { ...n, urgent: true }, gone);
  if (gone.size) await withSystem((tx) => tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, [...gone])));
  return ok;
}

/** Appel décroché, refusé ou abandonné : les téléphones Android cessent de sonner. L'iPhone le vérifie lui-même. */
export async function pushRingStop(ctx: Ctx, callId: string) {
  if (!fcmConfigured()) return;
  const subs = await withSystem(async (tx) => {
    const [to] = await tx.select({ userId: memberships.userId }).from(calls).innerJoin(memberships, eq(memberships.id, calls.calleeMembershipId)).where(and(eq(calls.id, callId), eq(calls.companyId, ctx.companyId)));
    return to ? tx.select().from(pushSubscriptions).where(and(eq(pushSubscriptions.companyId, ctx.companyId), eq(pushSubscriptions.userId, to.userId), like(pushSubscriptions.endpoint, "fcm:%"))) : [];
  });
  await sendAll(subs, { title: "", body: "", link: "", tag: "call", urgent: true, ringSeconds: RING_SECONDS, callEnd: callId }, new Set());
}

const parisHour = () => Number(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false }).format(new Date()));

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
  const h = parisHour();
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
    const ok = await sendAll(targets, { title: n.title, body: n.body?.slice(0, 180) ?? "", link: n.link ?? "/notifications", tag: n.type, urgent: n.priority === 1 }, gone);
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
