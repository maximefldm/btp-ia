import "server-only";
import sharp from "sharp";
import { can, type Ctx } from "../permissions";
import { AppError } from "../lib/errors";
import { assertAiBudget, recordAiUsage } from "./budget";
import { aiConfigured, getProvider } from "./providers";
import type { LLMAttachment, LLMToolSpec } from "./providers/types";

export const PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Une question au modèle (le plus fort par défaut), avec ou sans images ou PDF, réponse structurée par un outil. undefined = réponse inexploitable. */
export async function askAboutFiles(ctx: Ctx, o: { system: string; tool: LLMToolSpec; text: string; files: LLMAttachment[]; unavailable: string; tier?: "standard" | "deep" }): Promise<unknown> {
  if (!can(ctx, "ai.use")) throw new AppError("Vous n'avez pas accès à l'assistant IA", "forbidden");
  const provider = aiConfigured() ? getProvider(o.tier ?? "deep") : null;
  if (!provider) throw new AppError(o.unavailable, "invalid");
  await assertAiBudget(ctx.companyId);
  const turn = await provider.start({ system: o.system, tools: [o.tool], history: [] }).send(o.text, o.files);
  await recordAiUsage(ctx.companyId, ctx.userId, provider, turn.usage);
  return turn.toolCalls.find((c) => c.name === o.tool.name)?.input;
}

/** Photo réduite, redressée et sans métadonnées (position GPS, appareil) avant de sortir de l'application. */
export async function lightPhoto(bytes: Uint8Array, size: number) {
  try {
    return await sharp(bytes, { limitInputPixels: 100_000_000 }).rotate().resize(size, size, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
  } catch {
    throw new AppError("Image illisible", "invalid");
  }
}
