"use client";
import { useEffect, useRef, useState } from "react";
import { RenderPanel } from "./render-panel";
import type { TakePhoto } from "./three-view";
import type { Eye } from "./scene-file";
import type { DrawingData } from "@/lib/drawing";
import { renderViewAction } from "@/app/_actions/trades";
import { isNative } from "@/lib/native";
import { allItems, allRooms, storeys } from "@/lib/levels";

const button = "press rounded-md border border-line bg-paper px-3 py-1.5 text-sm disabled:opacity-40";
const save = (href: string, name: string) => Object.assign(document.createElement("a"), { href, download: name }).click();

/** Photo de la vue, image réaliste par IA et réalité augmentée. */
export function HouseTools({ photo, eye, data, roomId, name, drawingId, renders, server, evening, onEvening, level, onLevel, walking }: { /** Niveau regardé, ou null pour la maison entière. */ level: number | null; onLevel: (k: number | null) => void; walking: boolean; /** Lampes allumées, nuit dehors. */ evening: boolean; onEvening: (on: boolean) => void; /** Serveur d'images relié. */ server: boolean; photo: TakePhoto; eye: () => Eye | null; data: DrawingData; roomId: string | null; name: string; drawingId: string; renders: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const [panel, setPanel] = useState<"ar" | "server" | null>(null);
  const toggle = (p: "ar" | "server") => setPanel(panel === p ? null : p);
  const act = (what: string, fn: () => Promise<void>) => async () => {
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
    const url = URL.createObjectURL(await photo(matchMedia("(pointer: coarse)").matches ? 2560 : 3840));
    save(url, `${name}.jpg`);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });
  const dream = act("ia", async () => {
    const fd = new FormData();
    fd.set("photo", await photo(1536), "vue.jpg");
    fd.set("drawingId", drawingId);
    const r = await renderViewAction(fd);
    if (r.image) setMade(`data:image/png;base64,${r.image}`);
    else setError(r.error ?? "Image impossible");
  });
  const floors = storeys(data);
  return (
    <>
      {!walking && (
        <select aria-label="Partie de la maison à voir" className={button} value={level ?? "maison"} onChange={(e) => onLevel(e.target.value === "maison" ? null : Number(e.target.value))}>
          <option value="maison">{floors.length > 1 ? "Maison entière" : "Avec le toit"}</option>
          {[...floors].reverse().map((f) => <option key={f.index} value={f.index}>{floors.length > 1 ? f.name : "Sans le toit"}</option>)}
        </select>
      )}
      <div role="group" aria-label="Lumière" className="flex overflow-hidden rounded-md border border-line text-sm">
        {([[false, "Jour"], [true, "Soir"]] as const).map(([on, label]) => <button key={label} type="button" aria-pressed={evening === on} onClick={() => onEvening(on)} className={`press px-3 py-1.5 ${evening === on ? "bg-brand text-white" : "bg-paper"}`}>{label}</button>)}
      </div>
      <button type="button" onClick={shoot} disabled={!!busy} className={button}>{busy === "photo" ? "…" : "Photo"}</button>
      {renders && <button type="button" onClick={dream} disabled={!!busy} className={button}>{busy === "ia" ? "Image en cours…" : "Image réaliste (IA)"}</button>}
      {server && <button type="button" onClick={() => toggle("server")} aria-expanded={panel === "server"} className={button}>Images et film</button>}
      <button type="button" onClick={() => toggle("ar")} aria-expanded={panel === "ar"} className={button}>Voir chez vous</button>
      {error && <p role="alert" className="order-last w-full text-right text-sm text-danger"><span className="inline-block rounded-md bg-paper px-3 py-1.5">{error}</span></p>}
      {panel === "ar" && <Reality data={data} roomId={roomId} />}
      {panel === "server" && <RenderPanel level={level} evening={evening} data={data} eye={eye} drawingId={drawingId} name={name} />}
      {made && (
        <div role="dialog" aria-label="Image réaliste" className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-night/80 p-4 pt-[calc(1rem+var(--safe-top))]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={made} alt={`Image réaliste de ${name}`} className="min-h-0 max-w-full rounded-lg object-contain" />
          <p className="text-xs text-white">Image créée par IA, sans valeur contractuelle.</p>
          <div className="flex gap-2"><button type="button" className={button} onClick={() => save(made, `${name} - image IA.png`)}>Télécharger</button><button type="button" autoFocus className={button} onClick={() => setMade(null)}>Fermer</button></div>
        </div>
      )}
    </>
  );
}

function Reality({ data, roomId }: { data: DrawingData; roomId: string | null }) {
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
    <div className="order-last flex w-full justify-end"><div className="w-72 max-w-full space-y-2 rounded-lg border border-line bg-paper p-3 text-left text-sm">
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
        ? <><img src={qr} alt="Code à scanner avec le téléphone" className="mx-auto h-36 w-36" /><p className="text-xs text-ink-2">Scannez ce code avec votre téléphone : la caméra pose les meubles dans la vraie pièce. Enregistrez d&apos;abord vos modifications.</p></>
        : <p className="text-xs text-ink-2">{isNative() ? "Pas encore disponible dans l'application sur ce téléphone." : "Il faut Safari sur iPhone, ou Chrome sur un téléphone Android compatible."}</p>)}
      {state === "failed" && <p role="alert" className="text-xs text-danger">La caméra ne s&apos;ouvre pas : autorisez-la pour ce site, puis réessayez.</p>}
    </div></div>
  );
}
