"use server";
import { redirect } from "next/navigation";
import { requireCtx, requirePlatformAdmin } from "@/server/auth/session";
import * as connect from "@/server/services/connect";
import { removePhoto, saveOffer, savePhoto } from "@/server/services/connect-admin";
import { setAlertStatus } from "@/server/services/alerts";
import { METRIC_KEYS, type DeviceCategory } from "@/lib/connect";
import type { Offer } from "@/lib/connect-catalog";
import { cents, num, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function requestOrderAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const o = await connect.requestOrder(ctx, { productKey: str(fd, "productKey") ?? "", quantity: num(fd, "quantity") ?? 1, siteId: str(fd, "siteId"), reason: str(fd, "reason") });
    redirect(`/connect/orders/${o.id}`);
  });
}

export async function moveOrderAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const o = await connect.moveOrder(ctx, { id: str(fd, "id") ?? "", to: str(fd, "to") as "ordered", paidHtCents: cents(fd, "paid") });
    return { approved: "Demande acceptée", refused: "Demande refusée", ordered: "Commande notée", received: "Reçu : à relier dans « Mes appareils »", cancelled: "Commande annulée" }[o.status] ?? "Enregistré";
  });
}

const readDevice = (fd: FormData): connect.DeviceInput => {
  const [from, to] = [num(fd, "hourFrom"), num(fd, "hourTo")];
  return {
    name: str(fd, "name") ?? "",
    category: str(fd, "category") as DeviceCategory,
    productKey: str(fd, "productKey"),
    serial: str(fd, "serial"),
    siteId: str(fd, "siteId"),
    workerId: str(fd, "workerId"),
    stockItemId: str(fd, "stockItemId"),
    rules: METRIC_KEYS.flatMap((metric) => {
      const [min, max] = [num(fd, `min_${metric}`), num(fd, `max_${metric}`)];
      return min == null && max == null ? [] : [{ metric, min, max }];
    }),
    options: {
      informed: str(fd, "informed") === "1",
      autoMove: str(fd, "autoMove") === "1",
      hours: str(fd, "limitHours") === "1" && from != null && to != null ? { from, to } : null,
      photoEveryMin: num(fd, "photoEveryMin") ?? undefined,
      silentAfterH: num(fd, "silentAfterH") ?? undefined,
    },
  };
};

export async function saveConnectedAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const id = str(fd, "id") ?? undefined;
    const saved = await connect.saveConnected(ctx, readDevice(fd), id);
    if (!id) redirect(`/connect/devices/${saved}`);
    return "Appareil enregistré";
  });
}

export async function newDeviceKeyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => `Clé à copier maintenant, elle ne sera plus affichée : ${await connect.newDeviceKey(ctx, str(fd, "id") ?? "")}`);
}

export async function setConnectedStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const to = str(fd, "to") === "removed" ? "removed" : str(fd, "to") === "paused" ? "paused" : "active";
    await connect.setConnectedStatus(ctx, str(fd, "id") ?? "", to);
    if (to === "removed") redirect("/connect/devices");
    return to === "paused" ? "Appareil en pause : ses données sont refusées" : "Appareil actif";
  });
}

export async function confirmMoveAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await connect.confirmMove(ctx, str(fd, "id") ?? "");
    return "Emplacement mis à jour";
  });
}

export async function closeDeviceAlertAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await setAlertStatus(ctx, str(fd, "id") ?? "", str(fd, "to") === "dismissed" ? "dismissed" : "resolved");
    return "C'est noté";
  });
}

/** Mesures du téléphone. L'appelant garde celles qui ne reviennent pas dans `saved` ou `refused`. */
export async function saveMeasuresAction(rows: unknown): Promise<{ saved: string[]; refused: string[]; error?: string }> {
  const ctx = await requireCtx();
  let out = { saved: [] as string[], refused: [] as string[] };
  const r = await run(async () => {
    out = await connect.saveMeasures(ctx, rows);
  });
  return { ...out, error: r?.error };
}

export async function deleteMeasureAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await connect.deleteMeasure(ctx, str(fd, "id") ?? "");
    return "Cote retirée";
  });
}

export async function saveOfferAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => {
    await saveOffer(admin, {
      productKey: str(fd, "productKey") ?? "",
      seller: str(fd, "seller") ?? "",
      url: str(fd, "url") ?? "",
      priceCents: cents(fd, "price"),
      vat: str(fd, "vat") as Offer["vat"],
      availability: str(fd, "availability") as Offer["availability"],
      partner: str(fd, "partner") === "1",
      hidden: str(fd, "hidden") === "1",
      checkedOn: str(fd, "checkedOn") ?? "",
    });
    return "Offre enregistrée";
  });
}

export async function savePhotoAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  return run(async () => {
    const productKey = str(fd, "productKey") ?? "";
    if (str(fd, "remove") === "1") { await removePhoto(admin, productKey); return "Photo retirée"; }
    const file = fd.get("photo");
    await savePhoto(admin, { productKey, credit: str(fd, "credit") ?? "", allowed: str(fd, "allowed") === "1" }, file instanceof File ? file : new File([], ""));
    return "Photo enregistrée";
  });
}
