import { NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { chat } from "@/server/ai/assistant";
import { can } from "@/server/permissions";
import { AppError } from "@/server/lib/errors";
import { rateLimit } from "@/server/lib/rate-limit";
import { z } from "zod";
import { PAGE_TEXT_MAX } from "@/lib/assistant";

/** Durée maximale : l'assistant cesse d'appeler le modèle bien avant (MAX_RUN_MS). */
export const maxDuration = 300;

const body = z.object({
  conversationId: z.uuid().nullish(),
  message: z.string().min(1).max(8000),
  path: z.string().max(300).optional(),
  siteId: z.uuid().optional(),
  voice: z.boolean().optional(),
  /** Réponse en direct, une ligne JSON par événement. Sans ce champ : une seule réponse JSON. */
  stream: z.boolean().optional(),
  page: z.object({ title: z.string().max(300), text: z.string().max(PAGE_TEXT_MAX) }).optional(),
});

function failure(e: unknown) {
  if (e instanceof AppError) return { error: e.message, status: e.code === "limit" ? 429 : 400 };
  console.error("[ai]", e);
  return { error: "L'assistant a rencontré une erreur technique", status: 500 };
}

export async function POST(req: NextRequest) {
  // Protection CSRF : requêtes du même site uniquement.
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  if (!can(ctx, "ai.use")) return NextResponse.json({ error: "Assistant non autorisé pour votre rôle" }, { status: 403 });
  if (!(await rateLimit(`ai:${ctx.userId}`, 30, 60_000))) return NextResponse.json({ error: "Trop de demandes, patientez une minute" }, { status: 429 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  const { conversationId, message, voice, stream, path, siteId, page } = parsed.data;
  const input = { conversationId, message, voice, page: { path, siteId, ...page } };
  if (stream) {
    const enc = new TextEncoder();
    return new Response(
      new ReadableStream({
        async start(out) {
          // Page fermée pendant la réponse : le travail continue et reste dans la conversation enregistrée.
          const put = (e: unknown) => { try { out.enqueue(enc.encode(JSON.stringify(e) + "\n")); } catch {} };
          try {
            put({ t: "done", ...(await chat(ctx, input, put)) });
          } catch (e) {
            put({ t: "error", error: failure(e).error });
          }
          try { out.close(); } catch {}
        },
      }),
      { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } },
    );
  }
  try {
    return NextResponse.json(await chat(ctx, input));
  } catch (e) {
    const { error, status } = failure(e);
    return NextResponse.json({ error }, { status });
  }
}
