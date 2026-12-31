import "server-only";
import { STORY, type Need, type State } from "@/lib/story";
import { autoSendOf } from "@/lib/auto-send";
import { getProvider } from "../ai/providers";
import { autonomyFor } from "../ai/executor";
import { emailReady } from "../integrations/email";
import { getConnection, providerReady } from "../integrations/connections";
import { can, type Ctx } from "../permissions";
import { listAutomations } from "./automations";
import { cardPaymentsOpen } from "./invoice-payments";
import { jobSearch } from "./job-ads";

const ON: State = { is: "on" }, SOON: State = { is: "soon" }, LINKS = "/settings/connections";

/** Automatisation livrée avec l'application : son déclencheur, et l'outil qui attend un accord si l'entreprise n'a pas donné plus de liberté. */
const RULES: Partial<Record<Need, { trigger: string; tool?: string }>> = {
  site: { trigger: "quote.accepted", tool: "create_site_from_quote" },
  balance: { trigger: "site.status_changed" },
  reminder: { trigger: "invoice.overdue" },
  absence: { trigger: "absence.created" },
  extra: { trigger: "site.change_request_reported" },
  delivery: { trigger: "delivery.delayed" },
  restock: { trigger: "stock.low", tool: "prepare_restock" },
  docs30: { trigger: "subcontractor.document_expiring" },
  unusual: { trigger: "expense.unusual" },
};

/** Où en est chaque promesse de la découverte dans cette entreprise. Une promesse qui ne marche pas encore le dit. */
export async function needStates(ctx: Ctx) {
  const c = ctx.companyId, s = ctx.settings, send = autoSendOf(s), search = jobSearch(s), ai = !!getProvider();
  const [mail, phone, whatsapp, google, meta, linkedin, rules] = await Promise.all([
    emailReady(c), getConnection(c, "phone"), getConnection(c, "whatsapp"), getConnection(c, "google_business"), getConnection(c, "meta_social"), getConnection(c, "linkedin"),
    can(ctx, "automations.read") ? listAutomations(ctx) : [],
  ]);
  const account = (linked: unknown, open: boolean): State => (linked ? ON : open ? { is: "link", href: LINKS } : SOON);
  const mailed = (on: boolean, href = "/automations"): State => (!mail ? { is: "link", href: LINKS } : on ? ON : { is: "off", href });
  const states: Partial<Record<Need, State>> = {
    ai: ai ? ON : SOON,
    mail: mail ? ON : { is: "link", href: LINKS },
    phone: account(phone, providerReady("phone").ok && ai),
    whatsapp: account(whatsapp, providerReady("whatsapp").ok),
    google: account(google && (google.config as { auto?: string } | null)?.auto && (google.config as { auto?: string }).auto !== "off", providerReady("google_business").ok && ai),
    social: account(meta || linkedin, (providerReady("meta_social").ok || providerReady("linkedin").ok) && ai),
    card: cardPaymentsOpen() ? ON : SOON,
    photos: !ai ? SOON : s.autoInspectPhotos ? ON : { is: "off", href: "/sites" },
    tenders: search.keywords.length && search.tenders ? ON : { is: "off", href: "/prospects/requests" },
    ads: mailed(search.autoReply, "/prospects/requests"),
    order: mailed(send.order.on), weekly: mailed(send.weekly.on), appointment: mailed(send.appointment.on), supplier: mailed(send.supplier.on), documents: mailed(send.documents.on),
  };
  const alone = new Set<Need>();
  for (const [need, r] of Object.entries(RULES) as [Need, { trigger: string; tool?: string }][]) {
    // Une automatisation effacée ou coupée par l'entreprise n'est pas annoncée comme en service.
    states[need] = rules.some((a) => a.trigger === r.trigger && a.enabled) ? ON : { is: "off", href: "/automations" };
    if (r.tool && autonomyFor(ctx, r.tool, "background") === 3) alone.add(need);
  }
  return { states: states as Record<Need, State>, alone, rules };
}

/** Bilan de la découverte : tout ce que l'application fait, sujet par sujet, avec son état. */
export const deeds = ({ states, alone }: Awaited<ReturnType<typeof needStates>>) =>
  STORY.map((ch) => ({ name: ch.short, does: ch.does.map((d) => ({ by: d.need && alone.has(d.need) ? ("auto" as const) : d.by, text: d.text, state: d.need ? states[d.need] : ON })) }));
