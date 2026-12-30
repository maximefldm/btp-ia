"use client";
import { useEffect, useRef, useState } from "react";
import type * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Eye } from "./scene-file";
import { EYE, WalkWorld, type Walk } from "@/lib/walk";

export interface View3D {
  THREE: typeof THREE;
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  /** Remplace l'éclairage par défaut. `set` règle la scène, à pied ou vue d'ensemble. */
  ownLight: (set: (walking: boolean) => void) => void;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  canvas: HTMLCanvasElement;
  /** Redessine : rien ne tourne en boucle, la batterie du téléphone est préservée. */
  draw: () => void;
  /** Cadre tout l'objet. `from` : direction de la caméra, cadrage au plus près. */
  fit: (box: THREE.Box3, from?: [number, number, number]) => void;
  /** Propose la visite à pied. `enter` prépare la scène et rend le volume à parcourir, `leave` la remet en l'état. */
  offerWalk: (w: { enter: () => Walk | null; leave: () => void }) => void;
  /** Petit texte d'état sur l'image (calcul en cours), null pour l'enlever. */
  note: (text: string | null) => void;
  /** Vrai une fois la vue fermée. */
  closed: () => boolean;
  /** À attendre entre deux morceaux d'un long calcul : la page répond aux clics. S'arrête là si la vue a été fermée. */
  breathe: () => Promise<void>;
}

/** Vue fermée pendant sa préparation. */
class Closed extends Error {}
/** Touches laissées aux champs, aux listes et aux fenêtres ouvertes. */
const elsewhere = (e: KeyboardEvent) => e.ctrlKey || e.metaKey || e.altKey || !!(e.target as Element | null)?.closest?.("input,select,textarea,[contenteditable],[role=dialog],[role=listbox],[role=menu],dialog");

/** Image de la vue actuelle, bien plus fine que l'écran. */
export type TakePhoto = (width: number) => Promise<Blob>;

/** Fond de la vue d'ensemble, selon le mode sombre ou clair. */
export const backdrop = () => (document.documentElement.dataset.theme === "light" ? "#f0f0f4" : "#0b1122");
const SPEED = 1.7; // mètres par seconde
const TURN = 1.6; // radians par seconde
const button = "press rounded-md border border-line bg-paper px-3 py-1.5 text-sm";

/**
 * Vue 3D (axe Y vers le haut). `build` remplit la scène et peut rendre une fonction de nettoyage.
 * La bibliothèque n'est chargée qu'à l'ouverture d'une vue 3D. `build` doit être stable (useCallback).
 */
export function ThreeView({ build, label, className = "h-[60vh]", tools, keys = true }: { /** Les flèches du clavier tournent la vue sans qu'il faille d'abord la toucher. À éteindre si la page a autre chose à faire défiler. */ keys?: boolean; /** Boutons ajoutés sur la vue. */ tools?: (photo: TakePhoto, eye: () => Eye | null, walking: boolean) => React.ReactNode; build: (v: View3D) => void | (() => void) | Promise<void | (() => void)>; label: string; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const stick = useRef({ x: 0, y: 0 });
  const walk = useRef<{ start: () => boolean; stop: () => void; go: () => void } | null>(null);
  const shoot = useRef<TakePhoto | null>(null);
  const eye = useRef<(() => Eye) | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [canWalk, setCanWalk] = useState(false);
  const [walking, setWalking] = useState(false);
  const [place, setPlace] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  const [note, setNote] = useState<string | null>(null);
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
      scene.background = new three.Color(backdrop());
      const sky = new three.HemisphereLight("#ffffff", "#9a9aa2", 2.2);
      scene.add(sky);
      const sun = new three.DirectionalLight("#ffffff", 1.6);
      sun.position.set(0.6, 1, 0.4);
      scene.add(sun);
      const camera = new three.PerspectiveCamera(45, 1, 0.05, 5000);
      // Pendant la visite : lumière douce venant du sol et de la personne, sinon plafonds et murs opposés au soleil sont sombres.
      const lamp = new three.DirectionalLight("#ffffff", 0);
      lamp.position.set(0.3, 0.2, 1);
      camera.add(lamp, lamp.target);
      lamp.target.position.set(0, 0, -1);
      scene.add(camera);
      let light = (foot: boolean) => {
        sky.groundColor.set(foot ? "#d9d6d0" : "#9a9aa2");
        sun.intensity = foot ? 0.7 : 1.6;
        lamp.intensity = foot ? 0.9 : 0;
      };
      const ownLight: View3D["ownLight"] = (set) => {
        scene.remove(sky, sun);
        camera.remove(lamp, lamp.target);
        light = set;
        light(false);
      };
      const controls = new OrbitControls(camera, canvas);
      let queued = 0;
      // Rien n'est dessiné avant la fin de la préparation : une première image incomplète bloquerait la page.
      let live = false;
      let onFoot = false;
      const lens = () => {
        // À pied : angle proche du regard, élargi sur un téléphone tenu debout.
        camera.fov = !onFoot ? 45 : camera.aspect < 1 ? 78 : 62;
        camera.updateProjectionMatrix();
      };
      const draw = () => {
        if (live && !queued) queued = requestAnimationFrame(() => {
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
        lens();
        draw();
      });
      size.observe(el);
      const fit: View3D["fit"] = (box, from) => {
        // Le cadre peut ne pas être encore mesuré : sans cela, l'objet dépasse sur un écran étroit.
        if (el.clientWidth && el.clientHeight) camera.aspect = el.clientWidth / el.clientHeight;
        const ball = box.getBoundingSphere(new three.Sphere());
        let far = Math.max(ball.radius, 0.5) / Math.sin((camera.fov * Math.PI) / 360) / Math.min(camera.aspect, 1);
        const way = new three.Vector3(...(from ?? [0.55, 0.75, 0.8])).normalize();
        controls.target.copy(ball.center);
        camera.position.copy(ball.center).addScaledVector(way, far);
        if (from) {
          // Rapproche jusqu'à ce que le coin le plus à l'extérieur touche presque le bord.
          camera.updateProjectionMatrix();
          for (let i = 0; i < 6; i++) {
            camera.lookAt(ball.center);
            camera.updateMatrixWorld();
            let edge = 0;
            for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
              const p = new three.Vector3(x, y, z).project(camera);
              edge = Math.max(edge, Math.abs(p.x), Math.abs(p.y));
            }
            far *= edge / 0.92;
            camera.position.copy(ball.center).addScaledVector(way, far);
          }
        }
        camera.near = far / 1000;
        camera.far = far * 20;
        camera.updateProjectionMatrix();
        controls.update();
        draw();
      };
      eye.current = () => {
        const p = camera.getWorldPosition(new three.Vector3()), to = camera.getWorldDirection(new three.Vector3()).multiplyScalar(2).add(p);
        return { position: p.toArray(), look: to.toArray(), fov: camera.fov, aspect: camera.aspect, inside: onFoot };
      };
      shoot.current = async (width) => {
        const { clientWidth: w, clientHeight: h } = canvas, gl = renderer.getContext(), max = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number, 8192);
        renderer.setPixelRatio(Math.min(width / w, max / w, max / h));
        renderer.setSize(w, h, false);
        renderer.render(scene, camera);
        const image = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.93));
        if (!stop) {
          renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
          renderer.setSize(el.clientWidth, el.clientHeight, false);
          draw();
        }
        if (!image) throw new Error("photo");
        return image;
      };
      // Vue d'ensemble : flèches pour tourner autour, plus et moins pour s'approcher.
      const held = new Set<string>();
      let spin = 0, spun = 0;
      const turn = (now: number) => {
        spin = 0;
        const dt = Math.min((now - spun) / 1000, 0.05), on = (...k: string[]) => Number(k.some((x) => held.has(x)));
        spun = now;
        const at = new three.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
        at.theta += (on("ArrowRight") - on("ArrowLeft")) * TURN * dt;
        at.phi = Math.min(controls.maxPolarAngle, Math.max(Math.max(controls.minPolarAngle, 0.05), at.phi + (on("ArrowDown") - on("ArrowUp")) * 0.9 * dt));
        at.radius *= 1 + (on("-") - on("+")) * 1.1 * dt;
        camera.position.setFromSpherical(at).add(controls.target);
        controls.update();
        draw();
        if (held.size) spin = requestAnimationFrame(turn);
      };
      const inView = () => { const r = canvas.getBoundingClientRect(); return Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) > Math.min(r.height, innerHeight) * 0.6; };
      const orbitDown = (e: KeyboardEvent) => {
        const name = e.key === "+" || e.key === "-" ? e.key : e.code;
        if (!live || onFoot || e.defaultPrevented || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "+", "-"].includes(name) || elsewhere(e)) return;
        if (document.activeElement !== canvas && !(keys && inView())) return;
        e.preventDefault();
        held.add(name);
        if (!spin) { spun = performance.now(); spin = requestAnimationFrame(turn); }
      };
      const orbitUp = (e: KeyboardEvent) => { held.delete(e.code); held.delete("+"); held.delete("-"); };
      const orbitHalt = () => held.clear();
      window.addEventListener("keydown", orbitDown);
      window.addEventListener("keyup", orbitUp);
      window.addEventListener("blur", orbitHalt);
      const undoWalk: (() => void)[] = [];
      const offerWalk: View3D["offerWalk"] = ({ enter, leave }) => {
        let world: WalkWorld, spot: Walk["start"], eye = 0, yaw = 0, pitch = 0, where: Walk["where"], loop = 0, last = 0;
        let before: { position: THREE.Vector3; near: number; far: number } | null = null;
        const keys = new Set<string>();
        const look = () => {
          camera.position.set(spot.x, eye + EYE, spot.z);
          camera.rotation.set(pitch, yaw, 0, "YXZ");
          draw();
        };
        const step = (now: number) => {
          loop = 0;
          const dt = Math.min((now - last) / 1000, 0.1);
          last = now;
          const on = (...k: string[]) => Number(k.some((x) => keys.has(x)));
          // Touches physiques : ZQSD sur un clavier français, WASD ailleurs.
          let ahead = on("ArrowUp", "KeyW") - on("ArrowDown", "KeyS") - stick.current.y, side = on("KeyD") - on("KeyA") + stick.current.x;
          yaw += (on("ArrowLeft") - on("ArrowRight")) * TURN * dt;
          const n = Math.max(1, Math.hypot(ahead, side));
          ahead *= (SPEED * dt) / n;
          side *= (SPEED * dt) / n;
          if (ahead || side) {
            spot = world.move(spot, -Math.sin(yaw) * ahead + Math.cos(yaw) * side, -Math.cos(yaw) * ahead - Math.sin(yaw) * side);
            setPlace(where?.(spot.x, spot.z, spot.y) ?? null);
          }
          eye += (spot.y - eye) * Math.min(1, dt * 10);
          if (Math.abs(spot.y - eye) < 0.002) eye = spot.y;
          look();
          // La boucle s'arrête dès que la personne ne bouge plus.
          if (keys.size || stick.current.x || stick.current.y || eye !== spot.y) loop = requestAnimationFrame(step);
        };
        const go = () => {
          if (!onFoot || loop) return;
          last = performance.now();
          loop = requestAnimationFrame(step);
        };
        const MOVES = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD"];
        const down = (e: KeyboardEvent) => {
          if (!onFoot || !MOVES.includes(e.code) || elsewhere(e)) return;
          e.preventDefault();
          keys.add(e.code);
          go();
        };
        const up = (e: KeyboardEvent) => keys.delete(e.code);
        const halt = () => keys.clear();
        let finger: { id: number; x: number; y: number } | null = null;
        const press = (e: PointerEvent) => {
          if (!onFoot || finger) return;
          finger = { id: e.pointerId, x: e.clientX, y: e.clientY };
          canvas.setPointerCapture(e.pointerId);
        };
        const drag = (e: PointerEvent) => {
          if (!onFoot || finger?.id !== e.pointerId) return;
          // On tire l'image, comme sur une vue de rue.
          const k = ((camera.fov * Math.PI) / 180 / canvas.clientHeight) * 1.3;
          yaw += (e.clientX - finger.x) * k;
          pitch = Math.max(-1.3, Math.min(1.3, pitch + (e.clientY - finger.y) * k));
          finger = { id: e.pointerId, x: e.clientX, y: e.clientY };
          look();
        };
        const release = (e: PointerEvent) => { if (finger?.id === e.pointerId) finger = null; };
        window.addEventListener("keydown", down);
        window.addEventListener("keyup", up);
        window.addEventListener("blur", halt);
        canvas.addEventListener("blur", halt);
        canvas.addEventListener("pointerdown", press);
        canvas.addEventListener("pointermove", drag);
        canvas.addEventListener("pointerup", release);
        canvas.addEventListener("pointercancel", release);
        walk.current = {
          go,
          start: () => {
            const w = enter();
            if (!w) return false;
            world = new WalkWorld(w.triangles, w.ground);
            ({ start: spot, yaw, where } = w);
            eye = spot.y;
            pitch = w.pitch ?? 0;
            onFoot = true;
            before = { position: camera.position.clone(), near: camera.near, far: camera.far };
            controls.enabled = false;
            light(true);
            camera.near = 0.05;
            camera.far = 1000;
            lens();
            setPlace(where?.(spot.x, spot.z, spot.y) ?? null);
            look();
            canvas.focus({ preventScroll: true });
            return true;
          },
          stop: () => {
            if (!onFoot || !before) return;
            onFoot = false;
            cancelAnimationFrame(loop);
            loop = 0;
            keys.clear();
            finger = null;
            leave();
            light(false);
            camera.position.copy(before.position);
            camera.near = before.near;
            camera.far = before.far;
            lens();
            controls.enabled = true;
            controls.update();
            draw();
          },
        };
        undoWalk.push(() => {
          cancelAnimationFrame(loop);
          window.removeEventListener("keydown", down);
          window.removeEventListener("keyup", up);
          window.removeEventListener("blur", halt);
          walk.current = null;
          setCanWalk(false);
          setWalking(false);
          setFull(false);
        });
        setCanWalk(true);
      };
      const base = () => {
        undoWalk.forEach((f) => f());
        cancelAnimationFrame(queued);
        cancelAnimationFrame(spin);
        window.removeEventListener("keydown", orbitDown);
        window.removeEventListener("keyup", orbitUp);
        window.removeEventListener("blur", orbitHalt);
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
      const breathe = async () => {
        await new Promise<void>((next) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); next(); }; c.port2.postMessage(0); });
        if (stop) throw new Closed();
      };
      const undo = await build({ breathe, THREE: three, scene, renderer, ownLight, camera, controls, canvas, draw, fit, offerWalk, note: (t) => { if (!stop) setNote(t); }, closed: () => stop });
      const all = () => {
        undo?.();
        base();
      };
      if (stop) return all();
      clean = all;
      // Photos des matières puis effets envoyés un par un à la carte graphique, avant la première image.
      const photos = new Set<THREE.Texture>();
      scene.traverse((o) => { for (const m of [(o as THREE.Mesh).material].flat()) for (const t of Object.values(m ?? {})) if (t instanceof three.Texture && t.image && !t.isRenderTargetTexture) photos.add(t); });
      for (const t of photos) { renderer.initTexture(t); await breathe(); }
      await renderer.compileAsync(scene, camera);
      await breathe();
      live = true;
      draw();
      setReady(true);
    })().catch((e) => {
      if (e instanceof Closed) return clean();
      console.error("[3d]", e);
      if (!stop) setError(e instanceof UserError ? e.message : "La vue 3D ne s'affiche pas sur cet appareil.");
      clean();
      clean = () => {};
    });
    return () => {
      stop = true;
      shoot.current = eye.current = null;
      setReady(false);
      clean();
      clean = () => {};
    };
  }, [build, label, keys]);

  const enter = () => {
    if (!walk.current?.start()) return setError("Cette maquette n'a pas d'endroit où marcher.");
    setWalking(true);
    // Sur un téléphone, la visite prend tout l'écran.
    if (matchMedia("(max-width: 640px)").matches) setFull(true);
  };
  const leave = () => {
    stick.current = { x: 0, y: 0 };
    walk.current?.stop();
    setWalking(false);
    setFull(false);
  };
  return (
    <div
      onKeyDown={(e) => { if (e.key === "Escape" && walking) leave(); }}
      className={full ? "fixed inset-0 z-50 !m-0 overflow-hidden bg-soft" : `relative overflow-hidden rounded-lg border border-line bg-soft ${className}`}
    >
      <div ref={host} className="absolute inset-0" />
      {!ready && !error && <p role="status" className="absolute inset-0 flex items-center justify-center text-sm text-muted">Ouverture de la 3D…</p>}
      {!error && (
        <div className="pointer-events-none absolute inset-x-3 top-[max(0.75rem,var(--safe-top))] flex flex-col-reverse items-start gap-2 sm:flex-row">
          <div className="shrink-0 space-y-2">
            {walking && place && <p role="status" className="w-fit rounded-md bg-paper px-3 py-1.5 text-sm font-medium">{place}</p>}
            {note && <p role="status" className="w-fit rounded-md bg-paper/90 px-2 py-1 text-xs text-ink-2">{note}</p>}
          </div>
          <div className="flex w-full flex-wrap items-start justify-end gap-2 *:pointer-events-auto">
            {tools && ready && tools((width) => (shoot.current ? shoot.current(width) : Promise.reject(new Error("photo"))), () => eye.current?.() ?? null, walking)}
            {walking && <button type="button" className={button} onClick={() => setFull(!full)}>{full ? "Réduire" : "Plein écran"}</button>}
            {canWalk && <button type="button" className={button} onClick={walking ? leave : enter}>{walking ? "Quitter la visite" : "Visiter à pied"}</button>}
          </div>
        </div>
      )}
      {ready && !walking && keys && <p className="pointer-events-none absolute bottom-3 left-3 rounded-md bg-paper/80 px-2 py-1 text-xs text-ink-2 pointer-coarse:hidden">Flèches du clavier ou souris pour tourner, + et − pour s&apos;approcher.</p>}
      {walking && (
        <>
          <Joystick onMove={(x, y) => { stick.current = { x, y }; walk.current?.go(); }} />
          <p className="pointer-events-none absolute bottom-6 left-36 mr-3 rounded-md bg-paper/80 px-2 py-1 text-xs text-ink-2"><span className="pointer-coarse:hidden">Flèches ou ZQSD pour marcher, souris pour regarder.</span><span className="hidden pointer-coarse:inline">Le rond pour marcher, glissez sur l&apos;image pour regarder.</span></p>
        </>
      )}
      {error && <p role="alert" className="absolute inset-0 flex items-center justify-center bg-soft p-4 text-center text-sm text-danger">{error}</p>}
    </div>
  );
}

function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const [at, setAt] = useState({ x: 0, y: 0 });
  const set = (x: number, y: number) => {
    setAt({ x, y });
    onMove(x, y);
  };
  const follow = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = ((e.clientY - r.top) / r.height) * 2 - 1, n = Math.max(1, Math.hypot(x, y));
    set(x / n, y / n);
  };
  const stop = () => set(0, 0);
  return (
    <div
      aria-hidden
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); follow(e); }}
      onPointerMove={follow}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onContextMenu={(e) => e.preventDefault()}
      className="absolute bottom-[max(1rem,var(--safe-bottom))] left-4 h-28 w-28 touch-none select-none rounded-full border border-line bg-paper/70"
    >
      <span className="absolute left-1/2 top-1/2 -ml-5 -mt-5 h-10 w-10 rounded-full bg-ink" style={{ transform: `translate(${at.x * 32}px, ${at.y * 32}px)` }} />
    </div>
  );
}

/** Message destiné à la personne (les autres erreurs restent dans la console). */
export class UserError extends Error {}
