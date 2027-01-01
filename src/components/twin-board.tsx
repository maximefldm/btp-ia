"use client";
import Link from "@/components/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import type { TwinView } from "@/server/services/twin";
import { bounds, openingRect, wallBoxes, type DrawingData } from "@/lib/drawing";
import { itemPath } from "@/lib/furniture";
import { TWIN_MODES, zoneFigure, zoneState, zoneTone, type TwinMode, type TwinTone, type TwinZone, type ZoneState } from "@/lib/twin";
import { DEFECT_SEVERITY, DEFECT_STATUS, TASK_STATUS, dateFr, dateTimeFr, qtyFr } from "@/lib/format";
import { declareProgressAction, deleteMaterialAction, linkRoomAction, moveItemsAction, placeMaterialAction, zonesFromDrawingAction } from "@/app/_actions/twin";
import { reportDefectAction, saveZoneAction } from "@/app/_actions/followup";
import { ActionForm } from "./action-form";
import { Progress } from "./charts";
import { Check } from "./check";
import { ThreeView, type View3D } from "./three-view";
import { TONE_VAR, buildTwin, type Looks, type RoomLook } from "./twin-3d";
import { Badge, Card, Empty, Field, Select, TextArea } from "./ui";
import { ZonePhoto } from "./zone-photo";

export interface TwinCan { docs: boolean; tasks: boolean; sites: boolean; capture: boolean }
const chip = "press rounded-full border border-line px-3 py-1.5 text-sm aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-white";
const DAY = 86_400_000;
const EVENT: Record<string, string> = { incident: "Incident", blocker: "Blocage", report: "Compte rendu", note: "Note", decision: "Décision" };

/** Jumeau du chantier : maquette, plan ou liste, à la date choisie, et le détail de la zone touchée. */
export function TwinBoard({ view, initialZone, can }: { view: TwinView; initialZone: string | null; can: TwinCan }) {
  const [mode, setMode] = useState<TwinMode>("progress");
  const [shape, setShape] = useState<"3d" | "2d" | "list">(view.levels.length ? "3d" : "list");
  const [zoneId, setZoneId] = useState(view.zones.some((z) => z.id === initialZone) ? initialZone : null);
  const [free, setFree] = useState<{ drawingId: string; roomId: string } | null>(null);
  const [level, setLevel] = useState<string>(() => { const z = view.zones.find((x) => x.id === initialZone); return (view.levels.find((l) => l.id === z?.drawingId && l.data.rooms.some((r) => r.id === z.roomId)) ?? view.levels[0])?.key ?? ""; });
  const first = Date.parse(view.from.slice(0, 10)), days = Math.max(0, Math.round((Date.parse(view.now.slice(0, 10)) - first) / DAY));
  const [day, setDay] = useState(days);
  const live = day >= days;
  const at = live ? view.now : `${new Date(first + day * DAY).toISOString().slice(0, 10)}T23:59:59.999Z`;
  const panel = useRef<HTMLDivElement>(null);
  // Sans réseau, la page gardée peut avoir été ouverte sur une autre zone : l'adresse fait foi.
  useEffect(() => {
    const id = new URL(location.href).searchParams.get("zone");
    if (id === initialZone || !view.zones.some((z) => z.id === id)) return;
    const f = requestAnimationFrame(() => setZoneId(id));
    return () => cancelAnimationFrame(f);
  }, [initialZone, view.zones]);

  const states = useMemo(() => new Map(view.zones.map((z) => [z.id, zoneState(z, at, live)])), [view.zones, at, live]);
  const byRoom = useMemo(() => new Map(view.zones.flatMap((z) => (z.roomId ? [[`${z.drawingId}:${z.roomId}`, z] as const] : []))), [view.zones]);
  const levels = useMemo(() => (level === "all" ? view.levels : view.levels.filter((l) => l.key === level)), [view.levels, level]);

  const pick = useCallback((id: string | null) => {
    setZoneId(id);
    setFree(null);
    const u = new URL(location.href);
    if (id) u.searchParams.set("zone", id);
    else u.searchParams.delete("zone");
    history.replaceState(null, "", u);
    // Sur un téléphone, le détail est sous la maquette.
    if (id && matchMedia("(max-width: 1023px)").matches) requestAnimationFrame(() => panel.current?.scrollIntoView({ block: "start" }));
  }, []);
  const pickRoom = useCallback((drawingId: string, roomId: string) => {
    const z = byRoom.get(`${drawingId}:${roomId}`);
    if (z) return pick(z.id);
    pick(null);
    setFree({ drawingId, roomId });
  }, [byRoom, pick]);

  const look: Looks = useCallback((drawingId, roomId): RoomLook => {
    const z = byRoom.get(`${drawingId}:${roomId}`), s = z && states.get(z.id);
    const room = view.levels.filter((l) => l.id === drawingId).flatMap((l) => l.data.rooms).find((r) => r.id === roomId);
    if (!z || !s) return { tone: "none", name: room?.name ?? "", figure: "pas reliée", issues: 0, devices: 0, selected: free?.drawingId === drawingId && free.roomId === roomId };
    return { tone: zoneTone(mode, s, at), name: z.name, figure: zoneFigure(mode, s), issues: s.openDefects, devices: s.devices.length, selected: z.id === zoneId };
  }, [byRoom, states, view.levels, mode, at, zoneId, free]);

  const zone = view.zones.find((z) => z.id === zoneId) ?? null;
  const room = free && view.levels.filter((l) => l.id === free.drawingId).flatMap((l) => l.data.rooms).find((r) => r.id === free.roomId);
  const loose = view.zones.filter((z) => !z.roomId);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
      <Card className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Ce que montrent les couleurs">
          {Object.entries(TWIN_MODES).map(([k, m]) => <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k as TwinMode)} className={chip}>{m.label}</button>)}
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {view.levels.length > 1 && shape !== "list" && (
            <select aria-label="Niveau" value={level} onChange={(e) => setLevel(e.target.value)} className="min-w-0 max-w-full rounded-lg border border-line-2 bg-paper px-2.5 py-1.5 text-sm">
              {view.levels.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
              {shape === "3d" && <option value="all">Tous les niveaux</option>}
            </select>
          )}
          {view.levels.length > 0 && (
            <div role="group" aria-label="Affichage" className="ml-auto flex gap-1.5">
              {([["3d", "Maquette"], ["2d", "Plan"], ["list", "Liste"]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={shape === k} onClick={() => { setShape(k); if (k === "2d" && level === "all") setLevel(view.levels[0].key); }} className={chip}>{l}</button>)}
            </div>
          )}
        </div>
        {shape === "3d" && levels.length > 0 && <Model levels={levels} look={look} onPick={pickRoom} />}
        {shape === "2d" && levels[0] && <Plan level={levels[0]} look={look} onPick={pickRoom} />}
        {shape === "list" && (view.zones.length ? <ZoneRows zones={view.zones} states={states} mode={mode} at={at} current={zoneId} onPick={pick} /> : <Empty>Aucune zone pour le moment.</Empty>)}
        <Legend mode={mode} pins={shape === "3d"} />
        {shape !== "list" && loose.length > 0 && (
          <div className="mt-4 border-t border-line pt-3">
            <h3 className="mb-2 text-sm font-semibold">Zones qui ne sont pas sur un plan</h3>
            <ZoneRows zones={loose} states={states} mode={mode} at={at} current={zoneId} onPick={pick} />
          </div>
        )}
        {days > 0 && (
          <div className="mt-4 border-t border-line pt-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <label htmlFor="twin-day" className="font-semibold">{live ? "Aujourd'hui" : `État au ${dateFr(at)}`}</label>
              {!live && <button type="button" onClick={() => setDay(days)} className="font-medium text-accent">Revenir à aujourd&apos;hui</button>}
            </div>
            <input id="twin-day" type="range" min={0} max={days} value={day} onChange={(e) => setDay(Number(e.target.value))} aria-valuetext={dateFr(at)} className="mt-2 w-full accent-[var(--color-brand)]" />
            <div className="flex justify-between text-xs text-ink-2"><span>{dateFr(view.from)}</span><span>Aujourd&apos;hui</span></div>
            {!live && <p className="mt-1 text-[13px] text-ink-2">Les appareils ne montrent que leur état actuel.</p>}
          </div>
        )}
      </Card>
      <div ref={panel} className="min-w-0 scroll-mt-16 space-y-4 lg:sticky lg:top-6 lg:max-h-[calc(100vh-7.5rem)] lg:overflow-y-auto">
        {zone ? <ZonePanel key={zone.id} zone={zone} s={states.get(zone.id)!} live={live} view={view} can={can} onClose={() => pick(null)} />
          : room ? (
            <Card title={room.name}>
              <p className="mb-3 text-sm">Cette pièce du plan n&apos;est reliée à aucune zone.</p>
              {can.docs && <>
                <ActionForm action={zonesFromDrawingAction} submit="Relier toutes les pièces de ce plan"><input type="hidden" name="drawingId" value={free!.drawingId} /></ActionForm>
                {loose.length > 0 && <ActionForm action={linkRoomAction} submit="Relier à cette zone" variant="secondary" className="mt-3 border-t border-line pt-3"><input type="hidden" name="room" value={`${free!.drawingId}:${free!.roomId}`} /><Select label="Zone existante" name="zoneId" options={loose.map((z) => ({ value: z.id, label: z.name }))} /></ActionForm>}
              </>}
            </Card>
          ) : (
            <Card title="Le chantier en un coup d'œil">
              {view.zones.length ? <><p className="mb-3 text-sm">Touchez une pièce pour voir ce qui s&apos;y passe.</p><Summary states={[...states.values()]} /></> : <Empty>Reliez un plan ou créez une première zone.</Empty>}
            </Card>
          )}
      </div>
    </div>
  );
}

function Model({ levels, look, onPick }: { levels: TwinView["levels"]; look: Looks; onPick: (d: string, r: string) => void }) {
  const model = useRef<ReturnType<typeof buildTwin> | null>(null);
  const now = useRef({ look, onPick });
  useEffect(() => {
    now.current = { look, onPick };
    model.current?.paint(look);
  }, [look, onPick]);
  const build = useCallback((v: View3D) => {
    const m = (model.current = buildTwin(v, levels, (d, r) => now.current.onPick(d, r)));
    m.paint(now.current.look);
    return () => {
      model.current = null;
      m.free();
    };
  }, [levels]);
  return <ThreeView build={build} label="Maquette du chantier : touchez une pièce. Les mêmes informations sont dans « Plan » et « Liste »." className="h-[46vh] min-h-72 lg:h-[56vh]" />;
}

function Plan({ level, look, onPick }: { level: TwinView["levels"][number]; look: Looks; onPick: (d: string, r: string) => void }) {
  const d: DrawingData = level.data, b = bounds(d);
  return (
    <div className="overflow-auto rounded-lg border border-line bg-soft p-2">
      <svg viewBox={`${b.x0} ${b.y0} ${b.x1 - b.x0} ${b.y1 - b.y0}`} className="mx-auto block max-h-[60vh] w-full min-w-[420px]" style={{ letterSpacing: 0 }} role="group" aria-label={`Plan ${level.name}`}>
        {d.rooms.map((r) => {
          const l = look(level.id, r.id);
          return (
            <g key={r.id} role="button" tabIndex={0} aria-pressed={l.selected} aria-label={`${l.name} : ${l.figure}`} onClick={() => onPick(level.id, r.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(level.id, r.id); } }} className="group cursor-pointer outline-none">
              <rect x={r.x} y={r.y} width={r.w} height={r.d} fill={`var(${TONE_VAR[l.tone]})`} fillOpacity={0.55} />
              <path d={d.items.filter((i) => i.roomId === r.id && i.kind !== "light" && i.kind !== "spot").map((i) => itemPath(i, r)).join("")} fill="none" stroke="var(--color-ink-2)" strokeOpacity={0.5} strokeWidth={0.02} />
              <rect x={r.x + 0.05} y={r.y + 0.05} width={r.w - 0.1} height={r.d - 0.1} fill="none" stroke="var(--color-ink)" strokeWidth={0.09} className={clsx(!l.selected && "opacity-0 group-focus-visible:opacity-100")} />
              <text x={r.x + r.w / 2} y={r.y + r.d / 2} textAnchor="middle" fill="var(--color-ink)" stroke="var(--color-soft)" strokeWidth={0.08} paintOrder="stroke" fontWeight={600} fontSize={Math.min(0.42, (r.w / Math.max(l.name.length, 6)) * 1.6)}>
                {l.name}<tspan x={r.x + r.w / 2} dy="1.3em" fontWeight={700}>{l.figure}</tspan>
              </text>
              {l.issues > 0 && <circle cx={r.x + r.w - 0.35} cy={r.y + 0.35} r={0.17} fill="var(--color-danger)" stroke="var(--color-soft)" strokeWidth={0.05} />}
              {l.devices > 0 && <circle cx={r.x + 0.35} cy={r.y + 0.35} r={0.17} fill="var(--color-accent)" stroke="var(--color-soft)" strokeWidth={0.05} />}
            </g>
          );
        })}
        <g pointerEvents="none">
          {wallBoxes(d).filter((w) => w.z0 === 0 && w.z1 >= d.height - 0.01).map((w, i) => <rect key={i} x={w.x0} y={w.y0} width={w.x1 - w.x0} height={w.y1 - w.y0} fill="var(--color-ink-2)" />)}
          {d.openings.map((o) => { const r = openingRect(d, o); return r && <rect key={o.id} x={r.x0} y={r.y0} width={r.x1 - r.x0} height={r.y1 - r.y0} fill={o.kind === "door" ? "var(--color-canvas)" : "var(--color-accent)"} />; })}
        </g>
      </svg>
    </div>
  );
}

const Dot = ({ tone, square }: { tone: TwinTone | "pin-bad" | "pin-live"; square?: boolean }) => <span aria-hidden className={clsx("inline-block h-3 w-3 shrink-0", square ? "rounded-[3px]" : "rounded-full")} style={{ background: `var(${tone === "pin-bad" ? "--color-danger" : tone === "pin-live" ? "--color-accent" : TONE_VAR[tone]})` }} />;
function Legend({ mode, pins }: { mode: TwinMode; pins: boolean }) {
  return (
    <ul aria-label="Légende" className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
      {TWIN_MODES[mode].legend.map(([tone, l]) => <li key={l} className="flex items-center gap-1.5"><Dot tone={tone} square />{l}</li>)}
      {pins && <><li className="flex items-center gap-1.5"><Dot tone="pin-bad" />Réserve</li><li className="flex items-center gap-1.5"><Dot tone="pin-live" />Appareil</li></>}
    </ul>
  );
}

function ZoneRows({ zones, states, mode, at, current, onPick }: { zones: TwinZone[]; states: Map<string, ZoneState>; mode: TwinMode; at: string; current: string | null; onPick: (id: string) => void }) {
  return (
    <ul className="divide-y divide-line">
      {zones.map((z) => {
        const s = states.get(z.id)!, notes = [s.openDefects && `${s.openDefects} réserve(s)`, s.late && `${s.late} en retard`, s.alarms && `${s.alarms} alerte(s)`].filter(Boolean).join(", ");
        return (
          <li key={z.id}>
            <button type="button" aria-pressed={current === z.id} onClick={() => onPick(z.id)} className="press flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left text-sm hover:bg-soft aria-pressed:bg-accent-soft">
              <Dot tone={zoneTone(mode, s, at)} square />
              <span className="min-w-0 flex-1"><b className="block truncate font-semibold">{z.name}</b>{notes && <span className="text-[13px] text-danger">{notes}</span>}</span>
              <span className="font-semibold tabular-nums">{zoneFigure(mode, s)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Summary({ states }: { states: ZoneState[] }) {
  const sum = (f: (s: ZoneState) => number) => states.reduce((n, s) => n + f(s), 0);
  const rows: [string, number, boolean?][] = [
    ["Zones suivies", states.length], ["Terminées", states.filter((s) => s.progress === 100).length], ["Avancement pas connu", states.filter((s) => s.progress === null).length],
    ["Réserves ouvertes", sum((s) => s.openDefects), true], ["Tâches en retard", sum((s) => s.late), true], ["Photos", sum((s) => s.photos.length)], ["Équipements et matériaux", sum((s) => s.equipment.length + s.materials.length)], ["Appareils", sum((s) => s.devices.length)],
  ];
  return <dl className="divide-y divide-line text-sm">{rows.map(([l, n, bad]) => <div key={l} className="flex justify-between py-2"><dt>{l}</dt><dd className={clsx("font-semibold tabular-nums", bad && n > 0 && "text-danger")}>{n}</dd></div>)}</dl>;
}

const Part = ({ title, count, children, open }: { title: string; count: number; children: React.ReactNode; open?: boolean }) => (
  <details open={open} className="border-t border-line py-2.5 text-sm">
    <summary className="flex cursor-pointer items-center justify-between gap-2 font-semibold"><span>{title}</span><span className="tabular-nums">{count}</span></summary>
    <div className="mt-2 space-y-2">{children}</div>
  </details>
);
const None = ({ children }: { children: React.ReactNode }) => <p className="text-[13px] text-ink-2">{children}</p>;

function ZonePanel({ zone, s, live, view, can, onClose }: { zone: TwinZone; s: ZoneState; live: boolean; view: TwinView; can: TwinCan; onClose: () => void }) {
  const siteId = view.site.id;
  const plan = view.levels.find((l) => l.id === zone.drawingId && l.data.rooms.some((r) => r.id === zone.roomId));
  const placed = plan?.data.rooms.find((r) => r.id === zone.roomId);
  const changes = placed ? view.changes.filter((c) => c.drawing === plan!.plan).flatMap((c) => c.changes.filter((x) => x.roomId === zone.roomId).map((x) => ({ ...x, at: c.at, by: c.by }))) : [];
  const history = [
    ...s.tasks.filter((t) => t.doneAt).map((t) => ({ at: t.doneAt!, text: `Tâche terminée : ${t.title}` })),
    ...s.defects.flatMap((d) => [{ at: d.at, text: `Réserve : ${d.title}` }, ...(d.verifiedAt ? [{ at: d.verifiedAt, text: `Reprise vérifiée : ${d.title}` }] : [])]),
    ...zone.progress.map((p) => ({ at: p.at, text: `Avancement déclaré à ${p.value} %${p.by ? ` par ${p.by}` : ""}${p.note ? ` : ${p.note}` : ""}` })),
    ...s.equipment.map((e) => ({ at: e.at, text: `Équipement posé : ${e.name}` })), ...s.materials.map((m) => ({ at: m.at, text: `Matériau posé : ${m.label}` })),
    ...s.events.map((e) => ({ at: e.at, text: `${EVENT[e.kind] ?? "Événement"} : ${e.title}` })), ...changes.map((c) => ({ at: c.at, text: `Plan modifié : ${c.text}` })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const items = [
    ...zone.tasks.map((x) => ({ value: `task:${x.id}`, label: x.title })), ...zone.defects.map((x) => ({ value: `defect:${x.id}`, label: x.title })), ...zone.equipment.map((x) => ({ value: `equipment:${x.id}`, label: x.name })),
    ...zone.devices.map((x) => ({ value: `device:${x.id}`, label: x.name })), ...zone.measures.map((x) => ({ value: `measure:${x.id}`, label: `${x.label ?? "Cote"} : ${qtyFr(x.meters)} m` })), ...zone.events.map((x) => ({ value: `event:${x.id}`, label: x.title })),
  ];
  return (
    <Card>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div className="min-w-0"><h2 className="text-lg font-semibold leading-tight">{zone.name}</h2>{placed && <p className="text-[13px] text-ink-2">{plan!.name}, {qtyFr(Math.round(placed.w * placed.d * 10) / 10)} m²</p>}</div>
        <button type="button" onClick={onClose} className="press rounded-lg border border-line-2 px-2.5 py-1 text-sm">Fermer</button>
      </div>
      <div className="mb-3">
        <div className="mb-1 flex items-baseline justify-between"><span className="text-sm font-semibold">Avancement</span><span className="text-2xl font-semibold tabular-nums">{s.progress === null ? "?" : `${s.progress} %`}</span></div>
        {s.progress !== null && <Progress value={s.progress} label={`${s.progress} %`} />}
        <p className="mt-1 text-[13px] text-ink-2">{s.basis}</p>
        {zone.expected && <p className="mt-2 text-sm"><b className="font-semibold">Attendu : </b>{zone.expected}</p>}
      </div>
      {live && can.capture && <Link href={`/capture?site=${siteId}&zone=${zone.id}`} className="press mb-3 inline-flex w-full items-center justify-center rounded-lg bg-brand px-3.5 py-2.5 text-sm font-medium text-white">Montrer et dire</Link>}
      {live && can.docs && <div className="mb-3"><ZonePhoto siteId={siteId} zoneId={zone.id} zoneName={zone.name} /></div>}

      <Part title="Tâches" count={s.tasks.length} open={s.tasks.length > 0}>
        {s.tasks.length ? <ul className="space-y-1.5">{s.tasks.map((t) => <li key={t.id} className="flex items-start justify-between gap-2"><Link href={`/planning/tasks/${t.id}`} className="min-w-0 hover:underline">{t.title}{t.dueDate && <span className="block text-[13px] text-ink-2">Pour le {dateFr(t.dueDate)}</span>}</Link>{live ? <Badge tone={TASK_STATUS[t.status]?.tone}>{TASK_STATUS[t.status]?.label ?? t.status}</Badge> : t.doneAt && t.doneAt.slice(0, 10) <= view.now ? <Badge>Terminée le {dateFr(t.doneAt)}</Badge> : null}</li>)}</ul> : <None>Aucune tâche rangée ici.</None>}
        {live && can.tasks && (
          <details><summary className="cursor-pointer font-medium text-accent">Déclarer l&apos;avancement</summary>
            <ActionForm action={declareProgressAction} offline={{ form: "zone_progress", label: `Avancement : ${zone.name}` }} submit="Enregistrer" variant="secondary" className="mt-2 space-y-2">
              <input type="hidden" name="id" value={zone.id} />
              <Field label="Avancement (%)" name="progress" type="number" inputMode="numeric" min={0} max={100} step={5} required defaultValue={s.progress ?? ""} />
              <Field label="Précision" name="note" maxLength={1000} placeholder="Ce qui reste à faire" />
            </ActionForm>
          </details>
        )}
      </Part>
      <Part title="Réserves" count={s.openDefects} open={s.openDefects > 0}>
        {s.defects.length ? <ul className="space-y-1.5">{s.defects.map((d) => <li key={d.id} className="flex items-start justify-between gap-2"><Link href={`/sites/${siteId}/quality#defaut-${d.id}`} className="min-w-0 hover:underline">{d.title}<span className="block text-[13px] text-ink-2">{DEFECT_SEVERITY[d.severity]}, {dateFr(d.at)}</span></Link>{live && <Badge tone={DEFECT_STATUS[d.status]?.tone}>{DEFECT_STATUS[d.status]?.label}</Badge>}</li>)}</ul> : <None>Aucune réserve.</None>}
        {live && can.docs && (
          <details><summary className="cursor-pointer font-medium text-accent">Signaler un problème</summary>
            <ActionForm action={reportDefectAction} offline={{ form: "defect_create", label: `Problème : ${zone.name}` }} submit="Signaler" variant="secondary" className="mt-2 space-y-2">
              <input type="hidden" name="siteId" value={siteId} /><input type="hidden" name="zoneId" value={zone.id} /><input type="hidden" name="location" value={zone.name} />
              <Field label="Problème" name="title" required maxLength={200} />
              <Select label="Gravité" name="severity" defaultValue="2" options={Object.entries(DEFECT_SEVERITY).map(([value, label]) => ({ value, label }))} />
              <TextArea label="Détail" name="description" rows={2} />
            </ActionForm>
          </details>
        )}
      </Part>
      <Part title="Photos" count={s.photos.length} open={s.photos.length > 0}>
        {s.photos.length ? <ul className="grid grid-cols-4 gap-1.5">{s.photos.slice(0, 12).map((p) => (
          // eslint-disable-next-line @next/next/no-img-element -- fichier privé servi par l'API
          <li key={p.id}><Link href={`/documents/${p.id}`} title={dateTimeFr(p.at)}><img src={`/api/documents/${p.id}?size=thumb`} alt={p.description || p.name} loading="lazy" className="aspect-square w-full rounded-lg border border-line object-cover" /></Link></li>
        ))}</ul> : <None>Aucune photo.</None>}
      </Part>
      <Part title="Équipements et matériaux" count={s.equipment.length + s.materials.length}>
        <ul className="space-y-1.5">
          {s.equipment.map((e) => <li key={e.id}><b className="font-medium">{e.name}</b>{e.detail && <span className="block text-[13px] text-ink-2">{e.detail}</span>}</li>)}
          {s.materials.map((m) => <li key={m.id} className="flex items-start justify-between gap-2"><span><b className="font-medium">{m.label}</b>{m.detail && <span className="block text-[13px] text-ink-2">{m.detail}</span>}</span>{live && can.docs && <ActionForm action={deleteMaterialAction} submit="Retirer" variant="danger" className="shrink-0 [&>div]:mt-0"><input type="hidden" name="id" value={m.id} /></ActionForm>}</li>)}
        </ul>
        {!s.equipment.length && !s.materials.length && <None>Rien de noté.</None>}
        {live && can.docs && (
          <details><summary className="cursor-pointer font-medium text-accent">Noter un matériau posé</summary>
            <ActionForm action={placeMaterialAction} offline={{ form: "zone_material", label: `Matériau : ${zone.name}` }} submit="Ajouter" variant="secondary" className="mt-2 grid grid-cols-2 gap-2 [&>div]:col-span-2">
              <input type="hidden" name="siteId" value={siteId} /><input type="hidden" name="zoneId" value={zone.id} />
              <Field label="Matériau" name="label" required maxLength={200} placeholder="Carrelage 60 × 60, peinture…" className="col-span-2" />
              <Field label="Marque" name="brand" maxLength={120} /><Field label="Référence ou teinte" name="reference" maxLength={200} />
              <Field label="Quantité" name="quantity" inputMode="decimal" /><Field label="Unité" name="unit" maxLength={20} placeholder="m²" />
              <Field label="Posé le" name="placedOn" type="date" className="col-span-2" max={view.now.slice(0, 10)} />
            </ActionForm>
          </details>
        )}
      </Part>
      {live && <Part title="Appareils" count={s.devices.length} open={s.devices.length > 0}>
        {s.devices.length ? <ul className="space-y-1.5">{s.devices.map((d) => <li key={d.id} className="flex items-start justify-between gap-2"><Link href={`/connect/devices/${d.id}`} className="min-w-0 hover:underline"><b className="font-medium">{d.name}</b><span className="block text-[13px] text-ink-2">{d.values.join(", ") || "Aucune mesure reçue"}{d.seenAt && `, ${dateTimeFr(d.seenAt)}`}</span></Link><Badge tone={d.tone}>{d.label}</Badge></li>)}</ul> : <None>Aucun appareil dans cette zone.</None>}
      </Part>}
      <Part title="Mesures" count={s.measures.length}>
        {s.measures.length ? <ul className="space-y-1">{s.measures.map((m) => <li key={m.id} className="flex justify-between gap-2"><span>{m.label ?? "Cote"}<span className="text-ink-2"> · {dateFr(m.at)}{m.by && `, ${m.by}`}</span></span><b className="font-semibold tabular-nums">{qtyFr(m.meters)} m</b></li>)}</ul> : <None>Aucune cote relevée ici.</None>}
      </Part>
      <Part title="Historique" count={history.length}>
        {history.length ? <ol className="space-y-1.5">{history.slice(0, 40).map((h, i) => <li key={i} className="flex gap-3"><time dateTime={h.at} className="w-20 shrink-0 tabular-nums text-ink-2">{dateFr(h.at)}</time><span>{h.text}</span></li>)}</ol> : <None>Rien pour le moment.</None>}
      </Part>
      {live && can.docs && (
        <details className="border-t border-line pt-2.5 text-sm"><summary className="cursor-pointer font-medium text-accent">Modifier la zone</summary>
          <ActionForm action={saveZoneAction} offline={{ form: "zone_save", label: `Endroit : ${zone.name}` }} variant="secondary" className="mt-2 space-y-2">
            <input type="hidden" name="siteId" value={siteId} /><input type="hidden" name="id" value={zone.id} />
            <Field label="Nom" name="name" required maxLength={120} defaultValue={zone.name} /><TextArea label="Résultat attendu" name="expected" rows={2} defaultValue={zone.expected ?? ""} />
          </ActionForm>
          {view.levels.length > 0 && <ActionForm action={linkRoomAction} submit="Relier" variant="secondary" className="mt-3">
            <input type="hidden" name="zoneId" value={zone.id} />
            <Select label="Pièce sur le plan" name="room" defaultValue={zone.roomId ? `${zone.drawingId}:${zone.roomId}` : ""} options={[{ value: "", label: "Aucune" }, ...view.levels.flatMap((l) => l.data.rooms.map((r) => ({ value: `${l.id}:${r.id}`, label: `${l.name} : ${r.name}` })))]} />
          </ActionForm>}
          {items.length > 0 && <ActionForm action={moveItemsAction} submit="Déplacer" variant="secondary" className="mt-3 space-y-2">
            <input type="hidden" name="siteId" value={siteId} />
            <fieldset className="max-h-48 space-y-1.5 overflow-auto rounded-lg border border-line p-2.5"><legend className="px-1 text-xs font-medium">À ranger ailleurs</legend>{items.map((i) => <Check key={i.value} name="items" value={i.value} label={i.label} />)}</fieldset>
            <Select label="Vers" name="zoneId" options={[{ value: "", label: "Aucune zone" }, ...view.zones.filter((z) => z.id !== zone.id).map((z) => ({ value: z.id, label: z.name }))]} />
          </ActionForm>}
        </details>
      )}
    </Card>
  );
}
