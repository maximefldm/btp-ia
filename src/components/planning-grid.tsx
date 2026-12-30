"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import Link from "@/components/link";
import clsx from "clsx";
import { act } from "@/lib/offline/sync";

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

const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
const diffDays = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);

/**
 * Grille hebdomadaire. Avec le droit de modifier : glisser une tâche vers une autre case la décale
 * (même durée) et/ou change l'intervenant. Le serveur revérifie droits, dépendances et version.
 */
export function PlanningGrid({ rows, days, today, tasks, absences, onlyMine, canMove }: { rows: { id: string; name: string }[]; days: string[]; today: string; tasks: GridTask[]; absences: { workerId: string; startDate: string; endDate: string; requested?: boolean }[]; onlyMine: boolean; canMove: boolean }) {
  const [drag, setDrag] = useState<{ taskId: string; fromWorker: string; fromDay: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  // Alternative au glisser-déposer : formulaire « Déplacer », utilisable au clavier et au doigt.
  const [form, setForm] = useState<{ taskId: string; worker: string; day: string } | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const covers = (t: GridTask, d: string) => (t.startDate ?? t.dueDate ?? "") <= d && (t.dueDate ?? t.startDate ?? "") >= d;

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
      <table className={clsx("w-full min-w-[900px] table-fixed text-xs", pending && "opacity-60")}>
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th className="w-40 p-2 font-medium">Intervenant</th>
            {days.map((d) => (
              <th key={d} className={clsx("p-2 font-medium", d === today && "text-accent")}>{dayLabel(d)}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.id || "none"}>
              <td className="p-2 align-top text-sm font-medium">{r.id && !onlyMine ? <Link href={`/team/${r.id}`} className="hover:underline">{r.name}</Link> : r.name}</td>
              {days.map((d) => {
                const abs = absences.find((a) => a.workerId === r.id && a.startDate <= d && a.endDate >= d);
                const list = tasks.filter((t) => covers(t, d) && (onlyMine ? true : r.id ? t.assigneeIds.includes(r.id) : t.assigneeIds.length === 0));
                const key = `${r.id}|${d}`;
                return (
                  <td
                    key={d}
                    onDragOver={canMove ? (e) => (e.preventDefault(), setOver(key)) : undefined}
                    onDragLeave={canMove ? () => setOver((o) => (o === key ? null : o)) : undefined}
                    onDrop={canMove ? (e) => (e.preventDefault(), drop(r.id, d)) : undefined}
                    className={clsx("h-16 space-y-1 p-1.5 align-top", abs && !abs.requested && "bg-warn-soft", over === key && "outline outline-2 -outline-offset-2 outline-accent")}
                  >
                    {abs && <div className={clsx("rounded px-1.5 py-0.5 text-[11px] text-warn", abs.requested ? "border border-dashed border-warn" : "bg-warn-line")}>{abs.requested ? "Absence demandée" : "Absent"}</div>}
                    {list.map((t) => (
                      <div key={t.id}>
                        <Link
                          href={`/planning/tasks/${t.id}`}
                          draggable={canMove}
                          onDragStart={canMove ? (e) => (e.dataTransfer.setData("text/plain", t.id), (e.dataTransfer.effectAllowed = "move"), setDrag({ taskId: t.id, fromWorker: r.id, fromDay: d })) : undefined}
                          onDragEnd={() => (setDrag(null), setOver(null))}
                          className={clsx("block rounded-md border bg-paper px-1.5 py-1 leading-tight hover:bg-soft", t.status === "blocked" ? "border-danger-line" : "border-line", canMove && "cursor-grab", drag?.taskId === t.id && "opacity-40")}
                        >
                          <div className="truncate font-medium">{t.title}</div>
                          <div className="truncate text-muted">{t.siteName ?? "—"}</div>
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
                          <button type="button" onClick={() => setForm({ taskId: t.id, worker: r.id, day: d })} aria-label={`Déplacer ${t.title}, ${dayLabel(d)}`} className="px-1.5 py-0.5 text-[11px] text-muted hover:text-ink">Déplacer</button>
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
