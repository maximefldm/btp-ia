import type { AssistantAction } from "@/components/assistant-actions";

/** Lien entre les écrans et l'assistant (navigateur uniquement). */
const EVENT = "btp:assistant";

/** Ouvre l'assistant et lui envoie la demande. */
export const askAssistant = (text: string) => window.dispatchEvent(new CustomEvent(EVENT, { detail: text }));
export function onAskAssistant(fn: (text: string) => void) {
  const h = (e: Event) => fn(String((e as CustomEvent).detail));
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

/** Ouvre l'assistant sans rien lui demander. */
const OPEN = "btp:assistant-ouvrir";
export const openAssistant = () => window.dispatchEvent(new Event(OPEN));
export function onOpenAssistant(fn: () => void) {
  window.addEventListener(OPEN, fn);
  return () => window.removeEventListener(OPEN, fn);
}

/** Conversation à voix haute (components/voice-talk.tsx). À appeler directement dans l'appui sur un bouton : le son en dépend sur iPhone. */
const TALK = "btp:voix", TALKED = "btp:voix-finie";
export const openVoiceTalk = (conversationId?: string | null) => window.dispatchEvent(new CustomEvent(TALK, { detail: conversationId ?? null }));
export function onOpenVoiceTalk(fn: (conversationId: string | null) => void) {
  const h = (e: Event) => fn((e as CustomEvent<string | null>).detail);
  window.addEventListener(TALK, h);
  return () => window.removeEventListener(TALK, h);
}
/** Ce qui a été dit, pour que l'écran de conversation l'affiche. Déjà enregistré dans la conversation. */
export type SpokenTurn = { role: "user" | "assistant"; content: string; actions?: AssistantAction[] };
export const voiceTalkClosed = (conversationId: string, turns: SpokenTurn[]) => window.dispatchEvent(new CustomEvent(TALKED, { detail: { conversationId, turns } }));
export function onVoiceTalkClosed(fn: (conversationId: string, turns: SpokenTurn[]) => void) {
  const h = (e: Event) => { const d = (e as CustomEvent<{ conversationId: string; turns: SpokenTurn[] }>).detail; fn(d.conversationId, d.turns); };
  window.addEventListener(TALKED, h);
  return () => window.removeEventListener(TALKED, h);
}

export const PAGE_TEXT_MAX = 12_000;
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "svg", "CANVAS", "DATALIST", "TEMPLATE", "IFRAME"]);
const INLINE = new Set(["SPAN", "A", "B", "STRONG", "EM", "I", "SMALL", "CODE", "LABEL", "SUMMARY"]);

/**
 * Ce que la personne voit sur la page ouverte : titre, textes, tableaux et champs en cours de saisie (même non enregistrés).
 * Les mots de passe, les champs cachés et les champs des paramètres ne sont jamais lus.
 */
export function readPage(path: string): { title: string; text: string } | undefined {
  const main = document.getElementById("contenu");
  if (!main) return;
  const values = !path.startsWith("/settings");
  let out = "";
  const visit = (node: Node) => {
    if (out.length > PAGE_TEXT_MAX) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const t = node.textContent?.replace(/\s+/g, " ") ?? "";
      if (t.trim() || !/\s$/.test(out)) out += t;
      return;
    }
    if (!(node instanceof HTMLElement) || SKIP.has(node.tagName) || (node.checkVisibility && !node.checkVisibility())) return;
    if (node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement) {
      if (!values || ["password", "hidden", "file", "submit", "button"].includes(node.type)) return;
      const label = node.getAttribute("aria-label") ?? node.labels?.[0]?.querySelector("span")?.textContent ?? node.labels?.[0]?.textContent ?? node.name;
      const value = node instanceof HTMLSelectElement ? node.selectedOptions[0]?.label : node instanceof HTMLInputElement && ["checkbox", "radio"].includes(node.type) ? (node.checked ? "oui" : "non") : node.value;
      out += `\n${label?.trim().slice(0, 120)} : ${value?.trim() || "(vide)"}`;
      return;
    }
    // Le texte du libellé est déjà repris avec la valeur du champ.
    if (node instanceof HTMLLabelElement && node.control) return visit(node.control);
    if (node instanceof HTMLButtonElement) {
      out += ` [bouton : ${(node.getAttribute("aria-label") ?? node.textContent ?? "").trim().slice(0, 80)}]`;
      return;
    }
    const block = !INLINE.has(node.tagName);
    if (node.tagName === "TD" || node.tagName === "TH") out += " | ";
    else if (block && !out.endsWith("\n")) out += "\n";
    else if (!block && !/\s$/.test(out)) out += " ";
    node.childNodes.forEach(visit);
    // L'identifiant de la fiche permet à l'assistant de l'ouvrir sans la rechercher.
    const id = node instanceof HTMLAnchorElement && node.pathname.match(/^\/[a-z/]+\/[0-9a-f-]{36}$/)?.[0];
    if (id) out += ` (${id})`;
  };
  visit(main);
  return { title: (main.querySelector("h1")?.textContent ?? document.title).trim().slice(0, 200), text: out.replace(/\n\s*\n+/g, "\n").trim().slice(0, PAGE_TEXT_MAX) };
}

/** Questions proposées selon la page ouverte. */
const BY_PAGE: [RegExp, string[]][] = [
  [/^\/sites\/drawings\/[0-9a-f-]{36}/, ["Quelles sont les surfaces de ce plan ?", "Prépare le métré de ce plan."]],
  [/^\/sites\/[0-9a-f-]{36}/, ["Résume ce chantier.", "Qu'est-ce qui bloque ou prend du retard ici ?", "Quelles tâches ajouter à ce chantier ?"]],
  [/^\/quotes\/(new|[0-9a-f-]{36})/, ["Relis ce devis : que manque-t-il ?", "Les prix de ce devis sont-ils cohérents avec ma base ?"]],
  [/^\/invoices\/[0-9a-f-]{36}/, ["Explique-moi où en est cette facture.", "Prépare une relance pour cette facture."]],
  [/^\/clients\/[0-9a-f-]{36}/, ["Résume l'historique de ce client.", "Prépare un devis pour ce client."]],
  [/^\/planning/, ["Y a-t-il des conflits dans ce planning ?", "Qui est disponible cette semaine ?"]],
  [/^\/(stock|purchases)/, ["Que faut-il commander en priorité ?"]],
  [/^\/finance/, ["Explique-moi ces chiffres simplement."]],
  [/^\/inbox/, ["À qui dois-je répondre en premier ?"]],
];
export const pageStarters = (path: string) => (path === "/" ? null : [...(BY_PAGE.find(([r]) => r.test(path))?.[1] ?? []), "Explique-moi cette page."]);
