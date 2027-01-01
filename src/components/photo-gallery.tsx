"use client";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { Camera, Check, Columns2, MapPin, Play, Smartphone, Trash2, TriangleAlert, UserRound } from "lucide-react";
import type { MediaItem, SiteMedia } from "@/server/services/media";
import { orLater } from "@/lib/offline/sync";
import { deletePhotosAction, movePhotosAction, showToClientAction } from "@/app/_actions/photos";
import { saveZoneAction } from "@/app/_actions/followup";
import { ActionForm } from "./action-form";
import { BeforeAfter } from "./photo-before-after";
import { CameraButton, CameraScreen } from "./camera";
import { PhotoViewer, day, length, type PhotoRights } from "./photo-viewer";
import { useUploads } from "./photo-uploads";
import { Empty, Field } from "./ui";

type Tab = "jours" | "endroits" | "videos";
const TABS: [Tab, string][] = [["jours", "Jours"], ["endroits", "Endroits"], ["videos", "Vidéos"]];
const grid = "grid grid-cols-3 gap-0.5 overflow-hidden rounded-2xl sm:grid-cols-4 lg:grid-cols-6";
const dayKey = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });

function title(key: string) {
  const today = dayKey(new Date().toISOString()), yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  if (key === today) return "Aujourd'hui";
  if (key === yesterday) return "Hier";
  const text = day(`${key}T12:00:00Z`);
  return key.slice(0, 4) === today.slice(0, 4) ? text : `${text} ${key.slice(0, 4)}`;
}

/** Photo qui attend sur l'appareil : montrée tout de suite, avant même d'être partie. */
function Local({ file, video }: { file: Blob; video: boolean }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const u = URL.createObjectURL(file), t = setTimeout(() => setUrl(u), 0);
    return () => { clearTimeout(t); URL.revokeObjectURL(u); };
  }, [file]);
  return (
    <span className="relative block aspect-square bg-soft">
      {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local */}
      {url && <img src={url} alt="" className="h-full w-full object-cover opacity-75" />}
      <span className="absolute inset-x-1 bottom-1 flex items-center gap-1 truncate rounded-md bg-black/65 px-1.5 py-1 text-[11px] font-semibold text-white"><Smartphone size={12} aria-hidden className="shrink-0" />{video ? "Vidéo en attente" : "En attente"}</span>
    </span>
  );
}

/** Photos et vidéos d'un chantier : par jour, par endroit, et tout ce qu'on en fait. */
export function PhotoGallery({ siteId, siteName, media, tab, open, can }: { siteId: string; siteName: string; media: SiteMedia; tab: Tab; open?: string; can: PhotoRights }) {
  const router = useRouter();
  const { items, zones } = media;
  const [view, setView] = useState<Tab>(tab);
  const [zone, setZone] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ id: string; among: string[] } | null>(open && items.some((i) => i.id === open) ? { id: open, among: items.map((i) => i.id) } : null);
  const [compare, setCompare] = useState<{ id?: string; zone?: string } | null>(null);
  const [again, setAgain] = useState<{ ghostId: string; zoneId: string | null } | null>(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, go] = useTransition();
  const { waiting, originals, progress } = useUploads(siteId);
  const refresh = useCallback(() => router.refresh(), [router]);

  const go2 = (t: Tab) => {
    setView(t);
    setZone(null);
    window.history.replaceState(window.history.state, "", `/sites/${siteId}/photos${t === "jours" ? "" : `?tab=${t}`}`);
  };
  const shown = useMemo(() => (view === "videos" ? items.filter((i) => i.kind === "video") : zone ? items.filter((i) => (zone === "sans" ? !i.zoneId : i.zoneId === zone)) : items), [items, view, zone]);
  const days = useMemo(() => {
    const m = new Map<string, MediaItem[]>();
    for (const i of shown) { const k = dayKey(i.at); m.set(k, [...(m.get(k) ?? []), i]); }
    return [...m];
  }, [shown]);
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const photosOf = (z?: string) => items.filter((i) => i.kind === "photo" && (!z || i.zoneId === z));
  const many = (job: () => Promise<{ ok?: string; error?: string } | null>) => go(async () => {
    const r = await job();
    setNote(r?.error ?? r?.ok ?? null);
    if (!r?.error) { setPicked([]); setPicking(false); setAsking(false); refresh(); }
  });

  const tile = (i: MediaItem, big: boolean) => {
    const on = picked.includes(i.id), share = i.pending ? progress.get(i.id) : undefined, here = originals.some((o) => o.payload.documentId === i.id);
    return (
      <li key={i.id} className={clsx("relative", big && "col-span-2 row-span-2")}>
        <button type="button" aria-pressed={picking ? on : undefined} aria-label={`${i.kind === "video" ? "Vidéo" : "Photo"} du ${day(i.at)}${i.description ? `, ${i.description}` : ""}`} onClick={() => (picking ? setPicked((p) => (on ? p.filter((x) => x !== i.id) : p.length < 60 ? [...p, i.id] : p)) : setViewer({ id: i.id, among: shown.map((x) => x.id) }))} className="block aspect-square w-full bg-soft focus-visible:-outline-offset-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- photo privée servie après contrôle d'accès */}
          <img src={`/api/documents/${i.id}?size=${big ? "view" : "thumb"}`} alt="" loading="lazy" decoding="async" className={clsx("h-full w-full object-cover", on && "opacity-60")} />
          {i.kind === "video" && <span className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[12px] font-semibold tabular-nums text-white"><Play size={11} fill="currentColor" aria-hidden />{i.durationS ? length(i.durationS) : "Vidéo"}</span>}
          {i.defect && <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded-full bg-danger-fill px-2 py-0.5 text-[12px] font-semibold text-white"><TriangleAlert size={11} aria-hidden />Réserve</span>}
          {i.pending && !picking && <span title={here ? "Original en cours d'envoi depuis cet appareil" : "Original en cours d'envoi depuis un autre appareil"} className="absolute bottom-1.5 left-1.5 rounded-full bg-black/65 px-2 py-0.5 text-[12px] font-semibold tabular-nums text-white">{share === undefined ? "Original en route" : `${Math.round(share * 100)} %`}</span>}
          {picking && <span aria-hidden className={clsx("absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 border-white", on ? "bg-brand text-white" : "bg-black/30")}>{on && <Check size={14} strokeWidth={3} />}</span>}
        </button>
      </li>
    );
  };

  const camera = { sites: [{ id: siteId, name: siteName }], fixed: true };
  const none = !items.length && !waiting.length;
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div role="tablist" aria-label="Affichage" className="flex w-full rounded-full border border-line bg-soft p-1 sm:w-auto">
          {TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => go2(k)} className={clsx("press min-h-9 flex-1 rounded-full px-5 text-sm font-semibold sm:flex-none", view === k ? "bg-paper text-ink shadow-sm" : "text-ink-2")}>{l}</button>)}
        </div>
        <span className="hidden flex-1 sm:block" />
        {can.write && items.length > 0 && <button type="button" onClick={() => { setPicking(!picking); setPicked([]); setNote(null); }} className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium">{picking ? "Annuler" : "Sélectionner"}</button>}
        {photosOf().length > 1 && !picking && <button type="button" onClick={() => setCompare({})} className="press flex items-center gap-2 rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium"><Columns2 size={16} aria-hidden />Avant et après</button>}
        {can.write && !picking && <CameraButton {...camera} place={{ siteId, zoneId: zone && zone !== "sans" ? zone : null }} onDone={(n) => n && refresh()} className="press hidden items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-ink sm:flex"><Camera size={17} aria-hidden />Appareil photo</CameraButton>}
      </div>
      {note && <p role="status" className="mb-3 text-sm font-medium">{note}</p>}

      {none && <Empty>{can.write ? "Aucune photo pour l'instant. Ouvrez l'appareil photo : la première s'affichera ici, avec son jour et son endroit." : "Aucune photo pour l'instant."}</Empty>}

      {waiting.length > 0 && view !== "endroits" && (
        <section aria-label="Pas encore envoyées" className="mb-6">
          <h2 className="mb-2 text-lg font-semibold">Sur cet appareil</h2>
          <ul className={grid}>{waiting.filter((w) => view !== "videos" || w.payload.original?.video).map((w) => <li key={w.id}><Local file={w.payload.file} video={!!w.payload.original?.video} /></li>)}</ul>
        </section>
      )}

      {view === "endroits" && !zone ? (
        <>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {[...zones, ...(items.some((i) => !i.zoneId) ? [{ id: "sans", name: "Sans endroit" }] : [])].map((z) => {
              const list = items.filter((i) => (z.id === "sans" ? !i.zoneId : i.zoneId === z.id));
              return (
                <li key={z.id}>
                  <button type="button" onClick={() => setZone(z.id)} className="press block w-full text-left">
                    <span className="block aspect-square overflow-hidden rounded-2xl border border-line bg-soft">
                      {/* eslint-disable-next-line @next/next/no-img-element -- photo privée */}
                      {list[0] ? <img src={`/api/documents/${list[0].id}?size=thumb`} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center text-muted"><MapPin size={28} aria-hidden /></span>}
                    </span>
                    <b className="mt-2 block text-[15px] font-semibold [overflow-wrap:anywhere]">{z.name}</b>
                    <span className="text-[13px] text-ink-2">{list.length ? `${list.length} prise${list.length > 1 ? "s" : ""} de vue` : "Pas encore de photo"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {!zones.length && <p className="mt-2 text-sm text-ink-2">Créez un endroit (cuisine, façade nord…) pour suivre son évolution et comparer avant et après.</p>}
          {can.write && <div className="card mt-6 max-w-md p-4"><ActionForm action={saveZoneAction} offline={{ form: "zone_save", label: "Nouvel endroit" }} submit="Ajouter l'endroit" variant="secondary" className="space-y-3"><input type="hidden" name="siteId" value={siteId} /><Field label="Nouvel endroit" name="name" required maxLength={120} placeholder="Salle de bains, étage" /></ActionForm></div>}
        </>
      ) : (
        <>
          {zone && (
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => setZone(null)} className="press text-sm font-medium text-accent">Tous les endroits</button>
              <h2 className="text-xl font-semibold">{zone === "sans" ? "Sans endroit" : zones.find((z) => z.id === zone)?.name}</h2>
              {zone !== "sans" && photosOf(zone).length > 1 && <button type="button" onClick={() => setCompare({ zone })} className="press flex items-center gap-2 rounded-lg border border-line-2 bg-paper px-3 py-1.5 text-sm font-medium"><Columns2 size={15} aria-hidden />Avant et après</button>}
              {can.write && zone !== "sans" && photosOf(zone)[0] && <button type="button" onClick={() => setAgain({ ghostId: photosOf(zone)[0].id, zoneId: zone })} className="press flex items-center gap-2 rounded-lg border border-line-2 bg-paper px-3 py-1.5 text-sm font-medium"><Camera size={15} aria-hidden />Refaire la même vue</button>}
            </div>
          )}
          {days.map(([k, list]) => (
            <section key={k} aria-label={title(k)} className="mb-6">
              <h2 className="sticky top-1 z-[5] -ml-2 mb-1 flex w-fit items-baseline gap-2 rounded-full bg-canvas/90 px-3 py-1.5 text-lg font-semibold"><span className="first-letter:uppercase">{title(k)}</span><span className="text-[13px] font-medium text-ink-2">{list.length}</span></h2>
              <ul className={grid}>{list.map((i, n) => tile(i, n === 0 && list.length > 4))}</ul>
            </section>
          ))}
          {!days.length && !none && <Empty>{view === "videos" ? "Aucune vidéo pour l'instant." : "Aucune photo dans cet endroit pour l'instant."}</Empty>}
        </>
      )}

      {can.write && !picking && <CameraButton {...camera} place={{ siteId, zoneId: zone && zone !== "sans" ? zone : null }} onDone={(n) => n && refresh()} className="press brand-fill fixed bottom-[calc(5.5rem+var(--safe-bottom))] left-1/2 z-20 flex h-[68px] w-[68px] -translate-x-1/2 items-center justify-center rounded-full border-4 border-paper shadow-xl sm:hidden"><Camera size={28} aria-hidden /><span className="sr-only">Appareil photo</span></CameraButton>}

      {picking && (
        <div className="fixed inset-x-3 bottom-[calc(5.5rem+var(--safe-bottom))] z-30 mx-auto max-w-xl space-y-3 rounded-2xl border border-line-2 bg-paper p-3 shadow-2xl sm:bottom-6">
          <p className="text-center text-sm font-semibold">{picked.length ? `${picked.length} choisie${picked.length > 1 ? "s" : ""}` : "Touchez les photos à choisir"}</p>
          {asking ? (
            <div className="flex items-center justify-center gap-3"><span className="text-sm">Supprimer pour toute l&apos;équipe ?</span><button type="button" onClick={() => setAsking(false)} className="press min-h-10 rounded-lg border border-line-2 px-4 text-sm font-medium">Garder</button><button type="button" disabled={busy} onClick={() => many(() => orLater(() => deletePhotosAction(picked), "photos_delete", [picked], "Photos supprimées"))} className="press min-h-10 rounded-lg bg-danger-fill px-4 text-sm font-semibold text-white">Supprimer</button></div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <select aria-label="Ranger dans" value="" disabled={!picked.length || busy} onChange={(e) => { const z = e.target.value === "aucun" ? null : e.target.value; many(() => orLater(() => movePhotosAction(siteId, picked, z), "photos_place", [siteId, picked, z], "Photos rangées")); }} className="min-h-10 rounded-lg border border-line-2 bg-paper px-3 text-sm font-medium"><option value="" disabled>Ranger dans…</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}<option value="aucun">Aucun endroit</option></select>
              {can.share && <button type="button" disabled={!picked.length || busy} onClick={() => many(() => orLater(() => showToClientAction(picked, true), "photos_client", [picked, true], "Photos montrées au client"))} className="press flex min-h-10 items-center gap-2 rounded-lg border border-line-2 px-3 text-sm font-medium disabled:opacity-50"><UserRound size={16} aria-hidden />Montrer au client</button>}
              {can.remove && <button type="button" disabled={!picked.length || busy} onClick={() => setAsking(true)} className="press flex min-h-10 items-center gap-2 rounded-lg border border-line-2 px-3 text-sm font-medium text-danger disabled:opacity-50"><Trash2 size={16} aria-hidden />Supprimer</button>}
            </div>
          )}
        </div>
      )}

      {viewer && <PhotoViewer items={viewer.among.flatMap((id) => byId.get(id) ?? [])} start={viewer.id} siteId={siteId} siteName={siteName} zones={zones} can={can} onClose={() => setViewer(null)} onCompare={photosOf().length > 1 ? (id) => { setViewer(null); setCompare({ id }); } : undefined} onChanged={refresh} />}
      {compare && <BeforeAfter photos={photosOf(compare.zone)} startId={compare.id} canShare={can.share} onClose={() => setCompare(null)} onChanged={refresh} />}
      {again && <CameraScreen {...camera} place={{ siteId, ...again }} onClose={(n) => { setAgain(null); if (n) refresh(); }} />}
    </>
  );
}
