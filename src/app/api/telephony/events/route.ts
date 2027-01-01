import { setTimeout as sleep } from "node:timers/promises";
import { after } from "next/server";
import { readTelnyx } from "@/server/integrations/telnyx";
import { clientIp, tooMany } from "@/server/lib/limits";
import { finishNote } from "@/server/services/call-notes";
import { closeCall, updateCall } from "@/server/services/phone";

export const maxDuration = 180;

/** Suivi d'un appel : conversation de l'agent vocal au fil de l'eau, puis fin de l'appel. */
export async function POST(req: Request) {
  const limited = await tooMany(`wh-tel-ev:${clientIp(req.headers)}`, 3000);
  if (limited) return limited;
  const raw = await readTelnyx(req);
  if (raw === null) return new Response("Forbidden", { status: 403 });
  const p = new URLSearchParams(raw);
  const id = p.get("CallSid");
  if (!id) return new Response("ok");
  try {
    if (p.get("CallStatus") === "message_history_updated") {
      let history: unknown;
      try {
        history = JSON.parse(p.get("MessageHistory") ?? "");
      } catch {
        return new Response("Bad request", { status: 400 });
      }
      await updateCall(id, history, p.get("Timestamp") ?? "");
    } else if (p.get("CallStatus") === "completed") {
      // Les dernières phrases arrivent encore quelques secondes après le raccroché.
      await sleep(3000);
      const note = await closeCall(id);
      if (note) after(() => finishNote(note));
    }
  } catch (e) {
    console.error("[voice-events]", e);
    return new Response("Erreur", { status: 500 });
  }
  return new Response("ok");
}
