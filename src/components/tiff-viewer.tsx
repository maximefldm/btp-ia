"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { ToTakeoff, fileBytes, paint } from "./to-takeoff";
import { cubature, elevationAt, pathLength, polygonArea, ramp, selfCrossing, type Grid, type Pt } from "@/lib/survey";

const n2 = (n: number) => n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SIDE = 2400;
type Loaded = { width: number; height: number; sx: number | null; sy: number | null; grid: Grid | null; low: number; high: number };
class Readable extends Error {}

/** Orthophoto ou modèle d'élévation (GeoTIFF) : distances, surfaces et, avec les altitudes, volumes de terre. */
export function TiffViewer({ documentId, name, canTakeoff }: { documentId: string; name: string; canTakeoff: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [closed, setClosed] = useState(false);
  const [pts, setPts] = useState<Pt[]>([]);
  const [level, setLevel] = useState("");
  const [known, setKnown] = useState("");

  useEffect(() => {
    let stop = false;
    (async () => {
      await paint();
      const [{ fromArrayBuffer }, buf] = await Promise.all([import("geotiff"), fileBytes(documentId)]);
      const r = await load(await fromArrayBuffer(buf), canvas.current!);
      if (!stop) setImg(r);
    })().catch((e) => {
      console.error("[tiff]", e);
      if (!stop) setError(e instanceof Readable ? e.message : "Cette image ne s'ouvre pas. Demandez un GeoTIFF standard (RVB ou altitudes).");
    });
    return () => { stop = true; };
  }, [documentId]);

  const value = (s: string) => (s.trim() ? Number(s.replace(",", ".")) : NaN);
  // Sans géoréférencement, une distance connue tracée par la personne donne l'échelle.
  const [scale, setScale] = useState<number | null>(null);
  const sx = img?.sx ?? scale, sy = img?.sy ?? scale;
  const crossed = useMemo(() => closed && pts.length > 3 && selfCrossing(pts), [closed, pts]);
  const area = closed && pts.length > 2 && sx && sy && !crossed ? polygonArea(pts, sx, sy) : null;
  const target = level.trim() && Number.isFinite(value(level)) ? value(level) : undefined;
  const volume = useMemo(() => (img?.grid && area && sx && sy ? cubature(img.grid, pts, sx, sy, target) : null), [img, area, pts, sx, sy, target]);
  const z = img?.grid ? pts.map((p) => elevationAt(img.grid!, p)) : [];
  const heights = z.filter((v): v is number => v != null);
  const unit = img ? Math.max(img.width, img.height) / 160 / zoom : 1;
  const add = (p: Pt) => setPts((l) => [...l, p]);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <div role="group" aria-label="Mesure" className="flex overflow-hidden rounded-md border border-line">
          {([[false, "Distance"], [true, img?.grid ? "Surface et volume" : "Surface"]] as const).map(([k, l]) => <button key={l} type="button" aria-pressed={closed === k} onClick={() => setClosed(k)} className={clsx("px-2.5 py-1.5", closed === k ? "bg-brand text-white" : "bg-paper")}>{l}</button>)}
        </div>
        <button type="button" disabled={!pts.length} onClick={() => setPts((l) => l.slice(0, -1))} className="press rounded-md border border-line px-2.5 py-1.5 disabled:opacity-40">Annuler le point</button>
        <button type="button" disabled={!pts.length} onClick={() => setPts([])} className="press rounded-md border border-line px-2.5 py-1.5 disabled:opacity-40">Effacer</button>
        <select aria-label="Agrandissement" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="rounded-md border border-line px-2 py-1.5">{[1, 2, 4].map((k) => <option key={k} value={k}>{k * 100} %</option>)}</select>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className={clsx("max-h-[70vh] overflow-auto rounded-lg border border-line bg-soft", error && "hidden")}>
        <div className="relative" style={{ width: `${zoom * 100}%` }}>
          <canvas ref={canvas} role="img" aria-label={name} className="block h-auto w-full" />
          {!img && <p role="status" className="p-4 text-sm text-muted">Ouverture du relevé…</p>}
          {img && (
            <svg
              viewBox={`0 0 ${img.width} ${img.height}`}
              className="absolute inset-0 h-full w-full cursor-crosshair"
              tabIndex={0}
              role="application"
              aria-label="Zone de mesure : touchez l'image pour ajouter un point, Retour arrière pour l'annuler"
              onKeyDown={(e) => { if (e.key === "Backspace") { e.preventDefault(); setPts((l) => l.slice(0, -1)); } }}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                add({ x: ((e.clientX - r.left) / r.width) * img.width, y: ((e.clientY - r.top) / r.height) * img.height });
              }}
            >
              {closed && pts.length > 2 ? <polygon points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="#2563eb" fillOpacity={0.18} stroke={crossed ? "#b91c1c" : "#2563eb"} strokeWidth={unit / 2} /> : <polyline points={pts.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#2563eb" strokeWidth={unit / 2} />}
              {pts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={unit} fill="#2563eb" stroke="#fff" strokeWidth={unit / 3} />)}
            </svg>
          )}
        </div>
      </div>
      {img && (
        <div role="status" className="space-y-1 text-sm">
          {!pts.length && <p className="text-muted">Touchez l&apos;image pour placer les points de mesure.</p>}
          {pts.length > 1 && sx && sy && <p>{closed ? "Périmètre" : "Longueur"} : <strong className="tabular-nums">{n2(pathLength(pts, sx, sy, closed))} m</strong>{area != null && <> · Surface : <strong className="tabular-nums">{n2(area)} m²</strong></>}</p>}
          {crossed && <p className="text-danger">Le contour se croise : replacez les points dans l&apos;ordre.</p>}
          {heights.length > 0 && <p>Altitude {heights.length > 1 ? `de ${n2(Math.min(...heights))} à ${n2(Math.max(...heights))} m, dénivelé ${n2(Math.max(...heights) - Math.min(...heights))} m` : `: ${n2(heights[0])} m`}</p>}
          {volume && <p>Au-dessus de la base : <strong className="tabular-nums">{n2(volume.above)} m³</strong> · au-dessous : <strong className="tabular-nums">{n2(volume.below)} m³</strong>{volume.missing > 0.01 && <span className="text-warn"> · {Math.round(volume.missing * 100)} % de la zone sans altitude, non comptée</span>}</p>}
        </div>
      )}
      {img && !img.sx && pts.length === 2 && !closed && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const v = value(known); if (v > 0) setScale(v / Math.max(pathLength(pts, 1, 1), 1e-6)); }}>
          <label className="text-sm"><span className="mb-1 block text-xs text-muted">Longueur réelle de ce trait (m)</span><input inputMode="decimal" value={known} onChange={(e) => setKnown(e.target.value)} className="w-32 rounded-md border border-line px-2 py-1.5" /></label>
          <button className="press rounded-md border border-line px-2.5 py-1.5 text-sm">Fixer l&apos;échelle</button>
        </form>
      )}
      {img && !sx && <p className="text-sm text-warn">Cette image ne contient pas son échelle : tracez une distance connue pour la fixer.</p>}
      {img?.grid && closed && <label className="block text-sm"><span className="mb-1 block text-xs text-muted">Niveau de la base (m), facultatif : sans lui, le terrain naturel est estimé d&apos;après le contour</span><input inputMode="text" value={level} onChange={(e) => setLevel(e.target.value)} placeholder={n2(img.low)} className="w-32 rounded-md border border-line px-2 py-1.5" /></label>}
      {canTakeoff && area != null && (
        <ToTakeoff documentId={documentId} items={[{ label: "Surface mesurée", unit: "m²", quantity: area, source: "Contour tracé sur le relevé de drone" }, ...(volume ? [{ label: "Volume au-dessus de la base", unit: "m³", quantity: volume.above, source: "Cubature sur le relevé de drone" }, { label: "Volume au-dessous de la base", unit: "m³", quantity: volume.below, source: "Cubature sur le relevé de drone" }] : [])].filter((i) => i.quantity >= 0.01)} />
      )}
      {img && <p className="text-xs text-muted">{img.grid ? `Altitudes de ${n2(img.low)} m (bleu) à ${n2(img.high)} m (brun). ` : ""}{img.sx ? `1 pixel affiché = ${(img.sx * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} cm. ` : ""}Mesures indicatives, selon la précision du relevé. Volumes en place, sans foisonnement.</p>}
    </div>
  );
}

async function load(tiff: Awaited<ReturnType<typeof import("geotiff").fromArrayBuffer>>, canvas: HTMLCanvasElement): Promise<Loaded> {
  const full = await tiff.getImage(0);
  const [W, H] = [full.getWidth(), full.getHeight()];
  let image = full;
  // Version réduite déjà présente dans le fichier (GeoTIFF « cloud ») : plus rapide que l'original.
  for (let i = 1; i < (await tiff.getImageCount()); i++) {
    const o = await tiff.getImage(i);
    const same = Math.abs(o.getWidth() / o.getHeight() - W / H) < 0.02 * (W / H) && o.getSamplesPerPixel() === full.getSamplesPerPixel();
    if (same && Math.max(o.getWidth(), o.getHeight()) >= Math.min(1200, Math.max(W, H)) && o.getWidth() < image.getWidth()) image = o;
  }
  if (image.getWidth() * image.getHeight() > 150_000_000) throw new Readable("Image trop grande pour le navigateur. Demandez un export réduit, ou un GeoTIFF avec aperçus (COG).");
  const k = Math.min(1, SIDE / Math.max(image.getWidth(), image.getHeight()));
  const width = Math.max(1, Math.round(image.getWidth() * k)), height = Math.max(1, Math.round(image.getHeight() * k));

  let sx: number | null = null, sy: number | null = null;
  try {
    const [rx, ry] = full.getResolution().map(Math.abs);
    const [ox, oy] = full.getOrigin();
    const keys = full.getGeoKeys();
    let [mx, my] = [1, 1];
    const lat = keys?.GTModelTypeGeoKey === 2 ? oy - (ry * H) / 2 : keys?.ProjectedCSTypeGeoKey === 3857 ? (Math.atan(Math.sinh((oy - (ry * H) / 2) / 6378137)) * 180) / Math.PI : null;
    if (keys?.GTModelTypeGeoKey === 2) [mx, my] = [111320 * Math.cos((lat! * Math.PI) / 180), 110574 + 1120 * Math.sin((lat! * Math.PI) / 180) ** 2];
    // Projection des cartes web : les distances y sont agrandies selon la latitude.
    else if (lat != null) mx = my = Math.cos((lat * Math.PI) / 180);
    if (keys && rx > 0 && ry > 0 && Number.isFinite(ox)) [sx, sy] = [(rx * W * mx) / width, (ry * H * my) / height];
  } catch {
    // Pas de géoréférencement : l'échelle sera demandée.
  }

  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const out = ctx.createImageData(width, height);
  const bits = image.getBitsPerSample(), samples = image.getSamplesPerPixel();
  if (samples >= 3) {
    const px = (await image.readRGB({ width, height, interleave: true })) as unknown as ArrayLike<number>;
    const div = bits > 8 ? 257 : 1;
    const step = px.length / (width * height);
    for (let i = 0; i < width * height; i++) {
      for (let c = 0; c < 3; c++) out.data[i * 4 + c] = px[i * step + c] / div;
      out.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
    return { width, height, sx, sy, grid: null, low: 0, high: 0 };
  }
  const [z] = (await image.readRasters({ width, height, samples: [0] })) as unknown as [ArrayLike<number>];
  const none = image.getGDALNoData();
  const valid = (v: number) => Number.isFinite(v) && v !== none && v > -9000 && v < 9000;
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < z.length; i++) if (valid(z[i])) { if (z[i] < low) low = z[i]; if (z[i] > high) high = z[i]; }
  if (!Number.isFinite(low)) throw new Readable("Ce fichier ne contient aucune altitude lisible.");
  const elevation = bits > 8;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    if (!valid(z[i])) continue;
    if (!elevation) out.data.set([z[i], z[i], z[i], 255], i * 4);
    else {
      // Léger ombrage pour lire le relief.
      const e = x + 1 < width && valid(z[i + 1]) ? z[i + 1] - z[i] : 0, s = y + 1 < height && valid(z[i + width]) ? z[i + width] - z[i] : 0;
      const light = Math.min(1.25, Math.max(0.6, 1 + ((e + s) / (sx ?? 1)) * 0.35));
      const [r, g, b] = ramp((z[i] - low) / Math.max(high - low, 0.01));
      out.data.set([r * light, g * light, b * light, 255], i * 4);
    }
  }
  ctx.putImageData(out, 0, 0);
  return { width, height, sx, sy, grid: elevation ? { width, height, z, valid } : null, low, high };
}
