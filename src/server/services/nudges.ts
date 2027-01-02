import "server-only";
import { and, desc, eq, gte, isNull, like, sql } from "drizzle-orm";
import { euros0 } from "@/lib/format";
import { addDays, isWorkday } from "@/lib/workdays";
import { getProvider } from "../ai/providers";
import { withSystem } from "../db";
import { aiConversations, aiMessages, companies, memberships, notifications } from "../db/schema";
import { notify } from "../events/processor";
import { eachCompany } from "../jobs/each-company";
import { isTestCompany } from "../lib/testers";
import { companyOpen } from "../lib/trial";
import { can, loadCtx, type Ctx } from "../permissions";
import { read } from "./_base";
import { linkViews, quietTips, settingViews } from "./assistant-views";
import { listAppointments, parisParts } from "./appointments";
import { overview } from "./dashboard";

/**
 * L'assistant écrit au patron de lui-même quand il voit de quoi lui faire gagner du temps : une seule idée, tirée de ce qui se passe vraiment
 * dans l'entreprise, avec le bouton pour le faire. Textes écrits d'avance et remplis avec les vrais chiffres : rien d'inventé, aucun crédit d'IA.
 * Jamais plus d'un message tous les trois jours, du lundi au vendredi entre 8 h et 18 h, et pas deux fois le même sujet en un mois.
 */
export const NUDGE = "assistant_tip";
const GAP_DAYS = 3, SAME_DAYS = 30, DAY = 86_400_000;

interface Nudge { key: string; title: string; text: string; call: { name: "offer_connection" | "offer_setting"; input: unknown } }
const link = (service: string): Nudge["call"] => ({ name: "offer_connection", input: { services: [service] } });
const set = (id: string, value: string): Nudge["call"] => ({ name: "offer_setting", input: { settings: [{ id, value }] } });

/** Ce qui aiderait le plus aujourd'hui, du plus urgent au plus confortable. */
async function ideas(ctx: Ctx): Promise<Nudge[]> {
  const today = parisParts(new Date()).day;
  const [o, links, settings, appts] = await Promise.all([overview(ctx), linkViews(ctx, ["mail", "bank", "notifications"]), settingViews(ctx), can(ctx, "tasks.read") ? listAppointments(ctx, { from: today, to: addDays(today, 7) }) : []]);
  const off = (k: string) => links.some((l) => l.key === k && l.state === "off"), mail = links.some((l) => l.key === "mail" && l.state === "on");
  const now = (id: string) => settings.find((x) => x.id === id), unset = (id: string) => !!now(id) && (now(id)!.current == null || now(id)!.current === "no");
  const out: Nudge[] = [], add = (ok: boolean, n: Nudge) => { if (ok) out.push(n); };

  const due = o.unpaidInvoices, sum = due.reduce((n, i) => n + i.remaining, 0), many = due.length > 1;
  const late = due.length === 1 ? `La facture ${due[0].number}${due[0].clientName ? ` de ${due[0].clientName}` : ""} est en retard : ${euros0(sum)} à encaisser.` : `${due.length >= 20 ? "Plus de 20" : due.length} factures sont en retard${due.length >= 20 ? "" : `, pour ${euros0(sum)} en tout`}.`;
  add(due.length > 0 && now("reminders")?.current === "no", { key: "reminders", title: many ? "Des factures attendent d'être payées" : "Une facture attend d'être payée", text: `${late} Je sais que relancer un client n'est jamais agréable, et qu'on remet ça au lendemain.\n\nJe peux écrire ces rappels pour vous : un premier poli au bout de 7 jours, un deuxième plus ferme au bout de 14 jours, et je m'arrête dès que le client paie ou répond. Vous relisez avant chaque envoi.`, call: set("reminders", "7-14") });
  add(due.length > 0 && off("mail"), { key: "mail", title: "Je peux relancer vos clients à votre place", text: `${late} Je peux préparer ${many ? "les relances" : "la relance"}, mais votre boîte mail n'est pas reliée : vous devez encore ${many ? "les" : "la"} copier et l'envoyer vous-même.\n\nUne fois la boîte reliée, ${many ? "elles partent" : "elle part"} de votre adresse et la réponse du client revient ici, rangée dans son dossier. Cela prend deux minutes, une seule fois.`, call: link("mail") });

  const quotes = o.quotesToFollow;
  add(quotes.length > 0 && off("mail"), { key: "mail", title: "Vos devis attendent une réponse", text: `${quotes.length === 1 ? `Votre devis ${quotes[0].number}${quotes[0].clientName ? ` pour ${quotes[0].clientName}` : ""} n'a pas encore de réponse.` : `${quotes.length} devis attendent une réponse de vos clients.`} Souvent, un petit mot au bon moment suffit à décrocher le chantier.\n\nReliez votre boîte mail, et je m'occupe de ce suivi : je prépare le message, vous validez, il part de votre adresse.`, call: link("mail") });

  const slow = o.pendingOrders.filter((p) => p.expectedDate && p.expectedDate < today && !["requested", "approved"].includes(p.status));
  add(slow.length > 0 && unset("supplier") && mail, { key: "supplier", title: slow.length > 1 ? "Des livraisons sont en retard" : "Une livraison est en retard", text: `${slow.length === 1 ? `La commande ${slow[0].number} devait arriver et n'est toujours pas notée comme reçue.` : `${slow.length} commandes devaient déjà être arrivées.`} Un chantier qui attend son matériel, c'est une équipe qui tourne en rond.\n\nSi vous voulez, j'écris moi-même au fournisseur dès qu'une livraison prend du retard, et je vous préviens de sa réponse.`, call: set("supplier", "yes") });

  const visits = appts.filter((x) => x.clientName).length;
  add(visits > 1 && unset("appointment") && mail, { key: "appointment", title: `${visits} rendez-vous clients cette semaine`, text: `Vous avez ${visits} rendez-vous avec des clients dans les 7 jours qui viennent. Un client qui oublie, c'est une demi-journée perdue pour vous.\n\nJe peux leur envoyer un petit rappel la veille, avec l'heure et l'adresse. Vous n'avez rien à faire de plus.`, call: set("appointment", "24") });

  const going = o.activeSites.filter((x) => x.status === "in_progress" || x.status === "delayed").length;
  add(going > 1 && unset("weekly") && mail, { key: "weekly", title: "Vos clients se demandent où en est leur chantier", text: `Vous avez ${going} chantiers en cours. Les clients appellent surtout quand ils ne savent pas où ça en est, et c'est toujours le soir.\n\nChaque vendredi à 17 h, je peux leur envoyer un point clair : ce qui a été fait, ce qui vient ensuite. Cela vous évite des appels, et cela fait sérieux.`, call: set("weekly", "5-17") });

  add((due.length > 0 || going > 0) && off("bank"), { key: "bank", title: "Savoir à l'avance si l'argent va manquer", text: `Je vois vos chantiers et vos factures, mais pas ce qu'il y a sur votre compte. Je ne peux donc pas vous prévenir avant un mois difficile.\n\nDonnez-moi un relevé de banque, ou seulement votre solde du jour : je vous montre l'argent des trois prochains mois et je vous alerte avant de passer sous zéro. Je ne peux rien prélever ni payer.`, call: link("bank") });
  add((o.waitingQuotes?.n ?? quotes.length) > 0 && !!now("deposit") && now("deposit")!.current == null, { key: "deposit", title: "Ne plus avancer les matériaux de votre poche", text: "Vos devis partent sans acompte prévu. Sur un chantier, c'est souvent vous qui avancez les matériaux, parfois pendant des semaines.\n\nBeaucoup d'artisans demandent 30 % à la signature. Si cela vous convient, je prépare la facture d'acompte dès que le client signe.", call: set("deposit", "30") });
  add(off("mail"), { key: "mail", title: "Le réglage qui vous fera gagner le plus de temps", text: "Votre boîte mail n'est pas encore reliée. C'est ce qui change le plus votre quotidien : vos devis, vos factures et vos relances partent tout seuls de votre adresse, et les réponses des clients arrivent ici, rangées au bon endroit.\n\nCela prend deux minutes, et je vous guide.", call: link("mail") });
  add(off("notifications"), { key: "notifications", title: "Être prévenu tout de suite", text: "Aujourd'hui, vous devez ouvrir l'application pour savoir ce qui se passe. Si un client accepte un devis ou si un problème arrive sur un chantier, vous l'apprenez peut-être le soir.\n\nAutorisez les notifications sur votre téléphone, et je vous préviens au moment où ça arrive.", call: link("notifications") });
  return out;
}

/** Écrit au patron s'il y a une bonne raison. Renvoie le sujet, ou null. */
export async function nudgeOwner(ctx: Ctx, force = false): Promise<string | null> {
  if (ctx.settings.advice === false || !can(ctx, "ai.use") || !can(ctx, "admin.settings")) return null;
  const [m] = await read(ctx, (tx) => tx.select({ p: memberships.preferences }).from(memberships).where(eq(memberships.id, ctx.membershipId)));
  const sent = m?.p.nudges ?? {}, age = (at?: string) => (at ? (Date.now() - Date.parse(at)) / DAY : Infinity);
  if (!force && age(sent.last) < GAP_DAYS) return null;
  const quiet = new Set(quietTips(m?.p.tips));
  const n = (await ideas(ctx)).find((x) => !quiet.has(x.key) && age(sent[x.key]) >= SAME_DAYS);
  if (!n) return null;
  return withSystem(async (tx) => {
    // Deux passages en même temps n'écrivent qu'une fois.
    const [row] = await tx.select({ p: memberships.preferences }).from(memberships).where(eq(memberships.id, ctx.membershipId)).for("update");
    if (row.p.nudges?.last !== sent.last) return null;
    const at = new Date().toISOString();
    await tx.update(memberships).set({ preferences: { ...row.p, nudges: { ...row.p.nudges, last: at, [n.key]: at } } }).where(eq(memberships.id, ctx.membershipId));
    const [c] = await tx.insert(aiConversations).values({ companyId: ctx.companyId, userId: ctx.userId, title: n.title }).returning({ id: aiConversations.id });
    await tx.insert(aiMessages).values({ companyId: ctx.companyId, conversationId: c.id, role: "assistant", content: n.text, toolCalls: [{ id: `tip-${n.key}`, name: n.call.name, input: n.call.input, status: "executed" }] });
    await notify(tx, ctx.companyId, [ctx.userId], { type: NUDGE, title: n.title, body: n.text.split("\n")[0], link: `/assistant?c=${c.id}`, priority: 3 });
    return n.key;
  });
}

/** Passage régulier : les patrons à qui l'assistant n'a pas écrit depuis trois jours. */
export async function sendNudges(at = new Date()) {
  const p = parisParts(at), hour = Number(p.time.slice(0, 2));
  if (!getProvider() || hour < 8 || hour >= 18 || !isWorkday(p.day)) return;
  const rows = await withSystem((tx) =>
    tx.select({ id: memberships.id, companyId: memberships.companyId, userId: memberships.userId }).from(memberships).innerJoin(companies, eq(companies.id, memberships.companyId))
      // Le premier jour, la découverte suffit.
      .where(and(eq(memberships.role, "owner"), eq(memberships.status, "active"), eq(companies.status, "active"), companyOpen(), sql`${memberships.createdAt} < now() - interval '1 day'`, sql`coalesce((${memberships.preferences}->'nudges'->>'last')::timestamptz, 'epoch') < now() - interval '3 days'`, sql`${companies.settings}->>'advice' is distinct from 'false'`, sql`(${companies.settings}->'onboarding'->'answers' is null or ${companies.settings}->'onboarding'->'answers' = '{}'::jsonb or ${companies.settings}->'guide'->>'finished' = 'true')`))
      .limit(2000),
  );
  await eachCompany("nudges", rows, async (r) => { if (!(await isTestCompany(r.companyId))) await nudgeOwner(await loadCtx(r.userId, r.companyId)); });
}

/** Dernier message de l'assistant pas encore ouvert : une carte sur l'accueil. */
export async function openNudge(ctx: Ctx) {
  const [n] = await read(ctx, (tx) => tx.select({ id: notifications.id, title: notifications.title, body: notifications.body, link: notifications.link }).from(notifications).where(and(eq(notifications.userId, ctx.userId), eq(notifications.type, NUDGE), isNull(notifications.readAt), gte(notifications.createdAt, new Date(Date.now() - 7 * DAY)), like(notifications.link, "/assistant?c=%"))).orderBy(desc(notifications.createdAt)).limit(1));
  return n ?? null;
}
/** Conversation ouverte : le message est lu, la carte et la pastille disparaissent. */
export const nudgeSeen = (ctx: Ctx, conversationId: string) =>
  read(ctx, (tx) => tx.update(notifications).set({ readAt: new Date() }).where(and(eq(notifications.userId, ctx.userId), eq(notifications.type, NUDGE), isNull(notifications.readAt), eq(notifications.link, `/assistant?c=${conversationId}`))));
