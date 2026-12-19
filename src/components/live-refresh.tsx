"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Rafraîchit les données serveur à intervalle régulier quand l'onglet est visible (messagerie). */
export function LiveRefresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
