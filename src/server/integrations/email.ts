import "server-only";
import { takeDaily } from "../lib/limits";
import { isTestCompany } from "../lib/testers";
import type { Attachment } from "./mail";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
  attachment?: Attachment;
  /** Entreprise expéditrice : si elle a connecté sa boîte mail, le message part de sa propre adresse. */
  companyId?: string;
  /** Entreprise à l'origine du message quand il part de l'adresse de BTP IA, jamais de sa boîte. */
  onBehalfOf?: string;
  /** Message demandé à l'instant par la personne (code de signature, copie du contrat) : passe outre un ancien STOP commercial. */
  requested?: boolean;
  /** Attente maximale du service d'emails, quand une personne attend devant l'écran. */
  timeoutMs?: number;
}
export type EmailResult = { sent: true; provider: string; id?: string } | { sent: false; reason: string };

/** Un email peut-il partir pour cette entreprise (boîte reliée ou service de la plateforme) ? */
export async function emailReady(companyId: string) {
  if (await isTestCompany(companyId)) return false;
  if (process.env.EMAIL_PROVIDER) return true;
  const { getEmailConnection } = await import("./connections");
  return !!(await getEmailConnection(companyId));
}

/**
 * Point d'entrée unique pour l'envoi d'emails, indépendant du fournisseur.
 * Messages aux clients et fournisseurs : depuis la boîte connectée de l'entreprise (Gmail, Outlook, IMAP) si elle existe.
 * Sinon, fournisseur de la plateforme (EMAIL_PROVIDER). On ne prétend jamais avoir envoyé un message.
 */
export async function sendEmail(msg: EmailMessage): Promise<EmailResult> {
  // Domaines réservés aux exemples : jamais distribués, chaque essai abîmerait la réputation de l'expéditeur.
  if (/[@.](example|example\.(com|org|net))$/i.test(msg.to.trim())) return { sent: false, reason: "Adresse d'exemple : le message ne peut pas être distribué" };
  const origin = msg.companyId ?? msg.onBehalfOf;
  if (origin && (await isTestCompany(origin))) return { sent: false, reason: "Compte de test : aucun message ne part vers l'extérieur" };
  if (msg.companyId) {
    const { emailStopped } = await import("../services/contacts");
    if (!msg.requested && (await emailStopped(msg.companyId, msg.to))) return { sent: false, reason: "Cette personne a demandé à ne plus être contactée par email (STOP)" };
    if (!(await takeDaily("email", msg.companyId))) return { sent: false, reason: "Plafond d'emails du jour atteint" };
    const { getEmailConnection } = await import("./connections");
    const conn = await getEmailConnection(msg.companyId);
    if (conn) {
      try {
        const { sendMailVia } = await import("./mail");
        const r = await sendMailVia(conn, { to: msg.to, subject: msg.subject, text: msg.text, attachment: msg.attachment });
        return { sent: true, provider: conn.provider, id: r.id };
      } catch (e) {
        return { sent: false, reason: `Envoi depuis la boîte de l'entreprise impossible : ${(e as Error).message}` };
      }
    }
  }
  const provider = process.env.EMAIL_PROVIDER;
  if (!provider) return { sent: false, reason: "Aucun fournisseur email configuré : message préparé mais non envoyé" };
  if (provider === "resend") {
    const key = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!key || !from) return { sent: false, reason: "RESEND_API_KEY ou EMAIL_FROM manquant" };
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [msg.to], subject: msg.subject, text: msg.text, reply_to: msg.replyTo, ...(msg.attachment ? { attachments: [{ filename: msg.attachment.filename, content: Buffer.from(msg.attachment.bytes).toString("base64") }] } : {}) }),
      signal: AbortSignal.timeout(msg.timeoutMs ?? 20000),
    });
    if (!res.ok) return { sent: false, reason: `Échec d'envoi (${res.status})` };
    const json = (await res.json()) as { id?: string };
    return { sent: true, provider, id: json.id };
  }
  return { sent: false, reason: `Fournisseur email « ${provider} » non pris en charge` };
}
