"use server";
import { requireCtx } from "@/server/auth/session";
import * as appts from "@/server/services/appointments";
import { list, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function createAppointmentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await appts.createAppointment(ctx, {
      title: str(fd, "title") ?? "",
      day: str(fd, "day") ?? "",
      start: str(fd, "start") ?? "",
      end: str(fd, "end") ?? "",
      siteId: str(fd, "siteId"),
      clientId: str(fd, "clientId"),
      location: str(fd, "location"),
      notes: str(fd, "notes"),
      workerIds: list(fd, "workerIds"),
      remindClient: !!str(fd, "remindClient"),
    });
    if (str(fd, "remindClient") && !r.appointment.remindClient) r.warnings.push("aucun client choisi, donc personne à prévenir");
    return r.warnings.length ? `Rendez-vous enregistré. Attention : ${r.warnings.join(" ; ")}` : "Rendez-vous enregistré";
  });
}

export async function deleteAppointmentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const { reminded } = await appts.deleteAppointment(ctx, str(fd, "id") ?? "");
    return reminded ? "Rendez-vous annulé. Le client avait déjà reçu le rappel : prévenez-le." : "Rendez-vous annulé";
  });
}
