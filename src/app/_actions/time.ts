"use server";
import { requireCtx } from "@/server/auth/session";
import * as time from "@/server/services/time";
import { list, num, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function clockInAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await time.clockIn(ctx, { siteId: str(fd, "siteId"), latitude: num(fd, "latitude"), longitude: num(fd, "longitude"), note: str(fd, "note") });
    return "Pointage démarré";
  });
}

export async function clockOutAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const e = await time.clockOut(ctx, { breakMinutes: num(fd, "breakMinutes") ?? 0, note: str(fd, "note") });
    if (e.status === "to_confirm") return "Pointage ouvert depuis trop longtemps : il a été arrêté. Indiquez votre heure réelle de fin ci-dessous.";
    const h = time.hoursOf(e) ?? 0;
    return `Journée enregistrée : ${h.toFixed(2).replace(".", ",")} h`;
  });
}

export async function recordTimeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const e = await time.recordTime(ctx, {
      workerId: str(fd, "workerId") ?? undefined,
      siteId: str(fd, "siteId") ?? "",
      date: str(fd, "date") ?? "",
      start: str(fd, "start") ?? "",
      end: str(fd, "end") ?? "",
      breakMinutes: num(fd, "breakMinutes") ?? 0,
      note: str(fd, "note"),
    });
    const next = time.parisDay(e.startedAt).day !== time.parisDay(e.endedAt!).day;
    return `Heures enregistrées : ${time.hoursOf(e)!.toFixed(2).replace(".", ",")} h${next ? ", fin le lendemain" : ""}`;
  });
}

export async function confirmTimeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const e = await time.confirmTime(ctx, { id: str(fd, "id"), end: str(fd, "end") ?? "", breakMinutes: num(fd, "breakMinutes") ?? 0 });
    return `Heure confirmée : ${time.hoursOf(e)!.toFixed(2).replace(".", ",")} h`;
  });
}

export async function reviewTimeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await time.reviewTime(ctx, { ids: list(fd, "ids"), status: str(fd, "status") });
    return `${r.count} pointage(s) ${str(fd, "status") === "validated" ? "validé(s)" : "refusé(s)"}`;
  });
}

export async function deleteTimeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await time.deleteTimeEntry(ctx, str(fd, "id") ?? "");
    return "Pointage supprimé";
  });
}
