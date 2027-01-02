import "server-only";
import { eq, sql } from "drizzle-orm";
import { autoSendOf, type AutoSend } from "@/lib/auto-send";
import { APP_GUIDE } from "@/lib/app-guide";
import { TRUST_KEYS, type TrustKey } from "@/lib/assistant-trust";
import { euros } from "@/lib/format";
import { GUIDE, LATER, SEEN, settingLabel, WORKER_GUIDE, type Chapter, type GuideProgress, type Step } from "@/lib/guide";
import { PROFILE, readProfile } from "@/lib/signup";
import type { State } from "@/lib/story";
import { getProvider } from "../ai/providers";
import { trustGroups } from "../ai/executor";
import { withSystem } from "../db";
import { companies, memberships } from "../db/schema";
import { getEmailConnection, providerReady } from "../integrations/connections";
import { AppError, forbidden } from "../lib/errors";
import { nativeApp } from "../lib/native";
import { isTestCompany } from "../lib/testers";
import { can, loadCtx, requirePerm, type Ctx } from "../permissions";
import { mutate, read } from "./_base";
import { saveAiConsent, saveAssistantTrust, saveProfile, updateCompanySettings } from "./accounts";
import { listAutomations, updateAutomation } from "./automations";
import { saveAutoSend } from "./auto-send";
import { jobSearch, jobSearchHints, saveJobSearch } from "./job-ads";
import { listJobs, setJob } from "./jobs";
import { completeOnboarding, norm, onboardingStatus } from "./onboarding";
import { aiRecipients } from "./privacy";
import { vapidPublicKey } from "./push";
import { delaysOf, saveReminderDelays } from "./reminders";
import { deeds, needStates } from "./story";

/** Une étape telle qu'elle s'affiche : textes complétés, état réel, réglage déjà en place. */
export interface StepView extends Step { state?: State; /** Réglage actuel de l'entreprise. */ current?: string; values?: Record<string, string> }
export interface ChapterView extends Omit<Chapter, "steps"> { steps: StepView[] }
export interface GuideView {
  name: string; company: string; chapters: ChapterView[]; progress: GuideProgress; pain: string[]; ready: boolean;
  pushKey: string | null; mail: { gmail: boolean; outlook: boolean; native: boolean }; deeds: ReturnType<typeof deeds>;
}
/** Une réponse : un choix, plusieurs, des champs, ou des lignes. */
export interface GuideAnswer { value?: string; values?: string[]; fields?: Record<string, string>; rows?: Record<string, string>[]; later?: boolean }

/**
 * La découverte retient-elle cette personne ? Seulement le patron d'une entreprise créée par l'inscription guidée, et une fois ses ouvriers.
 * Jamais les entreprises de démonstration, ni les comptes prêtés aux contrôleurs des magasins et aux testeurs.
 */
export async function guidePending(ctx: Ctx): Promise<"owner" | "worker" | null> {
  if ((ctx.role !== "owner" && ctx.role !== "worker") || !Object.keys(ctx.settings.onboarding?.answers ?? {}).length) return null;
  if (ctx.role === "owner" && ctx.settings.guide?.finished) return null;
  if (ctx.role === "worker") {
    const [m] = await read(ctx, (tx) => tx.select({ p: memberships.preferences }).from(memberships).where(eq(memberships.id, ctx.membershipId)));
    if (m?.p.guided) return null;
  }
  // Chargé ici seulement : ce module sert aussi au programme de fond (scripts/worker.ts), qui n'a pas de page.
  const { getSession, sharedAccount } = await import("../auth/session");
  const s = await getSession();
  if (!s || sharedAccount(s.u.email) || (await isTestCompany(ctx.companyId))) return null;
  return ctx.role;
}

const canGuide = (ctx: Ctx) => { if (ctx.role !== "owner" && ctx.role !== "admin") throw forbidden("Réservé au patron et aux administrateurs"); };
const HIDEABLE = ["sales", "connect", "stock", "time", "team", "portal"];
const RULE: Record<string, string> = { extra: "site.change_request_reported", final: "site.status_changed", absence: "absence.created", unusual: "expense.unusual" };

const fill = (t: string, w: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k: string) => w[k] ?? "");
const words = (s: StepView, w: Record<string, string>): StepView => ({ ...s, say: s.say.map((t) => fill(t, w)), more: s.more?.map((t) => fill(t, w)) });

export async function workerView(ctx: Ctx): Promise<GuideView> {
  const ai = can(ctx, "ai.use") && !!getProvider();
  const w = { entreprise: ctx.companyName };
  return {
    name: ctx.userName.split(" ")[0], company: ctx.companyName, progress: { done: {} }, pain: [], ready: false, pushKey: null, mail: { gmail: false, outlook: false, native: false }, deeds: [],
    // Sans IA en service, on ne promet pas à l'ouvrier de lui répondre.
    chapters: [{ ...WORKER_GUIDE, steps: WORKER_GUIDE.steps.filter((s) => s.need !== "ai" || ai).map((s) => words(s, w)) }],
  };
}

/** Réglages déjà en place, dans les mots de la découverte : montrés, gardés par « Choisissez pour moi », et repris par l'assistant. */
function currentChoices(ctx: Ctx, rules: { trigger: string; enabled: boolean }[], brief?: { enabled: boolean; hour: number | null }): Record<string, string | undefined> {
  const s = ctx.settings, legal = s.legal ?? {}, send = autoSendOf(s), search = jobSearch(s);
  const ruled = (trigger: string) => (rules.length && !rules.some((a) => a.trigger === trigger && a.enabled) ? "no" : undefined);
  return {
    ...Object.fromEntries(TRUST_KEYS.map((k) => [`trust_${k}`, ctx.trust?.[k]])), consent: ctx.aiConsent, tenders: search.tenders && search.departments.length ? search.departments.join(", ") : undefined,
    vat: legal.vatExempt ? "none" : String(s.defaultVatRate ?? ""), terms: String(s.paymentTermsDays ?? ""), deposit: s.depositPercent == null ? undefined : String(s.depositPercent),
    appointment: send.appointment.on ? String(send.appointment.hours) : undefined, weekly: send.weekly.on ? `${send.weekly.day}-${send.weekly.hour}` : undefined, order: send.order.on ? String(send.order.capCents / 100) : undefined,
    supplier: send.supplier.on ? "yes" : undefined, subs: send.documents.on ? "yes" : undefined, ads: search.autoReply ? "yes" : undefined,
    site: ruled("quote.accepted") ? undefined : level(s.autonomy?.clients), stock: ruled("stock.low") ?? level(s.autonomy?.stock), reminders: ruled("invoice.overdue") ?? (s.reminders && `${s.reminders.first}-${s.reminders.second}`), reminders_send: level(s.autonomy?.billing),
    ...Object.fromEntries(Object.entries(RULE).map(([id, t]) => [id, ruled(t)])),
    photos: s.autoInspectPhotos ? "yes" : undefined, review: s.autoReviewSites ? "yes" : undefined, advice: s.advice === false ? "no" : s.advice ? "yes" : undefined, agents: s.agents?.enabled === false ? "no" : undefined, brief: brief && (brief.enabled ? String(brief.hour) : "no"),
  };
}

/** Réglages en place, pour l'assistant : mêmes sujets et mêmes valeurs que la découverte. */
export async function settingsNow(ctx: Ctx) {
  canGuide(ctx);
  const [found, jobs] = await Promise.all([needStates(ctx), can(ctx, "ai.configure") ? listJobs(ctx) : []]);
  return { current: currentChoices(ctx, found.rules, jobs.find((j) => j.kind === "daily_brief")), states: found.states };
}

export async function guideView(ctx: Ctx): Promise<GuideView> {
  canGuide(ctx);
  const s = ctx.settings, legal = s.legal ?? {}, progress = s.guide ?? { done: {} }, profile = readProfile(s.onboarding?.answers), alone = s.onboarding?.answers?.teamSize === "Juste moi";
  const [found, setup, mailbox, hints, jobs, native] = await Promise.all([needStates(ctx), onboardingStatus(ctx), getEmailConnection(ctx.companyId), jobSearchHints(ctx), can(ctx, "ai.configure") ? listJobs(ctx) : [], nativeApp()]);
  const { states, rules } = found, c = setup.company, search = jobSearch(s), pushKey = vapidPublicKey(), providers = aiRecipients(), groups = trustGroups(ctx);
  const has = (key: string) => !!setup.steps.find((x) => x.key === key)?.done;
  const brief = jobs.find((j) => j.kind === "daily_brief");
  const mail = { gmail: providerReady("gmail").ok, outlook: providerReady("outlook").ok, native };
  const w = { nom: ctx.userName.split(" ")[0], entreprise: ctx.companyName, ia: providers.map((x) => `${x.name} (${x.use})`).join(", "), metiers: (search.keywords.length ? search.keywords : hints.keywords).join(", ") || "à renseigner" };

  const current = currentChoices(ctx, rules, brief);
  const off: Record<string, boolean> = {
    identity: !!(c.siret && c.address), contact: !!(c.phone && c.email), form: !!(legal.legalForm || legal.rcs), insurance: !!legal.insurer, iban: !!legal.iban,
    ...Object.fromEntries(TRUST_KEYS.map((k) => [`trust_${k}`, !!ctx.trust?.[k] || !groups.includes(k)])),
    consent: !!ctx.aiConsent || !providers.length, push: !pushKey && !native, ads: !mailbox || !can(ctx, "prospects.read"), tenders: !can(ctx, "prospects.read"), campaign: !can(ctx, "prospects.read"),
    team: alone || has("team"), invite: alone, absence: alone, team_talk: alone, own_clients: has("clients"), prices: has("prices"), connect: ctx.disabledModules.has("connect"),
  };
  const values: Record<string, Record<string, string>> = {
    identity: { siret: c.siret ?? "", address: c.address ?? "" }, contact: { phone: c.phone ?? "", email: c.email ?? "" },
    tenders: { departments: (search.departments.length ? search.departments : hints.departments).join(", ") },
  };
  const chapters = GUIDE.map((ch) => ({
    ...ch,
    // Une réponse déjà donnée reste dans la liste : elle se relit et se change.
    steps: ch.steps.filter((x) => !off[x.id] || (progress.done[x.id] && !["ads", "tenders", "campaign", "consent", "push"].includes(x.id))).map((x): StepView => {
      const v: StepView = { ...x, state: x.need && states[x.need], current: x.options?.some((o) => o.value === current[x.id]) ? current[x.id] : undefined, values: values[x.id] };
      if (x.id === "pain") v.options = PROFILE.find((q) => q.key === "pain")!.options.map((o) => ({ value: o, label: o }));
      // Réponse donnée à l'inscription : l'assistant s'en souvient au lieu de la redemander.
      if (x.id === "pain" && profile.pain?.length) return { ...v, say: [`Vous m'avez dit ce qui vous prend le plus de temps : ${profile.pain.join(", ").toLowerCase()}. C'est par là qu'on commence.`], ask: undefined, many: undefined, options: [{ value: "ok", label: "Montrez-moi" }] };
      if (x.id === "margin" && s.laborHourlyCostCents) return words({ ...v, say: [x.say[0], `Vous m'avez déjà donné le coût d'une heure de travail : ${euros(s.laborHourlyCostCents)}.`], ask: undefined, inputs: undefined, quick: undefined }, w);
      if (x.id === "mailbox" && mailbox) return { ...v, say: ["C'est fait : votre boîte mail est reliée. Vos devis, vos factures et vos relances partiront de votre adresse, et les réponses arriveront ici."], more: undefined, ask: undefined, widget: undefined, options: [{ value: "done", label: "Parfait" }] };
      if (x.id === "mailbox" && !mail.gmail && !mail.outlook) return words({ ...v, ask: undefined, widget: undefined, more: undefined, say: [x.say[0], "Le branchement en un geste de Gmail et d'Outlook ouvre bientôt. D'ici là, il se fait dans Paramètres, Connexions."], options: [{ value: "later", label: SEEN }] }, w);
      return words(v, w);
    }),
  })).filter((ch) => ch.steps.length);
  return { name: w.nom, company: w.entreprise, chapters, progress, pain: profile.pain ?? [], ready: can(ctx, "ai.use") && !!getProvider(), pushKey, mail, deeds: deeds(found) };
}
const level = (n?: number) => (n === 2 || n === 3 ? String(n) : undefined);

/** Fait le réglage choisi, puis note la réponse. `label` : ce que la personne a répondu, tel qu'affiché. */
export async function answerGuide(ctx: Ctx, id: string, a: GuideAnswer, label: string) {
  canGuide(ctx);
  requirePerm(ctx, "admin.settings");
  const step = GUIDE.flatMap((c) => c.steps).find((x) => x.id === id);
  if (!step) throw new AppError("Question inconnue", "invalid");
  if (!a.later) await apply(ctx, id, a);
  // Réglages relus après le choix : la réponse s'ajoute sans rien écraser.
  await mutate(ctx, async (tx) => {
    const [c] = await tx.select({ s: companies.settings }).from(companies).where(eq(companies.id, ctx.companyId)).for("update");
    const g = c.s.guide ?? { done: {} }, later = (g.later ?? []).filter((x) => x !== id);
    const guide: GuideProgress = { ...g, done: { ...g.done, [id]: a.later ? LATER : label.trim().slice(0, 200) || SEEN }, later: a.later ? [...later, id] : later };
    await tx.update(companies).set({ settings: sql`${companies.settings} || ${JSON.stringify({ guide })}::jsonb` }).where(eq(companies.id, ctx.companyId));
  });
}

/** « Choisissez pour moi » : plusieurs réponses validées d'un coup. Chacune part des réglages laissés par la précédente. */
export async function answerMany(ctx: Ctx, list: { id: string; value?: string; label: string }[]) {
  for (const x of list.slice(0, 20)) await answerGuide(await loadCtx(ctx.userId, ctx.companyId), x.id, { value: x.value }, x.label);
}

async function apply(ctx: Ctx, id: string, a: GuideAnswer) {
  const v = a.value ?? "", send = autoSendOf(ctx.settings), company = (x: Parameters<typeof updateCompanySettings>[1]) => updateCompanySettings(ctx, x);
  const auto = (x: Partial<AutoSend>) => saveAutoSend(ctx, { ...send, ...x });
  const one = (...ok: string[]) => { if (!ok.includes(v) && !settingLabel(id, v)) throw new AppError("Choisissez une des réponses proposées", "invalid"); return v; };
  const rule = async (trigger: string, enabled: boolean) => { for (const r of await listAutomations(ctx)) if (r.trigger === trigger && r.enabled !== enabled) await updateAutomation(ctx, r.id, { enabled }); };
  const free = (module: string, n: string) => company({ autonomy: { ...ctx.settings.autonomy, [module]: n === "3" ? 3 : 2 } });
  if (id.startsWith("trust_")) return void (await saveAssistantTrust(ctx, { ...ctx.trust, [id.slice(6) as TrustKey]: one("ask", "auto") }));
  if (RULE[id]) return rule(RULE[id], one("yes", "no") === "yes");
  switch (id) {
    case "pain": if (a.values?.length) await saveProfile(ctx, { pain: a.values }); return;
    case "consent": return saveAiConsent(ctx, one("yes", "no") as "yes" | "no");
    case "vat": return void (await company({ legal: { ...ctx.settings.legal, vatExempt: one("20", "10", "5.5", "none") === "none" }, ...(v !== "none" && { defaultVatRate: Number(v) }) }));
    case "terms": return void (await company({ paymentTermsDays: Number(one("0", "15", "30", "45")) }));
    case "deposit": {
      const depositPercent = Number(one("0", "20", "30", "40", "50"));
      return void (await mutate(ctx, (tx) => tx.update(companies).set({ settings: sql`${companies.settings} || ${JSON.stringify({ depositPercent })}::jsonb` }).where(eq(companies.id, ctx.companyId))));
    }
    case "appointment": return auto({ appointment: { ...send.appointment, on: one("24", "48", "no") !== "no", ...(v !== "no" && { hours: Number(v) }) } });
    case "weekly": { const [day, hour] = one("5-17", "1-9", "no").split("-").map(Number); return auto({ weekly: v === "no" ? { ...send.weekly, on: false } : { on: true, day, hour } }); }
    case "order": return auto({ order: one("no", "150", "300", "500") === "no" ? { ...send.order, on: false } : { on: true, capCents: Number(v) * 100, monthCents: Number(v) * 400 } });
    case "supplier": return auto({ supplier: { on: one("yes", "no") === "yes" } });
    case "subs": return auto({ documents: { on: one("yes", "no") === "yes" } });
    case "tenders": {
      if (v) one();
      const departments = (a.fields?.departments ?? (v === "no" ? "" : v)).toUpperCase().split(/[\s,;]+/).filter(Boolean), now = jobSearch(ctx.settings);
      const keywords = now.keywords.length ? now.keywords : (await jobSearchHints(ctx)).keywords;
      // Vide : la recherche est coupée, ce qui était réglé reste.
      if (!departments.length) return ctx.settings.jobSearch ? void (await saveJobSearch(ctx, { ...now, keywords, tenders: false })) : undefined;
      return void (await saveJobSearch(ctx, { ...now, keywords, departments, tenders: true }));
    }
    case "ads": {
      const now = jobSearch(ctx.settings), hints = await jobSearchHints(ctx), departments = now.departments.length ? now.departments : hints.departments;
      if (one("yes", "no") === "no" && !ctx.settings.jobSearch) return;
      return void (await saveJobSearch(ctx, { ...now, keywords: now.keywords.length ? now.keywords : hints.keywords, departments, tenders: now.tenders && !!departments.length && !!ctx.settings.jobSearch, autoReply: v === "yes" }));
    }
    case "site": await rule("quote.accepted", true); return void (await free("clients", one("2", "3")));
    case "stock": await rule("stock.low", one("2", "3", "no") !== "no"); return v === "no" ? undefined : void (await free("stock", v));
    case "reminders": {
      await rule("invoice.overdue", one("3-10", "7-14", "15-30", "no") !== "no");
      if (v === "no") return;
      const [first, second] = v.split("-").map(Number), now = delaysOf(ctx);
      return void (await saveReminderDelays(ctx, { ...now, first, second, notice: Math.max(now.notice, second + 15) }));
    }
    case "reminders_send": return void (await free("billing", one("2", "3")));
    case "photos": return void (await company({ autoInspectPhotos: one("yes", "no") === "yes" }));
    case "review": return void (await company({ autoReviewSites: one("yes", "no") === "yes" }));
    case "brief": return setJob(ctx, "daily_brief", one("6", "7", "8", "no") !== "no", v === "no" ? null : Number(v));
    case "agents": return void (await company({ agents: { dailyLimit: 50, ...ctx.settings.agents, enabled: one("yes", "no") === "yes" } }));
    case "advice": {
      const advice = one("yes", "no") === "yes";
      return void (await mutate(ctx, (tx) => tx.update(companies).set({ settings: sql`${companies.settings} || ${JSON.stringify({ advice })}::jsonb` }).where(eq(companies.id, ctx.companyId))));
    }
    case "hide": { const hide = (a.values ?? []).filter((x) => HIDEABLE.includes(x)); return void (await company({ disabledModules: [...(ctx.settings.disabledModules ?? []).filter((x) => !HIDEABLE.includes(x)), ...hide] })); }
  }
}

export async function finishGuide(ctx: Ctx) {
  if (ctx.role === "worker") return void (await mutate(ctx, (tx) => tx.update(memberships).set({ preferences: sql`${memberships.preferences} || '{"guided":true}'::jsonb` }).where(eq(memberships.id, ctx.membershipId))));
  canGuide(ctx);
  await withSystem((tx) => tx.update(companies).set({ settings: sql`${companies.settings} || jsonb_build_object('guide', coalesce(${companies.settings}->'guide', '{"done":{}}'::jsonb) || '{"finished":true}'::jsonb)` }).where(eq(companies.id, ctx.companyId)));
  if (!ctx.settings.guide?.later?.length) await completeOnboarding(await loadCtx(ctx.userId, ctx.companyId));
}

const EMPTY = new Set(["comment", "faire", "fait", "quoi", "est", "que", "qui", "les", "des", "une", "pour", "dans", "avec", "mon", "mes", "vous", "puis", "peux", "peut", "cest", "ca", "ou", "sur", "je", "tu"]);
/** Question posée pendant la découverte, sans IA : la réponse vient des explications de la découverte et du mode d'emploi. Un mot rare compte plus qu'un mot courant. */
export function askGuide(ctx: Ctx, q: string): string | null {
  const asked = [...new Set(q.split(/[\s'’,.?!]+/).map(norm).filter((x) => x.length > 2 && !EMPTY.has(x)).map((x) => x.replace(/(s|x|er|ez)$/, "")))];
  const docs = [
    ...GUIDE.flatMap((c) => c.steps).map((x) => ({ title: x.name, lines: [...x.say, ...(x.more ?? [])] })).filter((d) => !d.lines.some((l) => l.includes("{"))),
    ...APP_GUIDE.filter((g) => !g.permission || can(ctx, g.permission)).map((g) => ({ title: g.where, lines: [g.how, `C'est dans ${g.where}.`] })),
  ].map((d) => ({ ...d, t: norm(d.title), b: norm(d.lines.join(" ")) }));
  const weight = asked.map((x) => 1 / Math.max(1, docs.filter((d) => d.t.includes(x) || d.b.includes(x)).length));
  const best = docs.map((d) => ({ d, hits: asked.filter((x) => d.t.includes(x) || d.b.includes(x)).length, n: asked.reduce((n, x, i) => n + (d.t.includes(x) ? 2 : d.b.includes(x) ? 1 : 0) * weight[i], 0) })).sort((x, y) => y.n - x.n)[0];
  return best && best.hits >= Math.max(1, asked.length / 2) ? best.d.lines.join("\n") : null;
}
