"use client";
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ArrowRight, Check, ListChecks, MessageCircleQuestion } from "lucide-react";
import clsx from "clsx";
import { frDate } from "@/lib/date-input";
import { setBox } from "@/lib/fresh";
import { FILLED } from "@/lib/assistant";
import { FormBusy } from "./form-busy";

type Box = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
export interface Ask {
  q: string;
  why?: string;
  fields: React.ReactNode;
  /** Un seul champ, dont la question dit déjà tout : son libellé reste pour la lecture d'écran. */
  bare?: boolean;
  /** Réponses en un geste. `only` : la liste déroulante n'apporte rien de plus, elle disparaît. `go` : passe à la suite. */
  quick?: { name: string; options: { value: string; label: string }[]; only?: boolean; go?: boolean }[];
  /** Au moins un de ces champs (sélecteur CSS) doit être rempli : une ligne de facture, un chantier ou un client. */
  any?: { in: string; say: string };
  /** La question n'a de sens que si un champ précédent a cette valeur. */
  when?: { name: string; is: string[] };
}
/** Valeurs déjà connues : choisir `from` remplit d'autres champs, sans toucher à ce que la personne a écrit. */
export interface AskFill { from: string; values: Record<string, Record<string, string>> }

const KEY = "btp:formulaire", CHANGE = "btp:formulaire-change";
const watch = (f: () => void) => { window.addEventListener(CHANGE, f); return () => window.removeEventListener(CHANGE, f); };
const isFull = () => { try { return localStorage.getItem(KEY) === "complet"; } catch { return false; } };

const boxes = (el: Element | null | undefined) => [...(el?.querySelectorAll<Box>("input, select, textarea") ?? [])].filter((b) => b.type !== "hidden" && !b.disabled);
const lacks = (el: Element, a: Ask) => !!a.any && !boxes(el).some((b) => b.matches(a.any!.in) && b.value.trim());
/** Ce qui a été répondu, en quelques mots. */
const answer = (el: Element) =>
  boxes(el).flatMap((b) => {
    if (b instanceof HTMLSelectElement) return b.value ? [...b.selectedOptions].map((o) => o.label) : [];
    if (b.type === "checkbox" || b.type === "radio") return (b as HTMLInputElement).checked ? [b.labels?.[0]?.textContent?.trim() ?? ""] : [];
    if (b.type === "file") return [...((b as HTMLInputElement).files ?? [])].map((f) => f.name);
    return b.value.trim() ? [b.type === "date" ? frDate(b.value) : b.value.trim()] : [];
  }).filter(Boolean).join(", ");

/**
 * Un formulaire posé comme une conversation : une question à la fois, déjà remplie quand l'application connaît la réponse.
 * Tous les champs restent dans la page (assistant, saisie sans réseau, retour d'erreur) : seule l'étape affichée change.
 * « Tout voir » rend le formulaire complet ; ce choix est gardé sur l'appareil pour tous les formulaires.
 */
export function Asks({ asks, submit, fill, compose }: { asks: Ask[]; submit: string; fill?: AskFill; /** Nom proposé à partir des réponses, « Salle de bains, Lambert ». */ compose?: { name: string; from: string[] } }) {
  const root = useRef<HTMLDivElement>(null), moved = useRef(false), auto = useRef<Record<string, string>>({});
  const full = useSyncExternalStore(watch, isFull, () => false), busy = useContext(FormBusy);
  const [at, setAt] = useState(0), [given, setGiven] = useState<string[]>([]), [vals, setVals] = useState<Record<string, string>>({}), [todo, setTodo] = useState<boolean[]>([]);
  const [say, setSay] = useState("");
  const parts = () => [...(root.current?.querySelectorAll<HTMLElement>("[data-ask]") ?? [])];
  const read = () => {
    const next: Record<string, string> = {};
    for (const b of boxes(root.current)) if (b.name && b.type !== "file") { if ((b.type !== "checkbox" && b.type !== "radio") || (b as HTMLInputElement).checked) next[b.name] = b.value; }
    setVals(next);
    setGiven(parts().map((p, i) => (asks[i].any ? boxes(p).find((b) => b.matches(asks[i].any!.in) && b.value)?.value.slice(0, 40) ?? "" : answer(p))));
    // Étapes qui ont encore un champ obligatoire vide.
    setTodo(parts().map((p, i) => boxes(p).some((b) => b.required && !b.value) || lacks(p, asks[i])));
    setSay("");
  };
  const shown = asks.map((a, i) => ({ a, i })).filter(({ a }) => !a.when || a.when.is.includes(vals[a.when.name] ?? ""));
  const pos = Math.max(shown.findIndex((x) => x.i === at), 0), cur = shown[pos], last = pos === shown.length - 1;
  const go = (i: number) => { moved.current = true; read(); setAt(i); };

  useEffect(() => {
    const form = root.current?.closest("form");
    if (!form) return;
    const first = setTimeout(read, 0);
    const reset = () => { auto.current = {}; setTimeout(() => { setAt(0); read(); }, 0); };
    // Rempli par l'assistant ou revenu après un refus : tout est là, il reste à relire.
    const filled = () => setTimeout(() => { read(); const empty = parts().findIndex((s) => boxes(s).some((b) => !b.checkValidity())); setAt(empty < 0 ? asks.length - 1 : empty); }, 80);
    form.addEventListener("reset", reset);
    form.addEventListener(FILLED, filled);
    form.addEventListener("btp:refill", filled);
    return () => { clearTimeout(first); form.removeEventListener("reset", reset); form.removeEventListener(FILLED, filled); form.removeEventListener("btp:refill", filled); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- les questions ne changent pas pendant la saisie.
  }, []);
  useEffect(() => {
    if (!moved.current || full) return;
    const b = boxes(parts()[at]).find((x) => x.checkVisibility?.() ?? true);
    // Au doigt, le clavier cacherait la question : il ne s'ouvre que pour une réponse à écrire, sans choix proposé.
    if (b && !(b instanceof HTMLSelectElement) && !["date", "checkbox", "radio", "file"].includes(b.type) && (!asks[at].quick || !matchMedia("(pointer: coarse)").matches)) b.focus({ preventScroll: true });
  }, [at, full, asks]);

  /** Remplit un champ laissé vide, ou rempli par l'application la fois d'avant. */
  const offer = (name: string, value: string) => {
    const b = boxes(root.current).find((x) => x.name === name);
    if (!b || (b.value && b.value !== auto.current[name]) || b.value === value) return;
    auto.current[name] = value;
    setBox(b, value);
  };
  const onChange = (e: React.FormEvent) => {
    const b = e.target as Box;
    if (fill && b.name === fill.from) for (const [k, v] of Object.entries(fill.values[b.value] ?? {})) offer(k, v);
    if (compose && compose.from.includes(b.name)) offer(compose.name, compose.from.map((n) => { const x = boxes(root.current).find((y) => y.name === n); return x instanceof HTMLSelectElement ? (x.value ? x.selectedOptions[0]?.label ?? "" : "") : (x?.value.trim() ?? ""); }).filter(Boolean).join(", "));
    read();
  };
  const valid = (i: number) => { const bad = boxes(parts()[i]).find((b) => !b.checkValidity()); bad?.reportValidity(); if (!bad && lacks(parts()[i], asks[i])) { setSay(asks[i].any!.say); return false; } return !bad; };
  const next = () => { if (valid(cur.i)) go(shown[pos + 1].i); };
  const ready = !shown.some(({ i }) => todo[i] ?? true);
  const send = (e: React.MouseEvent) => {
    const bad = shown.find(({ a, i }) => boxes(parts()[i]).some((b) => !b.checkValidity()) || lacks(parts()[i], a));
    if (!bad) return;
    e.preventDefault();
    if (full || bad.i === cur.i) valid(bad.i); else { go(bad.i); setTimeout(() => valid(bad.i), 60); }
  };
  const mode = () => { try { localStorage.setItem(KEY, full ? "questions" : "complet"); } catch {} read(); window.dispatchEvent(new Event(CHANGE)); };
  const main = "press brand-fill flex min-h-13 items-center justify-center gap-2 rounded-[14px] px-6 text-[17px] font-semibold disabled:opacity-50";

  return (
    <div ref={root} className="asks" data-full={full || undefined} onChange={onChange}
      onKeyDown={(e) => { const t = e.target as HTMLElement; if (full || e.key !== "Enter" || t.tagName !== "INPUT" || e.nativeEvent.isComposing || e.defaultPrevented) return; if (!last) { e.preventDefault(); next(); } }}>
      {!full && (
        <>
          <div className="mb-5 flex items-center gap-3">
            {pos > 0 && <button type="button" onClick={() => go(shown[pos - 1].i)} aria-label="Question précédente" className="press -ml-2 flex h-11 w-11 items-center justify-center rounded-xl hover:bg-soft"><ArrowLeft size={21} aria-hidden /></button>}
            <div role="progressbar" aria-label="Avancement" aria-valuemin={1} aria-valuemax={shown.length} aria-valuenow={pos + 1} className="h-1.5 flex-1 overflow-hidden rounded-full bg-track"><div className="h-full rounded-full bg-brand" style={{ width: `${((pos + 1) / shown.length) * 100}%` }} /></div>
            <span className="text-sm tabular-nums text-ink-2">{pos + 1} sur {shown.length}</span>
          </div>
          {pos > 0 && shown.slice(0, pos).some(({ i }) => given[i]) && (
            <ul aria-label="Vos réponses" className="mb-5 flex flex-wrap gap-2">{shown.slice(0, pos).filter(({ i }) => given[i]).map(({ a, i }) => <li key={i} className="max-w-full"><button type="button" onClick={() => go(i)} aria-label={`Changer : ${a.q} ${given[i]}`} className="press flex max-w-full items-center gap-1.5 rounded-full border border-line bg-soft px-3 py-1.5 text-[15px]"><Check size={15} aria-hidden className="shrink-0 text-ok" /><span className="truncate">{given[i]}</span></button></li>)}</ul>
          )}
        </>
      )}
      {asks.map((a, i) => {
        const off = !!a.when && !a.when.is.includes(vals[a.when.name] ?? "");
        return (
          <section key={i} data-ask={a.q} data-bare={a.bare || undefined} data-off={off || undefined} hidden={full ? off : i !== cur.i} className={full ? "mb-4" : undefined}>
            {!full && <><h3 className="text-2xl font-semibold leading-tight tracking-[-0.03em] text-balance">{a.q}</h3>{a.why && <p className="mt-2 text-base text-ink-2">{a.why}</p>}</>}
            {!full && a.quick?.map((k, n) => k.options.length > 0 && (
              <div key={n} role="group" aria-label="Réponses rapides" className={clsx("flex flex-wrap gap-2.5", n ? "mt-2.5" : "mt-5")}>
                {k.options.map((o) => <button key={o.value} type="button" aria-pressed={vals[k.name] === o.value} onClick={() => { const b = boxes(root.current).find((x) => x.name === k.name); if (b) setBox(b, o.value); if (k.go && !last) setTimeout(() => next(), 0); }} className="press min-h-12 rounded-[14px] border border-line-2 bg-paper px-4 text-base font-medium hover:border-accent aria-pressed:border-accent aria-pressed:bg-accent-soft">{o.label}</button>)}
              </div>
            ))}
            <div data-only={a.quick?.some((k) => k.only) || undefined} className={clsx("ask-fields grid gap-3 sm:grid-cols-2", !full && "mt-5")}>{a.fields}</div>
          </section>
        );
      })}
      {say && <p role="alert" className="mt-4 text-base font-medium text-danger">{say}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {full || last ? <button key="send" type="submit" disabled={busy} aria-busy={busy} onClick={send} className={main}>{busy ? "Un instant…" : submit}</button> : (
          <>
            <button key="next" type="button" onClick={next} className={main}>{given[cur.i] || (todo[cur.i] ?? true) ? "Continuer" : "Passer"} <ArrowRight size={20} aria-hidden /></button>
            {ready && pos > 0 && <button key="now" type="submit" disabled={busy} onClick={send} className="press min-h-13 rounded-[14px] border border-line-2 bg-paper px-5 text-base font-semibold hover:bg-soft">{busy ? "Un instant…" : `${submit} maintenant`}</button>}
          </>
        )}
        <button type="button" onClick={mode} className="press inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-[15px] text-ink-2 hover:text-ink">{full ? <><MessageCircleQuestion size={18} aria-hidden />Une question à la fois</> : <><ListChecks size={18} aria-hidden />Tout voir</>}</button>
      </div>
    </div>
  );
}
