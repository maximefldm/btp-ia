"use server";
import { requireCtx } from "@/server/auth/session";
import * as agencies from "@/server/services/agencies";
import * as certs from "@/server/services/certifications";
import { MAX_UPLOAD_BYTES } from "@/server/services/documents";
import { createWorker, getWorker, updateWorker } from "@/server/services/workers";
import { inviteMember } from "@/server/services/accounts";
import { assertQuota } from "@/server/services/support";
import { requirePerm } from "@/server/permissions";
import { AppError } from "@/server/lib/errors";
import { cents, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function updateWorkerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await updateWorker(ctx, str(fd, "id") ?? "", {
      kind: (str(fd, "kind") ?? "employee") as "employee",
      firstName: str(fd, "firstName") ?? "",
      lastName: str(fd, "lastName") ?? "",
      companyName: str(fd, "companyName"),
      jobTitle: str(fd, "jobTitle"),
      contract: (str(fd, "contract") || null) as "cdi" | null,
      skills: (str(fd, "skills") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      email: str(fd, "email"),
      phone: str(fd, "phone"),
      notes: str(fd, "notes"),
      active: fd.get("active") === "on",
      ...(fd.has("hourlyCost") ? { hourlyCostCents: cents(fd, "hourlyCost") } : {}),
      ...(fd.has("agencyId") ? { agencyId: str(fd, "agencyId") } : {}),
    });
  });
}

export async function saveCertificationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const f = fd.get("file");
    const file = f instanceof File && f.size ? f : null;
    if (file && file.size > MAX_UPLOAD_BYTES) throw new AppError("Fichier trop volumineux", "limit");
    await certs.saveCertification(
      ctx,
      { workerId: str(fd, "workerId"), name: str(fd, "name") ?? "", number: str(fd, "number"), issuer: str(fd, "issuer"), obtainedOn: str(fd, "obtainedOn"), expiresOn: str(fd, "expiresOn") },
      file ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : null,
      str(fd, "id"),
    );
    return "Habilitation enregistrée";
  });
}

export async function deleteCertificationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await certs.deleteCertification(ctx, str(fd, "id") ?? "")));
}

export async function saveAgencyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const v = (k: string) => str(fd, k);
    await agencies.saveAgency(ctx, { name: v("name") ?? "", address: v("address"), postalCode: v("postalCode"), city: v("city"), phone: v("phone"), email: v("email"), siret: v("siret"), managerWorkerId: v("managerWorkerId") }, v("id"));
    return "Établissement enregistré";
  });
}

export async function removeAgencyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await agencies.removeAgency(ctx, str(fd, "id") ?? "")));
}

export type InviteState = { error?: string; done?: { name: string; company: string; code: string; link: string; qr: string; phone: string | null; email: string | null } } | null;
/** Fiche (créée ou existante) et invitation à remettre en main propre, par SMS, WhatsApp, email ou QR code. Rien n'est envoyé par l'app. */
export async function inviteTeamAction(_: InviteState, fd: FormData): Promise<InviteState> {
  const ctx = await requireCtx();
  try {
    requirePerm(ctx, "admin.users");
    const role = (["worker", "site_manager", "office", "subcontractor"] as const).find((r) => r === str(fd, "role")) ?? "worker";
    await assertQuota(ctx.companyId, "users");
    const known = str(fd, "workerId");
    const w = known
      ? (await getWorker(ctx, known)).worker
      : await createWorker(ctx, { kind: role === "subcontractor" ? "subcontractor" : "employee", firstName: str(fd, "firstName") ?? "", lastName: str(fd, "lastName") ?? "", phone: str(fd, "phone"), contract: role === "subcontractor" ? null : ((str(fd, "contract") || null) as "cdi" | null) });
    if (w.membershipId) return { error: "Cette personne a déjà un compte relié à sa fiche." };
    const { code, link } = await inviteMember(ctx, { role, workerId: w.id });
    const QRCode = await import("qrcode");
    return { done: { name: w.firstName, company: ctx.companyName, code, link, qr: await QRCode.toDataURL(link, { margin: 1, width: 296 }), phone: w.phone, email: w.email } };
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
}
