"use client";
import { useSyncExternalStore } from "react";
import { embedded } from "@/lib/embed";

const never = () => () => {};
/** Ce qui n'existe qu'une fois par écran (appels, voix, panneau de l'assistant) : absent d'une page affichée dans la conversation. */
export function TopOnly({ children }: { children: React.ReactNode }) {
  return useSyncExternalStore(never, () => !embedded(), () => false) ? children : null;
}
