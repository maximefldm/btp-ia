import { NextResponse, type NextRequest } from "next/server";
import { AppError } from "@/server/lib/errors";
import { clientIp, tooMany } from "@/server/lib/limits";
import { connectedBy, receive, receiveImage } from "@/server/services/connect-ingest";
import { readMessages } from "@/lib/connect";

export const maxDuration = 60;

const MAX_JSON = 512 * 1024;
const MAX_IMAGE = 4 * 1024 * 1024;

/** Clé : « Authorization: Bearer <clé> », ou mot de passe d'un accès « Basic » pour les plateformes et caméras qui ne savent faire que ça. Jamais dans l'adresse. */
function keyOf(req: NextRequest) {
  const h = req.headers.get("authorization") ?? "";
  const bearer = h.match(/^Bearer (\S{20,200})$/i)?.[1];
  if (bearer) return bearer;
  const basic = h.match(/^Basic (\S{20,600})$/i)?.[1];
  return basic ? Buffer.from(basic, "base64").toString("utf8").split(":").slice(1).join(":") : null;
}

/**
 * Entrée unique des appareils connectés, sans marque imposée : JSON (BTP IA, The Things Stack, ChirpStack, Traccar) ou image d'une caméra.
 * Un message illisible est compté « ignored », sans erreur : une plateforme qui reçoit une erreur renverrait sans fin.
 */
export async function POST(req: NextRequest) {
  const limited = await tooMany(`connect-ip:${clientIp(req.headers)}`, 600);
  if (limited) return limited;
  const key = keyOf(req);
  const link = key?.startsWith("btpc_") ? await connectedBy(key) : null;
  if (!link) return NextResponse.json({ error: "Appareil non reconnu" }, { status: 401 });
  const busy = await tooMany(`connect:${link.device.id}`, link.device.category === "hub" ? 300 : 60);
  if (busy) return busy;
  try {
    const type = req.headers.get("content-type") ?? "";
    const image = type.startsWith("image/") || type.startsWith("multipart/form-data");
    if (Number(req.headers.get("content-length") ?? 0) > (image ? MAX_IMAGE + 65_536 : MAX_JSON)) return NextResponse.json({ error: "Envoi trop volumineux" }, { status: 413 });
    if (image) {
      const file = type.startsWith("image/") ? await req.blob() : [...(await req.formData()).values()].find((v): v is File => v instanceof File);
      if (!file) return NextResponse.json({ error: "Aucune image dans l'envoi" }, { status: 400 });
      if (file.size > MAX_IMAGE) return NextResponse.json({ error: "Image trop lourde : 4 Mo au plus" }, { status: 413 });
      return NextResponse.json(await receiveImage(link.ctx, link.device, new Uint8Array(await file.arrayBuffer())));
    }
    const raw = await req.text();
    if (raw.length > MAX_JSON) return NextResponse.json({ error: "Envoi trop volumineux" }, { status: 413 });
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return NextResponse.json({ error: "JSON attendu" }, { status: 400 });
    }
    const { messages, total } = readMessages(body);
    const r = await receive(link.ctx, link.device, messages);
    return NextResponse.json({ ...r, ignored: r.ignored + total - messages.length });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "limit" ? 429 : 400 });
    console.error("[connect]", e);
    return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
  }
}
