"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import example from "@/assets/chantier-3d.webp";
import type { DrawingData } from "@/lib/drawing";
import { startLevel } from "@/lib/levels";
import { PlanThumb } from "./plan-thumb";
import { ThreeView, type View3D } from "./three-view";

const WIDE = "(min-width: 768px)";
const watch = (fn: () => void) => {
  const m = matchMedia(WIDE);
  m.addEventListener("change", fn);
  return () => m.removeEventListener("change", fn);
};

/** Sans vraie carte graphique, la 3D figerait l'accueil plusieurs secondes : le plan reste affiché. */
const quick = () => !!document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });

/** Le vrai plan du chantier, meublé et éclairé. `initial` n'est lu qu'une fois : les rafraîchissements de l'accueil ne reconstruisent pas la vue. */
function LivePlan({ initial, name }: { initial: DrawingData; name: string }) {
  const [data] = useState(initial);
  const build = useCallback(async (v: View3D) => (await import("./house-3d")).buildHouse(v, data, () => null, { evening: !!data.evening, level: startLevel(data) }), [data]);
  // Le plan s'affiche tout de suite ; la 3D attend que la page soit au repos, et s'arrête dès qu'on la quitte.
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    let idle = 0;
    const later = setTimeout(() => { idle = (window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 1)))(() => setCalm(quick()), { timeout: 4000 }); }, 1200);
    return () => { clearTimeout(later); (window.cancelIdleCallback ?? clearTimeout)(idle); };
  }, []);
  if (!calm) return <div className="flex h-full items-center justify-center bg-soft p-10 [&_svg]:h-full"><PlanThumb data={data} /></div>;
  return <ThreeView build={build} keys={false} label={`Vue 3D de ${name}`} className="h-full rounded-none! border-0!" />;
}

/** Grande vue 3D de l'accueil, sur ordinateur seulement : un téléphone ne la télécharge même pas. */
export function Site3D({ plan, name }: { plan?: { id: string; version: number; data: DrawingData }; name: string }) {
  const wide = useSyncExternalStore(watch, () => matchMedia(WIDE).matches, () => false);
  if (!wide) return null;
  if (plan) return <LivePlan key={`${plan.id}-${plan.version}`} initial={plan.data} name={name} />;
  return (
    <>
      <Image src={example} alt="" fill sizes="900px" className="object-cover" />
      <span className="absolute left-4 top-4 rounded-lg bg-night/80 px-3 py-1.5 text-[13px] font-medium text-white">Image d&apos;exemple</span>
    </>
  );
}
