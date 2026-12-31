import { addDays } from "./workdays";
import { dayOf } from "./date-input";

type Option = { value: string; label: string };
/** Jours proposés en un geste : aujourd'hui, demain, lundi. */
export function dayChoices(today = dayOf(new Date()), ...more: Option[]): Option[] {
  const to = (8 - new Date(`${today}T12:00:00Z`).getUTCDay()) % 7 || 7, monday = addDays(today, to);
  return [{ value: today, label: "Aujourd'hui" }, { value: addDays(today, 1), label: "Demain" }, ...(to > 1 ? [{ value: monday, label: "Lundi" }] : []), ...more];
}
/** Les premiers choix d'une liste, en boutons. Au-delà, la liste reste dessous. */
export const firstOf = (list: Option[], n = 4) => list.filter((o) => o.value).slice(0, n);
/** Une liste assez courte pour tenir en boutons : la liste déroulante disparaît. */
export const asButtons = (name: string, options: Option[], max = 8) => ({ name, options: options.length <= max ? options : firstOf(options), only: options.length <= max, go: true });
