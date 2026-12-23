import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { can } from "@/server/permissions";
import { AppError } from "@/server/lib/errors";
import { clientIp, tooMany } from "@/server/lib/limits";
import { rateLimit } from "@/server/lib/rate-limit";
import { chat } from "@/server/ai/assistant";
import { transcribe } from "@/server/ai/speech";
import { deviceContext, touchDevice } from "@/server/services/assistant-devices";

export const maxDuration = 300;

const body = z.object({ text: z.string().trim().min(1).max(4000), id: z.string().max(100).optional() });

/**
 * Entrée des appareils (puce, casque, raccourci du téléphone), sans marque imposée.
 * Authorization: Bearer <jeton de l'appareil>, puis soit du JSON { text, id? }, soit un formulaire avec le fichier « audio » (et id).
 * `id` identifie la phrase : renvoyée après une coupure réseau, elle n'est pas exécutée deux fois.
 * Mêmes droits et même réglage de confiance que dans l'application ; ce qui doit être validé attend dans l'application.
 */
export async function POST(req: NextRequest) {
  const limited = await tooMany(`device-ip:${clientIp(req.headers)}`, 60);
  if (limited) return limited;
  const token = req.headers.get("authorization")?.match(/^Bearer (\S{20,200})$/i)?.[1];
  const device = token ? await deviceContext(token) : null;
  if (!device) return NextResponse.json({ error: "Appareil non reconnu" }, { status: 401 });
  const { ctx, deviceId, conversationId } = device;
  if (!can(ctx, "ai.use")) return NextResponse.json({ error: "Assistant non autorisé" }, { status: 403 });
  const busy = await tooMany(`device:${deviceId}`, 20);
  if (busy) return busy;
  try {
    const form = req.headers.get("content-type")?.startsWith("multipart/form-data") ? await req.formData().catch(() => null) : null;
    const audio = form?.get("audio");
    const id = form ? form.get("id") : undefined;
    const parsed = body.safeParse(form ? { text: audio instanceof File ? "audio" : form.get("text"), id: typeof id === "string" ? id : undefined } : await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Envoyez un texte ou un enregistrement" }, { status: 400 });
    // La transcription ne modifie rien : elle passe avant le verrou anti-doublon, pour qu'une panne à ce stade puisse être rejouée.
    const text = audio instanceof File ? await transcribe(ctx, audio) : parsed.data.text;
    if (parsed.data.id && !(await rateLimit(`device-msg:${deviceId}:${parsed.data.id}`, 1, 24 * 60 * 60_000))) return NextResponse.json({ error: "Phrase déjà reçue" }, { status: 409 });
    const res = await chat(ctx, { conversationId, message: text, voice: true });
    await touchDevice(ctx, deviceId, res.conversationId);
    return NextResponse.json({ heard: text, reply: res.reply, actions: res.actions.map((a) => ({ status: a.status, summary: a.summary ?? a.error })) });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "limit" ? 429 : 400 });
    console.error("[ai-device]", e);
    return NextResponse.json({ error: "L'assistant a rencontré une erreur technique" }, { status: 500 });
  }
}
