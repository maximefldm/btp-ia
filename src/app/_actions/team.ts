"use server";
import { requireCtx } from "@/server/auth/session";
import * as agencies from "@/server/services/agencies";
import * as certs from "@/server/services/certifications";
import { MAX_UPLOAD_BYTES } from "@/server/services/documents";
import { updateWorker } from "@/server/services/workers";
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
