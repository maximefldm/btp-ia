import { ListChecks } from "lucide-react";
import type { NoteAction, NotePoint } from "@/lib/call-notes";
import { POINT_TYPES } from "@/lib/capture";
import { CONFIDENCE } from "@/lib/quality";
import { AssistantActions } from "./assistant-actions";
import { Badge } from "./ui";

/** Brief d'un appel : décisions, qui fait quoi, puis le reste. */
export function NotePoints({ points, unsure }: { points: NotePoint[]; unsure: string | null }) {
  const groups = [
    { title: "Décisions", rows: points.filter((p) => p.type === "decision") },
    { title: "Qui fait quoi", rows: points.filter((p) => p.type === "todo") },
    { title: "À retenir", rows: points.filter((p) => p.type !== "decision" && p.type !== "todo") },
  ].filter((g) => g.rows.length);
  return (
    <>
      {groups.map((g) => (
        <section key={g.title} className="mt-4">
          <h3 className="text-[15px] font-semibold">{g.title}</h3>
          <ul className="divide-y divide-line">
            {g.rows.map((p, i) => (
              <li key={i} className="py-2.5 text-sm">
                <p className="font-medium">{g.title === "Qui fait quoi" && <span className="font-semibold">{p.who || "À attribuer"} : </span>}{p.text}</p>
                {p.when && <p className="mt-0.5">Pour : {p.when}</p>}
                {p.quote && <p className="mt-0.5 text-ink-2">« {p.quote} »</p>}
                {(g.title === "À retenir" || p.confidence !== "high") && <p className="mt-1 flex flex-wrap gap-2">{g.title === "À retenir" && <Badge tone={POINT_TYPES[p.type].tone}>{POINT_TYPES[p.type].label}</Badge>}{p.confidence !== "high" && <Badge>{CONFIDENCE[p.confidence].label}</Badge>}</p>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {unsure && <p className="mt-3 rounded-lg border border-warn-line bg-warn-soft p-3 text-sm"><b className="font-semibold">À vérifier : </b>{unsure}</p>}
    </>
  );
}

export function NoteActions({ actions }: { actions: NoteAction[] }) {
  return <AssistantActions actions={actions.map((a) => (a.error ? { ...a, summary: `${a.summary ?? "Action"} : ${a.error}`, error: undefined } : a))} conversationId="" />;
}

/** Sous un appel pris par l'agent vocal, dans la boîte de réception. */
export function InboxBrief({ note }: { note: { summary: string | null; points: NotePoint[]; unsure: string | null; actions: NoteAction[] } }) {
  return (
    <details open className="mt-2 rounded-xl border border-line bg-card-low p-3 text-ink">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold"><ListChecks size={16} aria-hidden />Brief de l&apos;appel</summary>
      <p className="mt-2 text-sm">{note.summary}</p>
      <NotePoints points={note.points} unsure={note.unsure} />
      {note.actions.length > 0 && <><p className="mt-3 text-sm font-semibold">À valider</p><NoteActions actions={note.actions} /></>}
    </details>
  );
}
