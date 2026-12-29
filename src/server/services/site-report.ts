import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import sharp from "sharp";
import { companies, documents, purchaseOrders, siteDefects, siteEvents, suppliers, timeEntries, workers } from "../db/schema";
import { withSystem } from "../db";
import { can, requirePerm, type Ctx } from "../permissions";
import { forbidden } from "../lib/errors";
import { storage } from "../lib/storage";
import { renderReportPdf, type ReportInput } from "../pdf/report-pdf";
import { DEFECT_STATUS, PO_STATUS_LABEL, SITE_STATUS, TASK_STATUS, dateFr } from "@/lib/format";
import { parse, read, today, zDate, zId } from "./_base";
import { getSite360 } from "./sites";
import { visibilityScope } from "./documents";

const input = z.object({ id: zId, from: zDate.nullish(), to: zDate.nullish(), forClient: z.boolean().default(false) });
const EVENTS: Record<string, string> = { incident: "Incident", blocker: "Blocage", change_request: "Demande du client", report: "Compte rendu", note: "Note" };
const MAX_PHOTOS = 12;

/**
 * Rapport d'un chantier sur une période (7 derniers jours par défaut). Jamais de montant.
 * Version client : l'avancement, les travaux et les photos déjà partagées avec lui ; ni heures, ni incidents, ni commandes, ni équipe.
 */
/** La police du PDF n'a pas de flèche : la période est écrite en mots. */
const period = (a: string | null, b: string | null) => (a && b ? `du ${dateFr(a)} au ${dateFr(b)}` : a ? `à partir du ${dateFr(a)}` : b ? `pour le ${dateFr(b)}` : null);

export async function siteReportPdf(ctx: Ctx, raw: z.input<typeof input>) {
  requirePerm(ctx, "sites.read");
  if (ctx.role === "client" || ctx.role === "subcontractor") throw forbidden();
  const d = parse(input, raw);
  const to = d.to ?? today();
  const from = d.from ?? new Date(Date.parse(to) - 6 * 86_400_000).toISOString().slice(0, 10);
  // Droits et périmètre : ceux de la fiche chantier.
  const s360 = await getSite360(ctx, d.id);
  const s = s360.site;
  const [start, end] = [sql`(${from}::date)::timestamp at time zone 'Europe/Paris'`, sql`(${to}::date + 1)::timestamp at time zone 'Europe/Paris'`];
  const team = !d.forClient;
  const [events, defects, orders, hours, photos, manager] = await read(ctx, (tx) =>
    Promise.all([
      team ? tx.select().from(siteEvents).where(and(eq(siteEvents.siteId, d.id), or(and(gte(siteEvents.createdAt, start), lt(siteEvents.createdAt, end)), and(eq(siteEvents.status, "open"), inArray(siteEvents.kind, ["incident", "blocker"])))) ).orderBy(asc(siteEvents.createdAt)).limit(80) : [],
      team ? tx.select().from(siteDefects).where(and(eq(siteDefects.siteId, d.id), inArray(siteDefects.status, ["open", "fixed"]))).limit(50) : [],
      team && can(ctx, "stock.read") ? tx.select({ po: purchaseOrders, supplier: suppliers.name }).from(purchaseOrders).innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId)).where(and(eq(purchaseOrders.siteId, d.id), inArray(purchaseOrders.status, ["approved", "ordered", "partially_delivered", "delivered"]))).orderBy(desc(purchaseOrders.createdAt)).limit(30) : [],
      team && can(ctx, "time.read")
        ? tx.select({ name: sql<string>`trim(${workers.firstName} || ' ' || ${workers.lastName})`, h: sql<number>`(sum(extract(epoch from (coalesce(${timeEntries.endedAt}, now()) - ${timeEntries.startedAt})) / 3600 - ${timeEntries.breakMinutes} / 60.0))::float` }).from(timeEntries).innerJoin(workers, eq(workers.id, timeEntries.workerId)).where(and(eq(timeEntries.siteId, d.id), ne(timeEntries.status, "rejected"), gte(timeEntries.startedAt, start), lt(timeEntries.startedAt, end))).groupBy(workers.id).orderBy(asc(workers.firstName))
        : [],
      can(ctx, "documents.read")
        ? tx.select().from(documents).where(and(eq(documents.siteId, d.id), eq(documents.kind, "photo"), isNull(documents.deletedAt), isNull(documents.replacedAt), visibilityScope(ctx), d.forClient ? eq(documents.visibility, "client") : undefined, inArray(documents.mimeType, ["image/jpeg", "image/png", "image/webp"]), gte(documents.createdAt, start), lt(documents.createdAt, end))).orderBy(desc(documents.createdAt)).limit(MAX_PHOTOS)
        : [],
      s.managerEmployeeId ? tx.select({ name: sql<string>`trim(${workers.firstName} || ' ' || ${workers.lastName})` }).from(workers).where(eq(workers.id, s.managerEmployeeId)) : [],
    ]),
  );
  const [company] = await withSystem((tx) => tx.select().from(companies).where(eq(companies.id, ctx.companyId)));

  const tasksSeen = s360.tasks.filter((t) => t.status !== "cancelled");
  const isDone = (t: { status: string }) => t.status === "done" || t.status === "validated";
  const done = tasksSeen.filter((t) => isDone(t) && t.completedAt && t.completedAt.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }) >= from && t.completedAt.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }) <= to);
  const open = tasksSeen.filter((t) => !isDone(t));
  const day = today();
  const taskRow = (t: (typeof tasksSeen)[number]) => {
    const late = !isDone(t) && !!t.dueDate && t.dueDate < day;
    return { text: t.title, note: [period(t.startDate, t.dueDate), team ? t.blockedReason : null].filter(Boolean).join(" · "), tag: late && team ? "En retard" : TASK_STATUS[t.status]?.label, tone: isDone(t) ? ("green" as const) : (late || t.status === "blocked") && team ? ("red" as const) : ("gray" as const) };
  };
  const facts: [string, string | null | undefined][] = [
    ["Statut", SITE_STATUS[d.forClient && s.status === "delayed" ? "in_progress" : s.status]?.label],
    ["Référence", s.reference],
    ["Client", s360.client?.name],
    ["Adresse", [s.address, [s.postalCode, s.city].filter(Boolean).join(" ")].filter(Boolean).join(", ")],
    ["Dates prévues", period(s.startDate, s.endDate) ?? "à fixer"],
    ["Dates réelles", s.actualStartDate ? `${dateFr(s.actualStartDate)}${s.actualEndDate ? ` au ${dateFr(s.actualEndDate)}` : ", en cours"}` : null],
    ["Responsable", manager[0]?.name],
    ["Travaux", s.workType],
    ["Équipe", team ? s360.team.map((m) => `${m.worker.firstName} ${m.worker.lastName}`.trim()).join(", ") : null],
    ["Matériel sur place", team ? s360.equipment.map((e) => e.name).join(", ") : null],
  ];
  const sections: ReportInput["sections"] = [
    { title: "Travaux terminés sur la période", empty: "Aucune tâche terminée sur la période.", rows: done.map(taskRow) },
    { title: "Travaux en cours et à venir", empty: "Aucune tâche en attente.", rows: open.slice(0, 60).map(taskRow) },
    { title: "Incidents et journal", rows: events.map((e) => ({ text: `${EVENTS[e.kind] ?? "Note"} : ${e.title}`, note: [dateFr(e.createdAt), e.body].filter(Boolean).join(" · "), ...(["incident", "blocker"].includes(e.kind) ? { tag: e.status === "open" ? "Ouvert" : "Résolu", tone: e.status === "open" ? ("red" as const) : ("green" as const) } : {}) })) },
    { title: "Contrôle qualité", rows: defects.map((f) => ({ text: f.title, tag: DEFECT_STATUS[f.status]?.label, tone: f.status === "open" ? ("red" as const) : ("gray" as const) })) },
    { title: "Commandes et livraisons", rows: orders.map(({ po, supplier }) => ({ text: `${po.number} · ${supplier}`, note: po.deliveredAt ? `Livrée le ${dateFr(po.deliveredAt)}` : po.expectedDate ? `Livraison attendue le ${dateFr(po.expectedDate)}` : undefined, tag: PO_STATUS_LABEL[po.status]?.label, tone: po.status === "delivered" ? ("green" as const) : ("gray" as const) })) },
    { title: "Heures pointées", rows: hours.map((h) => ({ text: h.name, tag: `${h.h.toFixed(1).replace(".", ",")} h` })) },
  ];
  const images = await Promise.all(
    photos.map(async (p) => {
      try {
        // Réduites et redressées : un rapport doit pouvoir partir par email.
        const jpeg = await sharp(await storage().get(p.previewKey ?? p.storageKey)).rotate().resize({ width: 1100, height: 1100, fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 74 }).toBuffer();
        return { jpeg: new Uint8Array(jpeg), caption: [dateFr(p.createdAt), p.description || p.name].join(" · ") };
      } catch (e) {
        console.error("[rapport] photo illisible", e);
        return null;
      }
    }),
  );
  const bytes = await renderReportPdf({
    company: { name: company.legalName || company.name, address: company.address, phone: company.phone, email: company.email },
    title: s.name,
    period: from === to ? `Journée du ${dateFr(from)}` : `Du ${dateFr(from)} au ${dateFr(to)}`,
    facts: facts.filter((f): f is [string, string] => !!f[1]),
    progress: s.progress,
    sections,
    photos: images.filter((p) => p !== null),
  });
  return { bytes, filename: `Rapport ${s.name} ${to}.pdf` };
}
