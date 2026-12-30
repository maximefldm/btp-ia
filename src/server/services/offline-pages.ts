import "server-only";
import { can, grantOf, type Ctx } from "../permissions";
import { AppError } from "../lib/errors";
import { today } from "./_base";
import { listInvoices, listQuotes } from "./billing";
import { canCapture } from "./captures";
import { listClients } from "./clients";
import { canConnect } from "./connect";
import { canDispute, listDisputes } from "./disputes";
import { listDocuments } from "./documents";
import { listDrawings } from "./drawings";
import { canControl } from "./findings";
import { listChannels } from "./messaging";
import { canPassport } from "./passport";
import { listProspects } from "./prospects";
import { canRisks } from "./risks";
import { listSites } from "./sites";
import { listStock } from "./stock";
import { listTasks } from "./tasks";
import { canTwin } from "./twin";
import { listWorkers } from "./workers";

/**
 * Pages et fichiers à garder sur l'appareil pour travailler sans réseau. Chaque adresse vient des mêmes listes que l'application :
 * la personne n'y trouve que ce qu'elle a le droit d'ouvrir, et la page elle-même revérifie ses droits au moment d'être gardée.
 * `v` change avec la fiche, `hours` est l'âge à partir duquel une page qui n'a pas changé est reprise.
 */
export interface OfflinePage { url: string; v: string; hours: number }
export interface OfflineDoc { id: string; name: string; size: number }

const ACTIVE = ["planned", "in_progress", "paused", "delayed"];
const DOCS = new Set(["plan", "file", "contract", "report"]);
const DOC_MAX = 20_000_000;
const DOCS_TOTAL = 250_000_000;
const day = (n: number) => new Date(Date.parse(today()) + n * 86400_000).toISOString().slice(0, 10);

export async function offlinePages(ctx: Ctx): Promise<{ owner: string; pages: OfflinePage[]; documents: OfflineDoc[] }> {
  const staff = ctx.role !== "subcontractor";
  /** Une rubrique en panne ou refusée n'empêche pas de garder les autres. */
  const list = <T>(ok: boolean, fn: () => Promise<T[]>) => (ok ? fn().catch((e): T[] => { if (!(e instanceof AppError)) console.error("[hors ligne]", e); return []; }) : Promise.resolve([] as T[]));
  const [sites, clients, quotes, invoices, tasks, channels, workers, stock, prospects, disputes, docs, drawings] = await Promise.all([
    list(can(ctx, "sites.read"), () => listSites(ctx)),
    list(can(ctx, "clients.read"), () => listClients(ctx, { limit: 80 })),
    list(can(ctx, "quotes.read"), () => listQuotes(ctx, { page: 1 })),
    list(can(ctx, "invoices.read"), () => listInvoices(ctx, { page: 1 })),
    list(can(ctx, "tasks.read"), () => listTasks(ctx, { from: day(-7), to: day(21) })),
    list(can(ctx, "messaging.read"), () => listChannels(ctx)),
    list(can(ctx, "team.read"), () => listWorkers(ctx, { activeOnly: true })),
    list(can(ctx, "stock.read"), () => listStock(ctx)),
    list(can(ctx, "prospects.read"), () => listProspects(ctx)),
    list(canDispute(ctx), () => listDisputes(ctx)),
    list(can(ctx, "documents.read"), () => listDocuments(ctx, { limit: 400 })),
    list(staff && can(ctx, "documents.read"), () => listDrawings(ctx)),
  ]);
  const active = sites.filter((s) => ACTIVE.includes(s.status));
  const pages: OfflinePage[] = [];
  /** Listes et tableaux : reprises toutes les 2 heures d'utilisation. */
  const hot = (ok: boolean, ...urls: string[]) => ok && urls.forEach((url) => pages.push({ url, v: "", hours: 2 }));
  const each = (rows: { id: string; at: Date | string | null | undefined }[], max: number, base: string, hours = 72) =>
    rows.slice(0, max).forEach((r) => pages.push({ url: `${base}/${r.id}`, v: r.at ? String(new Date(r.at).getTime()) : "", hours }));

  // Dans l'ordre d'importance sur un chantier : si la connexion se coupe en route, l'essentiel est déjà là.
  hot(true, "/field", "/");
  hot(can(ctx, "sites.read"), "/sites");
  hot(can(ctx, "tasks.read"), "/planning");
  hot(can(ctx, "time.read"), "/time");
  hot(can(ctx, "messaging.read"), "/messages");
  each(active.map((s) => ({ id: s.id, at: s.updatedAt })), 25, "/sites", 6);
  each(channels.map((c) => ({ id: c.channel.id, at: c.lastAt })), 25, "/messages", 168);
  each(tasks.filter((t) => !["validated", "cancelled"].includes(t.status)).map((t) => ({ id: t.id, at: t.updatedAt })), 60, "/planning/tasks", 48);
  for (const s of active.slice(0, 12)) {
    const at = String(new Date(s.updatedAt).getTime());
    const sub = (ok: boolean, path: string) => ok && pages.push({ url: `/sites/${s.id}/${path}`, v: at, hours: 24 });
    sub(can(ctx, "documents.read"), "photos");
    sub(staff, "quality");
    sub(canControl(ctx), "controle");
    sub(canTwin(ctx), "jumeau");
    sub(can(ctx, "stock.read") && staff, `../../materiaux?site=${s.id}`);
  }
  hot(can(ctx, "tasks.read"), "/planning/calendar", "/planning/gantt");
  hot(can(ctx, "clients.read"), "/clients");
  hot(can(ctx, "quotes.read"), "/quotes");
  hot(can(ctx, "invoices.read"), "/invoices");
  hot(can(ctx, "documents.read"), "/documents");
  hot(can(ctx, "stock.read"), "/stock", "/stock/scan");
  hot(can(ctx, "stock.read") && staff, "/materiaux", "/purchases");
  hot(can(ctx, "team.read"), "/team");
  hot(can(ctx, "absences.read"), "/team/absences");
  hot(can(ctx, "clients.write"), "/clients/new");
  hot(can(ctx, "sites.write"), "/sites/new");
  hot(can(ctx, "quotes.write"), "/quotes/new", "/quotes/prices");
  hot(can(ctx, "invoices.write"), "/invoices/new");
  hot(canCapture(ctx), "/capture");
  hot(canControl(ctx) || canRisks(ctx), "/a-surveiller");
  hot(canControl(ctx), "/a-surveiller?vue=documents", "/a-surveiller?vue=avancement");
  hot(canRisks(ctx), "/a-surveiller?vue=risques");
  hot(staff && can(ctx, "sites.read"), "/memoire");
  hot(staff && can(ctx, "documents.read"), "/sites/drawings");
  hot(can(ctx, "inbox.read"), "/inbox");
  hot(can(ctx, "finance.read"), "/finance", "/finance/receipt");
  hot(grantOf(ctx, "finance.read")?.scope === "all", "/finance/cash");
  hot(can(ctx, "prospects.read"), "/prospects");
  hot(canPassport(ctx), "/passeports");
  hot(canDispute(ctx), "/litiges");
  hot(canConnect(ctx), "/connect");
  hot(true, "/notifications", "/settings", "/settings/appareil", "/aide", "/decouvrir");
  hot(can(ctx, "ai.use"), "/assistant");
  each(drawings.map((d) => ({ id: d.id, at: d.updatedAt })), 25, "/sites/drawings");
  each(clients.map((c) => ({ id: c.id, at: c.updatedAt })), 60, "/clients");
  each(quotes.map((q) => ({ id: q.quote.id, at: q.quote.updatedAt })), 40, "/quotes");
  each(invoices.map((i) => ({ id: i.invoice.id, at: i.invoice.updatedAt })), 40, "/invoices");
  each(workers.map((w) => ({ id: w.id, at: w.updatedAt })), 30, "/team");
  each(stock.map(({ item }) => ({ id: item.id, at: item.updatedAt })), 40, "/stock");
  each(prospects.map((p) => ({ id: p.id, at: p.updatedAt })), 20, "/prospects");
  each(disputes.map((d) => ({ id: d.id, at: d.createdAt })), 10, "/litiges", 24);

  const ids = new Set(active.map((s) => s.id));
  let total = 0;
  const documents = docs
    .filter((d) => d.siteId && ids.has(d.siteId) && DOCS.has(d.kind) && d.sizeBytes <= DOC_MAX)
    .sort((a, b) => Number(b.kind === "plan") - Number(a.kind === "plan"))
    .filter((d) => (total += d.sizeBytes) <= DOCS_TOTAL)
    .slice(0, 150)
    .map((d) => ({ id: d.id, name: d.name, size: d.sizeBytes }));
  return { owner: `${ctx.userId}:${ctx.companyId}`, pages: pages.map((p) => ({ ...p, url: p.url.replace(/\/sites\/[^/]+\/\.\.\/\.\.\//, "/") })).slice(0, 380), documents };
}
