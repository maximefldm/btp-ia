"use server";
import { requirePlatformAdmin } from "@/server/auth/session";
import { replyTicketAdmin, requestSupportAccess, savePlan, sendSubscriptionLink, setCompanyStatus, setCompanySubscription, setTicketStatusAdmin, setTrialEnd } from "@/server/services/platform";
import { cents, list, num, str, type ActionState } from "@/lib/forms";
import { saveContactEmail } from "@/server/services/contact-email";
import { run } from "./run";

export async function saveContactEmailAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => ((await saveContactEmail(admin, str(fd, "email") ?? null)) ? "Adresse enregistrée" : "Adresse retirée"));
}

/** Actions de l'administration SaaS : chaque appel revérifie le statut d'admin plateforme. */

export async function setCompanyStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  const status = str(fd, "status") === "suspended" ? "suspended" : "active";
  return run(async () => {
    await setCompanyStatus(admin, { companyId: str(fd, "companyId") ?? "", status, reason: str(fd, "reason") });
    return status === "suspended" ? "Entreprise suspendue" : "Entreprise réactivée";
  });
}

export async function setSubscriptionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => {
    await setCompanySubscription(admin, {
      companyId: str(fd, "companyId") ?? "",
      planId: str(fd, "planId"),
      status: (str(fd, "status") ?? "trialing") as "trialing",
      currentPeriodEnd: str(fd, "currentPeriodEnd"),
    });
  });
}

export async function savePlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => {
    await savePlan(admin, {
      id: str(fd, "id"),
      code: str(fd, "code") ?? "",
      name: str(fd, "name") ?? "",
      priceMonthlyCents: cents(fd, "price") ?? 0,
      modules: list(fd, "modules"),
      maxUsers: num(fd, "maxUsers"),
      maxStorageMb: num(fd, "maxStorageMb"),
      quote: str(fd, "quote") === "1",
      maxAiTokensMonthly: num(fd, "maxAiTokensMonthly"),
      maxWhatsappMonthly: num(fd, "maxWhatsappMonthly"),
      maxVoiceMinutes: num(fd, "maxVoiceMinutes"),
      active: str(fd, "active") === "1",
    });
    return "Formule enregistrée";
  });
}

export async function setTrialEndAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => { await setTrialEnd(admin, { companyId: str(fd, "companyId") ?? "", date: str(fd, "date") }); return "Essai modifié"; });
}

export async function sendSubscriptionLinkAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => `Lien envoyé par email (${await sendSubscriptionLink(admin, str(fd, "companyId") ?? "")} destinataire(s))`);
}

export async function replyTicketAdminAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => {
    await replyTicketAdmin(admin, { ticketId: str(fd, "ticketId") ?? "", body: str(fd, "body") ?? "", close: str(fd, "close") === "1" });
    return "Réponse envoyée";
  });
}

export async function setTicketStatusAdminAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => void (await setTicketStatusAdmin(admin, str(fd, "ticketId") ?? "", str(fd, "status") ?? "")));
}

export async function requestAccessAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => {
    await requestSupportAccess(admin, { companyId: str(fd, "companyId") ?? "", reason: str(fd, "reason") ?? "", durationHours: num(fd, "durationHours") ?? 24, ticketId: str(fd, "ticketId") });
    return "Demande envoyée au patron de l'entreprise";
  });
}

