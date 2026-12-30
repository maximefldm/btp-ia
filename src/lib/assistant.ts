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
