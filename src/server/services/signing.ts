import "server-only";
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import sharp from "sharp";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { withSystem, type Tx } from "../db";
import { clients, companies, memberships, quotes, quoteSignatures, type SignEvent } from "../db/schema";
import { loadCtx, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { sign, verifySignature } from "../lib/crypto";
import { takeDaily } from "../lib/limits";
import { rateLimit } from "../lib/rate-limit";
import { sealFingerprint, sealPdf } from "../lib/pdf-seal";
import { appUrl, getConnection } from "../integrations/connections";
import { emailReady, sendEmail } from "../integrations/email";
import { sendSms } from "../integrations/phone";
import { addSignature, renderProof, stamp, type SignatureFacts } from "../pdf/signature-pdf";
import type { SignBox } from "../pdf/billing-pdf";
import { followQuote } from "./crm";
import { getQuote, quoteRenewalAsked, requestQuoteRenewal, setQuoteStatus } from "./billing";
import { quotePdf } from "./pdf";
import { depositInfo, markDepositAsked } from "./deposits";
import { mutate, parse, read, today, zEmail, zText } from "./_base";
import { maskContact, withdrawalEnd } from "@/lib/signing";
import { dateFr, euros, quoteExpired } from "@/lib/format";

/**
 * Signature en ligne des devis, sans prestataire : lien personnel, code envoyé au client, signature dessinée,
 * PDF scellé et dossier de preuve. Signature électronique simple : ne jamais l'appeler « certifiée ».
 */

export interface Visitor { ip: string | null; userAgent: string | null }
type Row = typeof quoteSignatures.$inferSelect;
type Channel = "email" | "sms";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const CODE_MINUTES = 10;
const CODE_TRIES = 5;

// ---------- Lien ----------

export const quoteLink = (quoteId: string) => `${appUrl()}/devis/${quoteToken(quoteId)}`;
export const quoteToken = (quoteId: string) => `${quoteId}.${sign(`quote:${quoteId}`)}`;

/** Devis désigné par un lien. Null si le lien est faux, le devis encore en brouillon ou l'entreprise fermée. */
export async function byToken(token: string) {
  const [id, sig, extra] = token.split(".");
  if (extra !== undefined || !sig || !z.uuid().safeParse(id).success || !verifySignature(`quote:${id}`, sig)) return null;
  const [r] = await withSystem((tx) =>
    tx.select({ quote: quotes, client: clients, company: companies }).from(quotes).innerJoin(clients, eq(clients.id, quotes.clientId)).innerJoin(companies, eq(companies.id, quotes.companyId))
      .where(and(eq(quotes.id, id), isNull(quotes.deletedAt), ne(quotes.status, "draft"), eq(companies.status, "active"))),
  );
  return r ?? null;
}
type Found = NonNullable<Awaited<ReturnType<typeof byToken>>>;

async function need(token: string) {
  const r = await byToken(token);
  if (!r) throw new AppError("Ce lien n'est plus valide", "invalid");
  return r;
}

/** Essai de l'entreprise terminé ou non, son client peut encore signer et payer. Le visiteur du lien n'a pas de compte : le système agit pour l'entreprise, sous l'identité « signature » ou « paiement ». */
export async function linkCtx(companyId: string, agent: "signature" | "paiement" = "signature"): Promise<Ctx> {
  const [owner] = await withSystem((tx) => tx.select({ userId: memberships.userId }).from(memberships).where(and(eq(memberships.companyId, companyId), eq(memberships.role, "owner"), eq(memberships.status, "active"))).limit(1));
  if (!owner) throw new AppError("Indisponible pour le moment : contactez l'entreprise", "forbidden");
  return { ...(await loadCtx(owner.userId, companyId, { evenLocked: true })), actor: "system", agent };
}

/** Client connecté à son espace et ayant droit à ce devis, sinon null. */
async function accountCtx(ctx: Ctx | null, quoteId: string) {
  if (!ctx || ctx.role !== "client" || ctx.disabledModules.has("portal")) return null;
  return getQuote(ctx, quoteId).then(() => ctx, () => null);
}

// ---------- Document figé ----------

const latest = (tx: Tx, quoteId: string) => tx.select().from(quoteSignatures).where(eq(quoteSignatures.quoteId, quoteId)).orderBy(desc(quoteSignatures.createdAt)).limit(1).then((r) => r[0] as Row | undefined);
const addEvent = (e: Omit<SignEvent, "at">, at = new Date()) => sql`${quoteSignatures.events} || ${JSON.stringify([{ at: at.toISOString(), ...e, userAgent: e.userAgent?.slice(0, 300) }])}::jsonb`;

/** Signature en cours sur la version actuelle du devis. Un devis modifié est figé à nouveau et le code déjà envoyé tombe. */
async function current(r: Found): Promise<Row> {
  const { quote: q } = r;
  const open = () => withSystem((tx) => tx.select().from(quoteSignatures).where(and(eq(quoteSignatures.quoteId, q.id), eq(quoteSignatures.status, "open"))));
  const [row] = await open();
  if (row?.quoteVersion === q.version) return row;
  const consumer = r.client.kind === "individual";
  let box: SignBox | null = null;
  const { bytes } = await quotePdf(await linkCtx(q.companyId), q.id, { online: { consumer }, onBox: (b) => (box = b) });
  const frozen = { quoteVersion: q.version, consumer, presentedPdf: Buffer.from(bytes), presentedSha256: sha(bytes), box: box!, codeHash: null, codeExpiresAt: null, codeTries: 0 };
  await withSystem((tx) =>
    tx.insert(quoteSignatures).values({ companyId: q.companyId, quoteId: q.id, ...frozen })
      .onConflictDoUpdate({ target: quoteSignatures.quoteId, targetWhere: sql`status = 'open'`, set: frozen, setWhere: ne(quoteSignatures.quoteVersion, q.version) }),
  );
  return (await open())[0];
}

/** Mobiles français seulement : un fixe ne reçoit pas de SMS et un numéro étranger coûte plus cher. */
const frenchMobile = (phone: string | null) => /^(?:0|33|0033)([67]\d{8})$/.exec((phone ?? "").replace(/\D/g, ""))?.[1].replace(/^/, "+33") ?? null;

async function channels(r: Found): Promise<{ channel: Channel; to: string }[]> {
  const out: { channel: Channel; to: string }[] = [];
  const { client: c, company } = r;
  if (c.email && (await emailReady(company.id))) out.push({ channel: "email", to: c.email });
  const mobile = frenchMobile(c.phone);
  if (mobile && company.settings.signSms && (await getConnection(company.id, "phone"))?.status === "connected") out.push({ channel: "sms", to: mobile });
  return out;
}

/** Tout ce qu'affiche la page de signature (lien ou espace client). */
export async function signingView(token: string, visitor: Visitor, session: Ctx | null) {
  const r = await byToken(token);
  if (!r) return null;
  const { quote: q, client, company } = r;
  const late = q.status === "expired" || (q.status === "sent" && quoteExpired(q));
  const open = q.status === "sent" && !late;
  const row = open ? await current(r) : await withSystem((tx) => latest(tx, q.id));
  if (open && row && !row.events.some((e) => e.type === "opened" && e.ip === visitor.ip && e.userAgent === visitor.userAgent?.slice(0, 300)) && row.events.length < 200)
    await withSystem((tx) => tx.update(quoteSignatures).set({ events: addEvent({ type: "opened", ...visitor }) }).where(eq(quoteSignatures.id, row.id)));
  const done = !open && row && row.signedAt && row.status !== "open" ? row : null;
  const account = open && !!(await accountCtx(session, q.id));
  return {
    quote: { id: q.id, number: q.number, title: q.title, status: q.status, totalTtcCents: company.settings.legal?.vatExempt ? q.totalHtCents : q.totalTtcCents, validUntil: q.validUntil, acceptedAt: q.acceptedAt, refusedAt: q.refusedAt },
    vatExempt: !!company.settings.legal?.vatExempt,
    company: { name: company.legalName || company.name, phone: company.phone, email: company.email },
    client: client.name,
    consumer: row?.consumer ?? client.kind === "individual",
    late,
    asked: late && (await quoteRenewalAsked(await linkCtx(company.id), q.id)),
    sha256: open ? row!.presentedSha256 : null,
    channels: open ? (await channels(r)).map((c) => ({ channel: c.channel, to: maskContact(c.to) })) : [],
    account,
    deposit: q.status === "accepted" ? await depositInfo(await linkCtx(company.id, "paiement"), q.id) : null,
    signed: done && { status: done.status, name: done.signerName!, at: done.signedAt!, withdrawalUntil: done.withdrawalUntil, canWithdraw: done.status === "signed" && q.status === "accepted" && !!done.withdrawalUntil && today() <= done.withdrawalUntil, withdrawnAt: done.withdrawnAt, copySent: done.events.some((e) => e.type === "copy_sent"), ackSent: done.events.some((e) => e.type === "ack_sent") },
  };
}
export type SigningView = NonNullable<Awaited<ReturnType<typeof signingView>>>;

/** PDF du lien : le devis signé s'il l'est, sinon l'exemplaire figé qui sera signé. */
export async function linkPdf(token: string) {
  const r = await need(token);
  const row = r.quote.status === "sent" && !quoteExpired(r.quote) ? await current(r) : await withSystem((tx) => latest(tx, r.quote.id));
  if (row?.signedPdf) return { bytes: row.signedPdf, filename: `Devis ${r.quote.number} signé.pdf` };
  if (row?.status === "open" && row.quoteVersion === r.quote.version) return { bytes: row.presentedPdf, filename: `Devis ${r.quote.number}.pdf` };
  return quotePdf(await linkCtx(r.company.id), r.quote.id);
}

// ---------- Code ----------

const codeHash = (rowId: string, code: string) => sign(`signcode:${rowId}:${code}`);

function assertOpen(r: Found) {
  if (r.quote.status !== "sent") throw new AppError("Ce devis n'attend plus de signature", "conflict");
  if (quoteExpired(r.quote)) throw new AppError(`Ce devis n'est plus valable depuis le ${dateFr(r.quote.validUntil)} : demandez sa mise à jour`, "conflict");
}

export async function sendCode(token: string, channel: string | null, visitor: Visitor) {
  const r = await need(token);
  assertOpen(r);
  const row = await current(r);
  const way = (await channels(r)).find((c) => c.channel === channel);
  if (!way) throw new AppError("L'envoi du code n'est pas possible : contactez l'entreprise", "invalid");
  if (!(await rateLimit(`signcode:${r.quote.id}`, 6, 3_600_000))) throw new AppError("Trop de codes demandés : réessayez dans une heure", "limit");
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // Le code n'est gardé que sous forme d'empreinte, et remplace le précédent.
  await withSystem((tx) => tx.update(quoteSignatures).set({ codeHash: codeHash(row.id, code), codeExpiresAt: new Date(Date.now() + CODE_MINUTES * 60_000), codeTries: 0, channel: way.channel, contact: way.to }).where(and(eq(quoteSignatures.id, row.id), eq(quoteSignatures.status, "open"))));
  const done = await deliverCode(r, way, code);
  if ("error" in done) {
    await withSystem((tx) => tx.update(quoteSignatures).set({ codeHash: null }).where(eq(quoteSignatures.id, row.id)));
    console.error("[signature] code non parti", r.quote.id, done.error);
    throw new AppError("Le code n'a pas pu partir : réessayez dans un instant ou contactez l'entreprise", "invalid");
  }
  await withSystem((tx) => tx.update(quoteSignatures).set({ events: addEvent({ type: "code_sent", detail: `${way.channel === "sms" ? "SMS" : "Email"} à ${way.to}, envoyé par ${done.from}`, ...visitor }) }).where(eq(quoteSignatures.id, row.id)));
  return maskContact(way.to);
}

async function deliverCode(r: Found, way: { channel: Channel; to: string }, code: string): Promise<{ from: string } | { error: string }> {
  if (way.channel === "sms") {
    if (!(await takeDaily("sms", r.company.id))) return { error: "plafond de SMS du jour" };
    const conn = await getConnection(r.company.id, "phone");
    return sendSms(conn!.externalId!, way.to, `${code} : votre code pour signer le devis ${r.quote.number} de ${r.company.name}. Valable ${CODE_MINUTES} minutes. Ne le donnez à personne.`)
      .then(() => ({ from: "le numéro de l'entreprise" }), (e) => ({ error: String((e as Error).message) }));
  }
  const mail = {
    to: way.to,
    requested: true,
    subject: `${code} : votre code pour signer le devis ${r.quote.number}`,
    text: `Bonjour,\n\nVotre code pour signer le devis ${r.quote.number} de ${r.company.name} : ${code}\n\nIl est valable ${CODE_MINUTES} minutes. Ne le donnez à personne, même à l'entreprise : le saisir vaut signature.\n\nVous n'avez rien demandé ? Ignorez ce message, le devis ne sera pas signé.`,
  };
  // De préférence depuis BTP IA : envoyé par la boîte de l'entreprise, le code reste lisible dans ses messages envoyés.
  if (process.env.EMAIL_PROVIDER && (await takeDaily("email", r.company.id)) && (await sendEmail(mail)).sent) return { from: "BTP IA" };
  const sent = await sendEmail({ ...mail, companyId: r.company.id });
  return sent.sent ? { from: sent.provider === process.env.EMAIL_PROVIDER ? "BTP IA" : "la boîte mail de l'entreprise" } : { error: sent.reason };
}

/** Vérifie le code sans l'utiliser. Les essais sont comptés même quand le code est faux. */
async function checkCode(rowId: string, code: string, visitor: Visitor) {
  const problem = await withSystem(async (tx) => {
    const [row] = await tx.select().from(quoteSignatures).where(eq(quoteSignatures.id, rowId)).for("update");
    if (row.status !== "open") return "Ce devis n'attend plus de signature";
    if (!row.codeHash || !row.codeExpiresAt || row.codeExpiresAt < new Date()) return "Ce code n'est plus valable : demandez-en un nouveau";
    if (row.codeTries >= CODE_TRIES) return "Trop d'essais : demandez un nouveau code";
    const ok = timingSafeEqual(Buffer.from(row.codeHash), Buffer.from(codeHash(rowId, code)));
    await tx.update(quoteSignatures).set({ codeTries: row.codeTries + 1, events: addEvent({ type: ok ? "code_ok" : "code_failed", ...visitor }) }).where(eq(quoteSignatures.id, rowId));
    return ok ? null : row.codeTries + 1 >= CODE_TRIES ? "Code faux, trop d'essais : demandez un nouveau code" : "Code faux : vérifiez les 6 chiffres";
  });
  if (problem) throw new AppError(problem, "invalid");
}

// ---------- Signature ----------

/** Dessin reçu du navigateur : relu, réduit et réécrit en PNG. Refusé s'il est vide. */
async function readDrawing(dataUrl: string): Promise<Buffer> {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m || m[1].length > 700_000) throw new AppError("Signature illisible : recommencez le dessin", "invalid");
  try {
    const { data, info } = await sharp(Buffer.from(m[1], "base64"), { limitInputPixels: 4_000_000 }).ensureAlpha().trim({ threshold: 1 }).resize({ width: 900, height: 300, fit: "inside", withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
    if (info.width < 12 && info.height < 12) throw new Error("vide");
    const { channels: ch } = await sharp(data).stats();
    if (ch[3].max < 40) throw new Error("vide");
    return data;
  } catch {
    throw new AppError("Dessinez votre signature dans le cadre", "invalid");
  }
}

const signInput = z.object({
  name: z.string().trim().min(3, "indiquez vos nom et prénom").max(120),
  code: z.string().trim().nullish(),
  drawing: z.string().nullish(),
  typed: z.boolean(),
  consent: z.literal(true, "cochez « Bon pour accord »"),
  earlyStart: z.boolean(),
  sha256: z.string(),
});

export async function signQuote(token: string, input: z.input<typeof signInput>, visitor: Visitor, session: Ctx | null) {
  const r = await need(token);
  assertOpen(r);
  const d = parse(signInput, input);
  const row = await current(r);
  if (d.sha256 !== row.presentedSha256) throw new AppError("Ce devis vient d'être modifié : rechargez la page et relisez-le avant de signer", "conflict");
  if (!d.typed && !d.drawing) throw new AppError("Dessinez votre signature dans le cadre", "invalid");
  const drawing = d.typed ? null : await readDrawing(d.drawing!);
  const account = await accountCtx(session, r.quote.id);
  // Sans envoi possible, seul un client connecté à son espace peut signer : sa connexion l'identifie.
  const byAccount = !!account && !(await channels(r)).length;
  if (!byAccount) {
    if (!/^\d{6}$/.test(d.code ?? "")) throw new AppError("Saisissez les 6 chiffres du code reçu", "invalid");
    await checkCode(row.id, d.code!, visitor);
  }
  const signedAt = new Date();
  const until = row.consumer ? withdrawalEnd(today()) : null;
  const facts: SignatureFacts = {
    number: r.quote.number, title: r.quote.title, company: r.company.legalName || r.company.name, client: r.client.name,
    signerName: d.name, channel: byAccount ? "account" : row.channel!, contact: byAccount ? null : row.contact, signedAt,
    ip: visitor.ip, userAgent: visitor.userAgent?.slice(0, 300) ?? null, presentedSha256: row.presentedSha256, earlyStart: row.consumer && d.earlyStart, withdrawalUntil: until,
  };
  const signedPdf = await sealPdf(await addSignature(row.presentedPdf, row.box, drawing, facts), signedAt, `Devis ${r.quote.number} signé en ligne par ${d.name}`);
  const signedSha256 = sha(signedPdf);
  await setQuoteStatus(account ?? (await linkCtx(r.company.id)), r.quote.id, "accepted", undefined, {
    name: d.name, ip: visitor.ip, userAgent: visitor.userAgent, pdfSha256: signedSha256, signatureId: row.id,
    inTx: async (tx, version) => {
      if (version !== row.quoteVersion) throw new AppError("Ce devis vient d'être modifié : rechargez la page et relisez-le avant de signer", "conflict");
      // Le code ne sert qu'une fois : l'empreinte vérifiée doit être encore là.
      const saved = await tx.update(quoteSignatures)
        .set({ status: "signed", signerName: d.name, drawing, earlyStart: facts.earlyStart, signedAt, signedPdf, signedSha256, withdrawalUntil: until, channel: facts.channel, contact: facts.contact, codeHash: null, events: addEvent({ type: "signed", detail: d.typed ? "Nom tapé au clavier" : "Signature dessinée", ...visitor }, signedAt) })
        .where(and(eq(quoteSignatures.id, row.id), eq(quoteSignatures.status, "open"), eq(quoteSignatures.presentedSha256, row.presentedSha256), byAccount ? undefined : eq(quoteSignatures.codeHash, codeHash(row.id, d.code!))))
        .returning({ id: quoteSignatures.id });
      if (!saved.length) throw new AppError("Ce code n'est plus valable : demandez-en un nouveau", "conflict");
    },
  });
  await sendCopy(r, row.id, signedPdf, until);
}

/** Copie du contrat au client, sur un support qu'il garde. Son échec n'annule pas la signature : la page reste téléchargeable. */
async function sendCopy(r: Found, rowId: string, signedPdf: Buffer, until: string | null) {
  if (!r.client.email) return;
  const deposit = await depositInfo(await linkCtx(r.company.id, "paiement"), r.quote.id).catch(() => null);
  const pay = !deposit ? "" : deposit.from
    ? `\n\nUn acompte de ${euros(deposit.cents)} est prévu. La loi interdit de le payer avant le ${dateFr(deposit.from)} : vous recevrez le lien ce jour-là.`
    : `\n\nPour réserver vos travaux, payez l'acompte de ${euros(deposit.cents)} ici : ${quoteLink(r.quote.id)}`;
  const sent = await sendEmail({
    to: r.client.email,
    companyId: r.company.id,
    requested: true,
    subject: `Votre devis ${r.quote.number} signé - ${r.company.name}`,
    text: `Bonjour,\n\nVotre devis ${r.quote.number} (« ${r.quote.title} ») est signé. Vous trouverez votre exemplaire en pièce jointe.\n\nIl reste disponible ici : ${quoteLink(r.quote.id)}${pay}${until ? `\n\nVous pouvez changer d'avis jusqu'au ${dateFr(until)} inclus, sans donner de raison, avec le bouton « Renoncer au contrat ici » de cette page.` : ""}\n\n${r.company.name}`,
    attachment: { filename: `Devis ${r.quote.number} signé.pdf`, bytes: signedPdf },
  }).catch((e) => ({ sent: false as const, reason: String(e) }));
  if (!sent.sent) console.error("[signature] copie non partie", r.quote.id, sent.reason);
  else {
    await withSystem((tx) => tx.update(quoteSignatures).set({ events: addEvent({ type: "copy_sent", detail: r.client.email! }) }).where(eq(quoteSignatures.id, rowId)));
    if (deposit && !deposit.from) await markDepositAsked(r.quote.id);
  }
}

export async function refuseByLink(token: string, reason: string | null, session: Ctx | null) {
  const r = await need(token);
  if (r.quote.status !== "sent") throw new AppError("Ce devis n'attend plus de réponse", "conflict");
  await setQuoteStatus((await accountCtx(session, r.quote.id)) ?? (await linkCtx(r.company.id)), r.quote.id, "refused", reason?.trim().slice(0, 1000) || "Refusé par le client");
}

export async function renewByLink(token: string) {
  const r = await need(token);
  await requestQuoteRenewal(await linkCtx(r.company.id), r.quote.id);
}

// ---------- Rétractation ----------

/** Rétractation en ligne d'un particulier (C. conso. L221-21, D221-5) : déclaration, confirmation, accusé de réception daté. */
export async function withdraw(token: string, input: { name: string; email: string }, visitor: Visitor) {
  const r = await need(token);
  const d = parse(z.object({ name: zText(120), email: zEmail }), input);
  if (!d.email) throw new AppError("Indiquez l'adresse email qui recevra l'accusé de réception", "invalid");
  const at = new Date();
  const ctx = await linkCtx(r.company.id);
  const rowId = await mutate(ctx, async (tx) => {
    const [q] = await tx.select().from(quotes).where(eq(quotes.id, r.quote.id)).for("update");
    const row = await latest(tx, q.id);
    if (q.status !== "accepted" || row?.status !== "signed" || !row.withdrawalUntil) throw new AppError("Ce devis n'est pas concerné par la rétractation en ligne : contactez l'entreprise", "conflict");
    if (today() > row.withdrawalUntil) throw new AppError(`Le délai de rétractation est passé depuis le ${dateFr(row.withdrawalUntil)}`, "conflict");
    await tx.update(quoteSignatures).set({ status: "withdrawn", withdrawnAt: at, withdrawal: { name: d.name, email: d.email! }, events: addEvent({ type: "withdrawn", detail: `Au nom de ${d.name}`, ...visitor }, at) }).where(eq(quoteSignatures.id, row.id));
    const [u] = await tx.update(quotes).set({ status: "refused", acceptedAt: null, refusedAt: at, refusalReason: `Rétractation du client le ${dateFr(today())}`, version: q.version + 1 }).where(eq(quotes.id, q.id)).returning();
    await followQuote(tx, ctx, u);
    await record(tx, ctx, { type: "quote.withdrawn", entityType: "quote", entityId: q.id, payload: { number: q.number, clientId: q.clientId, siteId: q.siteId, name: d.name } });
    return row.id;
  });
  const sent = await sendEmail({
    to: d.email,
    companyId: r.company.id,
    requested: true,
    subject: `Accusé de réception : rétractation du devis ${r.quote.number}`,
    text: `Bonjour,\n\nVotre rétractation est enregistrée.\n\nDéclaration : « Je vous notifie ma rétractation du contrat portant sur le devis ${r.quote.number}, ${r.quote.title}. »\nNom : ${d.name}\nEnvoyée le : ${stamp(at)}\nEntreprise : ${r.company.legalName || r.company.name}\n\nLes sommes déjà versées doivent vous être remboursées au plus tard dans les 14 jours. Si les travaux ont commencé à votre demande, la partie déjà faite reste due.`,
  }).catch((e) => ({ sent: false as const, reason: String(e) }));
  if (!sent.sent) console.error("[signature] accusé non parti", r.quote.id, sent.reason);
  else await withSystem((tx) => tx.update(quoteSignatures).set({ events: addEvent({ type: "ack_sent", detail: d.email! }) }).where(eq(quoteSignatures.id, rowId)));
}

// ---------- Côté entreprise ----------

/** Dernière signature du devis, pour sa page. Contrôle d'accès : getQuote. */
export async function quoteSignature(ctx: Ctx, quoteId: string) {
  await getQuote(ctx, quoteId);
  const s = quoteSignatures;
  const [row] = await read(ctx, (tx) =>
    tx.select({ status: s.status, signerName: s.signerName, channel: s.channel, contact: s.contact, signedAt: s.signedAt, signedSha256: s.signedSha256, earlyStart: s.earlyStart, withdrawalUntil: s.withdrawalUntil, withdrawnAt: s.withdrawnAt, events: s.events }).from(s).where(eq(s.quoteId, quoteId)).orderBy(desc(s.createdAt)).limit(1),
  );
  return row ?? null;
}

async function signedRow(ctx: Ctx, quoteId: string) {
  requirePerm(ctx, "quotes.read");
  const { quote, client } = await getQuote(ctx, quoteId);
  const [row] = await read(ctx, (tx) => tx.select().from(quoteSignatures).where(and(eq(quoteSignatures.quoteId, quoteId), ne(quoteSignatures.status, "open"))).orderBy(desc(quoteSignatures.createdAt)).limit(1));
  if (!row?.signedPdf) throw notFound("Signature");
  return { quote, client, row };
}

export async function signedPdf(ctx: Ctx, quoteId: string) {
  const { quote, row } = await signedRow(ctx, quoteId);
  return { bytes: row.signedPdf!, filename: `Devis ${quote.number} signé.pdf` };
}

/** Dossier de preuve, réservé à l'entreprise : il contient les adresses IP et les coordonnées complètes. */
export async function proofPdf(ctx: Ctx, quoteId: string) {
  if (ctx.role === "client") throw forbidden();
  requirePerm(ctx, "quotes.send");
  const { quote, client, row } = await signedRow(ctx, quoteId);
  const e = row.events.find((x) => x.type === "signed");
  const facts: SignatureFacts = {
    number: quote.number, title: quote.title, company: (await companyName(ctx.companyId)), client: client.name, signerName: row.signerName!, channel: row.channel!, contact: row.contact, signedAt: row.signedAt!,
    ip: e?.ip ?? null, userAgent: e?.userAgent ?? null, presentedSha256: row.presentedSha256, earlyStart: row.earlyStart, withdrawalUntil: row.withdrawalUntil,
  };
  const printedAt = new Date();
  const pdf = await renderProof(facts, row.events, {
    signedSha256: row.signedSha256!, seal: await sealFingerprint(), signed: row.signedPdf!, presented: row.presentedPdf, printedAt,
    withdrawal: row.withdrawnAt && row.withdrawal ? { at: row.withdrawnAt, ...row.withdrawal } : null,
  });
  return { bytes: await sealPdf(pdf, printedAt, `Dossier de preuve du devis ${quote.number}`), filename: `Preuve devis ${quote.number}.pdf` };
}

const companyName = (id: string) => withSystem((tx) => tx.select({ n: companies.name, l: companies.legalName }).from(companies).where(eq(companies.id, id))).then(([c]) => c.l || c.n);

export async function saveSignSms(ctx: Ctx, on: boolean) {
  if (!["owner", "admin"].includes(ctx.role)) throw forbidden("Réservé au patron et aux administrateurs");
  return mutate(ctx, async (tx) => {
    await tx.update(companies).set({ settings: sql`${companies.settings} || ${JSON.stringify({ signSms: on })}::jsonb` }).where(eq(companies.id, ctx.companyId));
    await record(tx, ctx, { type: "company.settings_updated", entityType: "company", entityId: ctx.companyId, payload: { keys: ["signSms"] } });
  });
}
