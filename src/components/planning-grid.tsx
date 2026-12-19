"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import clsx from "clsx";
import { moveTaskAction } from "@/app/_actions/core";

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
export function PlanningGrid({ rows, days, today, tasks, absences, onlyMine, canMove }: { rows: { id: string; name: string }[]; days: string[]; today: string; tasks: GridTask[]; absences: { workerId: string; startDate: string; endDate: string }[]; onlyMine: boolean; canMove: boolean }) {
  const [drag, setDrag] = useState<{ taskId: string; fromWorker: string; fromDay: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, start] = useTransition();
  const covers = (t: GridTask, d: string) => (t.startDate ?? t.dueDate ?? "") <= d && (t.dueDate ?? t.startDate ?? "") >= d;

  function drop(toWorker: string, toDay: string) {
    const d = drag;
    setDrag(null);
    setOver(null);
    if (!d || (d.fromWorker === toWorker && d.fromDay === toDay)) return;
    start(async () => {
      const r = await moveTaskAction({ taskId: d.taskId, shiftDays: diffDays(d.fromDay, toDay), fromWorkerId: onlyMine ? null : d.fromWorker || null, toWorkerId: onlyMine ? null : toWorker || null });
      setMsg(r?.error ? { text: r.error, error: true } : { text: r?.ok ?? "Tâche déplacée", error: false });
    });
  }

  return (
    <>
      {canMove && <p className="px-3 pt-3 text-xs text-muted">Glissez une tâche vers un autre jour ou un autre intervenant pour la replanifier.</p>}
      {msg && (
        <p role={msg.error ? "alert" : "status"} className={clsx("mx-3 mt-2 rounded-md px-3 py-1.5 text-xs", msg.error ? "bg-[#fdeeee] text-danger" : "bg-soft")}>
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
                    className={clsx("h-16 space-y-1 p-1.5 align-top", abs && "bg-[#fdf5e8]", over === key && "outline outline-2 -outline-offset-2 outline-accent")}
                  >
                    {abs && <div className="rounded bg-[#f3e1bf] px-1.5 py-0.5 text-[11px] text-warn">Absent</div>}
                    {list.map((t) => (
                      <Link
                        key={t.id}
                        href={t.siteId ? `/sites/${t.siteId}` : "#"}
                        draggable={canMove}
                        onDragStart={canMove ? (e) => (e.dataTransfer.setData("text/plain", t.id), (e.dataTransfer.effectAllowed = "move"), setDrag({ taskId: t.id, fromWorker: r.id, fromDay: d })) : undefined}
                        onDragEnd={() => (setDrag(null), setOver(null))}
                        className={clsx("block rounded-md border bg-paper px-1.5 py-1 leading-tight hover:bg-soft", t.status === "blocked" ? "border-[#f6d2d2]" : "border-line", canMove && "cursor-grab", drag?.taskId === t.id && "opacity-40")}
                      >
                        <div className="truncate font-medium">{t.title}</div>
                        <div className="truncate text-muted">{t.siteName ?? "—"}</div>
                      </Link>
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
