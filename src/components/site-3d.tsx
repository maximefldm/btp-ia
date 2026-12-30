"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import example from "@/assets/chantier-3d.webp";
import type { DrawingData } from "@/lib/drawing";
import { startLevel } from "@/lib/levels";
import { Rotate3d } from "lucide-react";
import { PlanThumb } from "./plan-thumb";
import { ThreeView, type TakePhoto, type View3D } from "./three-view";

const WIDE = "(min-width: 768px)";
const watch = (fn: () => void) => {
  const m = matchMedia(WIDE);
  m.addEventListener("change", fn);
  return () => m.removeEventListener("change", fn);
};

/** Le vrai plan du chantier, meublé et éclairé. `initial` n'est lu qu'une fois : les rafraîchissements de l'accueil ne reconstruisent pas la vue. */
function LivePlan({ initial, name, keys, onReady }: { initial: DrawingData; name: string; /** Les flèches du clavier tournent la maison, sans avoir à la toucher. */ keys: boolean; onReady: (url: string) => void }) {
  const [data] = useState(initial);
  const build = useCallback(async (v: View3D) => (await import("./house-3d")).buildHouse(v, data, () => null, { evening: !!data.evening, level: startLevel(data) }), [data]);
  return <ThreeView build={build} keys={keys} label={`Vue 3D de ${name}`} className="h-full rounded-none! border-0!" tools={(photo) => <Keep photo={photo} onReady={onReady} />} />;
}

/** Garde une image de la maison une fois la vue prête. */
function Keep({ photo, onReady }: { photo: TakePhoto; onReady: (url: string) => void }) {
  const last = useRef({ photo, onReady });
  useEffect(() => {
    // Laisse le temps aux textures d'arriver.
    const t = setTimeout(async () => {
      const blob = await last.current.photo(1100).catch(() => null);
      if (!blob) return;
      const r = new FileReader();
      r.onload = () => last.current.onReady(String(r.result));
      r.readAsDataURL(blob);
    }, 2500);
    return () => clearTimeout(t);
  }, []);
  return null;
}

const KEY = "btp-maison";
/** Une seule image gardée, celle de la dernière maison affichée. */
const kept = (tag: string) => { try { const k = JSON.parse(localStorage.getItem(KEY) ?? "null"); return k?.tag === tag ? (k.url as string) : null; } catch { return null; } };

/**
 * Ouvrir une maison en 3D occupe l'ordinateur plusieurs secondes : un clic dans le menu attendait la fin.
 * L'accueil montre donc l'image de la dernière fois, tout de suite. La 3D s'ouvre quand on la demande,
 * et seule la toute première image se prépare d'elle-même, une fois la page au repos.
 */
function Plan3D({ plan, name }: { plan: { id: string; version: number; data: DrawingData }; name: string }) {
  const [tag] = useState(() => `${plan.id}-${plan.version}-${document.documentElement.dataset.theme ?? ""}`);
  const [image] = useState(() => kept(tag));
  const [live, setLive] = useState<"asked" | "alone" | null>(null);
  useEffect(() => {
    if (image || live) return;
    // Chaque geste repousse le départ : la page reste libre tant que la personne s'en sert.
    let t = setTimeout(() => setLive("alone"), 4000);
    const wait = () => { clearTimeout(t); t = setTimeout(() => setLive("alone"), 4000); };
    const on = ["pointermove", "pointerdown", "keydown", "wheel"] as const;
    on.forEach((e) => window.addEventListener(e, wait, { passive: true }));
    return () => { clearTimeout(t); on.forEach((e) => window.removeEventListener(e, wait)); };
  }, [image, live]);
  if (live) return <LivePlan initial={plan.data} name={name} keys={live === "asked"} onReady={(url) => { try { localStorage.setItem(KEY, JSON.stringify({ tag, url })); } catch {} }} />;
  return (
    <button type="button" onClick={() => setLive("asked")} aria-label={`Ouvrir ${name} en 3D`} className="group absolute inset-0 block h-full w-full">
      {/* eslint-disable-next-line @next/next/no-img-element -- image gardée dans ce navigateur */}
      {image ? <img src={image} alt="" className="h-full w-full object-cover" /> : <span className="flex h-full items-center justify-center bg-soft p-10 pb-20 [&_svg]:h-full"><PlanThumb data={plan.data} /></span>}
      <span className="press absolute bottom-4 left-1/2 inline-flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full bg-night/80 px-5 py-3 text-[15px] font-semibold text-white group-hover:bg-night"><Rotate3d size={20} aria-hidden />Faire tourner la maison</span>
    </button>
  );
}

/** Grande vue 3D de l'accueil, sur ordinateur seulement : un téléphone ne la télécharge même pas. */
export function Site3D({ plan, name }: { plan?: { id: string; version: number; data: DrawingData }; name: string }) {
  const wide = useSyncExternalStore(watch, () => matchMedia(WIDE).matches, () => false);
  if (!wide) return null;
  if (plan) return <Plan3D key={`${plan.id}-${plan.version}`} plan={plan} name={name} />;
  return (
    <>
      <Image src={example} alt="" fill sizes="900px" className="object-cover" />
      <span className="absolute left-4 top-4 rounded-lg bg-night/80 px-3 py-1.5 text-[13px] font-medium text-white">Image d&apos;exemple</span>
    </>
  );
}
