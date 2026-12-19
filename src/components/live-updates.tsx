"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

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
    const es = new EventSource("/api/stream");
    es.addEventListener("notification", refresh);
    es.addEventListener("message", (e) => {
      const { channelId } = JSON.parse((e as MessageEvent).data) as { channelId: string };
      // Badge de la navigation et conversation ouverte ; ailleurs, le badge suffit.
      window.dispatchEvent(new CustomEvent("btp:message", { detail: { channelId } }));
      refresh();
    });
    const onVisible = () => {
      if (document.visibilityState === "visible" && pending) {
        pending = false;
        refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      es.close();
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);
  return null;
}
