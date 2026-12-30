import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import sharp from "sharp";
import { withSystem, type Tx } from "../db";
import { companies, documents, expenses, installedEquipment, siteDefects, siteHandovers, sites, siteZones, stockItems, stockMovements, suppliers, zoneMaterials } from "../db/schema";
import { assertSiteAccess, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, notFound } from "../lib/errors";
import { randomToken, sha256 } from "../lib/crypto";
import { storage } from "../lib/storage";
import { renderReportPdf, type ReportInput } from "../pdf/report-pdf";
import { dateFr, periodFr, qtyFr } from "@/lib/format";
import { HANDOVER_SECTIONS, MAY_BE_EMPTY, SECTION_KEYS, legalWarranties, monthsAfter, type HandoverSection } from "@/lib/handover";
import { mutate, parse, read, today, zDate, zId, zOptText, zText } from "./_base";
import { storeDocument, visibleDocumentScope } from "./documents";
import { loadSiteFile } from "./site-check";

/** Lien remis au client : un an, révocable. */
const DAYS = 365;
const MAX_PHOTOS = 30;

function guard(ctx: Ctx, write = false) {
  if (ctx.role === "client" || ctx.role === "subcontractor") throw notFound("Dossier");
  requirePerm(ctx, write ? "sites.write" : "sites.read");
  requirePerm(ctx, "documents.read");
}

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
// Jamais proposés au client d'office : prix d'achat, devis et factures, contrats internes.
const MONEY = /\b(facture|devis|avoir|tarif|bon de commande|bc-\d|prix|budget|marge|contrat|salaire|arret)\b/;
function sectionOf(d: { name: string; kind: string; mimeType: string }): HandoverSection | null {
  const n = plain(d.name);
  if (d.kind === "photo") return "photos";
  if (["quote_pdf", "invoice_pdf", "render", "survey", "contract"].includes(d.kind) || MONEY.test(n)) return null;
  if (d.kind === "plan" || /\b(plan|coupe|facade|schema)s?\b/.test(n)) return "plans";
  if (/attestation|conform|consuel|certificat|essai|mise en service|qualigaz|diagnostic|decennale|proces[ -]verbal|\bpv\b|bordereau/.test(n)) return "conformity";
  if (/notice|mode d.?emploi|entretien|manuel|garantie/.test(n)) return "notices";
  if (d.kind === "model" || /fiche|technique|\bdtu\b|avis|etude|note de calcul|cctp|descriptif/.test(n)) return "technical";
  return null;
}

type Item = { label: string; detail?: string; documentId?: string; internal?: boolean };
export interface HandoverContent { key: HandoverSection; title: string; items: Item[]; status: "ok" | "missing" | "not_needed"; hint: string }

export async function buildHandover(tx: Tx, siteId: string) {
  const f = await loadSiteFile(tx, siteId);
  if (!f) throw notFound("Chantier");
  const [h] = await tx.select().from(siteHandovers).where(eq(siteHandovers.siteId, siteId));
  const equipment = await tx.select({ e: installedEquipment, supplier: suppliers.name, noticeName: documents.name }).from(installedEquipment).leftJoin(suppliers, eq(suppliers.id, installedEquipment.supplierId)).leftJoin(documents, and(eq(documents.id, installedEquipment.noticeId), isNull(documents.deletedAt))).where(eq(installedEquipment.siteId, siteId)).orderBy(asc(installedEquipment.name));
  const defects = await tx.select().from(siteDefects).where(and(eq(siteDefects.siteId, siteId), sql`${siteDefects.status} in ('open','fixed','verified')`)).orderBy(asc(siteDefects.createdAt));
  const used = await tx.select({ name: stockItems.name, unit: stockItems.unit, quantity: sql<number>`(-sum(${stockMovements.delta}))::float` }).from(stockMovements).innerJoin(stockItems, eq(stockItems.id, stockMovements.stockItemId)).where(and(eq(stockMovements.siteId, siteId), eq(stockItems.kind, "consumable"), inArray(stockMovements.reason, ["out", "return"]))).groupBy(stockItems.id, stockItems.name, stockItems.unit).having(sql`-sum(${stockMovements.delta}) > 0`);
  // Justificatifs de dépenses et rapports générés ici : ils portent des montants ou feraient doublon.
  const receipts = new Set((await tx.select({ id: expenses.documentId }).from(expenses).where(and(eq(expenses.siteId, siteId), sql`${expenses.documentId} is not null`))).map((r) => r.id));
  const visibility = new Map((await tx.select({ id: documents.id, visibility: documents.visibility, annotated: documents.annotatedFromId, takenAt: documents.takenAt }).from(documents).where(and(eq(documents.siteId, siteId), isNull(documents.deletedAt), ne(documents.visibility, "chat")))).map((d) => [d.id, d]));

  const current = f.docs.filter((d) => !d.replacedAt && d.id !== h?.pdfId);
  const added = new Set(h?.status === "draft" ? h.documentIds : []);
  const removed = new Set(h?.excluded ?? []);
  const photos = current.filter((d) => d.kind === "photo" && !visibility.get(d.id)?.annotated);
  // Les photos déjà partagées avec le client d'abord, puis réparties sur la durée du chantier.
  const shared = photos.filter((p) => visibility.get(p.id)?.visibility === "client"), rest = photos.filter((p) => !shared.includes(p));
  const room = Math.max(MAX_PHOTOS - shared.length, 0);
  const auto = new Set([...shared.slice(0, MAX_PHOTOS), ...(rest.length <= room ? rest : Array.from({ length: room }, (_, i) => rest[Math.round((i * (rest.length - 1)) / Math.max(room - 1, 1))]))].map((p) => p.id));
  const docs = current.map((d) => {
    const section = sectionOf(d);
    const suggested = !receipts.has(d.id) && (section === "photos" ? auto.has(d.id) : !!section);
    return { id: d.id, name: d.name, kind: d.kind, mimeType: d.mimeType, sizeBytes: d.sizeBytes, at: visibility.get(d.id)?.takenAt ?? d.createdAt, description: d.description, section: section ?? "technical" as HandoverSection, suggested, internal: visibility.get(d.id)?.visibility === "internal", on: added.has(d.id) || (suggested && !removed.has(d.id)) };
  });
  const notices = new Set(equipment.map((x) => x.e.noticeId).filter(Boolean));
  for (const d of docs) if (notices.has(d.id)) { d.section = "notices"; d.suggested = true; d.on = !removed.has(d.id); }
  const from = (s: HandoverSection): Item[] => docs.filter((d) => d.on && d.section === s).map((d) => ({ label: d.name, detail: dateFr(d.at), documentId: d.id, internal: d.internal }));

  const done = f.tasks.filter((t) => t.status === "done" || t.status === "validated");
  const accepted = f.quotes.filter((q) => q.status === "accepted");
  const reception = h?.receptionOn ?? null;
  const received = f.orderLines.filter((l) => l.l.receivedQuantity > 0);
  const zoneNames = new Map((await tx.select({ id: siteZones.id, name: siteZones.name }).from(siteZones).where(eq(siteZones.siteId, siteId))).map((x) => [x.id, x.name]));
  const mats = new Map<string, Item>();
  const addMat = (label: string, detail: string) => { if (!mats.has(plain(label))) mats.set(plain(label), { label, detail }); };
  for (const { l } of received) addMat(l.label, `${qtyFr(l.receivedQuantity)} ${l.unit}, ${f.orders.find((o) => o.po.id === l.purchaseOrderId)?.supplier ?? ""}`);
  const placed = await tx.select().from(zoneMaterials).where(eq(zoneMaterials.siteId, siteId)).orderBy(asc(zoneMaterials.label));
  // Un matériau noté sur place dit la référence et l'endroit : il remplace la ligne de commande du même nom.
  for (const p of placed) mats.set(plain(p.label), { label: p.label, detail: [p.brand, p.reference && `réf. ${p.reference}`, p.quantity != null && `${qtyFr(p.quantity)} ${p.unit ?? ""}`.trim(), zoneNames.get(p.zoneId ?? "")].filter(Boolean).join(", ") });
  for (const u of used) addMat(u.name, `${qtyFr(u.quantity)} ${u.unit}, du dépôt`);
  const content: Record<HandoverSection, Item[]> = {
    plans: from("plans"), technical: from("technical"), conformity: from("conformity"), notices: from("notices"), photos: from("photos"),
    equipment: equipment.map(({ e }) => ({ label: [e.name, e.brand, e.model].filter(Boolean).join(" "), detail: [e.place, e.serial && `n° ${e.serial}`, e.installedOn && `posé le ${dateFr(e.installedOn)}`].filter(Boolean).join(", ") })),
    materials: [...mats.values()],
    // Le nom seulement : ni prix, ni conditions.
    suppliers: [...new Set([...f.orders.filter((o) => ["partially_delivered", "delivered", "closed"].includes(o.po.status)).map((o) => o.supplier), ...equipment.map((x) => x.supplier).filter((s): s is string => !!s)])].map((label) => ({ label })),
    works: done.map((t) => ({ label: t.title, detail: t.completedAt ? `terminé le ${dateFr(t.completedAt)}` : t.dueDate ? periodFr(t.startDate, t.dueDate) : undefined })),
    changes: [
      ...accepted.filter((q) => q.parentQuoteId).map((q) => ({ label: q.title, detail: `Avenant ${q.number}, signé le ${dateFr(q.acceptedAt ?? q.updatedAt)}` })),
      ...f.docs.filter((d) => d.kind === "plan" && !d.replacedAt && d.versionNo > 1).map((d) => ({ label: `Plan modifié : ${d.name}`, detail: `version ${d.versionNo}, ${dateFr(d.createdAt)}` })),
    ],
    reserves: defects.map((d) => ({ label: d.title, detail: [d.location, d.status === "verified" ? `levée le ${dateFr(d.verifiedAt)}` : d.status === "fixed" ? "reprise, à vérifier" : "à reprendre"].filter(Boolean).join(", ") })),
    warranties: [
      ...(reception ? legalWarranties(reception).map((w) => ({ label: `${w.label}, jusqu'au ${dateFr(w.until)}`, detail: `${w.covers} (${w.source})` })) : []),
      ...equipment.filter(({ e }) => e.warrantyMonths && (e.installedOn ?? reception)).map(({ e }) => ({ label: `${e.name} : garantie du fabricant jusqu'au ${dateFr(monthsAfter((e.installedOn ?? reception)!, e.warrantyMonths!))}`, detail: [e.brand, e.model].filter(Boolean).join(" ") || undefined })),
    ],
  };
  const off = new Set(h?.notNeeded ?? []);
  const sections: HandoverContent[] = SECTION_KEYS.map((key) => {
    const items = content[key];
    // Sans date de réception, les garanties du fabricant ne suffisent pas à remplir la rubrique.
    const filled = key === "warranties" ? !!reception : items.length > 0;
    return { key, title: HANDOVER_SECTIONS[key].title, items, status: off.has(key) ? "not_needed" : filled || MAY_BE_EMPTY.includes(key) ? "ok" : "missing", hint: HANDOVER_SECTIONS[key].missing };
  });
  const open = defects.filter((d) => d.status !== "verified").length;
  const undone = f.tasks.filter((t) => !done.includes(t)).length;
  const counted = sections.filter((s) => s.status !== "not_needed");
  return {
    file: f, handover: h ?? null, sections, docs, equipment: equipment.map((x) => ({ ...x.e, supplier: x.supplier, noticeName: x.noticeName })),
    ready: Math.round((counted.filter((s) => s.status === "ok").length / Math.max(counted.length, 1)) * 100),
    blockers: [open && `${open} réserve${open > 1 ? "s" : ""} pas encore levée${open > 1 ? "s" : ""}`, undone && `${undone} tâche${undone > 1 ? "s" : ""} pas terminée${undone > 1 ? "s" : ""}`, !reception && "La date de réception manque"].filter((x): x is string => !!x),
  };
}

export async function handoverView(ctx: Ctx, siteId: string) {
  guard(ctx);
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.read", siteId);
    await assertSiteAccess(tx, ctx, "documents.read", siteId);
    const { file, handover, ...rest } = await buildHandover(tx, siteId);
    // Le dossier est commun, mais chacun n'y lit que les documents auxquels il a droit.
    const ids = rest.docs.map((d) => d.id);
    const seen = new Set(ids.length ? (await tx.select({ id: documents.id }).from(documents).where(and(inArray(documents.id, ids), await visibleDocumentScope(tx, ctx)))).map((d) => d.id) : []);
    rest.docs = rest.docs.filter((d) => seen.has(d.id));
    rest.sections = rest.sections.map((s) => ({ ...s, items: s.items.filter((i) => !i.documentId || seen.has(i.documentId)) }));
    return { ...rest, site: { id: file.site.id, name: file.site.name, status: file.site.status, endDate: file.site.actualEndDate ?? file.site.endDate }, client: file.client, handover: handover && { ...handover, tokenHash: undefined, linked: !!handover.tokenHash && !!handover.expiresAt && handover.expiresAt > new Date() } };
  });
}
export type HandoverView = Awaited<ReturnType<typeof handoverView>>;

const draft = async (tx: Tx, ctx: Ctx, siteId: string) => {
  await assertSiteAccess(tx, ctx, "sites.write", siteId);
  await tx.insert(siteHandovers).values({ companyId: ctx.companyId, siteId, createdBy: ctx.userId }).onConflictDoNothing();
  const [h] = await tx.select().from(siteHandovers).where(eq(siteHandovers.siteId, siteId)).for("update");
  if (!h) throw notFound("Dossier");
  return h;
};
const onlyDraft = (h: { status: string }) => { if (h.status !== "draft") throw new AppError("Le dossier est déjà remis : rouvrez-le pour le modifier", "conflict"); };

export const handoverInput = z.object({ siteId: zId, receptionOn: zDate.nullish(), receptionReserves: z.boolean().optional(), intro: zOptText(3000), notNeeded: z.array(z.enum(SECTION_KEYS)).max(20).optional(), documentIds: z.array(zId).max(400).optional() });
/** Réglages du dossier : date de réception, rubriques sans objet, documents gardés. */
export async function saveHandover(ctx: Ctx, input: z.input<typeof handoverInput>) {
  guard(ctx, true);
  const d = parse(handoverInput, input);
  if (d.receptionOn && d.receptionOn > today()) throw new AppError("La réception ne peut pas être dans le futur", "invalid");
  return mutate(ctx, async (tx) => {
    const h = await draft(tx, ctx, d.siteId);
    onlyDraft(h);
    const set: Partial<typeof siteHandovers.$inferInsert> = {};
    if (d.receptionOn !== undefined) set.receptionOn = d.receptionOn;
    if (d.receptionReserves !== undefined) set.receptionReserves = d.receptionReserves;
    if (d.intro !== undefined) set.intro = d.intro;
    if (d.notNeeded) set.notNeeded = d.notNeeded;
    if (d.documentIds) {
      const { docs } = await buildHandover(tx, d.siteId);
      const keep = new Set(d.documentIds);
      if ([...keep].some((id) => !docs.some((x) => x.id === id))) throw notFound("Document");
      set.excluded = docs.filter((x) => x.suggested && !keep.has(x.id)).map((x) => x.id);
      set.documentIds = docs.filter((x) => !x.suggested && keep.has(x.id)).map((x) => x.id);
    }
    if (!Object.keys(set).length) return h;
    const [row] = await tx.update(siteHandovers).set(set).where(eq(siteHandovers.id, h.id)).returning();
    await record(tx, ctx, { type: "handover.updated", entityType: "site", entityId: d.siteId, payload: { fields: Object.keys(set) } });
    return row;
  });
}

export const equipmentInput = z.object({ siteId: zId, name: zText(200), brand: zOptText(120), model: zOptText(120), serial: zOptText(120), place: zOptText(200), supplierId: zId.nullish(), installedOn: zDate.nullish(), warrantyMonths: z.number().int().min(1).max(600).nullish(), maintenance: zOptText(1000), noticeId: zId.nullish(), zoneId: zId.nullish(), careMonths: z.number().int().min(1).max(240).nullish() });
export async function saveEquipment(ctx: Ctx, input: z.input<typeof equipmentInput>, id?: string) {
  guard(ctx, true);
  const d = parse(equipmentInput, input);
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", d.siteId);
    if (d.noticeId) {
      const [doc] = await tx.select({ siteId: documents.siteId }).from(documents).where(and(eq(documents.id, d.noticeId), isNull(documents.deletedAt), ne(documents.visibility, "chat")));
      if (doc?.siteId !== d.siteId) throw new AppError("Cette notice n'appartient pas à ce chantier", "invalid");
    }
    if (d.zoneId) {
      const [zone] = await tx.select({ id: siteZones.id }).from(siteZones).where(and(eq(siteZones.id, d.zoneId), eq(siteZones.siteId, d.siteId), isNull(siteZones.deletedAt)));
      if (!zone) throw notFound("Zone");
    }
    if (d.supplierId && !(await tx.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, d.supplierId))).length) throw notFound("Fournisseur");
    const [row] = id
      ? await tx.update(installedEquipment).set(d).where(and(eq(installedEquipment.id, parse(zId, id)), eq(installedEquipment.siteId, d.siteId))).returning()
      : await tx.insert(installedEquipment).values({ ...d, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    if (!row) throw notFound("Équipement");
    await record(tx, ctx, { type: id ? "equipment.updated" : "equipment.installed", entityType: "site", entityId: d.siteId, payload: { equipmentId: row.id, name: row.name } });
    return row;
  });
}
export async function deleteEquipment(ctx: Ctx, id: string) {
  guard(ctx, true);
  return mutate(ctx, async (tx) => {
    const [e] = await tx.select().from(installedEquipment).where(eq(installedEquipment.id, parse(zId, id)));
    if (!e?.siteId) throw notFound("Équipement");
    await assertSiteAccess(tx, ctx, "sites.write", e.siteId);
    await tx.delete(installedEquipment).where(eq(installedEquipment.id, e.id));
    await record(tx, ctx, { type: "equipment.removed", entityType: "site", entityId: e.siteId, payload: { name: e.name } });
  });
}

async function pdfOf(ctx: Ctx, b: Awaited<ReturnType<typeof buildHandover>>) {
  const [company] = await withSystem((tx) => tx.select().from(companies).where(eq(companies.id, ctx.companyId)));
  const { site } = b.file;
  const h = b.handover;
  const photos = b.docs.filter((d) => d.on && d.section === "photos" && /^image\/(jpeg|png|webp)$/.test(d.mimeType)).sort((x, y) => x.at.getTime() - y.at.getTime()).slice(0, MAX_PHOTOS);
  const keys = photos.length ? await read(ctx, (tx) => tx.select({ id: documents.id, key: sql<string>`coalesce(${documents.previewKey}, ${documents.storageKey})` }).from(documents).where(inArray(documents.id, photos.map((p) => p.id)))) : [];
  const images = (await Promise.all(photos.map(async (p) => {
    try {
      const jpeg = await sharp(await storage().get(keys.find((k) => k.id === p.id)!.key)).rotate().resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: true }).flatten({ background: "#fff" }).jpeg({ quality: 72 }).toBuffer();
      return { jpeg: new Uint8Array(jpeg), caption: [dateFr(p.at), p.description || p.name].join(" · ") };
    } catch (e) {
      console.error("[fin de chantier] photo illisible", e);
      return null;
    }
  }))).filter((x) => x !== null);
  const facts: [string, string | null | undefined][] = [
    ["Client", b.file.client?.name], ["Adresse", [site.address, [site.postalCode, site.city].filter(Boolean).join(" ")].filter(Boolean).join(", ")],
    ["Référence", site.reference], ["Travaux", site.workType],
    ["Dates", site.actualStartDate || site.startDate ? periodFr(site.actualStartDate ?? site.startDate, site.actualEndDate ?? site.endDate) : null],
    ["Réception", h?.receptionOn ? `${dateFr(h.receptionOn)}, ${h.receptionReserves ? "avec" : "sans"} réserves` : null],
    ["Assureur décennal", [company.settings.legal?.insurer, company.settings.legal?.insurancePolicy].filter(Boolean).join(", contrat ")],
    ["Contact", [company.phone, company.email].filter(Boolean).join(", ")],
  ];
  const sections: ReportInput["sections"] = b.sections.filter((s) => s.status !== "not_needed" && s.key !== "photos" && s.items.length).map((s) => ({ title: s.title, rows: s.items.map((i) => ({ text: i.label, note: i.detail })) }));
  const care = b.equipment.filter((e) => e.maintenance);
  if (care.length) sections.splice(sections.findIndex((s) => s.title === HANDOVER_SECTIONS.equipment.title) + 1, 0, { title: "Entretien conseillé", rows: care.map((e) => ({ text: e.name, note: e.maintenance! })) });
  return renderReportPdf({
    company: { name: company.legalName || company.name, address: company.address, phone: company.phone, email: company.email },
    kind: "Dossier de fin de chantier", title: site.name, period: `Établi le ${dateFr(today())}`, progress: null,
    notice: [h?.intro, "Les garanties légales s'appliquent selon la nature des travaux et les conditions du Code civil."].filter(Boolean).join(" "),
    facts: facts.filter((f): f is [string, string] => !!f[1]), sections, photos: images,
  });
}

/** Aperçu avant de remettre le dossier. */
export async function handoverPdf(ctx: Ctx, siteId: string) {
  guard(ctx);
  const b = await read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.read", siteId);
    await assertSiteAccess(tx, ctx, "documents.read", siteId);
    return buildHandover(tx, siteId);
  });
  return { bytes: await pdfOf(ctx, b), filename: `Dossier de fin de chantier ${b.file.site.name}.pdf` };
}

/**
 * Remet le dossier : la liste des documents est figée, le PDF est rangé dans le chantier, et un lien personnel est créé.
 * Rien n'est envoyé d'ici : la personne transmet le lien elle-même.
 */
export async function deliverHandover(ctx: Ctx, input: { siteId: string; recipientName: string; recipientEmail?: string | null; confirm: boolean }) {
  guard(ctx, true);
  requirePerm(ctx, "documents.write");
  const d = parse(z.object({ siteId: zId, recipientName: zText(200), recipientEmail: z.email().nullish().or(z.literal("").transform(() => null)), confirm: z.boolean() }), input);
  if (!d.confirm) throw new AppError("Confirmez d'abord que vous avez relu la liste des documents", "invalid");
  const b = await read(ctx, async (tx) => (await assertSiteAccess(tx, ctx, "sites.write", d.siteId), buildHandover(tx, d.siteId)));
  if (!b.handover?.receptionOn) throw new AppError("Indiquez la date de réception des travaux", "invalid");
  onlyDraft(b.handover);
  const bytes = await pdfOf(ctx, b);
  const token = randomToken();
  await mutate(ctx, async (tx) => {
    const h = await draft(tx, ctx, d.siteId);
    onlyDraft(h);
    // Le PDF devient visible dans l'espace du client, s'il en a un.
    const pdf = await storeDocument(tx, ctx, { siteId: d.siteId, folderId: null, clientId: null, kind: "report", visibility: "client", description: "Dossier de fin de chantier" }, { name: `Dossier de fin de chantier ${b.file.site.name}.pdf`, bytes });
    await tx.update(siteHandovers).set({ status: "delivered", documentIds: b.docs.filter((x) => x.on).map((x) => x.id), pdfId: pdf.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + DAYS * 86_400_000), openedAt: null, deliveredAt: new Date(), deliveredBy: ctx.userId, recipientName: d.recipientName, recipientEmail: d.recipientEmail ?? null }).where(eq(siteHandovers.id, h.id));
    await record(tx, ctx, { type: "handover.delivered", entityType: "site", entityId: d.siteId, payload: { recipient: d.recipientName, documents: b.docs.filter((x) => x.on).length, pdfId: pdf.id } });
  });
  return { url: `${(process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "")}/remise/${token}` };
}

/** Nouveau lien (le précédent est coupé), lien coupé, ou dossier rouvert pour le compléter. */
export async function handoverLink(ctx: Ctx, input: { siteId: string; action: "renew" | "revoke" | "reopen" }) {
  guard(ctx, true);
  const d = parse(z.object({ siteId: zId, action: z.enum(["renew", "revoke", "reopen"]) }), input);
  const token = randomToken();
  await mutate(ctx, async (tx) => {
    const h = await draft(tx, ctx, d.siteId);
    if (h.status !== "delivered") throw new AppError("Ce dossier n'est pas encore remis", "conflict");
    if (d.action === "renew") await tx.update(siteHandovers).set({ tokenHash: sha256(token), expiresAt: new Date(Date.now() + DAYS * 86_400_000) }).where(eq(siteHandovers.id, h.id));
    else if (d.action === "revoke") await tx.update(siteHandovers).set({ tokenHash: null, expiresAt: null }).where(eq(siteHandovers.id, h.id));
    else {
      // La liste figée redevient un choix : ce qui avait été ajouté à la main reste ajouté.
      const { docs } = await buildHandover(tx, d.siteId);
      const kept = new Set(h.documentIds);
      await tx.update(siteHandovers).set({ status: "draft", tokenHash: null, expiresAt: null, documentIds: docs.filter((x) => !x.suggested && kept.has(x.id)).map((x) => x.id) }).where(eq(siteHandovers.id, h.id));
    }
    await record(tx, ctx, { type: `handover.${{ renew: "link_renewed", revoke: "link_revoked", reopen: "reopened" }[d.action]}`, entityType: "site", entityId: d.siteId });
  });
  return d.action === "renew" ? { url: `${(process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "")}/remise/${token}` } : { url: null };
}

/** Dossier ouvert par le client, sans compte. null : lien inconnu, expiré ou coupé. */
export async function openHandover(token: string, documentId?: string) {
  if (!/^[\w-]{40,50}$/.test(token)) return null;
  return withSystem(async (tx) => {
    const [r] = await tx.select({ h: siteHandovers, company: companies.name, phone: companies.phone, email: companies.email, siteName: sites.name, address: sites.address, postalCode: sites.postalCode, city: sites.city }).from(siteHandovers).innerJoin(companies, eq(companies.id, siteHandovers.companyId)).innerJoin(sites, eq(sites.id, siteHandovers.siteId)).where(and(eq(siteHandovers.tokenHash, sha256(token)), sql`${siteHandovers.expiresAt} > now()`, eq(siteHandovers.status, "delivered"), eq(companies.status, "active"), isNull(sites.deletedAt)));
    if (!r) return null;
    const all = [...(r.h.pdfId ? [r.h.pdfId] : []), ...r.h.documentIds];
    const ids = documentId ? all.filter((x) => x === documentId) : all;
    // Vérifié à chaque ouverture : un document supprimé, déplacé ou d'une autre entreprise n'est plus servi.
    const docs = ids.length ? await tx.select().from(documents).where(and(inArray(documents.id, ids), eq(documents.companyId, r.h.companyId), eq(documents.siteId, r.h.siteId), isNull(documents.deletedAt), ne(documents.visibility, "chat"))).orderBy(desc(documents.createdAt)) : [];
    if (!documentId && !r.h.openedAt) await tx.update(siteHandovers).set({ openedAt: new Date() }).where(eq(siteHandovers.id, r.h.id));
    const equipment = documentId ? [] : await tx.select().from(installedEquipment).where(and(eq(installedEquipment.siteId, r.h.siteId), eq(installedEquipment.companyId, r.h.companyId))).orderBy(asc(installedEquipment.name));
    return { handover: r.h, company: r.company, contact: [r.phone, r.email].filter(Boolean).join(" · "), siteName: r.siteName, place: [r.address, r.postalCode, r.city].filter(Boolean).join(" "), docs: docs.map((d) => ({ ...d, section: d.id === r.h.pdfId ? null : sectionOf(d) ?? ("technical" as HandoverSection) })), equipment };
  });
}
export async function readHandoverFile(token: string, documentId: string) {
  const r = await openHandover(token, documentId);
  const doc = r?.docs[0];
  return doc ? { doc, bytes: await storage().get(doc.storageKey) } : null;
}
