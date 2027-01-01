"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { compareOverTime, compareWithReference } from "@/server/ai/compare-photos";
import { summarizeDispute } from "@/server/ai/dispute-summary";
import { saveCapacity } from "@/server/services/capacity";
import * as disputes from "@/server/services/disputes";
import * as handover from "@/server/services/handover";
import * as materials from "@/server/services/materials";
import { applyForm } from "@/server/services/offline-ops";
import * as quality from "@/server/services/quality";
import * as risks from "@/server/services/risks";
import * as sourcing from "@/server/services/sourcing";
import { addSupplierOffer } from "@/server/services/supplier-prices";
import * as watch from "@/server/services/watch";
import { cents, list, num, str, type ActionState } from "@/lib/forms";
import type { HandoverSection } from "@/lib/handover";
import type { WeightPreset } from "@/lib/sourcing";
import type { Topic, Trade } from "@/lib/watch";
import { run } from "./run";

/** Qualité par photos, fournisseurs, matériaux, fin de chantier, litiges, capacité, risques et vigie. */

/** Mêmes règles avec ou sans réseau : ces formulaires sont décrits dans offline-ops.ts. */
async function form(name: string, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const fields = Object.fromEntries([...fd].filter((x): x is [string, string] => typeof x[1] === "string"));
  return run(() => applyForm(ctx, name, fields));
}
const id = (fd: FormData, k = "id") => str(fd, k) ?? "";
const n = (count: number, one: string, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;

// ---------- Qualité par photos ----------
export async function reportDefectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("defect_create", fd);
}
export async function decideDefectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("defect_decide", fd);
}
export async function saveZoneAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("zone_save", fd);
}
export async function deleteZoneAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await quality.deleteZone(ctx, id(fd)), "Endroit retiré. Les photos restent dans le chantier."));
}
export async function setZonePhotosAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => `${n(await quality.setPhotoZone(ctx, { siteId: id(fd, "siteId"), photoIds: list(fd, "photoIds"), zoneId: str(fd, "zoneId") }), "photo rangée", "photos rangées")}`);
}
export async function compareTimeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await compareOverTime(ctx, { siteId: id(fd, "siteId"), zoneId: str(fd, "zoneId"), photoIds: list(fd, "photoIds") });
    return `${n(r.points.length, "point relevé", "points relevés")}. À vérifier sur place.`;
  });
}
export async function compareReferenceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await compareWithReference(ctx, { siteId: id(fd, "siteId"), photoId: id(fd, "photoId"), referenceId: str(fd, "referenceId"), instruction: str(fd, "instruction") });
    return `${n(r.points.length, "point relevé", "points relevés")}. À vérifier sur place.`;
  });
}
export async function reviewComparisonAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await quality.reviewComparison(ctx, { id: id(fd), point: num(fd, "point") });
    return r.defectId ? "Réserve créée" : "Relu";
  });
}

// ---------- Fournisseurs ----------
export async function compareSuppliersAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let to = "";
  const r = await run(async () => {
    const items = list(fd, "priceItemId");
    const quantities = fd.getAll("quantity").map((q) => Number(String(q).replace(/\s/g, "").replace(",", ".")));
    const needs = items.map((priceItemId, i) => ({ priceItemId, quantity: quantities[i] })).filter((x) => x.quantity > 0);
    const c = await sourcing.compareForNeed(ctx, { title: str(fd, "title"), siteId: str(fd, "siteId"), neededOn: str(fd, "neededOn"), preset: (str(fd, "preset") ?? "balanced") as WeightPreset, needs });
    to = `/purchases/comparer/${c.id}`;
  });
  if (to) redirect(to);
  return r;
}
export async function chooseSupplierAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let to = "";
  const r = await run(async () => {
    to = `/purchases/${(await sourcing.chooseSupplier(ctx, { id: id(fd), supplierId: id(fd, "supplierId"), why: str(fd, "why") })).id}`;
  });
  if (to) redirect(to);
  return r;
}
export async function reviewDeliveryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await sourcing.reviewDelivery(ctx, { purchaseOrderId: id(fd), quality: num(fd, "quality") ?? 0, service: num(fd, "service"), comment: str(fd, "comment") }), "Avis enregistré"));
}
export async function addOfferAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await addSupplierOffer(ctx, { supplierId: id(fd, "supplierId"), priceItemId: id(fd, "priceItemId"), purchasePriceCents: cents(fd, "price") ?? 0, availability: str(fd, "availability") as "in_stock" | null, availableQuantity: num(fd, "availableQuantity"), leadDays: num(fd, "leadDays") }), "Prix ajouté"));
}

// ---------- Matériaux et déchets ----------
export async function declareSurplusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("surplus_declare", fd);
}
export async function moveSurplusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("surplus_move", fd);
}
export async function decideMoveAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("surplus_decide", fd);
}
export async function recordWasteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("waste_record", fd);
}
export async function wasteProofAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await materials.attachWasteProof(ctx, { id: id(fd), documentId: id(fd, "documentId") }), "Justificatif ajouté"));
}

// ---------- Fin de chantier ----------
export async function saveHandoverAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await handover.saveHandover(ctx, { siteId: id(fd, "siteId"), receptionOn: str(fd, "receptionOn"), receptionReserves: str(fd, "receptionReserves") === "on", intro: str(fd, "intro") })));
}
export async function handoverChoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await handover.saveHandover(ctx, { siteId: id(fd, "siteId"), documentIds: list(fd, "documentIds"), notNeeded: list(fd, "notNeeded") as HandoverSection[] }), "Liste enregistrée"));
}
export async function saveEquipmentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("equipment_save", fd);
}
export async function deleteEquipmentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await handover.deleteEquipment(ctx, id(fd)), "Retiré"));
}
/** Le lien n'est montré qu'une fois : seule son empreinte est gardée. */
export async function deliverHandoverAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => `Lien à transmettre : ${(await handover.deliverHandover(ctx, { siteId: id(fd, "siteId"), recipientName: str(fd, "recipientName") ?? "", recipientEmail: str(fd, "recipientEmail"), confirm: fd.get("confirm") === "on" })).url}`);
}
export async function handoverLinkAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const action = id(fd, "action") as "renew";
    const r = await handover.handoverLink(ctx, { siteId: id(fd, "siteId"), action });
    return r.url ? `Nouveau lien : ${r.url}` : (action as string) === "revoke" ? "Lien coupé" : "Dossier rouvert";
  });
}

// ---------- Litiges ----------
export async function createDisputeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let to = "";
  const r = await run(async () => {
    to = `/litiges/${(await disputes.createDispute(ctx, { title: str(fd, "title") ?? "", siteId: str(fd, "siteId"), clientId: str(fd, "clientId"), subject: str(fd, "subject"), fromDate: str(fd, "fromDate"), toDate: str(fd, "toDate") })).id}`;
  });
  if (to) redirect(to);
  return r;
}
export async function addDisputeItemsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => `${n(await disputes.addDisputeItems(ctx, { disputeId: id(fd), refs: list(fd, "refs") }), "élément versé", "éléments versés")} au dossier`);
}
export async function addDisputePieceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const files = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    const title = await disputes.addDisputePiece(ctx, { disputeId: id(fd), piece: id(fd, "piece"), files: await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))) });
    return `${title} : ajouté et versé au dossier`;
  });
}
export async function addDisputeNoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("dispute_note", fd);
}
export async function removeDisputeItemAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await disputes.removeDisputeItem(ctx, id(fd)), "Retiré, et noté dans l'historique"));
}
export async function disputeStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await disputes.setDisputeStatus(ctx, { id: id(fd), status: id(fd, "status") as "open", outcome: str(fd, "outcome") }), fd.get("status") === "closed" ? "Dossier clos" : "Dossier rouvert"));
}
export async function disputeSummaryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await disputes.saveDisputeSummary(ctx, { id: id(fd), summary: str(fd, "summary") ?? "", by: "user" }), "Résumé enregistré"));
}
export async function disputeAiSummaryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await summarizeDispute(ctx, id(fd));
    return `Résumé prêt : ${n(r.facts, "fait cité", "faits cités")}${r.dropped ? `, ${n(r.dropped, "phrase écartée", "phrases écartées")} faute de preuve` : ""}. À relire.`;
  });
}

// ---------- Capacité ----------
export async function saveCapacityAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await saveCapacity(ctx, JSON.parse(str(fd, "inputs") ?? "{}"));
    return "Réponse gardée dans Simulations";
  });
}

// ---------- Risques ----------
export async function checkRisksAction(): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await risks.checkRisksNow(ctx);
    return r.fresh ? n(r.fresh, "nouveau risque", "nouveaux risques") : "Calcul fait, rien de nouveau";
  });
}
export async function decideRiskAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("risk_decide", fd);
}
export async function planRiskAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("risk_plan", fd);
}

// ---------- Vigie ----------
export async function followRegulationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("regulation_follow", fd);
}
export async function addRegulationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await watch.addRegulation(ctx, { title: str(fd, "title") ?? "", summary: str(fd, "summary") ?? "", action: str(fd, "action"), reference: str(fd, "reference"), sourceUrl: str(fd, "sourceUrl") ?? "", publishedOn: str(fd, "publishedOn") ?? "", effectiveOn: str(fd, "effectiveOn"), kind: (str(fd, "kind") ?? "change") as "obligation", topics: list(fd, "topics") as Topic[], trades: list(fd, "trades") as Trade[] }), "Texte ajouté"));
}
export async function removeRegulationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await watch.removeRegulation(ctx, id(fd)), "Texte retiré"));
}
