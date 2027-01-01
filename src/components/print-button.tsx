"use client";
import { useSyncExternalStore } from "react";
import { isNative } from "@/lib/native";

/** Imprimer ou enregistrer en PDF. Absent de l'application des magasins, qui n'imprime pas. */
export function PrintButton() {
  const show = useSyncExternalStore(() => () => {}, () => !isNative(), () => false);
  return show ? <button type="button" onClick={() => window.print()} className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm print:hidden">Imprimer ou enregistrer</button> : null;
}
