
import { host } from "./embed";

/** Lien entre les écrans et l'assistant (navigateur uniquement). */
const EVENT = "btp:assistant";

/** Ouvre l'assistant et lui envoie la demande. */
export const askAssistant = (text: string) => host().dispatchEvent(new CustomEvent(EVENT, { detail: text }));
export function onAskAssistant(fn: (text: string) => void) {
  const h = (e: Event) => fn(String((e as CustomEvent).detail));
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

/** Ouvre l'assistant sans rien lui demander. */
const OPEN = "btp:assistant-ouvrir";
export const openAssistant = () => host().dispatchEvent(new Event(OPEN));
export function onOpenAssistant(fn: () => void) {
  window.addEventListener(OPEN, fn);
  return () => window.removeEventListener(OPEN, fn);
}

/** Conversation à voix haute (components/voice-talk.tsx). À appeler directement dans l'appui sur un bouton : le son en dépend sur iPhone. */
const TALK = "btp:voix", TALKED = "btp:voix-finie";
export const openVoiceTalk = (conversationId?: string | null) => host().dispatchEvent(new CustomEvent(TALK, { detail: conversationId ?? null }));
export function onOpenVoiceTalk(fn: (conversationId: string | null) => void) {
  const h = (e: Event) => fn((e as CustomEvent<string | null>).detail);
  window.addEventListener(TALK, h);
  return () => window.removeEventListener(TALK, h);
}
/** Fin de la conversation à voix haute : elle est déjà enregistrée. `write` : la personne veut la continuer par écrit. */
export const voiceTalkClosed = (conversationId: string, write: boolean) => host().dispatchEvent(new CustomEvent(TALKED, { detail: { conversationId, write } }));
export function onVoiceTalkClosed(fn: (conversationId: string, write: boolean) => void) {
  const h = (e: Event) => { const d = (e as CustomEvent<{ conversationId: string; write: boolean }>).detail; fn(d.conversationId, d.write); };
  window.addEventListener(TALKED, h);
  return () => window.removeEventListener(TALKED, h);
}

/** Demande écrite sur l'accueil : gardée le temps d'ouvrir la page de conversation, qui l'envoie. */
export type Demand = { text: string; files: { id: string; name: string }[] };
let waiting: Demand | null = null;
export const keepDemand = (d: Demand) => { waiting = d; };
export const takeDemand = () => { const d = waiting; waiting = null; return d; };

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
    if (!(node instanceof HTMLElement) || SKIP.has(node.tagName)) return;
    // Panneau « Ajouter » fermé : son nom et ses champs, pour que l'assistant puisse l'ouvrir et le remplir.
    if (node.dataset.panel && node.hidden) {
      if (values) out += `\nFormulaire fermé « ${node.dataset.panel} », champs : ${formFields(node).map((f) => f.label).join(", ")}`;
      return;
    }
    // Question pas encore affichée (asks.tsx) : l'assistant voit déjà ses champs et peut les remplir.
    if (values && node.dataset.ask && node.hidden && !("off" in node.dataset)) {
      for (const f of formFields(node)) out += `\n${f.label} : ${(f.node instanceof HTMLSelectElement ? f.node.selectedOptions[0]?.label : f.node instanceof HTMLInputElement && ["checkbox", "radio"].includes(f.node.type) ? (f.node.checked ? "oui" : "non") : f.node.value)?.trim() || "(vide)"}`;
      return;
    }
    if (node.checkVisibility && !node.checkVisibility()) return;
    if (node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement) {
      if (!values || ["password", "hidden", "file", "submit", "button"].includes(node.type)) return;
      const label = labelOf(node);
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

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const labelOf = (n: Control) => (n.getAttribute("aria-label") ?? n.labels?.[0]?.querySelector("span")?.textContent ?? n.labels?.[0]?.textContent ?? n.name).trim();
const formFields = (root: HTMLElement) =>
  [...root.querySelectorAll<Control>("input, select, textarea")].filter((n) => !["password", "hidden", "file", "submit", "button"].includes(n.type) && !n.disabled).map((node) => ({ node, label: labelOf(node) }));
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\(.*?\)|[^a-z0-9]+/gi, " ").trim().toLowerCase();

/** Formulaire que l'assistant vient de remplir : les questions passent à la dernière, tout est à relire. */
export const FILLED = "btp:rempli";

/** Ouvre un panneau « Ajouter » (add-panel.tsx). */
export const OPEN_PANEL = "btp:ouvrir-panneau";

/**
 * Remplit le formulaire de la page à la place de la personne, champ par champ, sans rien enregistrer.
 * Les réglages et les mots de passe ne sont jamais touchés. Renvoie le nombre de champs remplis.
 */
export function fillForm(path: string, fields: { label: string; value: string }[]): number {
  const main = document.getElementById("contenu");
  if (!main || path.startsWith("/settings")) return 0;
  const all = formFields(main), used = new Set<Control>();
  let first: Control | null = null;
  for (const f of fields) {
    const want = plain(f.label);
    const free = all.filter((x) => !used.has(x.node));
    const hit = free.find((x) => plain(x.label) === want) ?? free.find((x) => want.length > 3 && plain(x.label).startsWith(want));
    if (!hit) continue;
    const n = hit.node;
    let value = f.value;
    if (n instanceof HTMLSelectElement) {
      const v = plain(f.value), o = [...n.options].find((x) => plain(x.label) === v) ?? [...n.options].find((x) => v && plain(x.label).includes(v));
      if (!o) continue;
      value = o.value;
    }
    if (n instanceof HTMLInputElement && ["checkbox", "radio"].includes(n.type)) {
      if (n.checked !== /^(oui|vrai|true|1)$/i.test(f.value)) n.click();
    } else {
      // React suit la valeur par son propre accès : passer par celui du navigateur, puis le prévenir.
      const proto = n instanceof HTMLSelectElement ? HTMLSelectElement : n instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
      Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(n, value);
      n.dispatchEvent(new Event("input", { bubbles: true }));
      n.dispatchEvent(new Event("change", { bubbles: true }));
      if (n.value !== value) continue;
    }
    used.add(n);
    n.dataset.filled = "";
    first ??= n;
  }
  if (first) {
    first.closest<HTMLElement>("[data-panel]")?.dispatchEvent(new Event(OPEN_PANEL));
    first.form?.dispatchEvent(new Event(FILLED));
    const details = first.closest("details");
    if (details) details.open = true;
    const el = first;
    setTimeout(() => el.scrollIntoView({ block: "center" }), 60);
  }
  return used.size;
}

/** Questions proposées selon la page ouverte. */
const BY_PAGE: [RegExp, string[]][] = [
  [/^\/sites\/drawings\/[0-9a-f-]{36}/, ["Quelles sont les surfaces de ce plan ?", "Prépare le métré de ce plan."]],
  [/^\/sites\/[0-9a-f-]{36}/, ["Résume ce chantier.", "Qu'est-ce qui bloque ou prend du retard ici ?", "Quelles tâches ajouter à ce chantier ?"]],
  [/^\/quotes\/(new|[0-9a-f-]{36})/, ["Relis ce devis : que manque-t-il ?", "Les prix de ce devis sont-ils cohérents avec ma base ?"]],
  [/^\/invoices\/[0-9a-f-]{36}/, ["Explique-moi où en est cette facture.", "Prépare une relance pour cette facture."]],
  [/^\/clients\/[0-9a-f-]{36}/, ["Résume l'historique de ce client.", "Prépare un devis pour ce client."]],
  [/^\/sites\/drawings$/, ["Dessine un plan à partir de mes dimensions.", "Quels chantiers n'ont pas encore de plan ?"]],
  [/^\/sites$/, ["Quels chantiers vont finir en retard ?", "Crée un chantier."]],
  [/^\/documents/, ["Quels documents manquent sur mes chantiers ?", "Retrouve un document."]],
  [/^\/(a-surveiller|controle|risques)/, ["Par quoi je commence ?", "Prépare la réponse au plus urgent."]],
  [/^\/passeports\/[0-9a-f-]{36}/, ["Quels entretiens arrivent ici ?", "Résume l'histoire de ce bâtiment."]],
  [/^\/passeports/, ["Quels entretiens arrivent bientôt ?"]],
  [/^\/litiges/, ["Prépare un dossier de litige.", "Quelles preuves me manquent ?"]],
  [/^\/team\/absences/, ["Qui est absent cette semaine ?", "Réorganise les équipes."]],
  [/^\/team/, ["Qui est disponible demain ?", "Ajoute un salarié."]],
  [/^\/time/, ["Quelles heures restent à valider ?", "Total des heures de la semaine."]],
  [/^\/clients$/, ["Quels clients rappeler cette semaine ?", "Ajoute un client."]],
  [/^\/quotes$/, ["Prépare un devis.", "Quels devis relancer ?"]],
  [/^\/invoices$/, ["Qui me doit de l'argent ?", "Prépare les relances."]],
  [/^\/prospects/, ["Quelles annonces me correspondent ?"]],
  [/^\/(materiaux)/, ["Que faut-il évacuer ?", "Quels matériaux restent à réutiliser ?"]],
  [/^\/connect/, ["Quel appareil m'aiderait le plus ?"]],
  [/^\/simulations/, ["Et si j'embauchais une personne ?", "Et si mon plus gros client payait en retard ?"]],
  [/^\/planning/, ["Y a-t-il des conflits dans ce planning ?", "Qui est disponible cette semaine ?"]],
  [/^\/(stock|purchases)/, ["Que faut-il commander en priorité ?"]],
  [/^\/finance/, ["Explique-moi ces chiffres simplement."]],
  [/^\/inbox/, ["À qui dois-je répondre en premier ?"]],
];
export const pageStarters = (path: string) => (path === "/" ? null : [...(BY_PAGE.find(([r]) => r.test(path))?.[1] ?? []), "Explique-moi cette page."]);
/** Propositions affichées sous le titre des pages principales, jamais sur une page de réglages. */
export const pageHints = (path: string) => (path.startsWith("/settings") || path.startsWith("/finance") ? [] : (BY_PAGE.find(([r]) => r.test(path))?.[1] ?? []).slice(0, 3));
