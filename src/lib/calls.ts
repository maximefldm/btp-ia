/** Appels entre collègues : ce que partagent le serveur et les écrans. */
export const RING_SECONDS = 40;

export type CallTarget = { to: string; name: string; video: boolean };
const START = "btp:appeler";
const CHECK = "btp:appel-entrant";

/** Lance un appel depuis n'importe quel écran ; l'appel reste ouvert quand on change de page. */
export const callColleague = (t: CallTarget) => window.dispatchEvent(new CustomEvent(START, { detail: t }));
export function onCallColleague(fn: (t: CallTarget) => void) {
  const h = (e: Event) => fn((e as CustomEvent<CallTarget>).detail);
  window.addEventListener(START, h);
  return () => window.removeEventListener(START, h);
}

/** Demande à l'écran d'appel de regarder si quelqu'un appelle. */
export const checkIncoming = () => window.dispatchEvent(new Event(CHECK));
export function onCheckIncoming(fn: () => void) {
  window.addEventListener(CHECK, fn);
  return () => window.removeEventListener(CHECK, fn);
}

export const callLength = (s: number) => `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}`;
