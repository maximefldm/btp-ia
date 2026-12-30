"use client";
import { useState } from "react";
import clsx from "clsx";
import { choiceClass, type ChoiceTone } from "@/lib/choice";
import { Check, CircleOff, UserRoundPlus, type LucideIcon } from "lucide-react";

const ICONS: Record<string, LucideIcon> = { check: Check, person: UserRoundPlus, off: CircleOff };
export type Choice = { key: string; label: string; icon: "check" | "person" | "off"; tone: ChoiceTone; /** Ce qui s'ouvre sous les boutons : une question, puis son bouton. */ panel: React.ReactNode };
/** Décisions sur un point à surveiller. Les questions restent dans la page, même fermées : elles marchent donc sans réseau. */
export function Choices({ items, before, after }: { items: Choice[]; before?: React.ReactNode; after?: React.ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="mt-4">
      <div className="grid gap-2 sm:flex sm:flex-wrap sm:items-start">
        {before}
        {items.map((c) => {
          const Icon = ICONS[c.icon];
          return (
            <button key={c.key} type="button" aria-expanded={open === c.key} onClick={() => setOpen(open === c.key ? null : c.key)} className={clsx(choiceClass(c.tone), open && open !== c.key && "opacity-55")}>
              <Icon size={18} aria-hidden />{c.label}
            </button>
          );
        })}
        {after}
      </div>
      {items.map((c) => <div key={c.key} hidden={open !== c.key} className="mt-3 max-w-xl rounded-xl border border-line bg-soft p-4">{c.panel}</div>)}
    </div>
  );
}
