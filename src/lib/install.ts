"use client";
import { useSyncExternalStore } from "react";

/** Proposition d'installation d'Edge ou de Chrome (absente du type standard). */
type InstallPrompt = Event & { prompt(): Promise<{ outcome: "accepted" | "dismissed" }> };
/** unknown : rendu du serveur. manual : ce navigateur n'a rien proposé, à faire par son menu ou dans Edge. */
export type InstallState = "unknown" | "phone" | "installed" | "ready" | "manual";

let offer: InstallPrompt | null = null;
let done = false;
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((f) => f());
const onPhone = () => /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

// Le navigateur ne le dit qu'une fois, peu après l'ouverture : écouté dès le chargement (offline-boot.tsx, sur toutes les pages).
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    if (onPhone()) return; // le téléphone garde sa propre proposition
    e.preventDefault();
    offer = e as InstallPrompt;
    tell();
  });
  window.addEventListener("appinstalled", () => {
    offer = null;
    done = true;
    tell();
  });
}

function state(): InstallState {
  if (onPhone()) return "phone";
  if (done || matchMedia("(display-mode: standalone), (display-mode: window-controls-overlay)").matches) return "installed";
  return offer ? "ready" : "manual";
}

export const useInstall = () => useSyncExternalStore<InstallState>((f) => (watchers.add(f), () => void watchers.delete(f)), state, () => "unknown");

/** Ouvre la fenêtre d'installation du navigateur. Une proposition ne sert qu'une fois. */
export async function install() {
  const o = offer;
  offer = null;
  await o?.prompt();
  tell();
}
