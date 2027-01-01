"use client";
import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { MapPin, Search } from "lucide-react";
import clsx from "clsx";
import Link from "@/components/link";
import { placeSiteAction } from "@/app/_actions/core";
import { PIN, SiteMap, type MapPoint } from "./site-map";

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Page « Carte des chantiers » : la carte, et la liste qui la pilote. */
export function SitesBoard({ points, missing, canPlace }: { points: MapPoint[]; /** Chantiers sans position. */ missing: { id: string; name: string; address: string | null }[]; canPlace: boolean }) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [placing, setPlacing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const search = useDeferredValue(plain(text.trim()));
  const states = useMemo(() => [...Map.groupBy(points, (p) => p.status ?? "")].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "fr")), [points]);
  const shown = useMemo(() => points.filter((p) => (!status || p.status === status) && (!search || plain(`${p.name} ${p.detail ?? ""}`).includes(search))), [points, status, search]);
  const place = ({ lat, lon }: { lat: number; lon: number }) => {
    const id = placing;
    if (!id || busy) return;
    start(async () => {
      const r = await placeSiteAction({ id, latitude: lat, longitude: lon }).catch(() => ({ error: "Position non enregistrée : vérifiez la connexion." }));
      if (r?.error) return setError(r.error);
      setError(null);
      setPlacing(null);
      setText("");
      setStatus(null);
      setOpen(id);
    });
  };
  return (
    <div className="relative flex flex-col gap-3 lg:block">
      <SiteMap big points={shown} selected={open} onSelect={setOpen} placing={!!placing} onPlace={place} side={344} className="h-[62vh] min-h-96 lg:h-[calc(100dvh-13rem)] lg:min-h-[34rem]" />
      <section aria-label="Chantiers" className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-paper lg:absolute lg:bottom-3 lg:left-3 lg:top-3 lg:z-4 lg:w-80 lg:shadow-2xl">
        <div className="space-y-2.5 border-b border-line p-3">
          <label className="flex items-center gap-2 rounded-lg bg-soft px-3 focus-within:ring-2 focus-within:ring-accent"><Search size={16} aria-hidden className="text-muted" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Chercher un chantier" aria-label="Chercher un chantier" className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none" /></label>
          {states.length > 1 && (
            <div role="group" aria-label="État" className="flex flex-wrap gap-1.5">
              {states.map(([name, l]) => <button key={name} type="button" aria-pressed={status === name} onClick={() => { setStatus(status === name ? null : name); setOpen(null); }} className={clsx("press flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium", status === name ? "border-accent bg-accent-soft" : "border-line-2 text-ink-2")}><span aria-hidden className="h-2 w-2 rounded-full" style={{ background: PIN[l[0].tone ?? "blue"] }} />{name} {l.length}</button>)}
            </div>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ul className="divide-y divide-line">
            {shown.map((p) => (
              <li key={p.id}>
                <button type="button" aria-pressed={open === p.id} onClick={() => { setPlacing(null); setOpen(open === p.id ? null : p.id); }} className={clsx("flex w-full gap-3 px-3.5 py-3 text-left", open === p.id ? "bg-accent-soft" : "hover:bg-soft")}>
                  <span aria-hidden className="mt-0.5 w-1 shrink-0 self-stretch rounded-full" style={{ background: PIN[p.tone ?? "blue"] }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{p.name}</span>
                    <span className="block truncate text-xs text-ink-2">{p.detail}</span>
                    {!!p.progress && <span aria-hidden className="mt-1.5 block h-1 overflow-hidden rounded-full bg-track"><span className="block h-full rounded-full" style={{ width: `${p.progress}%`, background: PIN[p.tone ?? "blue"] }} /></span>}
                  </span>
                  {!!p.progress && <span className="text-xs font-semibold tabular-nums text-ink-2">{p.progress} %</span>}
                </button>
              </li>
            ))}
          </ul>
          {!shown.length && <p className="p-4 text-sm text-muted">{points.length ? "Aucun chantier ne correspond." : "Aucun chantier placé pour l'instant."}</p>}
          {missing.length > 0 && (
            <div className="border-t border-line-2 p-3.5">
              <h2 className="text-sm font-semibold">À placer sur la carte ({missing.length})</h2>
              <ul className="mt-2 space-y-2">
                {missing.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0"><Link href={`/sites/${s.id}`} className="block truncate font-medium hover:underline">{s.name}</Link><span className="block truncate text-xs text-muted">{s.address ?? "Adresse à compléter"}</span></span>
                    {canPlace && <button type="button" disabled={busy} onClick={() => { setOpen(null); setError(null); setPlacing(placing === s.id ? null : s.id); }} className={clsx("press flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[13px] font-medium", placing === s.id ? "border-accent bg-accent-soft" : "border-line-2")}><MapPin size={14} aria-hidden />{placing === s.id ? (busy ? "…" : "Annuler") : "Placer"}</button>}
                  </li>
                ))}
              </ul>
              {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
