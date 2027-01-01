import { setTimeout as sleep } from "node:timers/promises";
import { after, NextResponse, type NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { AppError } from "@/server/lib/errors";
import { callKeyCtx } from "@/server/lib/call-key";
import { iceServers } from "@/server/lib/ice";
import { tooMany } from "@/server/lib/limits";
import { sameOrigin } from "@/server/lib/same-origin";
import { finishCall, liveNotes } from "@/server/services/call-notes";
import { callState, updateCall } from "@/server/services/calls";
import { deliverPendingPush, pushRingStop } from "@/server/services/push";

/** Le brief d'un appel écrit se prépare après la réponse. */
export const maxDuration = 180;
type Params = { params: Promise<{ id: string }> };

/** Téléphone qui sonne application fermée : il présente la clé reçue avec l'appel, sans session ni cookie. */
const keyed = (req: NextRequest) => req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
const who = (req: NextRequest, id: string) => {
  const key = keyed(req);
  return key ? callKeyCtx(key, id) : getCtx();
};

function failed(e: unknown) {
  if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.code === "not_found" ? 404 : e.code === "forbidden" ? 403 : e.code === "conflict" ? 409 : 400 });
  console.error("[appels]", e);
  return NextResponse.json({ error: "Erreur technique" }, { status: 500 });
}

/** État de l'appel, relu par chaque appareil pendant la conversation. */
export async function GET(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const ctx = await who(req, id);
  if (!ctx) return NextResponse.json({ error: "Non connecté" }, { status: 401 });
  try {
    const q = req.nextUrl.searchParams, state = await callState(ctx, id, q.get("device") ?? "");
    // Jamais pour un téléphone verrouillé qui n'a que la clé de sonnerie : le texte de l'appel demande une session.
    const notes = state.status === "active" && q.has("from") && !keyed(req) ? await liveNotes(ctx, id, Number(q.get("from")) || 0) : undefined;
    return NextResponse.json({ ...state, notes }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return failed(e);
  }
}

/** Décrocher, échanger une description de connexion, raccrocher ou refuser. */
export async function POST(req: NextRequest, { params }: Params) {
  if (!keyed(req) && !sameOrigin(req)) return NextResponse.json({ error: "Origine refusée" }, { status: 403 });
  const { id } = await params;
  const ctx = await who(req, id);
  if (!ctx) return NextResponse.json({ error: "Session expirée : reconnectez-vous" }, { status: 401 });
  const limited = await tooMany(`call-action:${ctx.userId}`, 60);
  if (limited) return limited;
  try {
    const body = (await req.json().catch(() => null)) as { action?: string } | null;
    // La clé du téléphone ne sert qu'à refuser : décrocher demande d'être connecté.
    if (keyed(req) && body?.action !== "end") return NextResponse.json({ error: "Connexion demandée" }, { status: 403 });
    const r: { rang?: boolean; missed?: boolean; over?: boolean } = await updateCall(ctx, id, body);
    if (r.rang) after(() => pushRingStop(ctx, id));
    // Les dernières phrases arrivent encore quelques secondes après le raccroché.
    if (r.over) after(() => sleep(8000).then(() => finishCall(id)));
    if (r.missed) after(() => deliverPendingPush(20));
    return NextResponse.json(body?.action === "accept" ? { ok: true, iceServers: await iceServers() } : { ok: true });
  } catch (e) {
    return failed(e);
  }
}
