import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { tooMany } from "@/server/lib/limits";
import { sameOrigin } from "@/server/lib/same-origin";
import { replyInboxVoice } from "@/server/services/inbox";
import { openInboxVoice, transcribeVoice } from "@/server/services/inbox-voice";

export const maxDuration = 60;

const fail = (e: unknown) => {
  if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: { not_found: 404, forbidden: 403, limit: 429 }[e.code as string] ?? 400 });
  console.error("[inbox-voice]", e);
  return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
};

/** Écouter un message vocal. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return NextResponse.json({ error: "Identifiant invalide" }, { status: 400 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const limited = await tooMany(`inbox-voice:${ctx.userId}`, 300);
  if (limited) return limited;
  try {
    const { bytes, mime } = await openInboxVoice(ctx, id);
    const headers = { "Content-Type": mime, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; media-src 'self'; sandbox" };
    // Safari n'écoute un son que par morceaux.
    const range = req.headers.get("range")?.match(/^bytes=(\d+)-(\d*)$/);
    if (range) {
      const start = Number(range[1]), end = Math.min(range[2] ? Number(range[2]) : bytes.length - 1, bytes.length - 1, start + 3_999_999);
      if (start > end) return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${bytes.length}` } });
      return new NextResponse(Buffer.from(bytes.subarray(start, end + 1)), { status: 206, headers: { ...headers, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${bytes.length}` } });
    }
    return new NextResponse(Buffer.from(bytes), { headers: { ...headers, "Content-Length": String(bytes.length) } });
  } catch (e) {
    return fail(e);
  }
}

/** Répondre par un message vocal (WhatsApp). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const ctx = await getCtx();
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  const limited = await tooMany(`inbox-voice-send:${ctx.userId}`, 20);
  if (limited) return limited;
  const fd = await req.formData().catch(() => null), file = fd?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Enregistrement manquant" }, { status: 400 });
  try {
    const sent = await replyInboxVoice(ctx, { id: (await params).id, seconds: fd!.get("seconds"), peaks: JSON.parse(String(fd!.get("peaks") || "[]")) }, new Uint8Array(await file.arrayBuffer()));
    after(() => transcribeVoice(sent).catch((e) => console.error("[inbox] vocal envoyé", (e as Error).message)));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
