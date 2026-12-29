"use client";
import { useEffect, useRef, type RefObject } from "react";
import type { House } from "./house";
import { blend, POSES, type Part, type Pose, type PoseKey } from "./steps";

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const NIGHT = [10, 15, 32];
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const INTRO = 3400;

/** Ce que la maison doit montrer à cet endroit de la page : chaque section porte `data-pose`. */
function target(root: HTMLElement, quote: PoseKey): { pose: Pose; seen: boolean } {
  const mid = innerHeight / 2;
  const marks = [...root.querySelectorAll<HTMLElement>("[data-pose]")].map((el) => { const r = el.getBoundingClientRect(); return { key: el.dataset.pose as PoseKey, y: (r.top + r.bottom) / 2, top: r.top, bottom: r.bottom, quote: el.dataset.quote !== undefined }; });
  const form = marks.find((m) => m.quote), steps = marks.filter((m) => !m.quote);
  if (form && form.top < innerHeight && form.bottom > 0) return { pose: POSES[quote], seen: true };
  const seen = steps.length > 0 && steps[steps.length - 1].bottom > 0;
  let i = 0;
  while (i < steps.length - 1 && steps[i + 1].y < mid) i++;
  const a = steps[i], b = steps[i + 1];
  if (!b || a.y > mid) return { pose: POSES[a.key], seen };
  // La maison se fige pendant la lecture, et se transforme entre deux textes.
  const t = Math.min(1, Math.max(0, ((mid - a.y) / (b.y - a.y) - 0.22) / 0.56));
  return { pose: blend(POSES[a.key], POSES[b.key], t * t * (3 - 2 * t)), seen };
}

export function Stage({ root, brand, quote, marked, onPick }: { root: RefObject<HTMLElement | null>; brand: string; quote: PoseKey; marked: Part[]; onPick: (p: Part) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), back = useRef<HTMLDivElement>(null);
  const live = useRef({ quote, onPick, wake: () => {}, house: null as House | null });
  useEffect(() => { live.current.quote = quote; live.current.onPick = onPick; live.current.wake(); }, [quote, onPick]);
  useEffect(() => { live.current.house?.mark(marked); live.current.wake(); }, [marked]);

  useEffect(() => {
    const el = root.current, c = canvas.current, bg = back.current;
    if (!el || !c || !bg) return;
    const state = live.current;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = Math.min(screen.width, screen.height) < 700 || (navigator.hardwareConcurrency ?? 8) < 4;
    let house: House | null = null, frame = 0, stopped = false, start = 0, last = 0, slow = 0;
    let dpr = Math.min(devicePixelRatio || 1, small ? 1.75 : 2);
    let cur: Pose = calm || scrollY > innerHeight * 0.4 ? target(el, state.quote).pose : POSES.chantierVide;
    let intro = cur === POSES.chantierVide, turn = 0, wantTurn = 0, drag: { x: number; turn: number; moved: boolean } | null = null;
    const day = hex(brand);

    const draw = (now: number) => {
      frame = 0;
      if (stopped || !house || document.hidden) return;
      const goal = target(el, state.quote);
      if (!goal.seen) return;
      const dt = Math.min(60, now - last || 16); last = now;
      if (intro) {
        // Première seconde : la maison se construit toute seule, sauf si la personne défile déjà.
        start ||= now;
        const t = Math.min(1, (now - start) / INTRO);
        const a = POSES.chantierVide, b = POSES.accueil, e = ease(t), at = (from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));
        cur = blend(a, b, e);
        cur.p = { ...b.p, jardin: at(0.7, 1), murs: at(0, 0.42), enduit: at(0.4, 0.66), bardage: at(0.42, 0.72), sol: at(0.1, 0.3), pieces: at(0.2, 0.4), charpente: at(0.32, 0.62), toit: at(0.5, 0.95), fenetres: at(0.62, 0.9), eau: at(0.3, 0.6) };
        if (t >= 1 || scrollY > innerHeight * 0.3) intro = false;
      } else cur = calm ? goal.pose : blend(cur, goal.pose, 1 - Math.exp(-dt / 130));
      if (!drag) wantTurn *= 0.96;
      turn += (wantTurn - turn) * 0.12;
      house.yaw(turn);
      const n = Math.min(1, cur.night);
      const sky = `rgb(${day.map((v, i) => Math.round(v + (NIGHT[i] - v) * n)).join(" ")})`;
      bg.style.backgroundColor = sky; bg.style.setProperty("--ciel", sky);
      el.style.setProperty("--nuit", Math.min(1, Math.max(0, (n - 0.2) * 5)).toFixed(3));
      house.set(cur, now / 1000);
      house.render();
      // Appareil trop lent : moins de points, même maison.
      slow = dt > 40 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 14 && dpr > 1) { dpr = Math.max(1, dpr - 0.35); slow = 0; size(); }
      const still = far(cur, goal.pose) < 0.004 && Math.abs(turn - wantTurn) < 0.02 && Math.abs(wantTurn) < 0.05;
      const flows = !calm && (cur.p.electricite > 0.98 || (cur.p.eau > 0.98 && cur.p.coupe > 0.5));
      if (intro || !still || flows || house.moving() || drag) wake();
    };
    const wake = () => { if (!frame && !stopped) frame = requestAnimationFrame(draw); };
    const size = () => { house?.resize(c.clientWidth, c.clientHeight, dpr); wake(); };
    state.wake = wake;

    const rest = () => { last = performance.now(); wake(); };
    const down = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest("a,button,input,textarea,label,[data-solid]")) drag = { x: e.clientX, turn: wantTurn, moved: false }; };
    const move = (e: PointerEvent) => {
      if (drag) { const dx = e.clientX - drag.x; if (Math.abs(dx) > 6) drag.moved = true; if (drag.moved) { wantTurn = drag.turn - dx * 0.35; rest(); } }
      else if (e.pointerType === "mouse" && !calm) { const w = (e.clientX / innerWidth - 0.5) * -9; if (Math.abs(w - wantTurn) > 0.4 && Math.abs(wantTurn) < 12) { wantTurn = w; wake(); } }
    };
    const up = (e: PointerEvent) => {
      const d = drag; drag = null;
      if (!d) return;
      if (!d.moved && house && (e.target as HTMLElement).closest("[data-quote]")) {
        const r = c.getBoundingClientRect(), part = house.pick(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        if (part) state.onPick(part);
      }
      rest();
    };
    const cancel = () => { drag = null; };
    addEventListener("scroll", rest, { passive: true });
    addEventListener("resize", size);
    document.addEventListener("visibilitychange", rest);
    el.addEventListener("pointerdown", down); addEventListener("pointermove", move, { passive: true }); addEventListener("pointerup", up); addEventListener("pointercancel", cancel);
    import("./house").then(({ buildHouse }) => {
      if (stopped) return;
      try { house = buildHouse(c, brand, small); } catch { el.dataset.no3d = ""; return; }
      state.house = house;
      size();
      house.set(cur, 0); house.render();
      el.dataset.ready = "";
      rest();
    }).catch(() => { el.dataset.no3d = ""; });
    return () => {
      stopped = true; cancelAnimationFrame(frame); state.house = null; state.wake = () => {};
      removeEventListener("scroll", rest); removeEventListener("resize", size); document.removeEventListener("visibilitychange", rest);
      el.removeEventListener("pointerdown", down); removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", cancel);
      house?.dispose();
    };
  }, [root, brand]);

  return <div className="as-stage" ref={back} aria-hidden="true"><canvas ref={canvas} /></div>;
}

/** Écart entre deux vues : sous le seuil, on arrête de dessiner et la batterie se repose. */
function far(a: Pose, b: Pose) {
  let d = Math.abs(a.az - b.az) / 20 + Math.abs(a.el - b.el) / 20 + Math.abs(a.dist - b.dist) / 20 + Math.abs(a.lift - b.lift) + Math.abs(a.night - b.night);
  for (const k of Object.keys(a.p) as (keyof Pose["p"])[]) d += Math.abs(a.p[k] - b.p[k]);
  return d;
}
