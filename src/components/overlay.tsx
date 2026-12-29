"use client";
import { useEffect, useRef } from "react";

type Layer = { close: () => void };
const layers: Layer[] = [];
let before = "";
const ours = () => !!(window.history.state as { ecran?: boolean } | null)?.ecran;
const push = () => window.history.pushState({ ...window.history.state, ecran: true }, "");
/** Retour ferme l'écran du dessus au lieu de quitter la page. S'il en reste un (ou s'il refuse, vidéo en cours), l'étape est remise. */
function onPop() {
  if (ours() || !layers.length) return;
  layers.at(-1)!.close();
  setTimeout(() => { if (layers.length && !ours()) push(); }, 50);
}
function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") layers.at(-1)?.close();
}

/** Écran posé par-dessus la page : la page dessous ne défile plus, Échap et le bouton Retour du téléphone le ferment. */
export function useOverlay(close: () => void) {
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => {
    const layer: Layer = { close: () => latest.current() }, back = document.activeElement as HTMLElement | null;
    layers.push(layer);
    if (layers.length === 1) {
      before = document.documentElement.style.overflow;
      document.documentElement.style.overflow = "hidden";
      window.addEventListener("popstate", onPop);
      window.addEventListener("keydown", onKey);
      if (!ours()) push();
    }
    return () => {
      layers.splice(layers.indexOf(layer), 1);
      // Attendre un instant : un écran peut en remplacer un autre.
      setTimeout(() => {
        if (layers.length) return;
        window.removeEventListener("popstate", onPop);
        window.removeEventListener("keydown", onKey);
        document.documentElement.style.overflow = before;
        if (ours()) window.history.back();
        back?.focus?.({ preventScroll: true });
      }, 0);
    };
  }, []);
}
