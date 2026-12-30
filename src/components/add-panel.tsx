"use client";
import { useEffect, useRef, useState } from "react";
import { OPEN_PANEL } from "@/lib/assistant";
import { Plus, X } from "lucide-react";
import clsx from "clsx";
import { useOverlay } from "./overlay";

/**
 * « Ajouter » : le formulaire n'est pas affiché à l'arrivée sur la page, il s'ouvre à droite (en bas sur téléphone).
 * Il reste dans la page, seulement caché : il s'ouvre donc aussi sans réseau, et garde ce qui est déjà tapé.
 */
export function AddPanel({ label, title, intro, icon, variant = "primary", keepOpen, defaultOpen, className, children }: { label: string; title?: string; intro?: string; icon?: React.ReactNode; variant?: "primary" | "secondary"; /** Le résultat affiché compte (lien, code) : le panneau ne se ferme pas seul. */ keepOpen?: boolean; defaultOpen?: boolean; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const box = useRef<HTMLDivElement>(null), shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = shell.current, show = () => setOpen(true);
    el?.addEventListener(OPEN_PANEL, show);
    return () => el?.removeEventListener(OPEN_PANEL, show);
  }, []);
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={clsx("press inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold", variant === "primary" ? "bg-brand text-brand-ink hover:opacity-90" : "border border-line-2 bg-paper hover:bg-soft", className)}>
        {icon ?? <Plus size={17} aria-hidden />}{label}
      </button>
      {open && <Layer close={() => setOpen(false)} box={box} />}
      <div ref={shell} data-panel={label} hidden={!open} className="fixed inset-0 z-40 flex items-end justify-end bg-[#040712b3] text-left md:items-stretch" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }} style={open ? undefined : { display: "none" }}>
        <div ref={box} role="dialog" aria-modal="true" aria-label={title ?? label} tabIndex={-1} onReset={() => { if (!keepOpen) setTimeout(() => setOpen(false), 700); }} className="max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl border border-line bg-card-low p-5 pb-[calc(1.5rem+var(--safe-bottom))] outline-none md:max-h-none md:w-[30rem] md:rounded-none md:border-y-0 md:border-r-0 md:p-7">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div><h2 className="text-xl font-semibold leading-tight">{title ?? label}</h2>{intro && <p className="mt-1 text-sm text-ink-2">{intro}</p>}</div>
            <button type="button" aria-label="Fermer" onClick={() => setOpen(false)} className="press -mr-1.5 -mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl hover:bg-soft"><X size={20} aria-hidden /></button>
          </div>
          {children}
        </div>
      </div>
    </>
  );
}
function Layer({ close, box }: { close: () => void; box: React.RefObject<HTMLDivElement | null> }) {
  useOverlay(close);
  // Le premier champ est prêt à recevoir la frappe, sauf au doigt où le clavier cacherait la question.
  const focus = (el: HTMLSpanElement | null) => { if (el && !matchMedia("(pointer: coarse)").matches) box.current?.querySelector<HTMLElement>("input:not([type=hidden]):not([type=file]), textarea, select")?.focus(); else if (el) box.current?.focus(); };
  return <span ref={focus} hidden />;
}
