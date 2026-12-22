"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import * as ps from "@/server/services/prospects";
import { AppError } from "@/server/lib/errors";
import { clientIp } from "@/server/lib/limits";
import { rateLimit } from "@/server/lib/rate-limit";
import { list, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

const fields = (fd: FormData) => ({
  kind: (str(fd, "kind") === "individual" ? "individual" : "company") as "company" | "individual",
  name: str(fd, "name") ?? "",
  contactName: str(fd, "contactName"),
  email: str(fd, "email"),
  phone: str(fd, "phone"),
  city: str(fd, "city"),
  segment: str(fd, "segment"),
  legalBasis: (["consent", "request"].includes(str(fd, "legalBasis") ?? "") ? str(fd, "legalBasis") : "legitimate_interest") as "consent" | "request" | "legitimate_interest",
  consentAt: str(fd, "consentAt"),
  consentSource: str(fd, "consentSource"),
  notes: str(fd, "notes"),
  nextActionAt: str(fd, "nextActionAt"),
});

export async function createProspectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await ps.createProspect(ctx, { ...fields(fd), source: "manual" })).id;
  });
  if (res?.error) return res;
  redirect(`/prospects/${id}`);
}

export async function updateProspectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await ps.updateProspect(ctx, { id: str(fd, "id") ?? "", ...fields(fd) })));
}

export async function setProspectStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await ps.setProspectStatus(ctx, { id: str(fd, "id") ?? "", status: (str(fd, "status") ?? "") as "new", refusalReason: str(fd, "refusalReason") });
    return "Statut mis à jour";
  });
}

export async function logTouchAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await ps.logTouch(ctx, {
      prospectId: str(fd, "prospectId") ?? "",
      channel: (str(fd, "channel") ?? "note") as "note",
      direction: str(fd, "direction") === "in" ? "in" : "out",
      subject: str(fd, "subject"),
      body: str(fd, "body"),
      nextActionAt: str(fd, "nextActionAt"),
    });
    return "Échange enregistré";
  });
}

export async function convertProspectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let clientId = "";
  const res = await run(async () => {
    clientId = (await ps.convertProspect(ctx, str(fd, "id") ?? "")).id;
  });
  if (res?.error) return res;
  redirect(`/clients/${clientId}`);
}

export async function deleteProspectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const res = await run(async () => void (await ps.deleteProspect(ctx, str(fd, "id") ?? "")));
  if (res?.error) return res;
  redirect("/prospects");
}

export async function importProspectsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const file = fd.get("file");
  return run(async () => {
    if (!(file instanceof File) || !file.size) throw new AppError("Choisissez un fichier CSV", "invalid");
    if (file.size > 2_000_000) throw new AppError("Fichier trop volumineux (2 Mo maximum)", "limit");
    const buf = new Uint8Array(await file.arrayBuffer());
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch {
      text = new TextDecoder("windows-1252").decode(buf);
    }
    const r = await ps.importProspects(ctx, text, { segment: str(fd, "segment"), legalBasis: str(fd, "legalBasis") === "consent" ? "consent" : "legitimate_interest", consentAt: str(fd, "consentAt"), consentSource: str(fd, "consentSource") });
    const skipped = r.skipped.length ? ` · ${r.skipped.length} ignoré(s) (${r.skipped.slice(0, 3).map((s) => `ligne ${s.line} : ${s.reason}`).join(" ; ")}${r.skipped.length > 3 ? "…" : ""})` : "";
    return `${r.created} prospect(s) ajouté(s)${skipped}`;
  });
}

export async function saveCampaignAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = str(fd, "id");
  const res = await run(async () => {
    const c = await ps.saveCampaign(ctx, {
      id,
      name: str(fd, "name") ?? "",
      segment: str(fd, "segment"),
      city: str(fd, "city"),
      statuses: list(fd, "statuses") as ("new" | "contacted" | "replied")[],
      subject: str(fd, "subject") ?? "",
      body: str(fd, "body") ?? "",
    });
    id = c.id;
  });
  if (res?.error || str(fd, "id")) return res;
  redirect(`/prospects/campaigns/${id}`);
}

export async function sendCampaignAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await ps.sendCampaign(ctx, str(fd, "id") ?? "");
    return `${r.sent} email(s) envoyé(s)${r.failed ? `, ${r.failed} en échec` : ""}`;
  });
}

export async function unsubscribeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    if (!(await rateLimit(`unsubscribe:${clientIp(await headers())}`, 20, 60_000))) throw new AppError("Trop de demandes, réessayez dans une minute", "limit");
    await ps.unsubscribe(str(fd, "token") ?? "");
    return "C'est noté : vous ne serez plus contacté.";
  });
}
