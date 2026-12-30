"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import Link from "@/components/link";
import clsx from "clsx";
import { act } from "@/lib/offline/sync";
import { CalendarClock } from "lucide-react";
import { siteColors } from "@/lib/site-color";

export interface GridTask {
  id: string;
  title: string;
  siteId: string | null;
  siteName: string | null;
  status: string;
  startDate: string | null;
  dueDate: string | null;
  assigneeIds: string[];
}

/** Rendez-vous du calendrier et affectation à un chantier : montrés dans la même grille, sans se glisser. */
export interface GridMeeting { id: string; title: string; day: string; time: string; workerIds: string[]; siteName: string | null }
export interface GridAssignment { workerId: string; siteId: string; siteName: string; from: string; to: string }

const weekend = (d: string) => [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const diffDays = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/**
 * Grille hebdomadaire. Avec le droit de modifier : glisser une tâche vers une autre case la décale
 * (même durée) et/ou change l'intervenant. Le serveur revérifie droits, dépendances et version.
 */
export function PlanningGrid({ rows, days, today, tasks, meetings, assignments, absences, onlyMine, canMove }: { meetings: GridMeeting[]; assignments: GridAssignment[]; rows: { id: string; name: string; me?: boolean }[]; days: string[]; today: string; tasks: GridTask[]; absences: { workerId: string; startDate: string; endDate: string; requested?: boolean }[]; onlyMine: boolean; canMove: boolean }) {
  const [drag, setDrag] = useState<{ taskId: string; fromWorker: string; fromDay: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  // Alternative au glisser-déposer : formulaire « Déplacer », utilisable au clavier et au doigt.
  const [form, setForm] = useState<{ taskId: string; worker: string; day: string } | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const covers = (t: GridTask, d: string) => (t.startDate ?? t.dueDate ?? "") <= d && (t.dueDate ?? t.startDate ?? "") >= d;

  // Sans chantier visible : le nom sert de repère, la couleur reste stable.
  const keyOf = (t: GridTask) => t.siteId ?? t.siteName ?? "";
  const shown = new Map([...tasks.map((t) => [keyOf(t), t.siteName] as const), ...assignments.map((a) => [a.siteId, a.siteName] as const)].filter(([k]) => k));
  const colors = siteColors([...shown.keys()]);
  const tint = (k: string) => ({ "--c": colors[k] ?? "var(--color-muted)" }) as React.CSSProperties;
  const block = "bg-[color-mix(in_srgb,var(--c)_24%,var(--color-paper))] border-l-[3px] border-l-[var(--c)]";

  function drop(toWorker: string, toDay: string) {
    const d = drag;
    setDrag(null);
    setOver(null);
    if (d) move(d, toWorker, toDay);
  }

  function move(d: { taskId: string; fromWorker: string; fromDay: string }, toWorker: string, toDay: string) {
    if (d.fromWorker === toWorker && d.fromDay === toDay) return;
    start(async () => {
      const r = await act("task_move", { args: [{ taskId: d.taskId, shiftDays: diffDays(d.fromDay, toDay), fromWorkerId: onlyMine ? null : d.fromWorker || null, toWorkerId: onlyMine ? null : toWorker || null }] }, `Tâche déplacée : ${tasks.find((t) => t.id === d.taskId)?.title ?? ""}`);
      if (r.ok && !r.kept) router.refresh();
      setMsg(r.error ? { text: r.error, error: true } : { text: r.ok ?? "Tâche déplacée", error: false });
      requestAnimationFrame(() => status.current?.focus());
    });
  }

  return (
    <>
      {canMove && <p className="px-3 pt-3 text-xs text-muted">Glissez une tâche vers un autre jour ou un autre intervenant pour la replanifier, ou utilisez son bouton « Déplacer ».</p>}
      {msg && (
        <p ref={status} tabIndex={-1} role={msg.error ? "alert" : "status"} className={clsx("mx-3 mt-2 rounded-md px-3 py-1.5 text-xs", msg.error ? "bg-danger-soft text-danger" : "bg-soft")}>
          {msg.text}
        </p>
      )}
      {shown.size > 0 && (
        <ul aria-label="Couleur des chantiers" className="flex flex-wrap gap-x-4 gap-y-1.5 px-3 pt-3 text-[13px]">
          {[...shown].map(([k, name]) => <li key={k} className="flex items-center gap-1.5 font-medium"><span aria-hidden className="h-3 w-3 rounded" style={{ background: colors[k] }} />{name}</li>)}
        </ul>
      )}
      <table className={clsx("w-full min-w-[900px] table-fixed text-xs", pending && "opacity-60")}>
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th className="w-40 p-2 font-medium">Intervenant</th>
            {days.map((d) => (
              <th key={d} className={clsx("p-2 font-medium", d === today && "bg-accent-soft font-semibold text-accent")}>{dayLabel(d)}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.id || "none"} className={r.me ? "bg-accent-soft/40" : undefined}>
              <td className="p-2 align-top text-sm font-medium">{r.id && !onlyMine ? <Link href={`/team/${r.id}`} className="hover:underline">{r.name}</Link> : r.name}{r.me && !onlyMine && <span className="block text-[11px] font-normal text-accent">Vous</span>}</td>
              {days.map((d) => {
                const abs = absences.find((a) => a.workerId === r.id && a.startDate <= d && a.endDate >= d);
                const list = tasks.filter((t) => covers(t, d) && (onlyMine ? true : r.id ? t.assigneeIds.includes(r.id) : t.assigneeIds.length === 0));
                const meets = meetings.filter((m) => m.day === d && r.id && m.workerIds.includes(r.id));
                // Affecté à un chantier ce jour-là, sans tâche dessus : le chantier s'affiche quand même.
                const on = weekend(d) || (abs && !abs.requested) ? [] : assignments.filter((a) => a.workerId === r.id && a.from <= d && a.to >= d && !list.some((t) => keyOf(t) === a.siteId));
                const key = `${r.id}|${d}`;
                return (
                  <td
                    key={d}
                    onDragOver={canMove ? (e) => (e.preventDefault(), setOver(key)) : undefined}
                    onDragLeave={canMove ? () => setOver((o) => (o === key ? null : o)) : undefined}
                    onDrop={canMove ? (e) => (e.preventDefault(), drop(r.id, d)) : undefined}
                    className={clsx("h-16 space-y-1 p-1.5 align-top", weekend(d) && "bg-canvas/40", d === today && "bg-accent-soft/30", abs && !abs.requested && "bg-warn-soft", over === key && "outline outline-2 -outline-offset-2 outline-accent")}
                  >
                    {abs && <div className={clsx("rounded px-1.5 py-0.5 text-[11px] text-warn", abs.requested ? "border border-dashed border-warn" : "bg-warn-line")}>{abs.requested ? "Absence demandée" : "Absent"}</div>}
                    {meets.map((m) => (
                      <Link key={m.id} href={`/planning/calendar?week=${d}`} className="flex items-start gap-1 rounded-md border border-accent-line bg-accent-soft px-1.5 py-1 leading-tight">
                        <CalendarClock size={13} className="mt-px shrink-0 text-accent" aria-label="Rendez-vous" />
                        <span className="min-w-0"><span className="block font-semibold tabular-nums">{m.time}</span><span className="line-clamp-2">{m.title}</span></span>
                      </Link>
                    ))}
                    {on.map((a) => <Link key={a.siteId} href={`/sites/${a.siteId}`} style={tint(a.siteId)} className="block truncate rounded-md border border-dashed border-[var(--c)] px-1.5 py-1 font-medium">{a.siteName}</Link>)}
                    {list.map((t) => (
                      <div key={t.id} className="group/t">
                        <Link
                          href={`/planning/tasks/${t.id}`}
                          draggable={canMove}
                          onDragStart={canMove ? (e) => (e.dataTransfer.setData("text/plain", t.id), (e.dataTransfer.effectAllowed = "move"), setDrag({ taskId: t.id, fromWorker: r.id, fromDay: d })) : undefined}
                          onDragEnd={() => (setDrag(null), setOver(null))}
                          style={tint(keyOf(t))}
                          className={clsx("block rounded-md px-1.5 py-1 leading-tight hover:brightness-110", block, t.status === "blocked" && "ring-1 ring-danger", ["done", "validated"].includes(t.status) && "opacity-60", canMove && "cursor-grab", drag?.taskId === t.id && "opacity-40")}
                        >
                          <div className="line-clamp-2 font-semibold">{t.title}</div>
                          <div className="truncate text-ink-2">{t.status === "blocked" ? "Bloquée · " : ["done", "validated"].includes(t.status) ? "Fini · " : ""}{t.siteName ?? "Hors chantier"}</div>
                        </Link>
                        {canMove && (form?.taskId === t.id && form.worker === r.id && form.day === d ? (
                          <form
                            className="mt-1 space-y-1 rounded-md border border-line bg-soft p-1.5"
                            onKeyDown={(e) => e.key === "Escape" && setForm(null)}
                            onSubmit={(e) => {
                              e.preventDefault();
                              const fd = new FormData(e.currentTarget);
                              setForm(null);
                              move({ taskId: t.id, fromWorker: r.id, fromDay: d }, onlyMine ? r.id : String(fd.get("worker") ?? ""), String(fd.get("day")));
                            }}
                          >
                            <label className="block">Jour
                              <select name="day" defaultValue={d} autoFocus className="w-full rounded border border-line bg-paper px-1 py-0.5">
                                {days.map((x) => <option key={x} value={x}>{dayLabel(x)}</option>)}
                              </select>
                            </label>
                            {!onlyMine && (
                              <label className="block">Intervenant
                                <select name="worker" defaultValue={r.id} className="w-full rounded border border-line bg-paper px-1 py-0.5">
                                  {rows.map((x) => <option key={x.id || "none"} value={x.id}>{x.name}</option>)}
                                </select>
                              </label>
                            )}
                            <div className="flex gap-1">
                              <button className="rounded bg-brand px-1.5 py-0.5 text-white">Valider</button>
                              <button type="button" onClick={() => setForm(null)} className="rounded border border-line bg-paper px-1.5 py-0.5">Annuler</button>
                            </div>
                          </form>
                        ) : (
                          <button type="button" onClick={() => setForm({ taskId: t.id, worker: r.id, day: d })} aria-label={`Déplacer ${t.title}, ${dayLabel(d)}`} className="px-1.5 py-0.5 text-[11px] text-muted transition-opacity hover:text-ink focus-visible:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/t:opacity-100">Déplacer</button>
                        ))}
                      </div>
                    ))}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
