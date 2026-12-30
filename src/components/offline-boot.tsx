"use client";
import { useEffect } from "react";
import "@/lib/install";

/** Enregistre le service worker (production uniquement, contexte sécurisé). */
export function OfflineBoot() {
  useEffect(() => {
    // Site d'un artisan : un visiteur n'a pas à installer BTP IA sur son appareil.
    if (document.querySelector(".as")) return;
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
    void navigator.clearAppBadge?.().catch(() => {});
    // Appareil partagé : plus de notifications push pour le compte précédent (le serveur purge l'abonnement au prochain envoi).
    void navigator.serviceWorker
      ?.getRegistration()
      .then((r) => r?.pushManager?.getSubscription())
      .then((s) => s?.unsubscribe())
      .catch(() => {});
  }, []);
  return null;
}
