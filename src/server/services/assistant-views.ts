import "server-only";
import { and, eq } from "drizzle-orm";
import { LINK_KEYS, type LinkKey, type LinkView, type LinkWay, type Offered, type SettingView } from "@/lib/assistant-views";
import { GUIDE, SETTING_IDS, settingLabel, type Step } from "@/lib/guide";
import { getProvider } from "../ai/providers";
import { companyConnections, memberships, pushSubscriptions } from "../db/schema";
import { providerReady, type Provider } from "../integrations/connections";
import { nativeApp } from "../lib/native";
import { isTestCompany } from "../lib/testers";
import { can, type Ctx } from "../permissions";
import { mutate, read } from "./_base";
import { canSeeCash } from "./cash";
import { settingsNow } from "./guide";
import { cardPaymentsOpen, paymentSetup } from "./invoice-payments";
import { REMINDER_DEFAULTS } from "@/lib/recovery";
import { nativePushReady, vapidPublicKey } from "./push";

/**
 * Ce que l'assistant montre dans la conversation : comptes à relier et réglages à valider, avec leur état réel.
 * Le modèle ne fait que proposer : relier ou régler passe toujours par un bouton touché par la personne, avec ses droits.
 */

const ABOUT: Record<LinkKey, { name: string; gain: string; brand: string }> = {
  mail: { name: "Votre boîte mail", gain: "Vos devis, factures et relances partent de votre adresse, et les réponses arrivent ici, rangées au bon client.", brand: "email" },
  whatsapp: { name: "WhatsApp", gain: "Les messages et les vocaux de vos clients arrivent dans Messages, et je prépare la réponse.", brand: "whatsapp" },
  phone: { name: "Téléphone et SMS", gain: "Je décroche quand vous ne pouvez pas, je note la demande et je vous préviens.", brand: "phone" },
  google: { name: "Avis Google", gain: "Je lis chaque nouvel avis et je prépare une réponse polie.", brand: "google" },
  social: { name: "Facebook, Instagram, LinkedIn", gain: "Vos photos de chantier deviennent des publications, à la date que vous choisissez.", brand: "facebook" },
  bank: { name: "Votre banque", gain: "Avec un relevé, je montre l'argent des trois prochains mois et je coche les factures payées.", brand: "bank" },
  payments: { name: "Paiement par carte", gain: "Vos clients règlent une facture ou un acompte depuis leur téléphone.", brand: "card" },
  einvoice: { name: "Facture électronique", gain: "Vos factures partent par votre plateforme agréée, et je suis leur réception.", brand: "invoice" },
  ads: { name: "Publicités Facebook et Google", gain: "Les demandes reçues par vos publicités deviennent des prospects.", brand: "google" },
  leads: { name: "Demandes Leboncoin et plateformes", gain: "Une demande de travaux reçue par email devient un prospect, avec sa réponse prête.", brand: "leboncoin" },
  notifications: { name: "Notifications sur cet appareil", gain: "Devis accepté, facture payée, problème sur un chantier : vous le savez tout de suite.", brand: "bell" },
};
const PROVIDERS_OF: Partial<Record<LinkKey, Provider[]>> = { mail: ["gmail", "outlook", "imap"], whatsapp: ["whatsapp"], phone: ["phone"], google: ["google_business"], social: ["meta_social", "linkedin"], einvoice: ["einvoice"], ads: ["meta_ads", "google_ads"], leads: ["leboncoin", "lead_emails"] };
const OAUTH: Partial<Record<Provider, { label: string; brand: string }>> = { gmail: { label: "Gmail", brand: "gmail" }, outlook: { label: "Outlook", brand: "outlook" }, google_business: { label: "Google", brand: "google" }, meta_social: { label: "Facebook et Instagram", brand: "facebook" }, linkedin: { label: "LinkedIn", brand: "linkedin" } };

export async function linkViews(ctx: Ctx, only?: readonly LinkKey[]): Promise<LinkView[]> {
  const keys = only ?? LINK_KEYS, admin = can(ctx, "admin.settings");
  const [rows, devices, native, test] = await Promise.all([
    admin ? read(ctx, (tx) => tx.select({ provider: companyConnections.provider, status: companyConnections.status, label: companyConnections.label, lastError: companyConnections.lastError }).from(companyConnections)) : [],
    read(ctx, (tx) => tx.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(and(eq(pushSubscriptions.companyId, ctx.companyId), eq(pushSubscriptions.userId, ctx.userId))).limit(1)),
    nativeApp(), isTestCompany(ctx.companyId),
  ]);
  const ai = !!getProvider();
  return Promise.all(keys.map(async (key): Promise<LinkView> => {
    const v: LinkView = { key, ...ABOUT[key], state: "off", ways: [] };
    if (key === "notifications") {
      const phone = nativePushReady();
      return native && !phone.ios && !phone.android || !native && !vapidPublicKey() ? { ...v, state: "soon" } : { ...v, state: devices.length ? "on" : "off", ways: [{ way: "push" }] };
    }
    if (key === "bank") {
      if (!canSeeCash(ctx)) return { ...v, state: "denied" };
      return { ...v, state: ctx.settings.cash ? "on" : "off", detail: ctx.settings.cash ? "Solde renseigné" : undefined, ways: [{ way: "here", label: ctx.settings.cash ? "Ajouter un relevé" : "Déposer un relevé", href: "/finance/cash" }] };
    }
    if (key === "payments") {
      if (ctx.role !== "owner") return { ...v, state: "denied" };
      if (!cardPaymentsOpen()) return { ...v, state: "soon" };
      const s = await paymentSetup(ctx);
      return { ...v, state: s.ready && s.enabled ? "on" : s.linked ? "waiting" : "off", ways: [{ way: "open", label: s.linked ? "Continuer" : "Ouvrir mon compte", href: "/settings/payments" }] };
    }
    if (!admin) return { ...v, state: "denied" };
    const mine = rows.filter((r) => PROVIDERS_OF[key]!.includes(r.provider as Provider) && r.status !== "disconnected");
    const row = mine.find((r) => r.status === "connected" && !r.lastError) ?? mine[0];
    const state: LinkView["state"] = !row ? "off" : row.status === "error" || row.lastError ? "broken" : row.status === "pending" ? "waiting" : "on";
    const known = { ...v, state, detail: row?.label ?? undefined };
    if (test && state === "off") return { ...v, state: "soon", detail: "Compte d'essai : les comptes extérieurs ne se relient pas ici." };
    const oauth = (ps: Provider[]): LinkWay[] => ps.filter((p) => providerReady(p).ok && !(key === "social" && mine.some((r) => r.provider === p && r.status === "connected"))).map((p) => ({ way: "oauth", href: `/api/integrations/oauth/${p}/start`, ...(OAUTH[p] as { label: string; brand: string }) }));
    switch (key) {
      // Google et Microsoft refusent leur page de connexion dans l'application installée : il reste le mot de passe d'application.
      case "mail": return { ...known, ways: [...(native ? [] : oauth(["gmail", "outlook"])), { way: "imap" }] };
      case "whatsapp": return providerReady("whatsapp").ok || row ? { ...known, ways: providerReady("whatsapp").ok ? [{ way: "out", label: "Relier WhatsApp", href: "/api/integrations/whatsapp/start", brand: "whatsapp" }] : [] } : { ...v, state: "soon" };
      case "phone": return (providerReady("phone").ok && ai) || row ? { ...known, ways: [{ way: "here", label: row ? "Voir mon numéro" : "Demander mon numéro", href: "/settings/connections" }] } : { ...v, state: "soon" };
      case "einvoice": return { ...known, ways: [{ way: "here", label: "Relier ma plateforme", href: "/settings/connections" }] };
      case "google": case "social": {
        const ways = oauth(key === "google" ? ["google_business"] : ["meta_social", "linkedin"]);
        if (!row && (!ai || !ways.length)) return { ...v, state: "soon" };
        return native && ways.length ? { ...known, state: row ? state : "computer" } : { ...known, ways };
      }
      case "ads": return providerReady("meta_ads").ok || providerReady("google_ads").ok || row ? { ...known, ways: native ? [] : [{ way: "open", label: "Relier mes publicités", href: "/prospects/channels" }], ...(native && !row ? { state: "computer" as const } : {}) } : { ...v, state: "soon" };
      default: {
        // Ces demandes arrivent dans la boîte mail : sans elle, rien à lire.
        const mailed = rows.some((r) => ["gmail", "outlook", "imap"].includes(r.provider) && r.status === "connected");
        return { ...known, detail: known.detail ?? (mailed ? undefined : "Reliez d'abord votre boîte mail : ces demandes y arrivent."), ways: mailed ? [{ way: "here", label: "Choisir mes plateformes", href: "/prospects/channels" }] : [{ way: "imap" }] };
      }
    }
  }));
}

/** Réglages posés par un bouton : ceux dont l'assistant connaît les réponses. */
const STEPS = new Map<string, Step>(GUIDE.flatMap((c) => c.steps).filter((x) => SETTING_IDS.includes(x.id)).map((x) => [x.id, x]));
const MAILED = new Set(["appointment", "weekly", "order", "supplier", "subs", "ads", "reminders_send"]);
export const canSet = (ctx: Ctx) => (ctx.role === "owner" || ctx.role === "admin") && can(ctx, "admin.settings");

export async function settingViews(ctx: Ctx, only?: Offered[]): Promise<SettingView[]> {
  if (!canSet(ctx)) return [];
  const { current, states } = await settingsNow(ctx);
  const noMail = states.mail?.is !== "on";
  return (only ?? SETTING_IDS.map((id): Offered => ({ id }))).flatMap(({ id, value }) => {
    const s = STEPS.get(id);
    // Ce que la personne n'a pas le droit de faire ne se propose pas (ex. recherche de chantiers, tâches de l'IA).
    if (!s || (["tenders", "ads"].includes(id) && !can(ctx, "prospects.read")) || (id === "brief" && !can(ctx, "ai.configure"))) return [];
    // Relances jamais réglées : elles suivent déjà le rythme normal.
    const now = current[id] ?? (id === "reminders" ? `${REMINDER_DEFAULTS.first}-${REMINDER_DEFAULTS.second}` : null), want = value && settingLabel(id, value) ? value : null;
    const options = (s.options ?? [{ value: "no", label: "Aucune recherche" }]).map((o) => ({ value: o.value, label: settingLabel(id, o.value) ?? o.label }));
    for (const x of [now, want]) if (x && !options.some((o) => o.value === x)) options.unshift({ value: x, label: settingLabel(id, x) ?? x });
    return [{ id, name: s.name, about: id === "tenders" ? "Dans quels départements chercher des marchés publics ?" : s.ask ?? "", current: now, currentLabel: now && (settingLabel(id, now) ?? now), value: want, options, needs: noMail && MAILED.has(id) ? "mail" : undefined }];
  });
}

const QUIET_DAYS = 30;
/** « Pas maintenant » : l'assistant n'en reparle pas de lui-même pendant un mois. */
export async function refuseTip(ctx: Ctx, key: string) {
  if (!/^[a-z_]{2,40}$/.test(key)) return;
  await mutate(ctx, async (tx) => {
    const [m] = await tx.select({ p: memberships.preferences }).from(memberships).where(eq(memberships.id, ctx.membershipId)).for("update");
    await tx.update(memberships).set({ preferences: { ...m.p, tips: { ...m.p.tips, [key]: new Date().toISOString() } } }).where(eq(memberships.id, ctx.membershipId));
  });
}
export const quietTips = (tips: Record<string, string> | undefined) => Object.entries(tips ?? {}).filter(([, at]) => Date.now() - Date.parse(at) < QUIET_DAYS * 86_400_000).map(([k]) => k);

const LINK_STATE: Record<LinkView["state"], string> = { on: "relié", waiting: "en cours", broken: "à reconnecter", off: "PAS relié", soon: "pas encore ouvert par BTP IA", computer: "à relier depuis un ordinateur", denied: "réservé au patron" };
/** État réel, en quelques lignes, dans les consignes de l'assistant : il sait quoi proposer sans chercher. */
export async function setupLines(ctx: Ctx): Promise<string> {
  if (!canSet(ctx)) return "";
  const [links, settings, [m]] = await Promise.all([linkViews(ctx), settingViews(ctx), read(ctx, (tx) => tx.select({ p: memberships.preferences }).from(memberships).where(eq(memberships.id, ctx.membershipId)))]);
  const quiet = quietTips(m?.p.tips);
  return `Comptes : ${links.map((l) => `${l.key} ${LINK_STATE[l.state]}`).join(" ; ")}.
Réglages : ${settings.map((s) => `${s.id} (${s.name}) = ${s.currentLabel ?? "pas choisi"}`).join(" ; ")}.
${quiet.length ? `Déjà refusés, n'en parle que si on te le demande : ${quiet.join(", ")}.` : ""}`;
}

