import Link from "@/components/link";
import { Banknote, CalendarDays, FileText, Mail, MapPin, NotebookPen, Phone, Receipt } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field, Select, TextArea } from "@/components/ui";
import { NOTE_KINDS } from "@/lib/opportunities";
import { dateFr } from "@/lib/format";
import { addClientNoteAction, deleteClientNoteAction } from "@/app/_actions/crm";

const ICON: Record<string, typeof Mail> = { email: Mail, call: Phone, visit: MapPin, meeting: CalendarDays, quote: FileText, invoice: Receipt, payment: Banknote, note: NotebookPen };
type Item = { id: string; at: Date; kind: string; title: string; detail?: string | null; href?: string; author?: string | null; noteId?: string };

const FIRST = 12;

function Row({ i, canEdit }: { i: Item; canEdit: boolean }) {
  const Icon = ICON[i.kind] ?? NotebookPen;
  return (
    <li className="flex gap-3 py-2.5 text-sm first:pt-0">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-soft text-ink-2"><Icon size={16} aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          {i.href ? <Link href={i.href} className="font-semibold hover:underline">{i.title}</Link> : <span className="font-semibold">{i.title}</span>}
          <span className="text-xs tabular-nums text-muted">{dateFr(i.at)}{i.author ? `, ${i.author}` : ""}</span>
        </div>
        {i.detail && <p className="whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]">{i.detail}</p>}
        {canEdit && i.noteId && (
          <ActionForm action={deleteClientNoteAction} hideSubmit className="[&>div:last-child]:mt-0"><input type="hidden" name="id" value={i.noteId} /><button className="text-xs text-muted hover:text-danger">Retirer</button></ActionForm>
        )}
      </div>
    </li>
  );
}

/** Tous les échanges avec un client : notes, appels, emails, rendez-vous, devis, factures, paiements. */
export function ClientTimeline({ clientId, items, canEdit, today }: { clientId: string; items: Item[]; canEdit: boolean; today: string }) {
  return (
    <>
      {canEdit && (
        <ActionForm action={addClientNoteAction} submit="Noter l'échange" variant="secondary" className="mb-4 border-b border-line pb-4">
          <input type="hidden" name="clientId" value={clientId} />
          <TextArea label="Ce qui s'est dit" name="body" rows={2} required maxLength={5000} />
          <div className="mt-2 grid grid-cols-2 gap-2 sm:max-w-sm">
            <Select label="Type" name="kind" options={Object.entries(NOTE_KINDS).map(([value, label]) => ({ value, label }))} />
            <Field label="Date" name="date" type="date" max={today} defaultValue={today} />
          </div>
        </ActionForm>
      )}
      {items.length ? (
        <>
          <ul className="divide-y divide-line">{items.slice(0, FIRST).map((i) => <Row key={i.id} i={i} canEdit={canEdit} />)}</ul>
          {items.length > FIRST && (
            <details className="border-t border-line pt-2.5">
              <summary className="cursor-pointer text-sm font-medium text-accent">Voir les {items.length - FIRST} échanges plus anciens</summary>
              <ul className="mt-2 divide-y divide-line">{items.slice(FIRST).map((i) => <Row key={i.id} i={i} canEdit={canEdit} />)}</ul>
            </details>
          )}
        </>
      ) : (
        <p className="text-sm text-ink-2">Aucun échange pour l&apos;instant.</p>
      )}
    </>
  );
}
