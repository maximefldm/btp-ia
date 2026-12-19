import "server-only";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}
export type EmailResult = { sent: true; provider: string; id?: string } | { sent: false; reason: string };

/**
 * Point d'entrée unique pour l'envoi d'emails, indépendant du fournisseur.
 * Aucun fournisseur n'est encore branché : on ne prétend jamais avoir envoyé un message.
 * Brancher ici SMTP / Resend / Brevo via EMAIL_PROVIDER (voir BTP_Project/DEPLOYMENT.md).
 */
export async function sendEmail(msg: EmailMessage): Promise<EmailResult> {
  const provider = process.env.EMAIL_PROVIDER;
  if (!provider) return { sent: false, reason: "Aucun fournisseur email configuré : message préparé mais non envoyé" };
  if (provider === "resend") {
    const key = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!key || !from) return { sent: false, reason: "RESEND_API_KEY ou EMAIL_FROM manquant" };
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [msg.to], subject: msg.subject, text: msg.text, reply_to: msg.replyTo }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { sent: false, reason: `Échec d'envoi (${res.status})` };
    const json = (await res.json()) as { id?: string };
    return { sent: true, provider, id: json.id };
  }
  return { sent: false, reason: `Fournisseur email « ${provider} » non pris en charge` };
}
