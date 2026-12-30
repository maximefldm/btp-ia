"use client";
import { useState } from "react";
import { GitCompareArrows } from "lucide-react";
import type { ActionOp } from "@/lib/offline/store";
import { queueRemove } from "@/lib/offline/store";
import { resolveConflict } from "@/lib/offline/sync";
import { Button } from "./ui";

const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Saisie faite sans réseau sur une fiche qu'un collègue a changée entre-temps : la personne choisit, rien n'est écrasé sans elle. */
export function ConflictCard({ op, onDone }: { op: ActionOp; onDone: () => void }) {
  const c = op.conflict!;
  const [theirs, setTheirs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const who = c.who ?? "L'autre personne";
  const go = async (run: () => Promise<unknown>) => {
    setBusy(true);
    await run().catch(() => {});
    setBusy(false);
    onDone();
  };
  return (
    <section role="alert" className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm">
      <p className="flex items-start gap-2 font-semibold"><GitCompareArrows size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{op.label}</span></p>
      <p className="mt-1">{c.message}{c.at && `, le ${when(c.at)}`}. Votre saisie est du {when(op.at)}.</p>
      {c.fields.length > 0 && (
        <div className="mt-3 space-y-3">
          {c.fields.map((f) => (
            <fieldset key={f.name}>
              <legend className="mb-1 font-medium">{f.label}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {([["Vous", f.mine, false], [who, f.theirs, true]] as const).map(([name, value, their]) => (
                  <label key={name} className="flex cursor-pointer items-start gap-2 rounded-lg border border-line-2 bg-paper px-3 py-2.5 has-checked:border-accent has-checked:ring-1 has-checked:ring-accent">
                    <input type="radio" name={`${op.id}-${f.name}`} checked={theirs.includes(f.name) === their} onChange={() => setTheirs((l) => (their ? [...l, f.name] : l.filter((x) => x !== f.name)))} className="mt-1" />
                    <span className="min-w-0 [overflow-wrap:anywhere]"><span className="block text-xs text-muted">{name}</span>{value}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="primary" disabled={busy} onClick={() => void go(() => resolveConflict(op, theirs))}>{c.fields.length ? "Enregistrer ce choix" : "Oui, continuer"}</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => (sure ? void go(() => queueRemove(op.id)) : setSure(true))}>{sure ? "Confirmer l'abandon" : "Abandonner ma saisie"}</Button>
      </div>
    </section>
  );
}
