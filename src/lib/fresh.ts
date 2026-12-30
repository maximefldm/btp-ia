"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { unstable_isUnrecognizedActionError as unrecognized } from "next/navigation";

/**
 * Page ouverte avant une mise en ligne : le serveur ne connaît plus le formulaire envoyé, ou un fichier de l'ancienne version manque.
 * L'action n'a donc pas été exécutée : on recharge la page, la saisie est gardée, et la personne n'a qu'à renvoyer.
 */
export const isStale = (e: unknown) => unrecognized(e) || (e instanceof Error && (e.name === "ChunkLoadError" || /Failed to load chunk|error loading dynamically imported module|Importing a module script failed/i.test(e.message)));

const LAST = "btp-fresh-at";
const KEPT = "btp-fresh-form";
/** Recharge une seule fois par demi-minute : une vraie panne ne tourne jamais en boucle. `false` : pas rechargée. */
export function reloadOnce(): boolean {
  try {
    if (!navigator.onLine || Date.now() - Number(sessionStorage.getItem(LAST) ?? 0) < 30_000) return false;
    sessionStorage.setItem(LAST, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

const SECRET = ["password", "hidden", "file"];
type Box = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const boxes = (f: HTMLFormElement) => [...f.elements].filter((e): e is Box => (e instanceof HTMLInputElement || e instanceof HTMLSelectElement || e instanceof HTMLTextAreaElement) && !!e.name && !SECRET.includes(e.type));
const signature = (f: HTMLFormElement) => `${location.pathname}|${boxes(f).map((b) => b.name).join(",")}|${new FormData(f).get("id") ?? ""}`;

/** Change un champ comme le ferait la personne : React et les écouteurs de la page le voient. */
export function setBox(b: Box, value: string, checked?: boolean) {
  const proto = b instanceof HTMLSelectElement ? HTMLSelectElement : b instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  if (checked !== undefined) {
    if ((b as HTMLInputElement).checked !== checked) b.click();
    return;
  }
  Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(b, value);
  b.dispatchEvent(new Event("input", { bubbles: true }));
  b.dispatchEvent(new Event("change", { bubbles: true }));
}

/** Dernier formulaire envoyé : celui dont la saisie est à garder. */
let sent: HTMLFormElement | null = null;
if (typeof document !== "undefined") document.addEventListener("submit", (e) => { sent = e.target as HTMLFormElement; }, true);

/** Server Action qui survit à une mise en ligne. */
export function fresh<S>(action: (prev: Awaited<S>, fd: FormData) => Promise<S>) {
  return async (prev: Awaited<S>, fd: FormData): Promise<S> => {
    try {
      return await action(prev, fd);
    } catch (e) {
      if (!isStale(e)) throw e;
      const f = sent;
      if (f?.isConnected)
        try {
          sessionStorage.setItem(KEPT, JSON.stringify({ at: Date.now(), key: signature(f), values: boxes(f).map((b) => ("checked" in b && ["checkbox", "radio"].includes(b.type) ? b.checked : b.value)) }));
        } catch {}
      if (!reloadOnce()) throw e;
      return new Promise<S>(() => {}); // « Un instant… » jusqu'au rechargement
    }
  };
}

/** Remet la saisie gardée avant un rechargement. `true` : c'est fait, à dire à la personne. */
export function useKept(form: RefObject<HTMLFormElement | null>) {
  const [back, setBack] = useState(false);
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    try {
      const k = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") as { at: number; key: string; values: (string | boolean)[] } | null;
      const f = form.current;
      if (!k || !f || Date.now() - k.at > 120_000 || k.key !== signature(f)) return;
      sessionStorage.removeItem(KEPT);
      boxes(f).forEach((b, i) => (typeof k.values[i] === "boolean" ? setBox(b, "", k.values[i]) : setBox(b, k.values[i])));
      setTimeout(() => { setBack(true); f.scrollIntoView({ block: "center" }); }, 0);
    } catch {}
  }, [form]);
  return back;
}
export const KEPT_TEXT = "BTP IA vient d'être mise à jour. Votre saisie est gardée, envoyez-la à nouveau.";
