"use client";
import { useEffect, useRef, useState } from "react";
import type * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export interface View3D {
  THREE: typeof THREE;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  canvas: HTMLCanvasElement;
  /** Redessine : rien ne tourne en boucle, la batterie du téléphone est préservée. */
  draw: () => void;
  /** Cadre tout l'objet. */
  fit: (box: THREE.Box3) => void;
}

/**
 * Vue 3D (axe Y vers le haut). `build` remplit la scène et peut rendre une fonction de nettoyage.
 * La bibliothèque n'est chargée qu'à l'ouverture d'une vue 3D. `build` doit être stable (useCallback).
 */
export function ThreeView({ build, label, className = "h-[60vh]" }: { build: (v: View3D) => void | (() => void) | Promise<void | (() => void)>; label: string; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    let clean = () => {};
    (async () => {
      const [three, { OrbitControls }] = await Promise.all([import("three"), import("three/examples/jsm/controls/OrbitControls.js")]);
      const el = host.current;
      if (stop || !el) return;
      const renderer = new three.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      const canvas = renderer.domElement;
      canvas.className = "block h-full w-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-accent";
      canvas.tabIndex = 0;
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", label);
      el.append(canvas);
      const scene = new three.Scene();
      scene.background = new three.Color("#f5f5f7");
      scene.add(new three.HemisphereLight("#ffffff", "#9a9aa2", 2.2));
      const sun = new three.DirectionalLight("#ffffff", 1.6);
      sun.position.set(0.6, 1, 0.4);
      scene.add(sun);
      const camera = new three.PerspectiveCamera(45, 1, 0.05, 5000);
      const controls = new OrbitControls(camera, canvas);
      controls.listenToKeyEvents(canvas);
      let queued = 0;
      const draw = () => {
        if (!queued) queued = requestAnimationFrame(() => {
          queued = 0;
          renderer.render(scene, camera);
        });
      };
      controls.addEventListener("change", draw);
      const size = new ResizeObserver(() => {
        const { clientWidth: w, clientHeight: h } = el;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        draw();
      });
      size.observe(el);
      const fit = (box: THREE.Box3) => {
        const ball = box.getBoundingSphere(new three.Sphere());
        const far = Math.max(ball.radius, 0.5) / Math.sin((camera.fov * Math.PI) / 360) / Math.min(camera.aspect, 1);
        controls.target.copy(ball.center);
        camera.position.copy(ball.center).add(new three.Vector3(0.55, 0.75, 0.8).normalize().multiplyScalar(far));
        camera.near = far / 1000;
        camera.far = far * 20;
        camera.updateProjectionMatrix();
        controls.update();
        draw();
      };
      const base = () => {
        cancelAnimationFrame(queued);
        size.disconnect();
        controls.dispose();
        scene.traverse((o) => {
          const m = o as THREE.Mesh;
          m.geometry?.dispose();
          for (const x of [m.material].flat()) x?.dispose();
        });
        renderer.dispose();
        // Les navigateurs limitent le nombre de contextes 3D ouverts : celui-ci est rendu tout de suite.
        renderer.forceContextLoss();
        canvas.remove();
      };
      clean = base;
      const undo = await build({ THREE: three, scene, camera, controls, canvas, draw, fit });
      const all = () => {
        undo?.();
        base();
      };
      if (stop) all();
      else clean = all;
      draw();
    })().catch((e) => {
      console.error("[3d]", e);
      if (!stop) setError(e instanceof UserError ? e.message : "La vue 3D ne s'affiche pas sur cet appareil.");
      clean();
      clean = () => {};
    });
    return () => {
      stop = true;
      clean();
      clean = () => {};
    };
  }, [build, label]);
  return (
    <div className={`relative overflow-hidden rounded-lg border border-line bg-soft ${className}`}>
      <div ref={host} className="absolute inset-0" />
      {error && <p role="alert" className="absolute inset-0 flex items-center justify-center bg-soft p-4 text-center text-sm text-danger">{error}</p>}
    </div>
  );
}

/** Message destiné à la personne (les autres erreurs restent dans la console). */
export class UserError extends Error {}
