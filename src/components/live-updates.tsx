"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { checkIncoming } from "@/lib/calls";

/**
 * Écoute le flux temps réel et rafraîchit les données serveur de la page (badges, conversation ouverte).
 * Les événements ne contiennent que des identifiants ; le contenu repasse par les contrôles d'accès habituels.
 */
export function LiveUpdates() {
  const router = useRouter();

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pending = false;
    const refresh = () => {
      if (document.visibilityState !== "visible") {
        pending = true;
        return;
      }
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        router.refresh();
      }, 400);
    };
    let es: EventSource;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let wait = 15_000;
    const connect = () => {
      es = new EventSource("/api/stream");
      es.onopen = () => (wait = 15_000);
      // Coupure réseau : le navigateur réessaie seul. Refus du serveur (limite, redémarrage) : il abandonne, on relance plus tard.
      es.onerror = () => {
        if (es.readyState !== EventSource.CLOSED) return;
        retry = setTimeout(connect, wait);
        wait = Math.min(wait * 2, 300_000);
      };
      es.addEventListener("notification", refresh);
      es.addEventListener("message", onMessage);
      es.addEventListener("call", checkIncoming);
    };
    const onMessage = (e: Event) => {
      const { channelId } = JSON.parse((e as MessageEvent).data) as { channelId: string };
      // Badge de la navigation et conversation ouverte ; ailleurs, le badge suffit.
      window.dispatchEvent(new CustomEvent("btp:message", { detail: { channelId } }));
      refresh();
    };
    connect();
    const onVisible = () => {
      if (document.visibilityState === "visible" && pending) {
        pending = false;
        refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      es.close();
      if (retry) clearTimeout(retry);
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);
  return null;
}
