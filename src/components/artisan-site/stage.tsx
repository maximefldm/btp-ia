"use client";
import { useEffect, useRef, type RefObject } from "react";
import type { House } from "./house";
import { blend, POSES, TAGS, type Part, type Pose, type PoseKey } from "./steps";

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const INTRO = 3400;

/** Ce que la maison doit montrer à cet endroit de la page : chaque section porte `data-pose`. */
function target(root: HTMLElement, quote: PoseKey): { pose: Pose; seen: boolean; key: PoseKey | null; step: number } {
  const mid = innerHeight / 2;
  const marks = [...root.querySelectorAll<HTMLElement>("[data-pose]")].map((el) => { const r = el.getBoundingClientRect(); return { key: el.dataset.pose as PoseKey, y: (r.top + r.bottom) / 2, top: r.top, bottom: r.bottom, quote: el.dataset.quote !== undefined }; });
  const form = marks.find((m) => m.quote), steps = marks.filter((m) => !m.quote);
  if (form && form.top < innerHeight && form.bottom > 0) return { pose: POSES[quote], seen: true, key: quote, step: -1 };
  const seen = steps.length > 0 && steps[steps.length - 1].bottom > 0;
  let i = 0;
  while (i < steps.length - 1 && steps[i + 1].y < mid) i++;
  const a = steps[i], b = steps[i + 1];
  if (!b || a.y > mid) return { pose: POSES[a.key], seen, key: a.key, step: i };
  // La maison se fige pendant la lecture, et se transforme entre deux textes.
  const raw = (mid - a.y) / (b.y - a.y), t = Math.min(1, Math.max(0, (raw - 0.22) / 0.56));
  return { pose: blend(POSES[a.key], POSES[b.key], t * t * (3 - 2 * t)), seen, key: t < 0.12 ? a.key : t > 0.88 ? b.key : null, step: i + Math.min(0.999, raw) };
}

export function Stage({ root, brand, assets, quote, marked, onPick }: { root: RefObject<HTMLElement | null>; brand: string; assets: string; quote: PoseKey; marked: Part[]; onPick: (p: Part) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), tags = useRef<HTMLDivElement>(null);
  const live = useRef({ quote, onPick, wake: () => {}, house: null as House | null });
  useEffect(() => { live.current.quote = quote; live.current.onPick = onPick; live.current.wake(); }, [quote, onPick]);
  useEffect(() => { live.current.house?.mark(marked); live.current.wake(); }, [marked]);

  useEffect(() => {
    const el = root.current, c = canvas.current, layer = tags.current;
    if (!el || !c || !layer) return;
    const state = live.current;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = Math.min(screen.width, screen.height) < 700 || (navigator.hardwareConcurrency ?? 8) < 4;
    let house: House | null = null, frame = 0, stopped = false, start = 0, last = 0, slow = 0;
    let dpr = Math.min(devicePixelRatio || 1, small ? 1.75 : 2);
    let cur: Pose = calm || scrollY > innerHeight * 0.4 ? target(el, state.quote).pose : POSES.chantierVide;
    let intro = cur === POSES.chantierVide, turn = 0, wantTurn = 0, drag: { x: number; turn: number; moved: boolean } | null = null;
    let shown: PoseKey | null = null, pins: { el: HTMLElement; at: [number, number, number] }[] = [], idle = false;
    const bar = el.querySelector<HTMLElement>(".as-fil"), marks = bar ? [...bar.children] as HTMLElement[] : [];

    /** Repères : ils nomment ce qu'on regarde, et suivent la maison quand elle tourne. */
    const label = (key: PoseKey | null) => {
      if (key !== shown) {
        shown = key;
        const list = (key && TAGS[key]) || [];
        const old = pins; old.forEach((p) => { delete p.el.dataset.on; setTimeout(() => p.el.remove(), 260); });
        pins = list.map((t, i) => {
          const d = document.createElement("div"), b = document.createElement("b"); d.className = "as-pin"; b.textContent = t.text; d.append(b); d.style.setProperty("--n", String(i)); layer.append(d);
          requestAnimationFrame(() => requestAnimationFrame(() => { d.dataset.on = ""; }));
          return { el: d, at: t.at };
        });
      }
      const w = c.clientWidth, h = c.clientHeight;
      for (const p of pins) {
        const v = house!.project(p.at), wide = p.el.offsetWidth, flip = v.x + wide > w - 12;
        p.el.toggleAttribute("data-flip", flip);
        p.el.style.visibility = v.front && v.x > (w > 820 ? w * 0.34 : 8) && v.x < w - 8 && v.y > 70 && v.y < h ? "" : "hidden";
        p.el.style.transform = `translate(${v.x.toFixed(1)}px,${v.y.toFixed(1)}px)`;
      }
    };

    const draw = (now: number) => {
      frame = 0;
      if (stopped || !house || document.hidden) return;
      const goal = target(el, state.quote);
      bar?.toggleAttribute("data-on", goal.seen && goal.step > 0.5);
      if (!goal.seen) return;
      marks.forEach((m, i) => { m.style.setProperty("--fait", String(Math.min(1, Math.max(0, goal.step - i - 0.5)).toFixed(3))); m.toggleAttribute("data-ici", Math.floor(goal.step - 0.5) === i); });
      const dt = Math.min(160, now - last || 16); last = now;
      if (intro) {
        // Première seconde : la maison se construit toute seule, sauf si la personne défile déjà.
        start ||= now;
        const t = Math.min(1, (now - start) / INTRO);
        const a = POSES.chantierVide, b = POSES.accueil, e = ease(t), at = (from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));
        cur = blend(a, b, e);
        cur.p = { ...b.p, jardin: at(0.7, 1), murs: at(0, 0.42), enduit: at(0.4, 0.66), bardage: at(0.42, 0.72), sol: at(0.1, 0.3), pieces: at(0.2, 0.4), charpente: at(0.32, 0.62), toit: at(0.5, 0.95), fenetres: at(0.62, 0.9), eau: at(0.3, 0.6) };
        if (t >= 1 || scrollY > innerHeight * 0.3) intro = false;
      } else cur = calm ? goal.pose : blend(cur, goal.pose, 1 - Math.exp(-dt / 130));
      if (!intro) cur.dark = goal.pose.dark;
      if (!drag) wantTurn *= 0.96;
      turn += (wantTurn - turn) * 0.12;
      house.yaw(turn);
      house.set(cur, now / 1000);
      house.render();
      label(intro || goal.step < 0.5 ? null : goal.key);
      // Appareil trop lent : moins de points, même maison.
      slow = dt > 40 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 14 && dpr > 1) { dpr = Math.max(1, dpr - 0.35); slow = 0; size(); } else if (slow > 40) idle = true;
      const still = far(cur, goal.pose) < 0.004 && Math.abs(turn - wantTurn) < 0.02 && Math.abs(wantTurn) < 0.05;
      const flows = !calm && (cur.p.electricite > 0.98 || (cur.p.eau > 0.98 && cur.p.coupe > 0.5));
      const alive = !calm && !idle && (!small || cur.rain > 0.02 || cur.p.fuite > 0.02);
      if (intro || !still || flows || alive || house.moving() || drag) wake();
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
    import("./house").then(({ buildHouse }) => buildHouse(c, brand, small, assets, rest)).then((made) => {
      if (stopped) return made.dispose();
      house = made;
      state.house = house;
      size();
      house.set(cur, 0); house.render();
      el.dataset.ready = "";
      setTimeout(() => { if (!stopped) made.furnish(assets.replace("site-artisan/3d/", "3d/")); }, 2500);
      rest();
    }).catch(() => { el.dataset.no3d = ""; });
    return () => {
      stopped = true; cancelAnimationFrame(frame); state.house = null; state.wake = () => {};
      removeEventListener("scroll", rest); removeEventListener("resize", size); document.removeEventListener("visibilitychange", rest);
      el.removeEventListener("pointerdown", down); removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", cancel);
      house?.dispose(); layer.replaceChildren();
    };
  }, [root, brand, assets]);

  return <div className="as-stage" aria-hidden="true"><canvas ref={canvas} /><div className="as-pins" ref={tags} /></div>;
}

/** Écart entre deux vues : sous le seuil, on arrête de dessiner et la batterie se repose. */
function far(a: Pose, b: Pose) {
  let d = Math.abs(a.az - b.az) / 20 + Math.abs(a.el - b.el) / 20 + Math.abs(a.dist - b.dist) / 20 + Math.abs(a.lift - b.lift) + Math.abs(a.night - b.night) + Math.abs(a.rain - b.rain);
  for (const k of Object.keys(a.p) as (keyof Pose["p"])[]) d += Math.abs(a.p[k] - b.p[k]);
  return d;
}
