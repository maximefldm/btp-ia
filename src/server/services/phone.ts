import "server-only";
import { and, eq, gte, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { withSystem, type Tx } from "../db";
import { companies, companyConnections, domainEvents, inboxMessages } from "../db/schema";
import { notify } from "../events/processor";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { envLimit, takeDaily } from "../lib/limits";
import { rateLimit } from "../lib/rate-limit";
import { requirePerm, type Ctx } from "../permissions";
import { findByExternalId, getConnection, patchConnection, providerReady, refuseTestCompany, upsertConnection, type Connection } from "../integrations/connections";
import { attachNumber, cancelOrder, NOTICE, orderNumber, orderState, type PhoneConfig, type SmsIn } from "../integrations/phone";
import { mutate, parse, read } from "./_base";
import { openInboxNote } from "./call-notes";
import { companyLeaders, ingestInbound } from "./inbox";

/** Numéro de l'entreprise : attribution, appels pris par l'agent vocal, SMS reçus. */

const guard = (ctx: Ctx) => requirePerm(ctx, "admin.settings");
const text = (max: number) => z.string().trim().min(1).max(max);
const PHONE = z.string().trim().transform((s) => s.replace(/[\s.()-]/g, "").replace(/^0(?=[1-9]\d{8}$)/, "+33")).pipe(z.string().regex(/^\+\d{8,15}$/, "numéro de téléphone attendu"));

const holderInput = z.object({
  firstName: text(80), lastName: text(80), company: text(200), tradeName: text(200),
  siret: z.string().transform((s) => s.replace(/\s/g, "")).pipe(z.string().regex(/^\d{14}$/, "14 chiffres attendus")),
  naf: z.string().trim().toUpperCase().regex(/^\d{2}\.?\d{2}[A-Z]$/, "code attendu, ex. 43.22A"),
  street: text(200), postalCode: z.string().trim().regex(/^\d{5}$/, "5 chiffres attendus"), city: text(100),
  phone: PHONE, email: z.email(),
});

/** 4 Mo au total : au-delà, l'hébergeur refuse l'envoi avant même que l'app le voie. */
const MAX_FILES = 4_000_000;

async function readFiles(files: Record<"kbis" | "proof", unknown>) {
  const names = { kbis: "extrait Kbis", proof: "justificatif d'adresse" };
  const out = {} as Record<keyof typeof names, { name: string; bytes: Buffer }>;
  let total = 0;
  for (const k of Object.keys(names) as (keyof typeof names)[]) {
    const f = files[k];
    if (!(f instanceof File) || !f.size) throw new AppError(`Document manquant : ${names[k]}`, "invalid");
    total += f.size;
    if (total > MAX_FILES) throw new AppError("Documents trop lourds : 4 Mo au total", "invalid");
    const bytes = Buffer.from(await f.arrayBuffer());
    const kind = bytes.subarray(0, 4).toString("latin1") === "%PDF" ? "pdf" : bytes[0] === 0xff && bytes[1] === 0xd8 ? "jpg" : bytes.subarray(1, 4).toString("latin1") === "PNG" ? "png" : null;
    if (!kind) throw new AppError(`${names[k]} : fichier PDF, JPG ou PNG attendu`, "invalid");
    out[k] = { name: `${k}.${kind}`, bytes };
  }
  return out;
}

async function ready(ctx: Ctx) {
  const r = providerReady("phone");
  if (!r.ok) throw new AppError(`Téléphonie pas encore activée par BTP IA (manque : ${r.missing.join(", ")})`, "invalid");
  await refuseTestCompany(ctx.companyId); // avant l'achat du numéro
  const old = await getConnection(ctx.companyId, "phone");
  if (old?.status === "connected") throw new AppError("Un numéro est déjà attribué : retirez-le d'abord", "invalid");
  if (old?.status === "pending" && !old.lastError) throw new AppError("Votre numéro est déjà demandé : la vérification de vos documents est en cours", "invalid");
  // Un double appui ne doit pas commander deux numéros.
  if (!(await rateLimit(`phone-order:${ctx.companyId}`, 1, 60_000))) throw new AppError("Demande déjà envoyée, patientez une minute", "limit");
  return old;
}

/** Commande un numéro et transmet le dossier à l'opérateur. Les documents ne sont pas gardés dans l'app. */
export async function requestPhone(ctx: Ctx, input: unknown, files: Record<"kbis" | "proof", unknown>) {
  guard(ctx);
  const h = parse(holderInput, input);
  const docs = await readFiles(files);
  const old = await ready(ctx);
  const oldOrder = (old?.config as PhoneConfig | undefined)?.orderId;
  if (old?.status === "pending" && oldOrder) await cancelOrder(oldOrder).catch((e) => console.warn("[phone] ancienne demande", (e as Error).message));
  const n = await orderNumber(ctx.companyId, { ...h, ...docs });
  const config: PhoneConfig = { orderId: n.orderId, purchased: true, assistantId: n.assistantId, greeting: null, voiceAgent: true };
  await mutate(ctx, async (tx) => {
    await upsertConnection(tx, { companyId: ctx.companyId, provider: "phone", status: "pending", label: n.number, externalId: n.number, config: { ...config }, createdBy: ctx.userId });
    await record(tx, ctx, { type: "connection.started", entityType: "connection", payload: { provider: "phone" } });
  });
}

/** Numéro déjà présent dans le compte de BTP IA (essais, numéro transféré). */
export async function attachPhone(ctx: Ctx, number: unknown) {
  guard(ctx);
  const e164 = parse(PHONE, number);
  const [taken] = await withSystem((tx) => tx.select({ id: companyConnections.id }).from(companyConnections).where(and(eq(companyConnections.provider, "phone"), eq(companyConnections.externalId, e164), ne(companyConnections.status, "disconnected"))));
  if (taken) throw new AppError("Ce numéro est déjà utilisé", "invalid");
  await ready(ctx);
  const n = await attachNumber(e164);
  const config: PhoneConfig = { ...n, purchased: false, greeting: null, voiceAgent: true };
  await mutate(ctx, async (tx) => {
    await upsertConnection(tx, { companyId: ctx.companyId, provider: "phone", label: e164, externalId: e164, config: { ...config }, createdBy: ctx.userId });
    await record(tx, ctx, { type: "connection.created", entityType: "connection", payload: { provider: "phone" } });
  });
}

const voiceInput = z.object({ greeting: z.string().trim().max(300).nullish(), voiceAgent: z.boolean() });
export async function saveVoiceSettings(ctx: Ctx, input: unknown) {
  guard(ctx);
  const d = parse(voiceInput, input);
  const c = await getConnection(ctx.companyId, "phone");
  if (!c) throw notFound("Numéro");
  await mutate(ctx, (tx) => tx.update(companyConnections).set({ config: { ...c.config, greeting: d.greeting || null, voiceAgent: d.voiceAgent } }).where(eq(companyConnections.id, c.id)));
}

const BAD = { refused: "L'opérateur a refusé un de vos documents. Vérifiez qu'ils sont lisibles et récents, puis refaites la demande.", failed: "L'opérateur n'a pas pu attribuer ce numéro. Refaites la demande." };

/** Tâche de fond : numéros validés par l'opérateur, et appels dont la fin n'a jamais été annoncée. */
export async function advancePhones() {
  const rows = await withSystem((tx) => tx.select().from(companyConnections).where(and(eq(companyConnections.provider, "phone"), eq(companyConnections.status, "pending"), isNull(companyConnections.lastError))).limit(50));
  for (const c of rows) {
    try {
      const s = await orderState((c.config as unknown as PhoneConfig).orderId!);
      if (s === "wait") continue;
      await patchConnection(c.id, s === "ok" ? { status: "connected" } : { lastError: BAD[s] });
      await withSystem(async (tx) => notify(tx, c.companyId, await companyLeaders(tx, c.companyId), { type: "inbox.received", title: s === "ok" ? `Votre numéro ${c.label} est prêt` : "Votre numéro de téléphone n'a pas été attribué", body: s === "ok" ? "Renvoyez votre portable vers ce numéro : l'agent vocal prendra les messages quand vous ne pouvez pas décrocher." : BAD[s], link: "/settings/connections", priority: 1 }));
    } catch (e) {
      console.error("[phone] demande", c.id, (e as Error).message);
    }
  }
  const stale = await withSystem((tx) => tx.select({ id: inboxMessages.externalId }).from(inboxMessages).where(and(eq(inboxMessages.channel, "call"), sql`${inboxMessages.meta}->>'open' = 'true'`, sql`${inboxMessages.createdAt} < now() - interval '10 minutes'`)).limit(50));
  for (const s of stale) if (s.id) await closeCall(s.id);
}

// ---------- Appels ----------

type Turn = { role: "caller" | "agent"; text: string };
type Call = { From?: string; To?: string; CallSid?: string; ForwardedFrom?: string };

const companyName = async (companyId: string) => (await withSystem((tx) => tx.select({ name: companies.name }).from(companies).where(eq(companies.id, companyId))))[0]?.name ?? "l'entreprise";

/** Accueil : l'appelant doit savoir qu'il parle à une machine et que ses paroles sont transcrites, même si le patron a écrit son propre accueil. */
const greetingOf = (name: string, c: PhoneConfig) => (c.greeting ? `${NOTICE} ${c.greeting}` : `Bonjour, vous êtes bien chez ${name}. ${NOTICE} ${c.voiceAgent === false ? "Laissez votre message, je vous écoute." : "Dites-moi votre nom et l'objet de votre appel."}`);

/** Appels décrochés ce mois-ci : chacun coûte des minutes à BTP IA. */
async function monthCalls(tx: Tx, companyId: string) {
  const now = new Date();
  const [r] = await tx.select({ n: sql<number>`count(*)::int` }).from(inboxMessages).where(and(eq(inboxMessages.companyId, companyId), eq(inboxMessages.channel, "call"), eq(inboxMessages.direction, "in"), gte(inboxMessages.createdAt, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)))));
  return r.n;
}

/** Appel entrant : l'assistant à qui le passer, ou la phrase à dire avant de raccrocher. */
export async function incomingCall(p: Call): Promise<{ assistantId: string } | { say: string }> {
  const conn = await findByExternalId("phone", p.To ?? "");
  if (!conn || !p.CallSid) return { say: "Ce numéro n'est plus attribué. Au revoir." };
  const sorry = { say: "Nous ne pouvons pas prendre votre appel pour le moment. Merci de rappeler plus tard. Au revoir." };
  // Au-delà du plafond du jour ou du mois, on raccroche poliment.
  if (!(await takeDaily("call", conn.companyId))) return sorry;
  const max = envLimit("CALL_MONTHLY_LIMIT", 300);
  const used = await withSystem((tx) => monthCalls(tx, conn.companyId));
  const from = /^\+?\d{6,15}$/.test(p.From ?? "") ? p.From! : null;
  const base = { channel: "call" as const, externalId: p.CallSid, threadKey: `tel:${from ?? p.CallSid}`, fromAddr: from, fromName: null, toAddr: p.To!, receivedAt: new Date() };
  if (used >= max) {
    await ingestInbound(conn, { ...base, subject: "Appel non pris", body: `Plafond de ${max} appels du mois atteint : l'agent vocal n'a pas répondu. Rappelez cette personne.` });
    return sorry;
  }
  const c = conn.config as unknown as PhoneConfig;
  const greeting = greetingOf(await companyName(conn.companyId), c);
  // Rien n'est annoncé au patron tant que l'appel dure : il reçoit le message complet à la fin.
  await ingestInbound(conn, { ...base, subject: "Appel entrant", body: "Appel en cours…", quiet: true, meta: { open: true, greeting, turns: [{ role: "agent", text: greeting }] } });
  return { assistantId: c.assistantId };
}

/** Ce que l'assistant commun doit savoir de l'entreprise appelée, demandé par Telnyx au début de l'appel. */
export async function assistantVariables(number: string) {
  const conn = await findByExternalId("phone", number);
  if (!conn) return {};
  const c = conn.config as unknown as PhoneConfig;
  const company = await companyName(conn.companyId);
  return { company, greeting: greetingOf(company, c), style: c.voiceAgent === false ? "Ne pose aucune question : laisse la personne parler, puis remercie et raccroche." : "" };
}

/** Conversation mise à jour pendant l'appel. Les envois peuvent arriver dans le désordre : seul le plus récent compte. */
export async function updateCall(callId: string, history: unknown, at: string) {
  const time = new Date(at);
  if (!Array.isArray(history) || Number.isNaN(time.getTime())) return;
  const turns: Turn[] = history
    .filter((m): m is { role: string; content: string } => !!m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && !!m.content.trim())
    .slice(-60)
    .map((m) => ({ role: m.role === "user" ? "caller" : "agent", text: m.content.trim().slice(0, 2000) }));
  if (!turns.length) return;
  const said = turns.filter((t) => t.role === "caller").map((t) => t.text).join("\n");
  const stamp = time.toISOString();
  await withSystem(async (tx) => {
    const same = and(eq(inboxMessages.channel, "call"), eq(inboxMessages.externalId, callId));
    const [m] = await tx.select().from(inboxMessages).where(same).for("update");
    const meta = m?.meta as { at?: string; greeting?: string } | undefined;
    if (!m || (meta?.at && meta.at >= stamp)) return;
    if (turns[0].role === "caller" && meta?.greeting) turns.unshift({ role: "agent", text: meta.greeting });
    await tx.update(inboxMessages).set({ ...(said ? { body: said } : {}), meta: { ...m.meta, turns, at: stamp } }).where(eq(inboxMessages.id, m.id));
  });
}

/** Fin de l'appel : le message est complet, le patron est prévenu une seule fois. Renvoie le brief à préparer : il s'ajoutera au message. */
export async function closeCall(callId: string) {
  return withSystem(async (tx) => {
    const [m] = await tx
      .update(inboxMessages)
      .set({ meta: sql`${inboxMessages.meta} - 'open'`, body: sql`case when ${inboxMessages.body} = 'Appel en cours…' then 'Appel sans message' else ${inboxMessages.body} end` })
      .where(and(eq(inboxMessages.channel, "call"), eq(inboxMessages.externalId, callId), sql`${inboxMessages.meta}->>'open' = 'true'`))
      .returning();
    if (!m) return null;
    await tx.insert(domainEvents).values({ companyId: m.companyId, type: "inbox.received", entityType: "inbox_message", entityId: m.id, payload: { channel: "call", clientId: m.clientId, from: m.fromAddr }, actorKind: "system" });
    await notify(tx, m.companyId, await companyLeaders(tx, m.companyId), { type: "inbox.received", title: `Appel de ${m.fromAddr ?? "numéro masqué"}`, body: m.body.slice(0, 300), link: `/inbox?m=${m.id}`, priority: 1 });
    return openInboxNote(tx, m);
  });
}

// ---------- SMS ----------

export async function incomingSms(s: SmsIn) {
  const conn: Connection | null = await findByExternalId("phone", s.to);
  if (!conn) return;
  // Un même numéro qui inonde la boîte de réception est ignoré au-delà de 30 SMS par minute.
  if (!(await rateLimit(`sms-in:${conn.companyId}:${s.from}`, 30, 60_000))) return;
  await ingestInbound(conn, { channel: "sms", externalId: s.id, threadKey: `tel:${s.from}`, fromAddr: s.from, fromName: null, toAddr: s.to, subject: null, body: s.text, receivedAt: s.at });
}

/** Fiche de l'entreprise, pour préremplir la demande de numéro. */
export async function phoneDefaults(ctx: Ctx) {
  guard(ctx);
  const [c] = await read(ctx, (tx) => tx.select({ name: companies.name, legalName: companies.legalName, siret: companies.siret, address: companies.address, phone: companies.phone, email: companies.email }).from(companies).where(eq(companies.id, ctx.companyId)));
  // « 12 rue des Lilas, 59000 Lille » : rue, code postal et ville.
  const a = /^(.*?)[,\s]+(\d{5})\s+(.+)$/.exec((c?.address ?? "").replace(/\s+/g, " "));
  return { company: c?.legalName ?? c?.name ?? "", tradeName: c?.name ?? "", siret: c?.siret ?? "", phone: c?.phone ?? "", email: c?.email ?? "", street: a?.[1] ?? c?.address ?? "", postalCode: a?.[2] ?? "", city: a?.[3] ?? "" };
}
