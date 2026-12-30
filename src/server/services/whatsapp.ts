import "server-only";
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { withSystem } from "../db";
import { companyConnections, inboxMessages } from "../db/schema";
import { notify } from "../events/processor";
import { record } from "../events/record";
import { AppError } from "../lib/errors";
import { requirePerm, type Ctx } from "../permissions";
import { appUrl, getConnection, patchConnection, providerReady, refuseTestCompany, upsertConnection, type Connection } from "../integrations/connections";
import { createSignup, routeNumber, signupResult, wabaNumber, waNumber, type WaEvent } from "../integrations/whatsapp";
import { mutate } from "./_base";
import { companyLeaders, ingestInbound } from "./inbox";
import { receiveVoice } from "./inbox-voice";

/** Liaison du WhatsApp Business d'une entreprise (inscription hébergée par Telnyx) et événements reçus. */

interface WaConfig { signupId?: string; signupAt?: string; wabaId?: string; number?: string; name?: string | null }

/** Ouvre une inscription et renvoie l'adresse de la page à montrer au patron. */
export async function startWhatsapp(ctx: Ctx) {
  requirePerm(ctx, "admin.settings");
  const ready = providerReady("whatsapp");
  if (!ready.ok) throw new AppError(`Branchement pas encore activé par BTP IA (manque : ${ready.missing.join(", ")})`, "invalid");
  await refuseTestCompany(ctx.companyId);
  const old = await getConnection(ctx.companyId, "whatsapp");
  if (old?.status === "connected") throw new AppError("WhatsApp est déjà relié : déconnectez-le d'abord", "invalid");
  if (old?.status === "pending" && old.externalId && !old.lastError) throw new AppError("La liaison est presque finie : attendez la fin de la copie des conversations", "invalid");
  const s = await createSignup();
  await mutate(ctx, async (tx) => {
    await upsertConnection(tx, { companyId: ctx.companyId, provider: "whatsapp", status: "pending", config: { signupId: s.id, signupAt: new Date().toISOString() }, createdBy: ctx.userId });
    await record(tx, ctx, { type: "connection.started", entityType: "connection", payload: { provider: "whatsapp" } });
  });
  return s.url;
}

const WAITING = "Pas encore terminé. Allez au bout de la page WhatsApp, puis vérifiez à nouveau.";
const SYNCING = "Numéro relié. WhatsApp copie vos conversations, cela peut prendre quelques heures. Gardez l'application ouverte sur votre téléphone.";
const DEAD: Record<string, string> = {
  sync_deadline_expired: "WhatsApp n'a pas fini à temps (24 h). Recommencez la liaison.",
  offboarded: "Le numéro a été débranché de BTP IA depuis WhatsApp. Recommencez la liaison.",
  disconnected: "Le numéro a été débranché de BTP IA depuis WhatsApp. Recommencez la liaison.",
};

/** Avance la liaison d'un cran. Sans danger si elle est appelée deux fois. Renvoie ce qu'il faut dire au patron. */
async function advance(c: Connection): Promise<string> {
  const fail = async (lastError: string) => (await patchConnection(c.id, { lastError }), lastError);
  const cfg = { ...(c.config as WaConfig) };
  if (!cfg.signupId) return WAITING;
  if (!cfg.number) {
    const r = await signupResult(cfg.signupId);
    if (!r) return WAITING;
    if (r.failed) return fail("WhatsApp n'a pas accepté la liaison. Recommencez.");
    const n = await wabaNumber(r.wabaId);
    if (!n?.phone_number) return WAITING;
    const [taken] = await withSystem((tx) => tx.select({ id: companyConnections.id }).from(companyConnections).where(and(eq(companyConnections.provider, "whatsapp"), eq(companyConnections.externalId, n.phone_number!), ne(companyConnections.status, "disconnected"), ne(companyConnections.companyId, c.companyId))));
    if (taken) return fail("Ce numéro WhatsApp est déjà relié à une autre entreprise.");
    await routeNumber(n.phone_number, r.wabaId, `${appUrl()}/api/webhooks/telnyx`);
    Object.assign(cfg, { wabaId: r.wabaId, number: n.phone_number, name: n.verified_name ?? n.display_name ?? null });
    await withSystem((tx) => tx.update(companyConnections).set({ config: { ...cfg }, externalId: cfg.number, label: cfg.name ? `${cfg.name} (${cfg.number})` : cfg.number }).where(eq(companyConnections.id, c.id)));
  }
  const state = (await waNumber(cfg.number!))?.coexistence_state;
  if (state && DEAD[state]) return fail(DEAD[state]);
  // Vide : numéro sans application WhatsApp Business, utilisable tout de suite.
  if (state && state !== "active") return SYNCING;
  await patchConnection(c.id, { status: "connected", lastError: null });
  return "WhatsApp est relié.";
}

export async function checkWhatsapp(ctx: Ctx) {
  requirePerm(ctx, "admin.settings");
  const c = await getConnection(ctx.companyId, "whatsapp");
  if (!c || c.status !== "pending") throw new AppError("Aucune liaison WhatsApp en cours", "invalid");
  return advance(c);
}

/** Tâche de fond : termine les liaisons en cours, pour que le patron n'ait pas à revenir sur la page. */
export async function advanceWhatsappLinks() {
  const rows = await withSystem((tx) => tx.select().from(companyConnections).where(and(eq(companyConnections.provider, "whatsapp"), eq(companyConnections.status, "pending"), isNull(companyConnections.lastError), sql`(${companyConnections.config}->>'signupAt')::timestamptz > now() - interval '3 days'`)).limit(50));
  for (const c of rows) await advance(c).catch((e) => console.error("[whatsapp] liaison", (e as Error).message));
}

const thread = (contact: string) => `wa:${contact.replace(/^\+/, "")}`;

export async function handleWhatsappEvent(e: WaEvent) {
  if (e.kind === "account") {
    const back = e.event === "ACCOUNT_RECONNECTED";
    if (!back && e.event !== "ACCOUNT_OFFBOARDED" && e.event !== "PARTNER_REMOVED") return;
    await withSystem(async (tx) => {
      const [c] = await tx
        .update(companyConnections)
        .set(back ? { status: "connected", lastError: null } : { status: "error", lastError: DEAD.disconnected })
        .where(and(eq(companyConnections.provider, "whatsapp"), eq(companyConnections.status, back ? "error" : "connected"), sql`${companyConnections.config}->>'wabaId' = ${e.wabaId}`))
        .returning();
      if (c && !back) await notify(tx, c.companyId, await companyLeaders(tx, c.companyId), { type: "inbox.received", title: "WhatsApp n'est plus relié à BTP IA", body: "Vos messages arrivent toujours sur votre téléphone, mais plus ici. Reliez-le à nouveau dans Connexions.", link: "/settings/connections", priority: 1 });
    });
    return;
  }
  if (e.kind === "failed") {
    await withSystem(async (tx) => {
      const [m] = await tx
        .update(inboxMessages)
        .set({ meta: sql`${inboxMessages.meta} || '{"failed":true}'::jsonb` })
        .where(and(inArray(inboxMessages.channel, ["whatsapp", "sms"]), eq(inboxMessages.direction, "out"), eq(inboxMessages.externalId, e.id), sql`${inboxMessages.meta}->>'failed' is null`))
        .returning();
      if (m) await notify(tx, m.companyId, m.createdBy ? [m.createdBy] : await companyLeaders(tx, m.companyId), { type: "inbox.received", title: `${m.channel === "sms" ? "SMS" : "WhatsApp"} non remis à ${m.toAddr}`, body: m.body.slice(0, 300), link: `/inbox?m=${m.id}`, priority: 1 });
    });
    return;
  }
  // Un numéro en cours de liaison reçoit déjà : rien ne doit se perdre pendant la copie des conversations.
  const [conn] = await withSystem((tx) => tx.select().from(companyConnections).where(and(eq(companyConnections.provider, "whatsapp"), eq(companyConnections.externalId, e.number), ne(companyConnections.status, "disconnected"))).limit(1));
  if (!conn) return;
  if (e.kind === "in") {
    const id = await ingestInbound(conn, { channel: "whatsapp", externalId: e.id, threadKey: thread(e.contact), fromAddr: e.contact, fromName: null, toAddr: conn.label, subject: null, body: e.text, receivedAt: e.at, meta: { type: e.type, ...(e.voice ? { voice: { media: e.voice } } : {}) } });
    if (id && e.voice) await receiveVoice(id);
    return;
  }
  // Réponse écrite depuis le téléphone du patron : visible dans la conversation, qui passe en « lue ». Gratuite, hors plafond.
  const echo = await withSystem(async (tx) => {
    const same = and(eq(inboxMessages.companyId, conn.companyId), eq(inboxMessages.threadKey, thread(e.contact)));
    const [last] = await tx.select({ clientId: inboxMessages.clientId }).from(inboxMessages).where(same).limit(1);
    const [row] = await tx.insert(inboxMessages).values({ companyId: conn.companyId, connectionId: conn.id, channel: "whatsapp", direction: "out", externalId: e.id, threadKey: thread(e.contact), fromAddr: conn.label, toAddr: e.contact, body: e.text, clientId: last?.clientId ?? null, status: "read", meta: { type: e.type, origin: "phone", ...(e.voice ? { voice: { media: e.voice } } : {}) }, receivedAt: e.at }).onConflictDoNothing().returning({ id: inboxMessages.id });
    await tx.update(inboxMessages).set({ status: "read" }).where(and(same, eq(inboxMessages.direction, "in"), eq(inboxMessages.status, "new")));
    return row?.id;
  });
  if (echo && e.voice) await receiveVoice(echo);
}
