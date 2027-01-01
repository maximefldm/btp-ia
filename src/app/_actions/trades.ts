"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { createQuoteVariant } from "@/server/services/billing";
import * as takeoffs from "@/server/services/takeoffs";
import * as quality from "@/server/services/quality";
import { applyTeamMove, autoPlanSite } from "@/server/services/forecast";
import * as drawings from "@/server/services/drawings";
import { sendToExpert, setExpertStatus } from "@/server/services/experts";
import { parseRooms, type DrawingData } from "@/lib/drawing";
import { updateCompanySettings } from "@/server/services/accounts";
import { inspectPhoto } from "@/server/ai/inspect";
import { createLandStudy, deleteLandStudy } from "@/server/services/land";
import { decideEstimate } from "@/server/services/progress";
import { MAX_UPLOAD_BYTES, getDocument, uploadDocument } from "@/server/services/documents";
import { takeoffFromPlan } from "@/server/ai/plan";
import { drawingsFromPlan } from "@/server/ai/plan-3d";
import { estimateProgress } from "@/server/ai/progress";
import { createRenders, renderView } from "@/server/ai/render";
import * as renders from "@/server/services/renders";
import type { RenderKind, RenderView } from "@/lib/renders";
import { AppError } from "@/server/lib/errors";
import { num, str, type ActionState } from "@/lib/forms";
import { dateFr } from "@/lib/format";
import { run } from "./run";

/** Outils par métier : métreur, planificateur, contrôleur qualité. */

export async function createVariantAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await createQuoteVariant(ctx, str(fd, "quoteId") ?? "", str(fd, "label") ?? "")).id;
  });
  if (res?.error) return res;
  redirect(`/quotes/${id}`);
}

export async function saveTakeoffAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const id = str(fd, "id") ?? undefined;
  let saved = "";
  const res = await run(async () => {
    let items: never;
    try {
      items = JSON.parse(str(fd, "items") ?? "[]") as never;
    } catch {
      throw new AppError("Métré illisible", "invalid");
    }
    saved = (await takeoffs.saveTakeoff(ctx, { name: str(fd, "name") ?? "", siteId: str(fd, "siteId"), notes: str(fd, "notes"), items }, id)).id;
    return "Métré enregistré";
  });
  if (res?.error || id) return res;
  redirect(`/quotes/takeoffs/${saved}`);
}

export async function deleteTakeoffAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const res = await run(() => takeoffs.deleteTakeoff(ctx, str(fd, "id") ?? ""));
  if (res?.error) return res;
  redirect("/quotes/takeoffs");
}

export async function takeoffToQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await takeoffs.takeoffToQuote(ctx, str(fd, "id") ?? "", { clientId: str(fd, "clientId"), quoteId: str(fd, "quoteId"), title: str(fd, "title") })).quoteId;
  });
  if (res?.error) return res;
  redirect(`/quotes/${id}`);
}

export async function autoPlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await autoPlanSite(ctx, str(fd, "siteId") ?? "");
    return [
      `${r.tasks.length} tâche(s) datée(s), fin le ${dateFr(r.end)}.`,
      r.exceedsEnd ? `Attention : la fin prévue du chantier est le ${dateFr(r.siteEnd)}.` : "",
      r.withoutEstimate ? `${r.withoutEstimate} sans heures estimées, comptée(s) pour une journée.` : "",
    ].filter(Boolean).join(" ");
  });
}

export async function createDefectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await quality.createDefect(ctx, { siteId: str(fd, "siteId") ?? "", documentId: str(fd, "documentId"), title: str(fd, "title") ?? "", description: str(fd, "description"), location: str(fd, "location"), severity: num(fd, "severity") ?? 2, dueDate: str(fd, "dueDate") });
    return "Défaut signalé";
  });
}

export async function decideDefectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => void (await quality.decideDefect(ctx, { id: str(fd, "id") ?? "", action: (str(fd, "action") ?? "") as "confirm", workerId: str(fd, "workerId"), dueDate: str(fd, "dueDate") })));
}

export async function planRepairAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await quality.planRepair(ctx, { id: str(fd, "id") ?? "", workerId: str(fd, "workerId"), dueDate: str(fd, "dueDate") });
    return "Tâche de reprise créée";
  });
}

export async function inspectPhotoAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await inspectPhoto(ctx, str(fd, "documentId") ?? "");
    return r.count ? `${r.count} défaut(s) à confirmer` : "Aucun défaut visible repéré";
  });
}

export async function autoInspectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    await updateCompanySettings(ctx, { autoInspectPhotos: fd.get("enabled") === "on" });
  });
}

export async function placeDefectAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const planId = str(fd, "planId");
  return run(async () => void (await quality.placeDefect(ctx, planId ? { id: str(fd, "id") ?? "", planId, page: Number(fd.get("page")), x: Number(fd.get("x")), y: Number(fd.get("y")) } : { id: str(fd, "id") ?? "", planId: null })));
}

export async function takeoffFromPlanAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    const siteId = str(fd, "siteId");
    const file = fd.get("file");
    let documentId = str(fd, "documentId") ?? "";
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_UPLOAD_BYTES) throw new AppError("Plan trop volumineux", "limit");
      documentId = (await uploadDocument(ctx, { siteId, kind: "plan" }, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })).id;
    }
    if (!documentId) throw new AppError("Choisissez un plan ou déposez un fichier", "invalid");
    id = (await takeoffFromPlan(ctx, { documentId, siteId, request: str(fd, "request") })).id;
  });
  if (res?.error) return res;
  redirect(`/quotes/takeoffs/${id}`);
}

export async function estimateProgressAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const e = await estimateProgress(ctx, str(fd, "siteId") ?? "");
    return `Estimation : ${e.percent} %, à confirmer`;
  });
}

export async function decideEstimateAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const apply = fd.get("decision") === "apply";
    const r = await decideEstimate(ctx, { id: str(fd, "id") ?? "", apply, percent: num(fd, "percent") ?? undefined, taskIds: fd.getAll("taskIds").map(String) });
    if (!apply) return "Estimation écartée";
    return [`Avancement : ${r.percent} %.`, r.done ? `${r.done} tâche(s) terminée(s).` : "", r.failed.length ? `Non terminée(s) : ${r.failed.join(" ; ")}` : ""].filter(Boolean).join(" ");
  });
}

export async function createRendersAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const requests = fd.getAll("request").map((r) => String(r).trim()).filter(Boolean);
    if (!requests.length) throw new AppError("Décrivez le résultat voulu", "invalid");
    const r = await createRenders(ctx, { documentId: str(fd, "documentId") ?? "", requests });
    return [`${r.images.length} image(s) créée(s).`, ...r.errors].join(" ");
  });
}

export async function createLandStudyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await createLandStudy(ctx, { address: str(fd, "address") ?? "", siteId: str(fd, "siteId"), section: str(fd, "section"), number: str(fd, "number"), notes: str(fd, "notes") })).id;
  });
  if (res?.error) return res;
  redirect(`/sites/land/${id}`);
}

export async function deleteLandStudyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const res = await run(() => deleteLandStudy(ctx, str(fd, "id") ?? ""));
  if (res?.error) return res;
  redirect("/sites/land");
}

export async function createDrawingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    const { rooms, bad } = parseRooms(str(fd, "rooms") ?? "");
    if (bad.length) throw new AppError(`Ligne non comprise : « ${bad[0]} ». Écrivez par exemple « Séjour 5,20 x 4,10 ».`, "invalid");
    if (!rooms.length) throw new AppError("Indiquez au moins une pièce", "invalid");
    id = (await drawings.drawingFromRooms(ctx, { name: str(fd, "name") ?? "", siteId: str(fd, "siteId"), height: num(fd, "height") ?? undefined, rooms })).id;
  });
  if (res?.error) return res;
  redirect(`/sites/drawings/${id}`);
}

/** Plan PDF, photo ou DXF (image préparée par l'écran) → un plan 3D modifiable par niveau. */
export async function planTo3dAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    const siteId = str(fd, "siteId"), file = fd.get("file"), shot = fd.get("picture");
    let documentId = str(fd, "documentId") ?? "";
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_UPLOAD_BYTES) throw new AppError("Plan trop volumineux", "limit");
      documentId = (await uploadDocument(ctx, { siteId, kind: "plan" }, { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })).id;
    }
    if (!documentId) throw new AppError("Choisissez un plan ou déposez un fichier", "invalid");
    const picture = shot instanceof File && shot.size > 0 && shot.size < 5_000_000 ? new Uint8Array(await shot.arrayBuffer()) : undefined;
    id = (await drawingsFromPlan(ctx, { documentId, siteId, request: str(fd, "request"), picture, metresPerPixel: Number(fd.get("metresPerPixel")) || undefined }))[0].id;
  });
  if (res?.error) return res;
  redirect(`/sites/drawings/${id}?vue=3d`);
}

export async function importScanAction(input: { name: string; siteId: string | null; scan: string }): Promise<{ error?: string; id?: string; notes?: string[] }> {
  const ctx = await requireCtx();
  let made;
  const res = await run(async () => {
    made = await drawings.drawingFromScan(ctx, input);
  });
  return made ?? { error: res?.error ?? "Import impossible" };
}

/** Image réaliste d'une vue 3D. L'image revient aussi à l'écran : elle s'affiche même sans stockage en ligne. */
export async function renderViewAction(fd: FormData): Promise<{ error?: string; id?: string; image?: string }> {
  const ctx = await requireCtx();
  let made;
  const res = await run(async () => {
    const photo = fd.get("photo");
    if (!(photo instanceof File) || !photo.size || photo.size > 4_000_000) throw new AppError("Vue illisible", "invalid");
    made = await renderView(ctx, { drawingId: str(fd, "drawingId") ?? "", wish: str(fd, "wish") }, new Uint8Array(await photo.arrayBuffer()));
  });
  return made ?? { error: res?.error ?? "Image impossible" };
}

export async function exampleDrawingAction(): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await drawings.createExampleDrawing(ctx)).id;
  });
  if (res?.error) return res;
  redirect(`/sites/drawings/${id}?vue=3d`);
}

/** Enregistrement depuis l'éditeur. Renvoie la nouvelle version, pour détecter une modification faite ailleurs. */
export async function saveDrawingAction(input: { id: string; version: number; name: string; siteId: string | null; data: Parameters<typeof drawings.saveDrawing>[1]["data"] }): Promise<ActionState & { version?: number }> {
  const ctx = await requireCtx();
  let version: number | undefined;
  const res = await run(async () => {
    version = (await drawings.saveDrawing(ctx, { name: input.name, siteId: input.siteId, data: input.data }, input.id, input.version)).version;
    return "Plan enregistré";
  });
  return { ...res, version };
}

/** Contenu d'un autre plan, pour le réunir avec celui qui est ouvert. */
export async function drawingDataAction(id: string): Promise<{ name?: string; data?: DrawingData; error?: string }> {
  const ctx = await requireCtx();
  let out: { name?: string; data?: DrawingData } = {};
  const res = await run(async () => {
    const d = await drawings.getDrawing(ctx, id);
    out = { name: d.name, data: d.data };
  });
  return res?.error ? { error: res.error } : out;
}

export async function deleteDrawingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const res = await run(async () => void (await drawings.deleteDrawing(ctx, str(fd, "id") ?? "")));
  if (res?.error) return res;
  redirect("/sites/drawings");
}

export async function drawingTakeoffAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await drawings.drawingToTakeoff(ctx, str(fd, "id") ?? "")).id;
  });
  if (res?.error) return res;
  redirect(`/quotes/takeoffs/${id}`);
}

export async function drawingPdfAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let id = "";
  const res = await run(async () => {
    id = (await drawings.drawingToPdf(ctx, str(fd, "id") ?? "")).id;
  });
  if (res?.error) return res;
  redirect(`/documents/${id}`);
}

export async function teamMoveAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const m = await applyTeamMove(ctx, { taskId: str(fd, "taskId") ?? "", fromWorkerId: str(fd, "fromWorkerId") ?? "", toWorkerId: str(fd, "toWorkerId") ?? "", from: str(fd, "from") ?? "" });
    return `« ${m.title} » confiée à ${m.to.name}`;
  });
}

export async function sendToExpertAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const r = await sendToExpert(ctx, { siteId: str(fd, "siteId") ?? "", kind: str(fd, "kind") ?? "", recipientName: str(fd, "recipientName") ?? "", recipientEmail: str(fd, "recipientEmail") ?? "", message: str(fd, "message") ?? "", documentIds: fd.getAll("documentIds").map(String) });
    return r.sent ? "Dossier envoyé" : `Dossier prêt, mais email non envoyé (${r.reason}). Transmettez vous-même ce lien, il ne sera plus affiché : ${r.url}`;
  });
}

export async function expertStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(() => setExpertStatus(ctx, str(fd, "id") ?? "", (str(fd, "status") ?? "") as "sent"));
}

/** Quantités relevées sur une maquette ou un relevé, vers un métré « à vérifier ». */
export async function quantitiesToTakeoffAction(input: { documentId: string; items: { label: string; unit: string; quantity: number; source: string }[] }): Promise<ActionState & { id?: string }> {
  const ctx = await requireCtx();
  let id: string | undefined;
  const res = await run(async () => {
    const { doc } = await getDocument(ctx, input.documentId);
    if (!Array.isArray(input.items) || !input.items.length) throw new AppError("Aucune quantité à reprendre", "invalid");
    id = (await takeoffs.saveTakeoff(ctx, {
      name: `Métré ${doc.name.replace(/\.[^.]+$/, "")}`.slice(0, 200),
      siteId: doc.siteId,
      notes: `Quantités lues dans « ${doc.name} ».`,
      items: input.items.map((i, n) => ({ id: `fichier-${n + 1}`, kind: "count", label: i.label, unit: i.unit, values: { quantity: i.quantity }, check: i.source || "Lu dans le fichier" })),
    }, undefined, doc.id)).id;
  });
  return { ...res, id };
}

/* ---------- Images, visites 360° et films calculés sur serveur ---------- */

export async function startRenderAction(fd: FormData): Promise<{ error?: string }> {
  const ctx = await requireCtx();
  const res = await run(async () => {
    const scene = fd.get("scene");
    if (!(scene instanceof File) || !scene.size || scene.size > 4_000_000) throw new AppError("Plan trop chargé pour une image réaliste : retirez quelques meubles", "invalid");
    let stops: never;
    try {
      stops = JSON.parse(str(fd, "stops") ?? "[]") as never;
    } catch {
      throw new AppError("Demande illisible", "invalid");
    }
    await renders.startRender(ctx, { drawingId: str(fd, "drawingId") ?? "", kind: (str(fd, "kind") ?? "") as RenderKind, stops }, new Uint8Array(await scene.arrayBuffer()));
  });
  return { error: res?.error };
}
export async function listRendersAction(drawingId: string): Promise<RenderView[]> {
  const ctx = await requireCtx();
  return renders.listRenders(ctx, drawingId).catch((e) => { if (!(e instanceof AppError)) console.error("[rendus]", e); return []; });
}
export async function shareRenderAction(id: string): Promise<{ error?: string; url?: string }> {
  const ctx = await requireCtx();
  let url: string | undefined;
  const res = await run(async () => { url = await renders.shareRender(ctx, id); });
  return { url, error: res?.error };
}
export async function deleteRenderAction(id: string): Promise<{ error?: string }> {
  const ctx = await requireCtx();
  return { error: (await run(() => renders.deleteRender(ctx, id)))?.error };
}
