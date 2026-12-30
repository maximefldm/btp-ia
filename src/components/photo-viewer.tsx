"use client";
import Link from "@/components/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { Columns2, Download, Info, PenLine, Play, Share2, Trash2, TriangleAlert, UserRound, X } from "lucide-react";
import type { MediaItem } from "@/server/services/media";
import { orLater } from "@/lib/offline/sync";
import { captionPhotoAction, deletePhotosAction, movePhotosAction, showToClientAction } from "@/app/_actions/photos";
import { reportDefectAction } from "@/app/_actions/followup";
import { canShareFiles, shareFile } from "@/lib/native";
import { DEFECT_SEVERITY } from "@/lib/format";
import { ActionForm } from "./action-form";
import { useOverlay } from "./overlay";
import { Field, Select } from "./ui";

export interface PhotoRights { write: boolean; remove: boolean; share: boolean }
interface Props {
  items: MediaItem[];
  start: string;
  siteId: string;
  siteName: string;
  zones: { id: string; name: string }[];
  can: PhotoRights;
  onClose: () => void;
  onCompare?: (id: string) => void;
  onChanged: () => void;
}

export const day = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" });
export const hour = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
export const length = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const weight = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} Ko` : `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} Mo`);
const round = "press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/12 text-white";
const act = "press flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[12px] font-medium text-white disabled:opacity-40";
const PLAIN = ["image/jpeg", "image/png", "image/webp"];

/** Photo que l'on agrandit avec deux doigts ou un double appui. L'original n'est chargé qu'à ce moment-là. */
function Zoomable({ item, near, onZoomed }: { item: MediaItem; near: boolean; onZoomed: (on: boolean) => void }) {
  const [v, setV] = useState({ k: 1, x: 0, y: 0 });
  const [sharp, setSharp] = useState(false);
  const box = useRef<HTMLDivElement>(null), fingers = useRef(new Map<number, { x: number; y: number }>()), from = useRef<{ gap: number; k: number; x: number; y: number; cx: number; cy: number } | null>(null), tapped = useRef(0);
  const put = (k: number, x: number, y: number) => {
    const r = box.current!.getBoundingClientRect(), K = Math.min(8, Math.max(1, k)), mx = (r.width * (K - 1)) / 2, my = (r.height * (K - 1)) / 2;
    setV({ k: K, x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) });
    if (K > 1.4 && !sharp && PLAIN.includes(item.mimeType) && !item.pending) setSharp(true);
    onZoomed(K > 1);
  };
  const toggle = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect();
    if (v.k > 1) put(1, 0, 0);
    else put(3, (r.x + r.width / 2 - cx) * 2, (r.y + r.height / 2 - cy) * 2);
  };
  const grip = () => {
    const p = [...fingers.current.values()], cx = p.reduce((n, a) => n + a.x, 0) / p.length, cy = p.reduce((n, a) => n + a.y, 0) / p.length;
    from.current = { gap: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0, k: v.k, x: v.x, y: v.y, cx, cy };
  };
  return (
    <div
      ref={box}
      className="flex h-full w-full items-center justify-center overflow-hidden"
      style={{ touchAction: v.k > 1 ? "none" : "pan-x" }}
      onPointerDown={(e) => { fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (v.k > 1) e.currentTarget.setPointerCapture(e.pointerId); grip(); }}
      onPointerMove={(e) => {
        if (!fingers.current.has(e.pointerId) || !from.current) return;
        fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const p = [...fingers.current.values()], f = from.current, cx = p.reduce((n, a) => n + a.x, 0) / p.length, cy = p.reduce((n, a) => n + a.y, 0) / p.length;
        if (p.length > 1 && f.gap) put((f.k * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)) / f.gap, f.x + cx - f.cx, f.y + cy - f.cy);
        else if (v.k > 1) put(v.k, f.x + cx - f.cx, f.y + cy - f.cy);
      }}
      onPointerUp={(e) => {
        const f = from.current, still = f && Math.hypot(e.clientX - f.cx, e.clientY - f.cy) < 8 && fingers.current.size === 1;
        fingers.current.delete(e.pointerId);
        if (fingers.current.size) return grip();
        if (!still) return;
        if (e.timeStamp - tapped.current < 320) { tapped.current = 0; toggle(e.clientX, e.clientY); } else tapped.current = e.timeStamp;
      }}
      onPointerCancel={(e) => { fingers.current.delete(e.pointerId); if (fingers.current.size) grip(); }}
      onWheel={(e) => { if (e.ctrlKey || e.metaKey) put(v.k * (e.deltaY < 0 ? 1.15 : 0.87), v.x, v.y); }}
    >
      {near && (
        <span className="relative flex h-full w-full items-center justify-center" style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.k})` }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- photo privée servie après contrôle d'accès */}
          <img src={`/api/documents/${item.id}?size=view`} alt={item.description ?? `Photo du ${day(item.at)}`} draggable={false} className="max-h-full max-w-full object-contain" />
          {/* eslint-disable-next-line @next/next/no-img-element -- original, posé par-dessus une fois chargé */}
          {sharp && <img src={`/api/documents/${item.id}`} alt="" draggable={false} className="absolute inset-0 m-auto max-h-full max-w-full object-contain" />}
        </span>
      )}
    </div>
  );
}

function Film({ item, active }: { item: MediaItem; active: boolean }) {
  const [failed, setFailed] = useState(false);
  const v = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (!active) v.current?.pause(); }, [active]);
  if (item.pending || failed) {
    return (
      <span className="relative flex h-full w-full items-center justify-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- image d'attente privée */}
        <img src={`/api/documents/${item.id}?size=view`} alt="" className="max-h-full max-w-full object-contain opacity-60" />
        <span role="status" className="absolute mx-8 rounded-xl bg-black/70 px-4 py-3 text-center text-[15px] font-medium">{failed ? "Ce navigateur ne lit pas cette vidéo. Téléchargez l'original pour la regarder." : "La vidéo est en cours d'envoi. Elle se lira ici dès qu'elle sera arrivée."}</span>
      </span>
    );
  }
  return <video ref={v} controls playsInline preload="metadata" poster={`/api/documents/${item.id}?size=view`} src={`/api/documents/${item.id}`} onError={() => setFailed(true)} className="max-h-full max-w-full" aria-label={item.description ?? `Vidéo du ${day(item.at)}`} />;
}

/** Plein écran : on glisse d'une photo à l'autre, on agrandit, on agit. */
export function PhotoViewer({ items, start, siteId, siteName, zones, can, onClose, onCompare, onChanged }: Props) {
  const first = Math.max(0, items.findIndex((i) => i.id === start));
  const [at, setAt] = useState(first);
  const [zoomed, setZoomed] = useState(false);
  const [sheet, setSheet] = useState<"info" | "send" | "defect" | "delete" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, go] = useTransition();
  const rail = useRef<HTMLDivElement>(null), strip = useRef<HTMLUListElement>(null);
  const index = Math.min(at, items.length - 1), item = items[index];
  useOverlay(() => (sheet ? setSheet(null) : onClose()));

  const show = (i: number) => { const el = rail.current; if (el) el.scrollLeft = i * el.clientWidth; };
  useEffect(() => {
    show(first);
    const resize = () => show(Math.round((rail.current?.scrollLeft ?? 0) / Math.max(1, rail.current?.clientWidth ?? 1)));
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [first]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (sheet || (e.target as HTMLElement).closest?.("input, textarea, select, video")) return;
      if (e.key === "ArrowRight") show(Math.min(items.length - 1, index + 1));
      if (e.key === "ArrowLeft") show(Math.max(0, index - 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [index, items.length, sheet]);
  // La bande du bas suit la photo ouverte.
  useEffect(() => {
    const el = strip.current?.children[index] as HTMLElement | undefined;
    if (el && strip.current) strip.current.scrollLeft = el.offsetLeft - strip.current.clientWidth / 2 + el.clientWidth / 2;
  }, [index]);
  useEffect(() => { if (!items.length) onClose(); }, [items.length, onClose]);
  if (!item) return null;

  const run = (job: () => Promise<{ ok?: string; error?: string } | null | undefined>, then?: () => void) => go(async () => {
    const r = await job();
    setNote(r?.error ?? r?.ok ?? null);
    if (!r?.error) { setSheet(null); then?.(); onChanged(); }
  });
  const send = () => go(async () => {
    try {
      if (await shareFile(`/api/documents/${item.id}`, item.name, item.sizeBytes)) setSheet(null);
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Partage impossible.");
      setSheet(null);
    }
  });
  const video = item.kind === "video", zone = zones.find((z) => z.id === item.zoneId);
  const megapixels = item.width && item.height ? `${Math.round((item.width * item.height) / 1e6) || 1} Mpx · ${item.width} × ${item.height}` : null;

  return createPortal(
    <div data-camera role="dialog" aria-modal="true" aria-label={video ? "Vidéo" : "Photo"} className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <header className="flex items-center gap-3 px-3 pb-2 pt-[calc(0.5rem+var(--safe-top))]">
        <button type="button" onClick={onClose} aria-label="Fermer" className={round}><X size={22} /></button>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-[15px] font-semibold first-letter:uppercase">{day(item.at)}</p>
          <p className="truncate text-[13px] text-white/70">{hour(item.at)}{zone ? ` · ${zone.name}` : ""}</p>
        </div>
        <button type="button" onClick={() => setSheet("info")} aria-label="Informations" className={round}><Info size={21} /></button>
      </header>

      <div ref={rail} onScroll={(e) => { const i = Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)); if (i !== at) { setAt(i); setNote(null); setZoomed(false); } }} className={clsx("flex min-h-0 flex-1 snap-x snap-mandatory [scrollbar-width:none]", zoomed ? "overflow-hidden" : "overflow-x-auto")}>
        {items.map((it, i) => (
          <div key={it.id} aria-hidden={i !== index} inert={i !== index} className="flex h-full w-full shrink-0 snap-center snap-always items-center justify-center">
            {Math.abs(i - index) > 2 ? null : it.kind === "video" ? <Film item={it} active={i === index} /> : <Zoomable item={it} near={Math.abs(i - index) <= 1} onZoomed={setZoomed} />}
          </div>
        ))}
      </div>

      {item.description && !zoomed && <p className="px-6 pt-2 text-center text-[15px] [overflow-wrap:anywhere]">{item.description}</p>}
      {note && <p role="status" className="px-6 pt-2 text-center text-sm font-medium">{note}</p>}
      <ul ref={strip} aria-label="Toutes les photos" className="relative flex gap-1 overflow-x-auto px-3 py-3 [scrollbar-width:none]">
        {items.map((it, i) => (
          <li key={it.id} className="shrink-0">
            <button type="button" tabIndex={-1} aria-label={`${it.kind === "video" ? "Vidéo" : "Photo"} ${i + 1} sur ${items.length}`} aria-current={i === index} onClick={() => show(i)} className={clsx("relative block h-12 overflow-hidden rounded-md", i === index ? "w-12 outline-2 outline-white" : "w-8 opacity-60")}>
              {/* eslint-disable-next-line @next/next/no-img-element -- miniature privée */}
              {Math.abs(i - index) < 30 && <img src={`/api/documents/${it.id}?size=thumb`} alt="" loading="lazy" className="h-full w-full object-cover" />}
              {it.kind === "video" && <Play size={12} fill="currentColor" aria-hidden className="absolute bottom-1 left-1" />}
            </button>
          </li>
        ))}
      </ul>
      <nav aria-label="Actions" className="flex items-stretch gap-1 border-t border-white/10 px-2 pb-[calc(0.25rem+var(--safe-bottom))] pt-1">
        <button type="button" onClick={() => setSheet("send")} className={act}><Share2 size={21} aria-hidden />Envoyer</button>
        {can.write && !video && <Link href={`/documents/${item.id}/annotate`} className={act}><PenLine size={21} aria-hidden />Annoter</Link>}
        {can.write && <button type="button" onClick={() => setSheet("defect")} className={act}><TriangleAlert size={21} aria-hidden />Réserve</button>}
        {!video && onCompare && <button type="button" onClick={() => onCompare(item.id)} className={act}><Columns2 size={21} aria-hidden />Comparer</button>}
        {can.remove && <button type="button" onClick={() => setSheet("delete")} className={act}><Trash2 size={21} aria-hidden />Supprimer</button>}
      </nav>

      {sheet && (
        <div className="absolute inset-0 z-10 flex items-end justify-center bg-black/60 sm:items-center" onClick={() => setSheet(null)}>
          <div role="dialog" aria-label={{ info: "Informations", send: "Envoyer", defect: "Créer une réserve", delete: "Supprimer" }[sheet]} onClick={(e) => e.stopPropagation()} className="max-h-[80%] w-full max-w-md space-y-4 overflow-auto rounded-t-3xl bg-paper p-5 pb-[calc(1.25rem+var(--safe-bottom))] text-ink sm:rounded-3xl">
            {sheet === "info" && (
              <>
                <h2 className="text-lg font-semibold">Informations</h2>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm [&_dd]:text-right [&_dd]:font-medium [&_dt]:text-ink-2">
                  <dt>{item.takenAt ? "Prise le" : "Reçue le"}</dt><dd>{day(item.at)} à {hour(item.at)}</dd>
                  <dt>Chantier</dt><dd>{siteName}</dd>
                  {item.author && <><dt>Par</dt><dd>{item.author}</dd></>}
                  {megapixels && <><dt>Qualité</dt><dd>{megapixels}</dd></>}
                  {item.durationS ? <><dt>Durée</dt><dd>{length(item.durationS)}</dd></> : null}
                  <dt>Fichier</dt><dd className="[overflow-wrap:anywhere]">{item.pending ? "Original en cours d'envoi" : `Original gardé, ${weight(item.sizeBytes)}`}</dd>
                </dl>
                {can.write && (
                  <>
                    <label className="block text-sm"><span className="mb-1 block text-xs font-medium text-ink-2">Endroit</span><select key={item.id + item.zoneId} defaultValue={item.zoneId ?? ""} disabled={busy} onChange={(e) => { const z = e.target.value || null; run(() => orLater(() => movePhotosAction(siteId, [item.id], z), "photos_place", [siteId, [item.id], z], "Photo rangée")); }} className="w-full rounded-lg border border-line-2 bg-paper px-3 py-2.5"><option value="">Tout le chantier</option>{zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select></label>
                    <form onSubmit={(e) => { e.preventDefault(); const d = String(new FormData(e.currentTarget).get("d") ?? ""); run(() => orLater(() => captionPhotoAction(item.id, d), "photo_caption", [item.id, d], "Légende d'une photo")); }} className="flex items-end gap-2">
                      <label className="block flex-1 text-sm"><span className="mb-1 block text-xs font-medium text-ink-2">Légende</span><input key={item.id} name="d" defaultValue={item.description ?? ""} maxLength={500} className="w-full rounded-lg border border-line-2 bg-paper px-3 py-2.5" /></label>
                      <button disabled={busy} className="press min-h-11 rounded-lg bg-brand px-4 text-sm font-semibold text-brand-ink">Garder</button>
                    </form>
                  </>
                )}
                <Link href={`/documents/${item.id}`} className="inline-block text-sm font-medium text-accent hover:underline">Ouvrir la fiche, les commentaires et l&apos;historique</Link>
              </>
            )}
            {sheet === "send" && (
              <>
                <h2 className="text-lg font-semibold">Envoyer</h2>
                <ul className="space-y-1">
                  {can.share && <li><button type="button" disabled={busy} onClick={() => run(() => orLater(() => showToClientAction([item.id], item.visibility !== "client"), "photos_client", [[item.id], item.visibility !== "client"], "Photo et espace client"))} className="press flex min-h-14 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-soft"><UserRound size={20} aria-hidden className="shrink-0 text-accent" /><span><b className="block text-[15px] font-semibold">{item.visibility === "client" ? "Retirer de l'espace du client" : "Montrer au client"}</b><span className="text-[13px] text-ink-2">{item.visibility === "client" ? "Le client la voit en ce moment." : "Elle apparaît dans son espace, avec sa date."}</span></span></button></li>}
                  {canShareFiles() && !item.pending && <li><button type="button" disabled={busy} onClick={send} className="press flex min-h-14 w-full items-center gap-3 rounded-xl px-3 text-left hover:bg-soft"><Share2 size={20} aria-hidden className="shrink-0 text-accent" /><span><b className="block text-[15px] font-semibold">{busy ? "Préparation…" : "Partager le fichier"}</b><span className="text-[13px] text-ink-2">Message, email, WhatsApp, en qualité d&apos;origine.</span></span></button></li>}
                  <li><a href={`/api/documents/${item.id}?download=1`} download={item.name} className="press flex min-h-14 w-full items-center gap-3 rounded-xl px-3 hover:bg-soft"><Download size={20} aria-hidden className="shrink-0 text-accent" /><span><b className="block text-[15px] font-semibold">Télécharger l&apos;original</b><span className="text-[13px] text-ink-2">{item.pending ? "L'original arrive, seule la version légère est là." : weight(item.sizeBytes)}</span></span></a></li>
                </ul>
              </>
            )}
            {sheet === "defect" && (
              <>
                <h2 className="text-lg font-semibold">Créer une réserve</h2>
                <ActionForm action={reportDefectAction} offline={{ form: "defect_create", label: "Réserve" }} submit="Créer la réserve" className="space-y-3">
                  <input type="hidden" name="siteId" value={siteId} /><input type="hidden" name="documentId" value={item.id} />{item.zoneId && <input type="hidden" name="zoneId" value={item.zoneId} />}
                  <Field label="Ce qui ne va pas" name="title" required maxLength={200} />
                  <div className="grid grid-cols-2 gap-3">
                    <Select label="Gravité" name="severity" defaultValue="2" options={Object.entries(DEFECT_SEVERITY).map(([value, l]) => ({ value, label: l }))} />
                    <Field label="Avant le" name="dueDate" type="date" />
                  </div>
                </ActionForm>
              </>
            )}
            {sheet === "delete" && (
              <>
                <h2 className="text-lg font-semibold">Supprimer cette {video ? "vidéo" : "photo"} ?</h2>
                <p className="text-sm text-ink-2">Elle disparaît du chantier pour toute l&apos;équipe.</p>
                <div className="grid grid-cols-2 gap-3">
                  <button type="button" onClick={() => setSheet(null)} className="press min-h-12 rounded-xl border border-line-2 text-[15px] font-semibold">Garder</button>
                  <button type="button" disabled={busy} onClick={() => run(() => orLater(() => deletePhotosAction([item.id]), "photos_delete", [[item.id]], "Photo supprimée"))} className="press min-h-12 rounded-xl bg-danger-fill text-[15px] font-semibold text-white">Supprimer</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
