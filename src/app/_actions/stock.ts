"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import * as stock from "@/server/services/stock";
import { cents, num, str, type ActionState } from "@/lib/forms";
import { run } from "./run";

export async function saveSupplierAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await stock.upsertSupplier(
      ctx,
      { name: str(fd, "name") ?? "", contactName: str(fd, "contactName"), email: str(fd, "email"), phone: str(fd, "phone"), deliveryDays: num(fd, "deliveryDays"), preferred: !!str(fd, "preferred"), ...(fd.has("terms") && { transportCents: cents(fd, "transport"), freeShippingCents: cents(fd, "freeShipping"), minOrderCents: cents(fd, "minOrder"), paymentDays: num(fd, "paymentDays"), terms: str(fd, "terms"), address: str(fd, "address"), website: str(fd, "website"), notes: str(fd, "notes") }) },
      str(fd, "id") ?? undefined,
    );
    return "Fournisseur enregistré";
  });
}

export async function saveStockItemAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await stock.upsertStockItem(
      ctx,
      {
        kind: (str(fd, "kind") ?? "consumable") as "consumable",
        name: str(fd, "name") ?? "",
        sku: str(fd, "sku"),
        unit: str(fd, "unit") ?? "u",
        minQuantity: num(fd, "minQuantity"),
        location: str(fd, "location"),
        supplierId: str(fd, "supplierId"),
        unitCostCents: cents(fd, "unitCost"),
        condition: str(fd, "condition"),
        quantity: num(fd, "quantity") ?? 0,
      },
      str(fd, "id") ?? undefined,
    );
    return "Article enregistré";
  });
}

export async function moveStockAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await stock.moveStock(ctx, { stockItemId: str(fd, "stockItemId") ?? "", reason: (str(fd, "reason") ?? "out") as "out", quantity: num(fd, "quantity") ?? 0, siteId: str(fd, "siteId"), note: str(fd, "note") });
    return r.item.kind === "equipment" ? "Emplacement mis à jour" : `Stock : ${r.item.quantity} ${r.item.unit}`;
  });
}

const LINE_SLOTS = 8;

export async function createPurchaseOrderAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const lines = Array.from({ length: LINE_SLOTS }, (_, i) => ({
    stockItemId: str(fd, `l${i}_item`),
    label: str(fd, `l${i}_label`) ?? "",
    unit: str(fd, `l${i}_unit`) ?? "u",
    quantity: num(fd, `l${i}_qty`) ?? 0,
    unitPriceCents: cents(fd, `l${i}_price`) ?? 0,
  })).filter((l) => l.label || l.stockItemId);
  const res = await run(async () => {
    id = (await stock.createPurchaseOrder(ctx, { supplierId: str(fd, "supplierId") ?? "", siteId: str(fd, "siteId"), expectedDate: str(fd, "expectedDate"), notes: str(fd, "notes"), lines })).id;
  });
  if (res?.error) return res;
  redirect(`/purchases/${id}`);
}

export async function purchaseOrderStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const id = str(fd, "id") ?? "";
  const status = str(fd, "status");
  return run(async () => {
    if (status === "send") await stock.sendPurchaseOrder(ctx, id);
    else await stock.setPurchaseOrderStatus(ctx, id, status as "approved");
  });
}

export async function receivePurchaseOrderAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const lines = [...fd.keys()].filter((k) => k.startsWith("recv_")).map((k) => ({ lineId: k.slice(5), quantity: num(fd, k) ?? 0 }));
  return run(async () => {
    const po = await stock.receivePurchaseOrder(ctx, str(fd, "id") ?? "", { lines });
    return po.status === "delivered" ? "Commande entièrement livrée" : "Réception partielle enregistrée";
  });
}

export async function setExpectedDateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await stock.setExpectedDate(ctx, str(fd, "id") ?? "", str(fd, "date") ?? "");
    return "Nouvelle date enregistrée";
  });
}
