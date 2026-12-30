"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "@/components/link";
import clsx from "clsx";
import { CloudRain, Snowflake, Sun, Thermometer, Wind, X } from "lucide-react";
import { orLater } from "@/lib/offline/sync";
import { placeTaskAction, savePlanTaskAction, undoPlaceAction, type PlaceState } from "@/app/_actions/planning";
import type { GanttData } from "@/server/services/planning";
import { addDays, isWorkday } from "@/lib/workdays";
import { dayGap, isOver, lengthOf, placeAt, pushFollowers, riskDays, slackDays, spanOf, workLength, type Placed } from "@/lib/schedule";
import { badDay } from "@/lib/weather";
import { TASK_STATUS, dateFr, datesFr } from "@/lib/format";
import { Badge } from "./ui";

type Task = GanttData["tasks"][number];
type Site = GanttData["sites"][number];
const ROW = 36;
const HOLD = 280; // appui long au doigt : un simple glissement continue de faire défiler la page
const BAR: Record<string, string> = { todo: "bg-muted", in_progress: "bg-serie-1", blocked: "bg-danger", done: "bg-serie-3", validated: "bg-serie-3" };
const siteSpan = (s: Site) => spanOf({ startDate: s.startDate, dueDate: s.endDate });
const longDay = (d: string) => dateFr(d, { weekday: "long", day: "numeric", month: "long" });

function DayIcon({ why, w }: { why?: string; w: { rainMm: number; windKmh: number; maxC: number } }) {
  const Icon = why?.includes("pluie") || (!why && w.rainMm >= 1) ? CloudRain : why?.includes("vent") ? Wind : why?.includes("gel") || why?.includes("froid") ? Snowflake : why?.includes("chaleur") ? Thermometer : Sun;
  return <Icon size={13} aria-hidden />;
}

/**
 * Planning en barres. À la souris on glisse une barre, au doigt on la garde appuyée d'abord.
 * L'aperçu utilise les mêmes calculs que le serveur : les tâches qui attendent se décalent pendant le geste.
 */
export function Gantt({ data, from, days }: { data: GanttData; from: string; days: number }) {
  const [wide, setWide] = useState(true);
  const [drag, setDrag] = useState<{ id: string; mode: "move" | "end"; delta: number } | null>(null);
  const [saving, setSaving] = useState<Record<string, Placed>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [result, setResult] = useState<PlaceState | null>(null);
  const [pending, start] = useTransition();
  const live = useRef<{ id: string; mode: "move" | "end"; x: number; delta: number; active: boolean; timer?: ReturnType<typeof setTimeout> } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // Une fois la barre saisie au doigt, la page ne doit plus défiler sous elle.
  useEffect(() => {
    const el = box.current;
    const stop = (e: TouchEvent) => { if (live.current?.active) e.preventDefault(); };
    el?.addEventListener("touchmove", stop, { passive: false });
    return () => el?.removeEventListener("touchmove", stop);
  }, []);

  const dw = wide ? 26 : 13;
  const width = days * dw;
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  const byId = new Map(data.tasks.map((t) => [t.id, t]));
  const slack = slackDays(data.tasks);

  function target(id: string, mode: "move" | "end", delta: number): Placed {
    const s = spanOf(byId.get(id)!)!;
    if (mode === "move") return placeAt(addDays(s.startDate, delta), workLength(byId.get(id)!));
    const end = addDays(s.dueDate, delta);
    return { startDate: s.startDate, dueDate: end < s.startDate ? s.startDate : end };
  }
  const shown: Record<string, Placed> = { ...saving };
  if (drag?.delta) {
    const t = byId.get(drag.id)!;
    const p = target(drag.id, drag.mode, drag.delta);
    shown[drag.id] = p;
    for (const c of pushFollowers(data.tasks.filter((x) => x.siteId === t.siteId), { [drag.id]: p })) shown[c.id] = c;
  }

  function send(call: () => Promise<PlaceState>, places: Record<string, Placed> = {}) {
    setSaving(places);
    start(async () => {
      const r = await call().catch(() => ({ error: "Connexion perdue. Réessayez." }));
      // Dans la même transition que les nouvelles dates : la barre ne revient pas un instant à son ancienne place.
      start(() => {
        // Gardé sur l'appareil : la barre reste à sa nouvelle place jusqu'à l'envoi.
        if (!("kept" in r)) setSaving({});
        setResult(r);
      });
    });
  }

  function down(e: React.PointerEvent, t: Task, mode: "move" | "end", can: boolean) {
    if (e.button !== 0 || !can || pending) return;
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    const g = { id: t.id, mode, x: e.clientX, delta: 0, active: e.pointerType === "mouse" } as NonNullable<typeof live.current>;
    live.current = g;
    if (g.active) el.setPointerCapture(e.pointerId);
    else
      g.timer = setTimeout(() => {
        if (live.current !== g) return;
        g.active = true;
        try { el.setPointerCapture(e.pointerId); } catch {}
        setDrag({ id: g.id, mode, delta: 0 });
      }, HOLD);
  }
  function move(e: React.PointerEvent) {
    const g = live.current;
    if (!g) return;
    if (!g.active) {
      if (Math.abs(e.clientX - g.x) > 8) cancel();
      return;
    }
    const delta = Math.round((e.clientX - g.x) / dw);
    if (delta === g.delta) return;
    g.delta = delta;
    setDrag({ id: g.id, mode: g.mode, delta });
  }
  function cancel() {
    clearTimeout(live.current?.timer);
    live.current = null;
    setDrag(null);
  }
  function up() {
    const g = live.current;
    if (!g) return;
    const places = shown;
    cancel();
    if (!g.active || !g.delta) return;
    const t = byId.get(g.id)!;
    const p = target(g.id, g.mode, g.delta);
    const s = spanOf(t)!;
    dragged.current = true;
    if (p.startDate === s.startDate && p.dueDate === s.dueDate) return;
    const input = { id: t.id, ...p, version: t.version };
    send(() => orLater(() => placeTaskAction(input), "task_place", [input], `Tâche déplacée : ${t.title}`), places);
  }
  // Le clic qui suit un glissement n'ouvre pas la fiche.
  const dragged = useRef(false);

  const x = (d: string) => dayGap(from, d) * dw;
  const bar = (p: Placed) => {
    const a = Math.max(x(p.startDate), 0), b = Math.min(x(p.dueDate) + dw, width);
    return b <= 0 || a >= width ? null : { left: a + 1, width: Math.max(b - a - 2, 6) };
  };
  const groups = data.sites
    .map((site) => ({ site, tasks: data.tasks.filter((t) => t.siteId === site.id && spanOf(t) && bar(shown[t.id] ?? spanOf(t)!)) }))
    .filter((g) => g.tasks.length || (siteSpan(g.site) && bar(siteSpan(g.site)!)));
  const now = x(data.today);
  const label = "sticky left-0 z-20 w-32 shrink-0 bg-paper sm:w-60";
  const current = open ? byId.get(open) : undefined;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-3 pt-3 text-xs">
        <p className="mr-auto text-muted">
          <span className="[@media(pointer:coarse)]:hidden">Glissez une barre pour la déplacer, son bord droit pour l&apos;allonger. Cliquez pour ouvrir la tâche.</span>
          <span className="hidden [@media(pointer:coarse)]:inline">Gardez le doigt sur une barre pour la déplacer. Touchez-la pour ouvrir la tâche.</span>
        </p>
        <div role="group" aria-label="Échelle" className="flex overflow-hidden rounded-lg border border-line">
          {([[true, "Jours"], [false, "Semaines"]] as const).map(([v, l]) => (
            <button key={l} type="button" aria-pressed={wide === v} onClick={() => setWide(v)} className={clsx("px-2.5 py-1.5", wide === v ? "bg-accent-soft font-medium" : "bg-paper text-muted")}>{l}</button>
          ))}
        </div>
      </div>
      <div role="status" className="px-3">
        {result && (
          <div className={clsx("mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm", result.error ? "border-danger-line bg-danger-soft" : result.warnings?.length ? "border-warn-line bg-warn-soft" : "border-line bg-soft")}>
            <span className="font-medium">{result.error ?? `${result.ok}.`}</span>
            {result.warnings?.map((w) => <span key={w}>{w}</span>)}
            {result.undo && <button type="button" disabled={pending} onClick={() => { const u = result.undo!; send(() => undoPlaceAction(u)); }} className="ml-auto font-medium text-accent underline">Annuler le déplacement</button>}
          </div>
        )}
      </div>
      <div ref={box} className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Planning en barres, à faire défiler">
        <div className={clsx("text-xs", pending && "opacity-70")} style={{ width: `calc(var(--lab) + ${width}px)` }} data-gantt>
          <div className="flex border-y border-line text-muted">
            <div className={clsx(label, "p-2 font-medium")}>Chantier et tâches</div>
            <div className="relative h-11" style={{ width }}>
              {dates.map((d, i) => (i % 7 === 0 ? <div key={d} className="absolute inset-y-0 border-l border-line px-1.5 pt-1 font-medium" style={{ left: i * dw, width: 7 * dw }}>{dateFr(d, { day: "numeric", month: "short" })}</div> : null))}
              {wide && dates.map((d, i) => <span key={d} className={clsx("absolute bottom-1 text-center text-[11px] tabular-nums", d === data.today ? "font-semibold text-accent" : !isWorkday(d) && "opacity-50")} style={{ left: i * dw, width: dw }}>{Number(d.slice(8))}</span>)}
            </div>
          </div>
          {groups.map(({ site, tasks }) => (
            <div key={site.id} className="flex border-b border-line">
              <div className={clsx(label, "border-r border-line")}><Names site={site} tasks={tasks} onOpen={setOpen} /></div>
              <div className="relative" style={{ width, height: ROW * (tasks.length + 1) }}>
              <Backdrop dates={dates} dw={dw} rows={tasks.length + 1} site={site} tasks={tasks} now={now} width={width} />
              <div className="absolute inset-x-0 top-0" style={{ height: ROW }}>
                {siteSpan(site) && bar(siteSpan(site)!) && <div className="absolute bottom-1 h-1.5 rounded-full bg-ink/70" style={bar(siteSpan(site)!)!} title={`Chantier : ${datesFr(site.startDate, site.endDate)}`} />}
                {wide && site.forecast?.map((w) => {
                  const left = x(w.day), why = data.tasks.filter((t) => t.siteId === site.id).flatMap((t) => riskDays(t, [w]))[0]?.why;
                  return left < 0 || left >= width ? null : (
                    <span key={w.day} className={clsx("absolute top-1.5 grid place-items-center", why ? "text-warn" : "text-muted")} style={{ left, width: dw }} title={`${longDay(w.day)} : ${why ? `${why} · ` : ""}pluie ${w.rainMm.toLocaleString("fr-FR")} mm, vent ${w.windKmh} km/h, ${w.minC} à ${w.maxC} °C`}>
                      <DayIcon why={why} w={w} />
                    </span>
                  );
                })}
              </div>
              <Arrows tasks={tasks} at={(t) => bar(shown[t.id] ?? spanOf(t)!)} width={width} />
              {tasks.map((t, i) => {
                const p = shown[t.id] ?? spanOf(t)!;
                const style = bar(p)!;
                const can = site.canWrite && !isOver(t);
                const mine = drag?.id === t.id;
                const changed = !!shown[t.id];
                const risk = riskDays(t, site.forecast, p)[0];
                return (
                  <div key={t.id} className="absolute" style={{ top: ROW * (i + 1) + 8, height: ROW - 16, ...style }}>
                    <button
                      type="button"
                      aria-label={`${t.title}, ${datesFr(p.startDate, p.dueDate)}, ${TASK_STATUS[t.status]?.label ?? t.status}. Ouvrir`}
                      title={`${t.title} · ${datesFr(p.startDate, p.dueDate)}${t.people.length ? ` · ${t.people.join(", ")}` : ""}${risk ? ` · ${longDay(risk.day)} : ${risk.why}` : ""}`}
                      onPointerDown={(e) => down(e, t, "move", can)}
                      onPointerMove={move}
                      onPointerUp={up}
                      onPointerCancel={cancel}
                      onContextMenu={(e) => live.current && e.preventDefault()}
                      onClick={() => { if (dragged.current) dragged.current = false; else setOpen(t.id); }}
                      className={clsx("block h-full w-full select-none rounded-md [-webkit-touch-callout:none]", BAR[t.status] ?? "bg-line-2", can && "cursor-grab active:cursor-grabbing", changed && "outline outline-2 outline-offset-1 outline-accent", mine && "z-10 shadow-lg", risk && !changed && "ring-2 ring-warn")}
                    />
                    {can && (
                      <span
                        aria-hidden
                        onPointerDown={(e) => down(e, t, "end", can)}
                        onPointerMove={move}
                        onPointerUp={() => { up(); dragged.current = false; }}
                        onPointerCancel={cancel}
                        className="absolute inset-y-0 -right-1 w-2.5 cursor-ew-resize rounded-r-md bg-ink/25 [@media(pointer:coarse)]:hidden"
                      />
                    )}
                    {mine && drag.delta !== 0 && <span className="absolute -top-6 left-0 z-30 whitespace-nowrap rounded bg-ink px-1.5 py-0.5 text-[11px] text-on-ink">{dateFr(p.startDate, { day: "numeric", month: "short" })} au {dateFr(p.dueDate, { day: "numeric", month: "short" })}</span>}
                  </div>
                );
              })}
              </div>
            </div>
          ))}
        </div>
      </div>
      {current && <TaskSheet key={`${current.id}:${current.version}`} task={current} all={data.tasks.filter((t) => t.siteId === current.siteId && t.id !== current.id)} site={data.sites.find((s) => s.id === current.siteId)!} slack={slack[current.id]} busy={pending} onClose={() => setOpen(null)} onSave={(input) => { setOpen(null); send(() => orLater(() => savePlanTaskAction(input), "task_plan", [input], `Tâche : ${current.title}`)); }} />}
    </>
  );
}

function Names({ site, tasks, onOpen }: { site: Site; tasks: Task[]; onOpen: (id: string) => void }) {
  return (
    <>
      <Link href={`/sites/${site.id}`} style={{ height: ROW }} className="flex items-center px-2 text-sm font-semibold hover:underline"><span className="truncate">{site.name}</span></Link>
      {tasks.map((t) => (
        <button key={t.id} type="button" onClick={() => onOpen(t.id)} style={{ height: ROW }} className="block w-full px-2 text-left hover:bg-soft sm:pl-5" title={t.title}>
          <span className="block truncate">{t.title}</span>
          <span className="block truncate text-[11px] text-muted">{t.people.join(", ") || "non affectée"}</span>
        </button>
      ))}
    </>
  );
}

function Backdrop({ dates, dw, rows, site, tasks, now, width }: { dates: string[]; dw: number; rows: number; site: Site; tasks: Task[]; now: number; width: number }) {
  return (
    <div aria-hidden className="absolute inset-0">
      {dates.map((d, i) => (!isWorkday(d) ? <div key={d} className="absolute inset-y-0 bg-soft/70" style={{ left: i * dw, width: dw }} /> : i % 7 === 0 ? <div key={d} className="absolute inset-y-0 w-px bg-line" style={{ left: i * dw }} /> : null))}
      {/* Jours impraticables, seulement sur les lignes des tâches qui se font dehors. */}
      {tasks.flatMap((t, k) => !t.outdoor || isOver(t) ? [] : (site.forecast ?? []).filter((w) => w.day >= dates[0] && w.day <= dates[dates.length - 1] && isWorkday(w.day) && badDay(w, [t.title])).map((w) => <div key={w.day + t.id} className="absolute bg-warn-soft" style={{ left: dayGap(dates[0], w.day) * dw, width: dw, top: ROW * (k + 1), height: ROW }} />))}
      {Array.from({ length: rows - 1 }, (_, i) => <div key={i} className="absolute inset-x-0 h-px bg-line/60" style={{ top: ROW * (i + 1) }} />)}
      {now >= 0 && now < width && <div className="absolute inset-y-0 w-0.5 bg-accent" style={{ left: now }} />}
    </div>
  );
}

function Arrows({ tasks, at, width }: { tasks: Task[]; at: (t: Task) => { left: number; width: number } | null; width: number }) {
  const row = new Map(tasks.map((t, i) => [t.id, i]));
  const paths = tasks.flatMap((t) => t.dependsOnIds.filter((d) => row.has(d)).map((d) => {
    const a = at(tasks[row.get(d)!]), b = at(t);
    if (!a || !b) return null;
    const y1 = ROW * (row.get(d)! + 1.5), side = row.get(t.id)! > row.get(d)! ? -1 : 1;
    // Sort à droite de la première barre, entre par le dessus (ou le dessous) de la suivante.
    const y2 = ROW * (row.get(t.id)! + 1.5) + side * (ROW / 2 - 8);
    const x1 = a.left + a.width, x = Math.min(Math.max(x1 + 5, b.left + 6), b.left + b.width - 3);
    return <g key={`${d}-${t.id}`}><path d={`M${x1} ${y1}H${x}V${y2 + side * 4}`} fill="none" /><path d={`M${x - 3.5} ${y2 + side * 5}h7L${x} ${y2}z`} stroke="none" fill="var(--color-ink-2)" /></g>;
  }));
  return <svg aria-hidden className="pointer-events-none absolute inset-0" width={width} height={ROW * (tasks.length + 1)} stroke="var(--color-ink-2)" strokeWidth={1.25} strokeLinejoin="round">{paths}</svg>;
}

/** Fiche de la tâche : tout ce que fait le glissement, au clavier et au doigt, plus les liens entre tâches. */
function TaskSheet({ task, all, site, slack, busy, onClose, onSave }: { task: Task; all: Task[]; site: Site; slack?: number; busy: boolean; onClose: () => void; onSave: (i: Parameters<typeof savePlanTaskAction>[0]) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const s = spanOf(task)!;
  const [at, setAt] = useState(s);
  const [deps, setDeps] = useState(task.dependsOnIds);
  const [outdoor, setOutdoor] = useState(task.outdoorSet);
  useEffect(() => { ref.current?.showModal(); }, []);
  const can = site.canWrite && !isOver(task);
  const shift = (n: number) => {
    let d = addDays(at.startDate, n);
    while (!isWorkday(d)) d = addDays(d, n);
    setAt(placeAt(d, lengthOf(at)));
  };
  const risks = riskDays(task, site.forecast, at);
  const field = "w-full rounded-lg border border-line-2 bg-paper px-3 py-2 text-sm";
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current?.close()} aria-labelledby="tache-titre" className="m-auto max-h-[88dvh] w-[min(30rem,calc(100vw-1.5rem))] overflow-y-auto rounded-card border border-line bg-paper p-0 text-ink backdrop:bg-night/70">
      <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); onSave({ id: task.id, version: task.version, ...at, moved: at.startDate !== s.startDate || at.dueDate !== s.dueDate, dependsOnIds: deps, outdoor }); }}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id="tache-titre" className="text-base font-semibold"><Link href={`/planning/tasks/${task.id}`} className="hover:underline">{task.title}</Link></h2>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted"><Badge tone={TASK_STATUS[task.status]?.tone}>{TASK_STATUS[task.status]?.label}</Badge>{site.name} · {task.people.join(", ") || "non affectée"}</p>
          </div>
          <button type="button" onClick={() => ref.current?.close()} aria-label="Fermer" className="press rounded-lg p-1.5 text-muted hover:text-ink"><X size={18} /></button>
        </div>
        {slack !== undefined && <p className="text-sm">{slack === 0 ? <><strong>Elle fixe la fin du chantier</strong> : un jour de retard ici repousse la fin d&apos;un jour.</> : <>Elle peut glisser de <strong>{slack} jour{slack > 1 ? "s" : ""}</strong> sans repousser la fin du chantier.</>}</p>}
        {risks.length > 0 && <p className="rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm">{risks.map((r) => `${longDay(r.day)} : ${r.why}`).join(" ; ")}.</p>}
        <fieldset disabled={!can || busy} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-medium">Début<input type="date" required value={at.startDate} max={at.dueDate} onChange={(e) => e.target.value && setAt({ ...at, startDate: e.target.value })} className={field} /></label>
            <label className="text-sm font-medium">Fin<input type="date" required value={at.dueDate} min={at.startDate} onChange={(e) => e.target.value && setAt({ ...at, dueDate: e.target.value })} className={field} /></label>
          </div>
          <div className="flex flex-wrap gap-2">
            {([[-1, "Un jour plus tôt"], [1, "Un jour plus tard"], [7, "Une semaine plus tard"]] as const).map(([n, l]) => <button key={n} type="button" onClick={() => shift(n)} className="press rounded-lg border border-line-2 bg-paper px-2.5 py-1.5 text-xs">{l}</button>)}
          </div>
          {all.length > 0 && (
            <fieldset>
              <legend className="text-sm font-medium">Elle attend la fin de</legend>
              <div className="mt-1 max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-line p-2">
                {all.map((o) => (
                  <label key={o.id} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" checked={deps.includes(o.id)} onChange={(e) => setDeps(e.target.checked ? [...deps, o.id] : deps.filter((d) => d !== o.id))} /><span className="min-w-0 truncate">{o.title}</span></label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="block text-sm font-medium">Travail dehors, sensible à la météo
            <select value={outdoor === null ? "" : outdoor ? "1" : "0"} onChange={(e) => setOutdoor(e.target.value === "" ? null : e.target.value === "1")} className={field}>
              <option value="">D&apos;après l&apos;intitulé{task.outdoorSet === null ? ` : ${task.outdoor ? "oui" : "non"}` : ""}</option>
              <option value="1">Oui</option>
              <option value="0">Non</option>
            </select>
          </label>
          {can && <button type="submit" className="press rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">Enregistrer</button>}
        </fieldset>
        <Link href={`/planning/tasks/${task.id}`} className="block text-sm text-accent underline">Fiche complète : personnes, photos, commentaires</Link>
      </form>
    </dialog>
  );
}
