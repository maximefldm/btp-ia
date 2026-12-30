"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RenderPanel } from "./render-panel";
import type { TakePhoto } from "./three-view";
import type { Eye } from "./scene-file";
import type { DrawingData } from "@/lib/drawing";
import { renderViewAction } from "@/app/_actions/trades";
import { canShareFiles, isNative, shareFile } from "@/lib/native";
import { uploadDocumentsAction } from "@/app/_actions/documents";
import { useOverlay } from "./overlay";
import Link from "@/components/link";
import { Camera, Download, FolderPlus, ScanLine, Share2, X } from "lucide-react";
import { allItems, allRooms, storeys } from "@/lib/levels";

const button = "press rounded-md border border-line bg-paper px-3 py-1.5 text-sm disabled:opacity-40";
const save = (href: string, name: string) => Object.assign(document.createElement("a"), { href, download: name }).click();

/** Photo de la vue, image réaliste par IA et réalité augmentée. */
export function HouseTools({ photo, eye, data, roomId, name, drawingId, renders, server, evening, onEvening, level, onLevel, walking, siteId, canWrite }: { /** Chantier du plan, où ranger une photo. */ siteId: string | null; canWrite: boolean; /** Niveau regardé, ou null pour la maison entière. */ level: number | null; onLevel: (k: number | null) => void; walking: boolean; /** Lampes allumées, nuit dehors. */ evening: boolean; onEvening: (on: boolean) => void; /** Serveur d'images relié. */ server: boolean; photo: TakePhoto; eye: () => Eye | null; data: DrawingData; roomId: string | null; name: string; drawingId: string; renders: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<Shot | null>(null);
  const [panel, setPanel] = useState<"ar" | "server" | null>(null);
  const toggle = (p: "ar" | "server") => setPanel(panel === p ? null : p);
  const bar = useRef<HTMLDivElement>(null);
  // « Voir chez vous » se ferme dès qu'on touche autre chose. « Images et film » reste : on tourne la vue pour choisir l'angle.
  useEffect(() => {
    if (!panel) return;
    const out = (e: PointerEvent) => panel === "ar" && !bar.current?.contains(e.target as Node) && setPanel(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setPanel(null);
    window.addEventListener("pointerdown", out, true);
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("pointerdown", out, true); window.removeEventListener("keydown", esc); };
  }, [panel]);
  const act = (what: string, fn: () => Promise<void>) => async () => {
    setPanel(null);
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      console.error("[3d]", e);
      setError("Cela n'a pas fonctionné sur cet appareil : réessayez.");
    }
    setBusy(null);
  };
  const shoot = act("photo", async () => {
    setMade({ image: await photo(matchMedia("(pointer: coarse)").matches ? 2560 : 3840), name: `${name}.jpg` });
  });
  const dream = act("ia", async () => {
    const fd = new FormData();
    fd.set("photo", await photo(1536), "vue.jpg");
    fd.set("drawingId", drawingId);
    const r = await renderViewAction(fd);
    if (r.image) setMade({ image: await (await fetch(`data:image/png;base64,${r.image}`)).blob(), name: `${name} - image IA.png`, ai: true });
    else setError(r.error ?? "Image impossible");
  });
  const floors = storeys(data);
  return (
    <div ref={bar} className="flex flex-wrap items-start justify-end gap-2">
      {!walking && (
        <div role="group" aria-label="Partie de la maison à voir" className="flex max-w-full overflow-x-auto rounded-md border border-line text-sm">
          {[{ k: null as number | null, label: floors.length > 1 ? "Maison entière" : "Avec le toit" }, ...[...floors].reverse().map((f) => ({ k: f.index as number | null, label: floors.length > 1 ? f.name : "Sans le toit" }))].map(({ k, label }) => <button key={label} type="button" aria-pressed={level === k} onClick={() => { setPanel(null); onLevel(k); }} className={`press shrink-0 px-3 py-1.5 ${level === k ? "bg-brand text-white" : "bg-paper"}`}>{label}</button>)}
        </div>
      )}
      <div role="group" aria-label="Lumière" className="flex overflow-hidden rounded-md border border-line text-sm">
        {([[false, "Jour"], [true, "Soir"]] as const).map(([on, label]) => <button key={label} type="button" aria-pressed={evening === on} onClick={() => { setPanel(null); onEvening(on); }} className={`press px-3 py-1.5 ${evening === on ? "bg-brand text-white" : "bg-paper"}`}>{label}</button>)}
      </div>
      <button type="button" onClick={shoot} disabled={!!busy} className={`${button} flex items-center gap-1.5`}><Camera size={15} aria-hidden /><span className="sm:hidden">{busy === "photo" ? "…" : "Photo"}</span><span className="max-sm:hidden">{busy === "photo" ? "Photo en cours…" : "Prendre une photo"}</span></button>
      {renders && <button type="button" onClick={dream} disabled={!!busy} className={button}>{busy === "ia" ? "Image en cours…" : "Image réaliste (IA)"}</button>}
      {server && <button type="button" onClick={() => toggle("server")} aria-expanded={panel === "server"} className={button}>Images et film</button>}
      <button type="button" onClick={() => toggle("ar")} aria-expanded={panel === "ar"} className={button}>Voir chez vous</button>
      {error && <p role="alert" className="order-last w-full text-right text-sm text-danger"><span className="inline-block rounded-md bg-paper px-3 py-1.5">{error}</span></p>}
      {panel === "ar" && <Reality data={data} roomId={roomId} siteId={siteId} canScan={canWrite} onClose={() => setPanel(null)} />}
      {panel === "server" && <RenderPanel level={level} evening={evening} data={data} eye={eye} drawingId={drawingId} name={name} />}
      {made && <ShotView shot={made} siteId={canWrite ? siteId : null} onClose={() => setMade(null)} />}
    </div>
  );
}

interface Shot { image: Blob; name: string; /** Image inventée par l'IA. */ ai?: boolean }

/** L'image prise, à l'écran : rien ne se télécharge tant que la personne ne l'a pas demandé. */
function ShotView({ shot, siteId, onClose }: { shot: Shot; siteId: string | null; onClose: () => void }) {
  useOverlay(onClose);
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<{ busy?: boolean; ok?: string; error?: string }>({});
  useEffect(() => {
    const u = URL.createObjectURL(shot.image);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- adresse créée et libérée avec l'écran
    setUrl(u);
    return () => { setTimeout(() => URL.revokeObjectURL(u), 60_000); };
  }, [shot]);
  const file = async () => {
    setState({ busy: true });
    const fd = new FormData();
    fd.set("siteId", siteId!);
    fd.set("kind", "photo");
    fd.set("files", new File([shot.image], shot.name, { type: shot.image.type }));
    const r = await uploadDocumentsAction(null, fd).catch(() => ({ error: "Envoi impossible : vérifiez la connexion, puis réessayez." }));
    setState(r && "error" in r && r.error ? { error: r.error } : { ok: "Photo ajoutée au chantier" });
  };
  const share = () => shareFile(url!, shot.name, shot.image.size).catch(() => setState({ error: "Partage impossible sur cet appareil." }));
  const action = "press flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium disabled:opacity-60";
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Votre photo" onClick={(e) => e.target === e.currentTarget && onClose()} className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-night/90 p-4 pb-[max(1rem,var(--safe-bottom))] pt-[calc(1rem+var(--safe-top))]">
      <button type="button" aria-label="Fermer" autoFocus onClick={onClose} className="press absolute right-3 top-[calc(0.75rem+var(--safe-top))] rounded-full bg-paper p-2.5 text-ink"><X size={18} aria-hidden /></button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url && <img src={url} alt={shot.name} className="min-h-0 max-w-full rounded-xl object-contain shadow-2xl" />}
      {shot.ai && <p className="text-xs text-white">Image créée par IA, sans valeur contractuelle.</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" disabled={!url} onClick={() => save(url!, shot.name)} className={`${action} bg-brand text-white`}><Download size={16} aria-hidden />Télécharger l&apos;image</button>
        {siteId && <button type="button" disabled={state.busy || !!state.ok} onClick={file} className={`${action} bg-paper text-ink`}><FolderPlus size={16} aria-hidden />{state.busy ? "Ajout…" : state.ok ?? "Ajouter au chantier"}</button>}
        {url && canShareFiles() && <button type="button" onClick={share} className={`${action} bg-paper text-ink`}><Share2 size={16} aria-hidden />Envoyer</button>}
      </div>
      {state.error && <p role="alert" className="rounded-lg bg-paper px-3 py-1.5 text-sm text-danger">{state.error}</p>}
    </div>,
    document.body,
  );
}

function Reality({ data, roomId, siteId, canScan, onClose }: { data: DrawingData; roomId: string | null; siteId: string | null; canScan: boolean; onClose: () => void }) {
  const many = storeys(data).length > 1;
  const full = allRooms(data).filter((r) => allItems(data).some((i) => i.roomId === r.id));
  const [what, setWhat] = useState(full.some((r) => r.id === roomId) ? roomId! : full[0]?.id ?? "");
  const [how, setHow] = useState<"file" | "live" | null | "wait">("wait");
  const [qr, setQr] = useState<string | null>(null);
  const [file, setFile] = useState<{ url: string; of: string } | null>(null);
  const [state, setState] = useState<"busy" | "failed" | null>(null);
  const url = useRef<string | null>(null);
  useEffect(() => {
    let stop = false;
    void import("./ar-model").then((m) => m.arSupport()).then(async (s) => {
      if (stop) return;
      setHow(s);
      if (s || matchMedia("(pointer: coarse)").matches) return;
      const code = await (await import("qrcode")).toDataURL(`${location.origin}${location.pathname}?vue=3d`, { margin: 1, width: 260 });
      if (!stop) setQr(code);
    });
    return () => {
      stop = true;
      if (url.current) URL.revokeObjectURL(url.current);
    };
  }, []);
  const run = async (fn: () => Promise<void>) => {
    setState("busy");
    try {
      await fn();
      setState(null);
    } catch (e) {
      console.error("[ar]", e);
      setState("failed");
    }
  };
  const prepare = () => run(async () => {
    const made = URL.createObjectURL(await (await import("./ar-model")).arFile(data, what || null));
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = made;
    setFile({ url: made, of: what });
  });
  const live = () => run(async () => (await import("./ar-model")).arLive(data, what || null, () => {}));
  return (
    <div className="order-last flex w-full justify-end"><div className="w-72 max-w-full space-y-2 rounded-lg border border-line bg-paper p-3.5 text-left text-sm shadow-xl">
      <div className="flex items-start justify-between gap-2"><p className="font-semibold">Voir ces meubles dans la vraie pièce</p><button type="button" aria-label="Fermer" onClick={onClose} className="press -mr-1 -mt-1 rounded-md p-1.5 text-muted hover:bg-soft"><X size={15} aria-hidden /></button></div>
      <label className="block"><span className="mb-1 block text-xs text-muted">Ce que vous voulez voir</span>
        <select value={what} onChange={(e) => setWhat(e.target.value)} className="w-full rounded-md border border-line bg-paper px-2 py-1.5">
          {full.map((r) => <option key={r.id} value={r.id}>{r.name} : meubles à taille réelle</option>)}
          <option value="">{many ? "Dernier étage ouvert" : "Toute la maison"}, en maquette sur une table</option>
          {data.roof && <option value="toit">Maison avec son toit, en maquette sur une table</option>}
        </select>
      </label>
      {how === "file" && (file?.of === what
        // Quick Look n'ouvre le modèle que si le lien contient une image.
        // eslint-disable-next-line @next/next/no-img-element
        ? <a rel="ar" href={`${file.url}#allowsContentScaling=${what && what !== "toit" ? 0 : 1}`} className={`${button} flex items-center justify-center gap-2`}><img src="/icon.svg" alt="" className="h-4 w-4" />Ouvrir avec la caméra</a>
        : <button type="button" onClick={prepare} disabled={state === "busy"} className={`${button} w-full`}>{state === "busy" ? "Préparation…" : "Préparer"}</button>)}
      {how === "live" && <button type="button" onClick={live} disabled={state === "busy"} className={`${button} w-full`}>{state === "busy" ? "Ouverture…" : "Ouvrir avec la caméra"}</button>}
      {how === null && (qr
        // eslint-disable-next-line @next/next/no-img-element
        ? <><p className="text-ink-2">Cela se passe sur votre téléphone, dans la pièce :</p><img src={qr} alt="Code qui ouvre ce plan sur le téléphone" className="mx-auto h-36 w-36 rounded-lg" /><ol className="list-decimal space-y-0.5 pl-5 text-ink-2"><li>Ouvrez l&apos;appareil photo du téléphone.</li><li>Visez ce code, touchez le lien.</li><li>La caméra pose les meubles devant vous.</li></ol><p className="text-xs text-muted">Enregistrez d&apos;abord vos modifications.</p></>
        : <p className="text-xs text-ink-2">{isNative() ? "Pas encore disponible dans l'application sur ce téléphone." : "Il faut Safari sur iPhone, ou Chrome sur un téléphone Android compatible."}</p>)}
      {state === "failed" && <p role="alert" className="text-xs text-danger">La caméra ne s&apos;ouvre pas : autorisez-la pour ce site, puis réessayez.</p>}
      {canScan && <Link href={`/scanner/piece${siteId ? `?siteId=${siteId}` : ""}`} className="press flex items-center justify-center gap-2 rounded-lg bg-brand px-3 py-2 font-medium text-white"><ScanLine size={16} aria-hidden />Scanner une vraie pièce</Link>}
    </div></div>
  );
}
