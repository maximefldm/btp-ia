"use client";
import { useEffect } from "react";
import type { ActionState } from "@/lib/forms";

/**
 * Connexion et inscription réussies : la page suivante s'ouvre par un vrai chargement.
 * Avec le passage interne de Next.js (redirect dans l'action), l'application iPhone et iPad est restée
 * sur « Un instant… » plus de quatre minutes, alors que la personne était bien connectée (essais du 29/12/2026).
 */
export function useGo(state: ActionState): boolean {
  const go = state?.go;
  useEffect(() => {
    if (go) window.location.replace(go);
  }, [go]);
  return !!go;
}
