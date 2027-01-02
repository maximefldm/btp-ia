/**
 * Ce que l'assistant affiche dans la conversation, en plus de son texte : boutons pour relier un compte, réglages à valider, maison en 3D, vraie page de l'application.
 * Une vue ne contient que des références : les données sont relues à l'affichage, avec les droits de la personne (services/assistant-views.ts).
 */
export const LINK_KEYS = ["mail", "whatsapp", "phone", "google", "social", "bank", "payments", "einvoice", "ads", "leads", "notifications"] as const;
export type LinkKey = (typeof LINK_KEYS)[number];
export type Offered = { id: string; value?: string };

export type ChatView =
  | { kind: "links"; keys: LinkKey[] }
  | { kind: "settings"; items: Offered[] }
  | { kind: "house"; id: string }
  | { kind: "page"; href: string; title: string };

/** Comment relier un service : chez le fournisseur, avec un mot de passe d'application, sur une page de BTP IA ouverte ici, ou sur une page à part. */
export type LinkWay = { way: "oauth" | "out"; label: string; href: string; brand: string } | { way: "imap" } | { way: "push" } | { way: "here" | "open"; label: string; href: string };
export interface LinkView { key: LinkKey; name: string; gain: string; brand: string; /** soon : pas encore ouvert par BTP IA. computer : à faire une fois depuis un ordinateur. denied : réservé au patron. */ state: "on" | "waiting" | "broken" | "off" | "soon" | "computer" | "denied"; detail?: string; ways: LinkWay[] }
export interface SettingView { id: string; name: string; about: string; current: string | null; currentLabel: string | null; value: string | null; options: { value: string; label: string }[]; /** Ce qu'il faut relier pour que le réglage serve. */ needs?: LinkKey }

/** Pages de l'application qui s'affichent dans la conversation. Le mot de passe, l'abonnement et le compte de paiement s'ouvrent toujours à part. */
const PAGES = /^\/(sites|documents|capture|a-surveiller|passeports|litiges|messages|inbox|planning|team|time|field|clients|quotes|invoices|prospects|avis|publications|site-web|finance|simulations|connect|stock|purchases|materiaux|automations|agents|memoire|vigie|notifications|settings|setup)(?=[/?#]|$)/;
const APART = /^\/settings\/(security|billing|payments)(?=[/?#]|$)/;
export function pageHref(raw: unknown): string | null {
  const href = typeof raw === "string" ? raw.trim() : "";
  return href.length <= 400 && PAGES.test(href) && !APART.test(href) && !/[\\\s]|\.\./.test(href) ? href : null;
}

type Row = Record<string, unknown>;
const row = (v: unknown): Row => (v && typeof v === "object" ? (v as Row) : {});
const ID = /^[0-9a-f-]{36}$/;
const query = (path: string, q: Record<string, unknown>) => {
  const s = new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (v == null || v === "" ? [] : [[k, String(v)]]))).toString();
  return s ? `${path}?${s}` : path;
};
const euros = (c: unknown) => (typeof c === "number" ? c / 100 : undefined);

/** Ce qu'un appel d'outil montre. Calculé aussi en relisant une ancienne conversation : ne dépend que de la demande, et du résultat quand il est gardé. */
export function viewOf(tool: string, input: unknown, result: unknown): ChatView | null {
  const i = row(input), r = row(result);
  const page = (href: string, title: string): ChatView | null => (pageHref(href) ? { kind: "page", href, title } : null);
  switch (tool) {
    case "offer_connection": return Array.isArray(i.services) ? { kind: "links", keys: LINK_KEYS.filter((k) => (i.services as unknown[]).includes(k)) } : null;
    case "offer_setting": return Array.isArray(i.settings) ? { kind: "settings", items: i.settings.map(row).filter((s) => typeof s.id === "string").map((s) => ({ id: String(s.id), value: typeof s.value === "string" ? s.value : undefined })) } : null;
    case "show_page": return typeof i.title === "string" ? page(String(i.href), i.title) : null;
    case "show_3d": return ID.test(String(i.id)) ? { kind: "house", id: String(i.id) } : null;
    case "create_drawing": case "change_drawing": { const id = String(r.id ?? i.id ?? ""); return ID.test(id) ? { kind: "house", id } : null; }
    case "drawing_from_plan": { const id = Array.isArray(result) ? String(row(result[0]).id) : ""; return ID.test(id) ? { kind: "house", id } : null; }
    case "simulate_finances": return page(query("/finance/simulateur", { mois: i.months, activite: i.activityPercent, depenses: i.expensesPercent, retard: i.lateDays, embauches: i.hires, rapporte: i.hires ? euros(i.hireRevenueCents ?? 0) : undefined, pret: euros(i.loanCents) }), "Simulation de votre trésorerie");
    case "simulate_hire": return page(query("/finance/simulateur", { embauches: i.count ?? 1, cout: euros(i.hourlyCostCents), vente: euros(i.hourlySaleCents), facture: typeof i.billableRate === "number" ? Math.round(i.billableRate * 100) : undefined }), "Simulation de l'embauche");
    case "simulate_equipment": return page(query("/finance/simulateur", { achat: euros(i.priceCents), pret: Number(i.financingMonths) > 0 ? euros(i.priceCents) : 0, duree: i.financingMonths || undefined, taux: i.annualRatePercent }), "Simulation de l'achat");
    case "simulate_new_site": return page(query("/finance/simulateur", { chantier: euros(Number(i.revenueHtCents) * Number(i.count ?? 1)), depense: euros((Number(i.materialCostCents ?? 0) + Number(i.subcontractCostCents ?? 0)) * Number(i.count ?? 1)), heures: Number(i.laborHours ?? 0) * Number(i.count ?? 1), jours: i.durationDays, acompte: i.depositPercent, debut: i.startDate }), "Simulation du chantier");
    case "simulate_quote": return page(query("/simulations/chantier", { quote: i.quoteId, equipe: i.crew, debut: i.startDate }), "Simulation du devis");
    case "check_capacity": return page(query("/simulations/capacite", { quote: i.quoteId, title: i.title, hours: i.hours, crew: i.crew, start: i.start, end: i.mustEnd }), "Peut-on prendre ce chantier ?");
  }
  return null;
}

/** Plusieurs appels d'un même tour : une seule vue par sujet, la plus récente. */
export function mergeViews(list: (ChatView | null)[]): ChatView[] {
  const key = (v: ChatView) => (v.kind === "house" ? v.id : v.kind === "page" ? v.href.split("?")[0] : v.kind);
  const out = new Map<string, ChatView>();
  for (const v of list) {
    if (!v || (v.kind === "links" && !v.keys.length) || (v.kind === "settings" && !v.items.length)) continue;
    const k = key(v), had = out.get(k);
    out.delete(k);
    out.set(k, had?.kind === "links" && v.kind === "links" ? { ...v, keys: [...new Set([...had.keys, ...v.keys])] } : had?.kind === "settings" && v.kind === "settings" ? { ...v, items: [...had.items.filter((a) => !v.items.some((b) => b.id === a.id)), ...v.items] } : v);
  }
  return [...out.values()].slice(-4);
}
