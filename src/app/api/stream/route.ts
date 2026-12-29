import type { NextRequest } from "next/server";
import { getCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listChannels } from "@/server/services/messaging";
import { tooMany } from "@/server/lib/limits";
import { subscribe, type LiveEvent } from "@/server/lib/realtime";
import { canCall, onRing } from "@/server/services/calls";

export const dynamic = "force-dynamic";

export const maxDuration = 300;
const MAX_AGE = 280_000; // avant l'arrêt forcé de la fonction ; le navigateur se reconnecte : la session est revérifiée à chaque reconnexion
const PING = 25_000;
const CHANNELS_TTL = 2 * 60_000;

/** Flux d'événements (SSE) de l'utilisateur connecté : identifiants seulement, jamais de contenu. */
export async function GET(req: NextRequest) {
  const ctx = await getCtx();
  if (!ctx) return new Response("Non connecté", { status: 401 });
  const limited = await tooMany(`stream:${ctx.userId}`, 30);
  if (limited) return limited;
  const canMsg = can(ctx, "messaging.read");
  let channels = new Set<string>();
  let channelsAt = 0;
  // Liste des conversations lisibles, rafraîchie toutes les 2 min, ou au plus toutes les 10 s pour un canal inconnu (nouvelle conversation).
  const refreshChannels = async (unknown = false) => {
    if (!canMsg || Date.now() - channelsAt < (unknown ? 10_000 : CHANNELS_TTL)) return;
    channelsAt = Date.now();
    channels = new Set((await listChannels(ctx).catch(() => [])).map((c) => c.channel.id));
  };
  // Lue au premier message reçu dans l'entreprise, pas à la connexion : la plupart des flux n'en voient passer aucun.

  const enc = new TextEncoder();
  let gone = false; // client parti avant la fin de l'abonnement
  let close = () => {
    gone = true;
  };
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const send = (event: string, data: unknown) => {
        write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };
      const write = (text: string) => {
        if (!open) return;
        try {
          controller.enqueue(enc.encode(text));
        } catch {
          close(); // flux déjà fermé côté client
        }
      };
      const unsubscribe = await subscribe((e: LiveEvent) => {
        if (e.c !== ctx.companyId) return;
        if (e.k === "notification" && e.u.includes(ctx.userId)) send("notification", {});
        else if (e.k === "message") {
          void refreshChannels(!channels.has(e.ch)).then(() => channels.has(e.ch) && send("message", { channelId: e.ch }));
        }
      });
      const rung = new Set<string>();
      const stopRings = canCall(ctx)
        ? onRing((r) => {
            if (r.membershipId !== ctx.membershipId || rung.has(r.id)) return;
            rung.add(r.id);
            send("call", {});
          })
        : () => {};
      const ping = setInterval(() => write(": ping\n\n"), PING);
      const timer = setTimeout(() => close(), MAX_AGE);
      close = () => {
        if (!open) return;
        open = false;
        clearInterval(ping);
        clearTimeout(timer);
        unsubscribe();
        stopRings();
        try {
          controller.close();
        } catch {}
      };
      req.signal.addEventListener("abort", () => close());
      if (gone || req.signal.aborted) return close();
      write("retry: 5000\n\n");
      send("ready", {});
    },
    cancel() {
      close();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  });
}
