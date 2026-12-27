"use client";
import { useEffect, useRef, useState } from "react";

/** Toutes les pages d'un PDF, lisibles aussi sur téléphone (où un cadre PDF n'affiche souvent que la première). */
export function PdfPages({ url, label }: { url: string; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    let stop = false;
    let close: (() => void) | undefined;
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
      const task = pdfjs.getDocument({ url });
      close = () => void task.destroy();
      const pdf = await task.promise;
      const pages: HTMLCanvasElement[] = [];
      for (let i = 1; i <= pdf.numPages && !stop; i++) {
        const p = await pdf.getPage(i);
        const viewport = p.getViewport({ scale: 1500 / p.getViewport({ scale: 1 }).width });
        const cv = document.createElement("canvas");
        cv.width = viewport.width;
        cv.height = viewport.height;
        cv.className = "block h-auto w-full rounded-lg bg-white";
        cv.setAttribute("role", "img");
        cv.setAttribute("aria-label", `${label}, page ${i} sur ${pdf.numPages}`);
        await p.render({ canvas: cv, viewport }).promise;
        pages.push(cv);
      }
      if (stop) return;
      box.current?.replaceChildren(...pages);
      setState("ready");
    })().catch(() => !stop && setState("error"));
    return () => { stop = true; close?.(); };
  }, [url, label]);
  return (
    <>
      {state !== "ready" && <p className="aspect-[210/297] rounded-lg bg-soft p-4 text-sm">{state === "loading" ? "Ouverture du devis…" : "Le devis ne s'affiche pas ici : ouvrez le PDF avec le bouton du haut."}</p>}
      <div ref={box} className="space-y-3" />
    </>
  );
}
