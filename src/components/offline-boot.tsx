"use client";
import { useEffect } from "react";

/** Enregistre le service worker (production uniquement, contexte sécurisé). */
export function OfflineBoot() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}

/** Page de connexion : efface les données personnelles gardées pour le hors ligne (instantané, pages en cache). */
export function OfflineReset() {
  useEffect(() => {
    void import("@/lib/offline/store").then((m) => m.clearPersonalData()).catch(() => {});
    navigator.serviceWorker?.controller?.postMessage("clear-pages");
  }, []);
  return null;
}
