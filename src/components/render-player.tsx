"use client";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { ModelCredit } from "./model-credit";
import { RENDERS, type RenderKind, type RenderStop } from "@/lib/renders";

/** Montre une image, une visite 360° ou un film calculé par le serveur d'images. */
export function RenderPlayer({ kind, files, stops, base }: { kind: RenderKind; files: string[]; stops: RenderStop[]; base: string }) {
  const src = (name: string) => `${base}/${name}`, label = RENDERS[kind].label;
  return (
    <figure className="space-y-2">
      {kind === "photo" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src("image.jpg")} alt={label} className="mx-auto max-h-[78vh] rounded-lg" />
      )}
      {kind === "film" && <video src={src("film.mp4")} poster={files.includes("affiche.jpg") ? src("affiche.jpg") : undefined} controls playsInline preload="metadata" className="mx-auto max-h-[78vh] w-full rounded-lg bg-night" />}
      {kind === "visit" && <Panorama stops={stops.filter((_, i) => files.includes(`piece-${i}.jpg`))} src={(i) => src(files.filter((f) => f.startsWith("piece-")).sort((a, b) => parseInt(a.slice(6)) - parseInt(b.slice(6)))[i])} />}
      <figcaption className="text-xs text-muted">Image de synthèse d&apos;un projet, sans valeur contractuelle. <ModelCredit /></figcaption>
    </figure>
  );
}

interface Look { yaw: number; pitch: number; fov: number }

/** Regarder tout autour de soi, pièce par pièce. Rien ne tourne en boucle : l'image n'est redessinée qu'au mouvement. */
function Panorama({ stops, src }: { stops: RenderStop[]; src: (i: number) => string }) {
  const [at, setAt] = useState(0), [state, setState] = useState<"busy" | "ready" | "failed">("busy");
  const box = useRef<HTMLDivElement>(null), look = useRef<Look>({ yaw: 0, pitch: 0, fov: 70 }), show = useRef<(url: string) => void>(null), redraw = useRef(() => {});
  const url = stops.length ? src(at) : null;
  useEffect(() => {
    const el = box.current!;
    let gone = false, clean = () => {};
    void import("three").then((T) => {
      if (gone) return;
      const renderer = new T.WebGLRenderer({ antialias: true }), scene = new T.Scene(), camera = new T.PerspectiveCamera(70, 1, 0.1, 50);
      camera.rotation.order = "YXZ";
      const matter = new T.MeshBasicMaterial(), ball = new T.Mesh(new T.SphereGeometry(10, 96, 48).scale(-1, 1, 1), matter);
      // Le centre de l'image regarde vers le nord du plan.
      ball.rotation.y = -Math.PI / 2;
      ball.visible = false;
      scene.add(ball);
      renderer.domElement.className = "block h-full w-full";
      el.append(renderer.domElement);
      const draw = () => {
        const { yaw, pitch, fov } = look.current;
        camera.rotation.set(pitch, yaw, 0);
        // Sur un écran étroit, on garde un champ large en largeur.
        camera.fov = camera.aspect < 1 ? fov * 1.15 : fov;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
      };
      redraw.current = draw;
      const size = new ResizeObserver(() => {
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        renderer.setSize(el.clientWidth, el.clientHeight, false);
        camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
        draw();
      });
      size.observe(el);
      let wanted = "";
      show.current = (next) => {
        wanted = next;
        setState("busy");
        new T.TextureLoader().load(next, (t) => {
          if (gone || wanted !== next) return t.dispose();
          t.colorSpace = T.SRGBColorSpace;
          t.anisotropy = 8;
          matter.map?.dispose();
          matter.map = t;
          matter.needsUpdate = true;
          ball.visible = true;
          setState("ready");
          draw();
        }, undefined, () => !gone && wanted === next && setState("failed"));
      };
      if (el.dataset.url) show.current(el.dataset.url);
      clean = () => {
        size.disconnect();
        matter.map?.dispose();
        matter.dispose();
        ball.geometry.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    }).catch(() => !gone && setState("failed"));
    return () => { gone = true; clean(); };
  }, []);
  const first = stops[at]?.yaw ?? 0;
  useEffect(() => {
    look.current = { yaw: first, pitch: -0.05, fov: 70 };
    if (url) show.current?.(url);
  }, [url, first]);

  const turn = (dx: number, dy: number) => {
    const l = look.current;
    l.yaw += dx;
    l.pitch = Math.max(-1.4, Math.min(1.4, l.pitch + dy));
    redraw.current();
  };
  const zoom = (k: number) => {
    look.current.fov = Math.max(30, Math.min(85, look.current.fov * k));
    redraw.current();
  };
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  if (!stops.length) return <p className="text-sm text-muted">Aucune pièce à montrer.</p>;
  return (
    <div className="space-y-2">
      <div
        ref={box}
        data-url={url}
        tabIndex={0}
        role="application"
        aria-label={`${stops[at].name}, vue à 360 degrés. Glissez ou utilisez les flèches pour regarder autour de vous.`}
        className="relative h-[70vh] cursor-grab touch-none select-none overflow-hidden rounded-lg bg-night active:cursor-grabbing"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }}
        onPointerMove={(e) => {
          const f = fingers.current, p = f.get(e.pointerId);
          if (!p) return;
          const other = [...f].find(([id]) => id !== e.pointerId)?.[1];
          if (other) zoom(Math.hypot(p.x - other.x, p.y - other.y) / Math.max(20, Math.hypot(e.clientX - other.x, e.clientY - other.y)));
          else {
            const k = (look.current.fov * Math.PI) / 180 / e.currentTarget.clientHeight;
            turn((e.clientX - p.x) * k, (e.clientY - p.y) * k);
          }
          f.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerUp={(e) => fingers.current.delete(e.pointerId)}
        onPointerCancel={(e) => fingers.current.delete(e.pointerId)}
        onKeyDown={(e) => {
          const step = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key];
          if (step) turn(step[0], step[1]);
          else if (e.key === "+") zoom(0.9);
          else if (e.key === "-") zoom(1.1);
          else return;
          e.preventDefault();
        }}
      >
        {state !== "ready" && <p role="status" className="absolute inset-0 flex items-center justify-center text-sm text-white">{state === "busy" ? "Chargement…" : "Image indisponible, réessayez plus tard."}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {stops.map((s, i) => <button key={i} type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={clsx("press rounded-md border px-3 py-1.5 text-sm", i === at ? "border-brand bg-brand text-white" : "border-line bg-paper")}>{s.name}</button>)}
        <span className="ml-auto flex gap-2">
          {[["Rapprocher", "+", 0.85], ["Éloigner", "−", 1.18]].map(([l, t, k]) => <button key={l} type="button" aria-label={String(l)} onClick={() => zoom(Number(k))} className="press rounded-md border border-line bg-paper px-3 py-1.5 text-sm">{t}</button>)}
        </span>
      </div>
    </div>
  );
}
