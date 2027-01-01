import "server-only";
import { z } from "zod";
import { withSystem } from "../db";
import { aiUsage } from "../db/schema";
import { can, requirePerm, assertSiteAccess, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError } from "../lib/errors";
import { envLimit, takeDaily } from "../lib/limits";
import { getDrawing } from "../services/drawings";
import { readDocumentFile, storeDocument } from "../services/documents";
import { mutate, parse, zId, zText } from "../services/_base";
import { assertAiBudget } from "./budget";
import { PHOTO_MIMES, lightPhoto } from "./vision";

/**
 * Projection d'un projet terminé à partir d'une photo (API Gemini, payante). Sans GEMINI_API_KEY, rien n'est envoyé.
 * L'image est une illustration commerciale : jamais un plan ni un engagement, son nom le dit.
 */
const API = () => process.env.GEMINI_API_URL ?? "https://generativelanguage.googleapis.com/v1";
const MODEL = () => process.env.IMAGE_MODEL || "gemini-3.1-flash-image";
export const MAX_VARIANTS = 3;
export const rendersConfigured = () => !!process.env.GEMINI_API_KEY;

const renderInput = z.object({ documentId: zId, requests: z.array(zText(600)).min(1).max(MAX_VARIANTS) });
interface Reply { candidates?: { content?: { parts?: { thought?: boolean; inlineData?: { data?: string } }[] } }[] }

async function draw(photo: string, order: string) {
  const res = await fetch(`${API()}/models/${encodeURIComponent(MODEL())}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [
        { text: order },
        { inlineData: { mimeType: "image/jpeg", data: photo } },
      ] }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
    }),
    signal: AbortSignal.timeout(90_000),
  }).catch(() => null);
  if (!res) throw new AppError("Le service d'images ne répond pas : réessayez plus tard", "invalid");
  if (!res.ok) {
    console.error("[render]", res.status, (await res.text()).slice(0, 300));
    throw new AppError(res.status === 429 ? "Le service d'images est saturé ou son crédit est épuisé" : `Le service d'images a refusé la demande (${res.status})`, "invalid");
  }
  const part = ((await res.json()) as Reply).candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data && !p.thought);
  return part ? new Uint8Array(Buffer.from(part.inlineData!.data!, "base64")) : null;
}

/** Une image payante : budget et plafond du jour vérifiés avant, dépense notée après. */
async function paidImage(ctx: Ctx, photo: string, order: string) {
  await assertAiBudget(ctx.companyId);
  if (!(await takeDaily("image", ctx.companyId))) throw new AppError("Nombre d'images du jour atteint : réessayez demain", "limit");
  const image = await draw(photo, order);
  // Compté dès que le service a répondu : une réponse sans image peut être facturée aussi.
  await withSystem((tx) => tx.insert(aiUsage).values({ companyId: ctx.companyId, userId: ctx.userId, provider: "gemini", model: MODEL(), costMicros: Math.ceil(envLimit("IMAGE_PRICE_USD", 0.067) * 1e6) }));
  if (!image) throw new AppError("Le service n'a pas créé d'image pour cette demande : reformulez-la", "invalid");
  return image;
}
function allowed(ctx: Ctx) {
  requirePerm(ctx, "documents.write");
  if (!can(ctx, "ai.use") || ctx.role === "client" || ctx.role === "subcontractor") throw new AppError("Vous n'avez pas accès aux projections", "forbidden");
  if (!rendersConfigured()) throw new AppError("Les projections sont en attente d'activation : le service d'images n'est pas encore relié", "invalid");
}

const viewInput = z.object({ drawingId: zId, wish: zText(600).nullish() });
/** Image réaliste à partir d'une vue 3D d'un plan. Rangée dans les documents, et rendue tout de suite à l'écran. */
export async function renderView(ctx: Ctx, input: z.input<typeof viewInput>, bytes: Uint8Array) {
  const d = parse(viewInput, input);
  allowed(ctx);
  const plan = await getDrawing(ctx, d.drawingId);
  const photo = (await lightPhoto(Buffer.from(bytes), 1536)).toString("base64");
  const image = await paidImage(ctx, photo, `Vue 3D d'un projet d'aménagement. Transforme-la en photographie d'architecture parfaitement réaliste : vraies matières, vrais tissus, lumière naturelle, détails fins. Garde exactement le même cadrage, la même perspective, les mêmes murs, ouvertures, meubles, positions, proportions et couleurs. N'ajoute ni personne, ni texte, ni logo.${d.wish ? ` Souhait : ${d.wish}` : ""}`);
  const doc = await mutate(ctx, async (tx) => {
    if (plan.siteId) await assertSiteAccess(tx, ctx, "documents.write", plan.siteId);
    const out = await storeDocument(tx, ctx, { siteId: plan.siteId, folderId: null, kind: "render", visibility: "internal", description: d.wish ?? "Vue 3D du plan" }, { name: `Image IA non contractuelle - ${plan.name.slice(0, 120)}.png`, bytes: image });
    await record(tx, ctx, { type: "render.created", entityType: "document", entityId: out.id, payload: { siteId: plan.siteId, drawingId: plan.id } });
    return out;
  });
  return { id: doc.id, image: Buffer.from(image).toString("base64") };
}

/** Une image par demande. Renvoie celles qui ont réussi ; échoue seulement si aucune n'a abouti. */
export async function createRenders(ctx: Ctx, input: z.input<typeof renderInput>) {
  const d = parse(renderInput, input);
  allowed(ctx);
  const { doc, bytes } = await readDocumentFile(ctx, d.documentId, { view: true });
  if (!(PHOTO_MIMES as readonly string[]).includes(doc.mimeType)) throw new AppError("Choisissez une photo JPEG, PNG ou WebP", "invalid");
  const photo = (await lightPhoto(bytes, 1536)).toString("base64");
  const base = doc.name.replace(/^Projection IA non contractuelle \d* ?- /, "").replace(/\.[^.]+$/, "").slice(0, 120);

  const results = await Promise.allSettled(
    d.requests.map(async (request, i) => {
      const image = await paidImage(ctx, photo, `Photo d'un lieu avant travaux. Montre le même lieu une fois les travaux terminés, de façon photoréaliste. Garde le même cadrage, la même perspective, les mêmes dimensions et tout ce que la demande ne change pas. N'ajoute ni personne, ni texte, ni logo. Travaux demandés : ${request}`);
      return mutate(ctx, async (tx) => {
        if (doc.siteId) await assertSiteAccess(tx, ctx, "documents.write", doc.siteId);
        const out = await storeDocument(tx, ctx, { siteId: doc.siteId, folderId: doc.folderId, kind: "render", visibility: "internal", description: request }, { name: `Projection IA non contractuelle ${i + 1} - ${base}.png`, bytes: image }, { annotatedFromId: doc.id });
        await record(tx, ctx, { type: "render.created", entityType: "document", entityId: out.id, payload: { siteId: doc.siteId, from: doc.id } });
        return { id: out.id, request };
      });
    }),
  );
  const images = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const errors = results.flatMap((r) => {
    if (r.status === "fulfilled") return [];
    if (!(r.reason instanceof AppError)) console.error("[render]", r.reason);
    return [r.reason instanceof AppError ? r.reason.message : "Erreur technique"];
  });
  if (!images.length) throw new AppError(errors[0], "invalid");
  return { images, errors };
}
