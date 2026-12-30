"use server";
import { getSession, requireCtx } from "@/server/auth/session";
import { cutDevices, disconnectOthers } from "@/server/services/devices";
import { str, type ActionState } from "@/lib/forms";
import { run } from "./run";

const said = (n: number) => (n ? `${n} connexion${n > 1 ? "s" : ""} coupée${n > 1 ? "s" : ""}. Les données gardées sur ${n > 1 ? "ces appareils" : "cet appareil"} s'effacent dès qu'il y a du réseau.` : "Aucun autre appareil n'était connecté.");

export async function disconnectOthersAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => said(await disconnectOthers(ctx, (await getSession())!.s.id, str(fd, "endpoint"))));
}

export async function lostPhoneAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => said(await cutDevices(ctx, str(fd, "id") ?? "")));
}
