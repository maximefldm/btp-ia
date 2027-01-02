import { Children } from "react";
import { CalendarDays, FileText, HardHat, Package, Receipt, ReceiptText, Ruler, TriangleAlert, UserRound, UsersRound, Wrench, type LucideIcon } from "lucide-react";
import type { ShownCard } from "@/lib/assistant-cards";
import { euros } from "@/lib/format";

const LOOK: Record<string, [LucideIcon, string]> = {
  Client: [UserRound, "clients"], Prospect: [UserRound, "clients"], Devis: [FileText, "clients"], Facture: [ReceiptText, "clients"], Chantier: [HardHat, "chantiers"], Plan: [Ruler, "chantiers"], Incident: [TriangleAlert, "chantiers"],
  Tâche: [Wrench, "equipe"], "Rendez-vous": [CalendarDays, "equipe"], Équipe: [UsersRound, "equipe"], Absence: [CalendarDays, "equipe"], Heures: [CalendarDays, "equipe"], Commande: [Package, "materiel"], Dépense: [Receipt, "argent"],
};

/** Une vraie fiche dans la conversation, avec les champs que l'assistant a remplis. */
export function RecordCard({ card, state, children }: { card: ShownCard; state: { label: string; tone: string }; children?: React.ReactNode }) {
  const [Icon, module] = LOOK[card.kind] ?? [FileText, "assistant"];
  return (
    <article data-module={module} className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line p-3.5 sm:px-4">
        <span aria-hidden className="tile-module flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"><Icon size={20} /></span>
        <div className="min-w-0 flex-1"><p className="text-xs text-ink-2">{card.kind}</p><h3 className="truncate text-base font-semibold leading-tight tracking-normal">{card.title}</h3></div>
        <span className={`shrink-0 text-sm font-semibold ${state.tone}`}>{state.label}</span>
      </div>
      {card.fields.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-5 gap-y-2.5 p-3.5 text-sm sm:grid-cols-3 sm:px-4">
          {card.fields.map((f) => <div key={f.label} className={f.value.length > 60 ? "col-span-full" : "min-w-0"}><dt className="text-xs text-ink-2">{f.label}</dt><dd className="font-medium [overflow-wrap:anywhere]">{f.value}</dd></div>)}
        </dl>
      )}
      {card.lines && (
        <div className="border-t border-line p-3.5 text-sm sm:px-4">
          <ul className="space-y-1.5">
            {card.lines.slice(0, 4).map((l, i) => <li key={i} className="flex gap-3"><span className="min-w-0 flex-1 truncate">{l.label}</span><span className="hidden shrink-0 text-ink-2 sm:block">{l.quantity}</span><span className="shrink-0 font-medium tabular-nums">{euros(l.totalCents)}</span></li>)}
            {card.lines.length > 4 && <li className="text-ink-2">et {card.lines.length - 4} autre{card.lines.length > 5 ? "s lignes" : " ligne"}</li>}
          </ul>
          {card.totalCents != null && <p className="mt-2.5 flex justify-between border-t border-line pt-2.5 text-base font-semibold"><span>Total HT</span><span className="tabular-nums">{euros(card.totalCents)}</span></p>}
        </div>
      )}
      {Children.toArray(children).length > 0 && <div className="border-t border-line p-3 sm:px-4">{children}</div>}
    </article>
  );
}
