import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { shownConversation } from "@/server/ai/assistant";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { nudgeSeen } from "@/server/services/nudges";
import { can } from "@/server/permissions";

/** Une conversation passée avec l'assistant : seulement la sienne. */
export async function GET(_: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !can(ctx, "ai.use")) return NextResponse.json({ error: "Conversation introuvable" }, { status: 404 });
  try {
    await nudgeSeen(ctx, id.data).catch((e) => console.error("[nudges]", e));
    return NextResponse.json(await shownConversation(ctx, id.data), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: 404 });
    throw e;
  }
}
