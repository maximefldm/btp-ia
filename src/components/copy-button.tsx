"use client";
import { useState } from "react";

export function CopyButton({ text, label = "Copier" }: { text: string; label?: string }) {
  const [state, setState] = useState<"idle" | "ok" | "error">("idle");
  return (
    <button
      type="button"
      className="press shrink-0 rounded-lg border border-line bg-paper px-3 py-1.5 text-sm hover:bg-soft"
      onClick={async () => {
        await navigator.clipboard.writeText(text).then(() => setState("ok"), () => setState("error"));
        setTimeout(() => setState("idle"), 2000);
      }}
    >
      <span aria-live="polite">{state === "ok" ? "Copié" : state === "error" ? "Copie refusée" : label}</span>
    </button>
  );
}
