"use server";
import { requireCtx } from "@/server/auth/session";
import { connectEInvoice, connectImap, disconnect, submitEInvoice } from "@/server/services/connections";
import { replyInbox, setInboxStatus, syncNow } from "@/server/services/inbox";
import { attachPhone, requestPhone, saveVoiceSettings } from "@/server/services/phone";
import { checkWhatsapp } from "@/server/services/whatsapp";
import { PROVIDERS, type Provider } from "@/server/integrations/connections";
import { num, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function connectImapAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await connectImap(ctx, { user: str(fd, "user"), password: fd.get("password"), imapHost: str(fd, "imapHost"), imapPort: num(fd, "imapPort") ?? 993, smtpHost: str(fd, "smtpHost"), smtpPort: num(fd, "smtpPort") ?? 465 });
    return "Boîte mail connectée";
  });
}

export async function checkWhatsappAction(): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(() => checkWhatsapp(ctx));
}

export async function requestPhoneAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const f = Object.fromEntries(["firstName", "lastName", "company", "tradeName", "siret", "naf", "street", "postalCode", "city", "phone", "email"].map((k) => [k, str(fd, k) ?? ""]));
    await requestPhone(ctx, f, { kbis: fd.get("kbis"), proof: fd.get("proof") });
    return "Demande envoyée. Vous serez prévenu dès que votre numéro est prêt.";
  });
}

export async function attachPhoneAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await attachPhone(ctx, str(fd, "number") ?? "");
    return "Numéro relié";
  });
}

export async function saveVoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await saveVoiceSettings(ctx, { greeting: str(fd, "greeting"), voiceAgent: str(fd, "voiceAgent") === "1" })));
}

export async function connectEInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await connectEInvoice(ctx, { platform: str(fd, "platform"), baseUrl: str(fd, "baseUrl"), tokenUrl: str(fd, "tokenUrl"), clientId: str(fd, "clientId"), clientSecret: fd.get("clientSecret"), flowsPath: str(fd, "flowsPath") ?? undefined, scope: str(fd, "scope") ?? undefined });
    return "Plateforme connectée";
  });
}

export async function disconnectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const p = str(fd, "provider") as Provider;
  return run(async () => {
    if (!PROVIDERS.includes(p)) throw new Error("Fournisseur inconnu");
    await disconnect(ctx, p);
    return "Déconnecté";
  });
}

export async function submitEInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await submitEInvoice(ctx, str(fd, "invoiceId") ?? "");
    return "Facture déposée sur la plateforme";
  });
}

export async function replyInboxAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await replyInbox(ctx, { id: str(fd, "id"), text: str(fd, "text") });
    return "Réponse envoyée";
  });
}

export async function inboxStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const s = str(fd, "status");
  return run(async () => void (await setInboxStatus(ctx, str(fd, "id") ?? "", s === "archived" ? "archived" : s === "new" ? "new" : "read")));
}

export async function syncInboxAction(_: ActionState): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const n = await syncNow(ctx);
    return n ? `${n} nouveau(x) message(s)` : "Aucun nouveau message";
  });
}
