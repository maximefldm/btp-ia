"use client";
import { useEffect, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { embedded } from "@/lib/embed";
import { isStale, reloadOnce } from "@/lib/fresh";

/** Pages vues dans cet onglet, la dernière à la fin : le bouton Retour ramène à la page d'où l'on vient, filtres compris. */
type Step = { path: string; url: string; title: string };
const KEY = "btp-trail";
const EVENT = "btp-trail";
// Page montrée dans la conversation : son propre chemin, gardé en mémoire. Celui de la fenêtre principale ramènerait à l'assistant dans l'assistant.
let inside = "[]";
const read = () => { if (embedded()) return inside; try { return sessionStorage.getItem(KEY) ?? "[]"; } catch { return "[]"; } };
const parse = (s: string): Step[] => { try { return JSON.parse(s); } catch { return []; } };
const write = (t: Step[]) => { const s = JSON.stringify(t.slice(-30)); if (embedded()) inside = s; else try { sessionStorage.setItem(KEY, s); } catch {} window.dispatchEvent(new Event(EVENT)); };
const watch = (fn: () => void) => { window.addEventListener(EVENT, fn); return () => window.removeEventListener(EVENT, fn); };
const title = () => document.title.replace(/ · BTP IA$/, "");

/** Posé une fois dans l'app : suit les pages ouvertes, et recharge une page restée sur une ancienne version. */
export function Trail() {
  const path = usePathname();
  useEffect(() => {
    if (embedded()) document.documentElement.dataset.embed = "";
    const t = parse(read());
    if (t.at(-1)?.path !== path) {
      if (t.at(-2)?.path === path) t.pop();
      else t.push({ path, url: path, title: "" });
      write(t);
    }
  }, [path]);
  useEffect(() => {
    // Au moment où l'on quitte la page, son adresse et son titre sont exacts.
    const note = () => {
      const t = parse(read()), last = t.at(-1);
      if (last?.path !== location.pathname) return;
      last.url = location.pathname + location.search;
      last.title = title();
      write(t);
    };
    const failed = (e: PromiseRejectionEvent) => { if (isStale(e.reason)) reloadOnce(); };
    document.addEventListener("click", note, true);
    window.addEventListener("unhandledrejection", failed);
    return () => {
      document.removeEventListener("click", note, true);
      window.removeEventListener("unhandledrejection", failed);
    };
  }, []);
  return null;
}

export function Back() {
  const path = usePathname();
  const router = useRouter();
  const trail = parse(useSyncExternalStore(watch, read, () => "[]"));
  if (path === "/" || path === "/portal") return null;
  const from = trail.at(-1)?.path === path ? trail.at(-2) : trail.at(-1);
  // Page ouverte directement (lien, notification) : on remonte à la page au-dessus.
  const up = path.split("/").slice(0, -1).join("/") || "/";
  return (
    <button type="button" onClick={() => router.push(from?.url ?? up)} className={`${from ? "" : "back-up "}press -ml-1.5 mb-2 inline-flex max-w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-sm font-medium text-ink-2 hover:bg-soft hover:text-ink`}>
      <ArrowLeft size={17} aria-hidden className="shrink-0" />
      <span className="truncate">Retour{from ? (from.path === "/" ? " à l'accueil" : from.title ? ` : ${from.title}` : "") : ""}</span>
    </button>
  );
}
