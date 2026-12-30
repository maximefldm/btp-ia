"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import clsx from "clsx";
import { setBox } from "@/lib/fresh";
import { dayOf, frDate, maskDate, monthGrid, parseDate, parseTime } from "@/lib/date-input";

/**
 * Champs de l'app, posés une fois pour toutes les pages : `type="date"` et `type="time"` ouvrent le calendrier de BTP IA,
 * et un champ de chiffres sélectionne son contenu dès qu'on y entre (le zéro disparaît au premier chiffre tapé).
 * Les listes `<select>` sont mises en forme dans globals.css. Sur téléphone, les sélecteurs du système, faits pour le doigt, restent.
 */
type Open = { el: HTMLInputElement; typed: string };
const picker = (t: EventTarget | null) => (t instanceof HTMLInputElement && (t.type === "date" || t.type === "time") && !t.disabled && !t.readOnly && matchMedia("(pointer: fine)").matches ? t : null);
const isNumber = (t: EventTarget | null): t is HTMLInputElement => t instanceof HTMLInputElement && !t.readOnly && !!t.value && t.autocomplete !== "one-time-code" && (t.type === "number" || t.inputMode === "decimal" || t.inputMode === "numeric");

export function Pickers() {
  const [open, setOpen] = useState<Open | null>(null);
  useEffect(() => {
    let entered: HTMLInputElement | null = null;
    const down = (e: MouseEvent) => {
      const el = e.button === 0 ? picker(e.target) : null;
      if (el) {
        e.preventDefault();
        el.focus();
      }
      entered = isNumber(e.target) && document.activeElement !== e.target ? e.target : null;
    };
    // Au relâchement : le navigateur a fini de placer le curseur, et n'y voit plus un appui à côté du calendrier.
    const click = (e: MouseEvent) => {
      const el = picker(e.target);
      if (el) {
        e.preventDefault();
        setOpen({ el, typed: "" });
      }
      if (entered && entered === e.target) entered.select();
      entered = null;
    };
    const focus = (e: FocusEvent) => { if (isNumber(e.target)) e.target.select(); };
    const key = (e: KeyboardEvent) => {
      const el = picker(e.target);
      if (!el || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^\d$/.test(e.key) || e.key === " " || e.key.startsWith("Arrow")) {
        e.preventDefault();
        setOpen({ el, typed: /^\d$/.test(e.key) ? e.key : "" });
      } else if ((e.key === "Backspace" || e.key === "Delete") && !el.required) {
        e.preventDefault();
        setBox(el, "");
      }
    };
    // Un champ de chiffres ne change pas de valeur quand la molette fait défiler la page.
    const wheel = (e: WheelEvent) => { if (e.target instanceof HTMLInputElement && e.target.type === "number" && e.target === document.activeElement) e.target.blur(); };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("click", click, true);
    document.addEventListener("focusin", focus);
    document.addEventListener("keydown", key, true);
    document.addEventListener("wheel", wheel, { passive: true });
    return () => {
      document.removeEventListener("mousedown", down, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("wheel", wheel);
    };
  }, []);
  if (!open) return null;
  // Dans une fenêtre <dialog>, le reste de la page est inerte : le calendrier s'ouvre dedans.
  return createPortal(<Panel key={`${open.el.name}-${open.el.type}`} {...open} onClose={() => setOpen(null)} />, open.el.closest("dialog") ?? document.body);
}

function Panel({ el, typed, onClose }: Open & { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const b = box.current!;
    const place = () => {
      const r = el.getBoundingClientRect(), h = b.offsetHeight, w = b.offsetWidth;
      const top = r.bottom + 6 + h > innerHeight && r.top - 6 - h > 0 ? r.top - 6 - h : Math.max(8, Math.min(r.bottom + 6, innerHeight - h - 8));
      b.style.top = `${top}px`;
      b.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    };
    if (!b.matches(":popover-open")) b.showPopover();
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [el]);
  const pick = (v: string) => {
    setBox(el, v);
    el.focus({ preventScroll: true });
    onClose();
  };
  return (
    <div
      ref={box}
      popover="auto"
      role="dialog"
      aria-label={el.type === "date" ? "Choisir une date" : "Choisir une heure"}
      onToggle={(e) => { if (e.newState === "closed") onClose(); }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); el.focus({ preventScroll: true }); onClose(); } }}
      className="fixed inset-auto m-0 rounded-2xl border border-line-2 bg-paper p-3 text-ink shadow-2xl"
    >
      {el.type === "date" ? <Days el={el} typed={typed} pick={pick} /> : <Hours el={el} typed={typed} pick={pick} />}
    </div>
  );
}

const entry = "w-full rounded-lg border border-line-2 bg-canvas px-3 py-2 text-base font-medium tabular-nums placeholder:text-muted focus:border-accent";
const MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

function Days({ el, typed, pick }: { el: HTMLInputElement; typed: string; pick: (v: string) => void }) {
  const today = dayOf(new Date());
  const [text, setText] = useState(typed || frDate(el.value));
  const [error, setError] = useState("");
  const start = el.value || (el.min && el.min > today ? el.min : el.max && el.max < today ? el.max : today);
  const [at, setAt] = useState({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) - 1 });
  const [view, setView] = useState<"days" | "months">("days");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    if (!typed) input.current?.select();
  }, [typed]);
  const refused = (d: string) => (el.min && d < el.min ? `Pas avant le ${frDate(el.min)}` : el.max && d > el.max ? `Pas après le ${frDate(el.max)}` : "");
  const found = parseDate(text, today);
  const shown = found ?? el.value;
  const move = (n: number) => setAt(({ y, m }) => { const d = new Date(Date.UTC(y, m + n, 1)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() }; });
  const plus = (n: number) => { const d = new Date(`${today}T12:00:00`); d.setDate(d.getDate() + n); return dayOf(d); };
  const nav = "press flex h-9 w-9 items-center justify-center rounded-lg text-ink-2 hover:bg-soft";
  return (
    <div className="w-72">
      <input
        ref={input}
        value={text}
        inputMode="text"
        autoComplete="off"
        aria-label="Tapez la date"
        placeholder="Tapez la date, ex. 31 12"
        className={entry}
        onChange={(e) => {
          const v = maskDate(e.target.value, text);
          setText(v);
          setError("");
          const d = parseDate(v, today);
          if (d) setAt({ y: Number(d.slice(0, 4)), m: Number(d.slice(5, 7)) - 1 });
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (!text && !el.required) return pick("");
          if (!found) return setError("Cette date n'existe pas. Exemple : 31/12/2026");
          const no = refused(found);
          if (no) setError(no);
          else pick(found);
        }}
      />
      {error && <p role="alert" className="mt-1.5 text-[13px] text-danger">{error}</p>}
      <div className="mt-2 flex items-center justify-between">
        <button type="button" className={nav} aria-label={view === "days" ? "Mois précédent" : "Année précédente"} onClick={() => move(view === "days" ? -1 : -12)}><ChevronLeft size={18} /></button>
        <button type="button" onClick={() => setView(view === "days" ? "months" : "days")} className="press rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-soft">{view === "days" ? `${MONTHS[at.m]} ${at.y}` : at.y}</button>
        <button type="button" className={nav} aria-label={view === "days" ? "Mois suivant" : "Année suivante"} onClick={() => move(view === "days" ? 1 : 12)}><ChevronRight size={18} /></button>
      </div>
      {view === "months" ? (
        <div className="mt-1 grid grid-cols-3 gap-1.5">
          {MONTHS.map((n, m) => <button key={n} type="button" onClick={() => { setAt({ y: at.y, m }); setView("days"); }} className={clsx("press rounded-lg py-3 text-sm", m === at.m ? "bg-brand font-semibold text-brand-ink" : "hover:bg-soft")}>{n}</button>)}
        </div>
      ) : (
        <div className="mt-1 grid grid-cols-7 text-center text-sm">
          {["L", "M", "M", "J", "V", "S", "D"].map((d, i) => <span key={i} aria-hidden className="py-1 text-xs text-muted">{d}</span>)}
          {monthGrid(at.y, at.m).map((d) => (
            <button
              key={d}
              type="button"
              disabled={!!refused(d)}
              aria-label={frDate(d)}
              aria-pressed={d === shown}
              onClick={() => pick(d)}
              className={clsx("press mx-auto flex h-9 w-9 items-center justify-center rounded-full tabular-nums disabled:opacity-25", d === shown ? "bg-brand font-semibold text-brand-ink" : "hover:bg-soft", d !== shown && Number(d.slice(5, 7)) - 1 !== at.m && "text-muted opacity-60", d === today && d !== shown && "font-semibold text-accent ring-1 ring-accent-line")}
            >
              {Number(d.slice(8))}
            </button>
          ))}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-1.5 border-t border-line pt-2.5">
        {([["Aujourd'hui", 0], ["Demain", 1], ["Dans 1 semaine", 7]] as const).map(([l, n]) => !refused(plus(n)) && <button key={l} type="button" onClick={() => pick(plus(n))} className="press rounded-full bg-soft px-2.5 py-1 text-xs font-medium">{l}</button>)}
        {!el.required && el.value && <button type="button" onClick={() => pick("")} className="press rounded-full px-2.5 py-1 text-xs text-ink-2 hover:bg-soft">Effacer</button>}
      </div>
    </div>
  );
}

const QUARTERS = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`);
function Hours({ el, typed, pick }: { el: HTMLInputElement; typed: string; pick: (v: string) => void }) {
  const [text, setText] = useState(typed || el.value);
  const [error, setError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const now = parseTime(text) ?? el.value;
  useEffect(() => {
    input.current?.focus();
    if (!typed) input.current?.select();
  }, [typed]);
  useEffect(() => {
    const near = QUARTERS.findIndex((q) => q >= (now || "07:30"));
    if (list.current) list.current.scrollTop = Math.max(0, near - 2) * 36;
  }, [now]);
  return (
    <div className="w-44">
      <input ref={input} value={text} autoComplete="off" aria-label="Tapez l'heure" placeholder="Ex. 7h30" className={entry} onChange={(e) => { setText(e.target.value); setError(false); }} onKeyDown={(e) => { if (e.key !== "Enter") return; e.preventDefault(); const t = parseTime(text); if (t) pick(t); else if (!text && !el.required) pick(""); else setError(true); }} />
      {error && <p role="alert" className="mt-1.5 text-[13px] text-danger">Heure non comprise. Exemple : 7h30</p>}
      <div ref={list} className="mt-2 h-54 overflow-y-auto overscroll-contain">
        {QUARTERS.map((q) => <button key={q} type="button" aria-pressed={q === now} onClick={() => pick(q)} className={clsx("press block h-9 w-full rounded-lg text-center text-sm tabular-nums", q === now ? "bg-brand font-semibold text-brand-ink" : "hover:bg-soft")}>{q.replace(":", " h ")}</button>)}
      </div>
    </div>
  );
}
