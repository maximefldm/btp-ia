import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { buildingEvents, buildings, clients, companies, documents, installedEquipment, sites, users } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, grantOf, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { randomToken, sha256 } from "../lib/crypto";
import { storage } from "../lib/storage";
import { renderReportPdf, type ReportInput } from "../pdf/report-pdf";
import { legalWarranties, monthsAfter } from "@/lib/handover";
import { BUILDING_KINDS, BUILDING_KIND_KEYS, EVENT_KINDS, EVENT_KIND_KEYS, homeLog, isHome, nextCare, type BuildingKind, type EventKind } from "@/lib/passport";
import { dateFr, periodFr } from "@/lib/format";
import { mutate, parse, read, today, zDate, zId, zOptText, zText } from "./_base";
import { buildHandover } from "./handover";

/**
 * Passeport numérique du bâtiment. Il réunit tous les chantiers faits à cette adresse et la vie du bâtiment ensuite.
 * Les données des chantiers sont lues là où elles sont : rien n'est recopié, sauf ce qui se passe hors chantier.
 */
const DAYS = 365;
const base = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

function guard(ctx: Ctx, write = false) {
  if (ctx.role === "client" || ctx.role === "subcontractor") throw notFound("Passeport");
  requirePerm(ctx, write ? "sites.write" : "sites.read");
  requirePerm(ctx, "documents.read");
}
export const canPassport = (ctx: Ctx) => ctx.role !== "client" && ctx.role !== "subcontractor" && can(ctx, "sites.read") && can(ctx, "documents.read");

/** Bâtiments visibles : tous avec un accès à toute l'entreprise, sinon ceux d'un chantier où la personne est affectée. */
async function scope(tx: Tx, ctx: Ctx, perm: "sites.read" | "sites.write") {
  const ids = await accessibleSiteIds(tx, ctx, perm);
  if (ids === null) return undefined;
  return ids.length ? inArray(buildings.id, tx.select({ id: sql<string>`${sites.buildingId}` }).from(sites).where(and(inArray(sites.id, ids), isNotNull(sites.buildingId), isNull(sites.deletedAt)))) : sql`false`;
}
async function find(tx: Tx, ctx: Ctx, id: string, perm: "sites.read" | "sites.write", lock = false) {
  const q = tx.select().from(buildings).where(and(eq(buildings.id, parse(zId, id)), isNull(buildings.deletedAt), await scope(tx, ctx, perm)));
  const [b] = lock ? await q.for("update") : await q;
  if (!b) throw notFound("Bâtiment");
  return b;
}

export async function listBuildings(ctx: Ctx) {
  guard(ctx);
  return read(ctx, async (tx) => {
    const rows = await tx.select({ b: buildings, client: clients.name }).from(buildings).leftJoin(clients, eq(clients.id, buildings.clientId)).where(and(isNull(buildings.deletedAt), await scope(tx, ctx, "sites.read"))).orderBy(asc(buildings.name)).limit(500);
    const ids = rows.map((r) => r.b.id);
    if (!ids.length) return [];
    const reach = await accessibleSiteIds(tx, ctx, "sites.read");
    const works = (await tx.select({ id: sites.id, buildingId: sites.buildingId }).from(sites).where(and(inArray(sites.buildingId, ids), isNull(sites.deletedAt)))).filter((s) => reach === null || reach.includes(s.id));
    const kit = await equipmentOf(tx, ids, works.map((w) => w.id));
    const owner = new Map(works.map((w) => [w.id, w.buildingId]));
    const now = today();
    return rows.map(({ b, client }) => {
      const mine = kit.filter((e) => (e.siteId ? owner.get(e.siteId) : e.buildingId) === b.id);
      const care = mine.map(nextCare).filter((d): d is string => !!d).sort();
      return { id: b.id, name: b.name, kind: BUILDING_KINDS[b.kind as BuildingKind] ?? BUILDING_KINDS.other, place: [b.address, b.postalCode, b.city].filter(Boolean).join(" "), client, siteIds: works.filter((w) => w.buildingId === b.id).map((w) => w.id), works: works.filter((w) => w.buildingId === b.id).length, equipment: mine.length, nextCare: care[0] ?? null, overdue: care.filter((d) => d < now).length, shared: !!b.tokenHash && !!b.expiresAt && b.expiresAt > new Date() };
    });
  });
}

const equipmentOf = (tx: Tx, buildingIds: string[], siteIds: string[]) =>
  tx.select().from(installedEquipment).where(or(siteIds.length ? inArray(installedEquipment.siteId, siteIds) : undefined, and(isNull(installedEquipment.siteId), inArray(installedEquipment.buildingId, buildingIds)))).orderBy(asc(installedEquipment.name));

/** Tout ce que l'on sait du bâtiment. `siteIds` : null pour tous ses chantiers. */
async function collect(tx: Tx, b: typeof buildings.$inferSelect, siteIds: string[] | null) {
  const works = (await tx.select().from(sites).where(and(eq(sites.buildingId, b.id), eq(sites.companyId, b.companyId), isNull(sites.deletedAt))).orderBy(desc(sql`coalesce(${sites.actualStartDate}, ${sites.startDate})`)).limit(30)).filter((s) => siteIds === null || siteIds.includes(s.id));
  const parts: ({ site: (typeof works)[number] } & Awaited<ReturnType<typeof buildHandover>>)[] = [];
  for (const s of works) parts.push({ site: s, ...(await buildHandover(tx, s.id)) });
  const kit = await equipmentOf(tx, [b.id], works.map((w) => w.id));
  const events = await tx.select({ e: buildingEvents, author: users.name, documentName: documents.name }).from(buildingEvents).leftJoin(users, eq(users.id, buildingEvents.createdBy)).leftJoin(documents, and(eq(documents.id, buildingEvents.documentId), isNull(documents.deletedAt))).where(eq(buildingEvents.buildingId, b.id)).orderBy(desc(buildingEvents.happenedOn), desc(buildingEvents.createdAt)).limit(500);
  const names = new Map((await noticeNames(tx, kit.flatMap((e) => e.noticeId ?? []))).map((d) => [d.id, d.name]));
  const now = today();
  const equipment = kit.map((e) => {
    const part = parts.find((p) => p.site.id === e.siteId);
    const start = e.installedOn ?? part?.handover?.receptionOn ?? null;
    const next = nextCare(e);
    return { ...e, siteName: part?.site.name ?? null, warrantyUntil: e.warrantyMonths && start ? monthsAfter(start, e.warrantyMonths) : null, nextCare: next, careLate: !!next && next < now, noticeName: e.noticeId ? names.get(e.noticeId) ?? null : null };
  });
  return {
    works: parts.map((p) => ({
      id: p.site.id, name: p.site.name, workType: p.site.workType, status: p.site.status, reference: p.site.reference,
      period: p.site.actualStartDate || p.site.startDate ? periodFr(p.site.actualStartDate ?? p.site.startDate, p.site.actualEndDate ?? p.site.endDate) : null,
      receptionOn: p.handover?.receptionOn ?? null, delivered: p.handover?.status === "delivered",
      deliveredIds: p.handover?.status === "delivered" ? [...p.handover.documentIds, ...(p.handover.pdfId ? [p.handover.pdfId] : [])] : [],
      warranties: p.handover?.receptionOn ? legalWarranties(p.handover.receptionOn) : [],
      section: Object.fromEntries(p.sections.map((s) => [s.key, s.items])) as Record<(typeof p.sections)[number]["key"], (typeof p.sections)[number]["items"]>,
      documents: p.docs.filter((d) => d.on && d.section !== "photos").map((d) => ({ id: d.id, name: d.name, section: d.section, at: d.at })),
      photos: p.docs.filter((d) => d.on && d.section === "photos").length,
    })),
    equipment,
    events: events.map(({ e, author, documentName }) => ({ ...e, author, documentName })),
  };
}
const noticeNames = (tx: Tx, ids: string[]) => (ids.length ? tx.select({ id: documents.id, name: documents.name }).from(documents).where(and(inArray(documents.id, ids), isNull(documents.deletedAt))) : Promise.resolve([]));

const place = (b: { address: string | null; postalCode: string | null; city: string | null }) => [b.address, [b.postalCode, b.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");

export async function buildingView(ctx: Ctx, id: string) {
  guard(ctx);
  return read(ctx, async (tx) => {
    const b = await find(tx, ctx, id, "sites.read");
    const reach = await accessibleSiteIds(tx, ctx, "sites.read"), docs = await accessibleSiteIds(tx, ctx, "documents.read");
    const both = reach === null ? docs : docs === null ? reach : reach.filter((x) => docs.includes(x));
    const c = await collect(tx, b, both);
    const [client] = b.clientId && can(ctx, "clients.read") ? await tx.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.id, b.clientId)) : [];
    const { tokenHash, ...rest } = b;
    const materials = c.works.flatMap((w) => (w.section.materials ?? []).map((m) => ({ ...m, site: w.name })));
    return {
      building: { ...rest, kindLabel: BUILDING_KINDS[b.kind as BuildingKind] ?? BUILDING_KINDS.other, place: place(b), linked: !!tokenHash && !!b.expiresAt && b.expiresAt > new Date() },
      client: client ?? null, ...c, materials,
      homeLog: isHome(b.kind) ? homeLog({ materials: materials.map((m) => m.label), equipment: c.equipment.map((e) => ({ name: e.name, notice: !!e.noticeName })), documents: c.works.flatMap((w) => w.documents.map((d) => d.name)), events: c.events }) : null,
    };
  });
}
export type BuildingView = Awaited<ReturnType<typeof buildingView>>;

export const buildingInput = z.object({
  name: zText(200), kind: z.enum(BUILDING_KIND_KEYS).default("house"), clientId: zId.nullish(), address: zOptText(300), postalCode: zOptText(12), city: zOptText(120),
  builtYear: z.number().int().min(1000, "Année de construction invalide").max(2100, "Année de construction invalide").nullish(), surfaceM2: z.number().positive().max(1_000_000).nullish(), cadastralRef: zOptText(60), notes: zOptText(4000),
});
export async function saveBuilding(ctx: Ctx, input: z.input<typeof buildingInput>, id?: string) {
  guard(ctx, true);
  const d = parse(buildingInput, input);
  return mutate(ctx, async (tx) => {
    if (d.clientId && !(await tx.select({ id: clients.id }).from(clients).where(and(eq(clients.id, d.clientId), isNull(clients.deletedAt)))).length) throw notFound("Client");
    let row;
    if (id) {
      const b = await find(tx, ctx, id, "sites.write", true);
      [row] = await tx.update(buildings).set(d).where(eq(buildings.id, b.id)).returning();
    } else {
      if (grantOf(ctx, "sites.write")?.scope !== "all") throw forbidden("Créez le passeport depuis un de vos chantiers");
      [row] = await tx.insert(buildings).values({ ...d, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    }
    await record(tx, ctx, { type: id ? "building.updated" : "building.created", entityType: "building", entityId: row.id, payload: { name: row.name } });
    return row;
  });
}

/** Passeport d'un chantier : repris s'il en existe un à la même adresse chez le même client, sinon créé avec l'adresse du chantier. */
export async function passportForSite(ctx: Ctx, siteId: string) {
  guard(ctx, true);
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", siteId);
    const [s] = await tx.select().from(sites).where(and(eq(sites.id, parse(zId, siteId)), isNull(sites.deletedAt))).for("update");
    if (!s) throw notFound("Chantier");
    if (s.buildingId && (await tx.select({ id: buildings.id }).from(buildings).where(and(eq(buildings.id, s.buildingId), isNull(buildings.deletedAt)))).length) return { id: s.buildingId, reused: true };
    const [same] = s.clientId && s.address ? await tx.select().from(buildings).where(and(eq(buildings.clientId, s.clientId), isNull(buildings.deletedAt), sql`lower(trim(${buildings.address})) = lower(trim(${s.address}))`, sql`coalesce(${buildings.postalCode}, '') = coalesce(${s.postalCode}, '')`)) : [];
    const row = same ?? (await tx.insert(buildings).values({ companyId: ctx.companyId, clientId: s.clientId, name: (s.address ? [s.address, s.city].filter(Boolean).join(", ") : s.name).slice(0, 200), kind: "other", address: s.address, postalCode: s.postalCode, city: s.city, createdBy: ctx.userId }).returning())[0];
    await tx.update(sites).set({ buildingId: row.id }).where(eq(sites.id, s.id));
    await record(tx, ctx, { type: same ? "building.site_linked" : "building.created", entityType: "building", entityId: row.id, payload: { name: row.name, siteId: s.id } });
    return { id: row.id, reused: !!same };
  });
}

/** Rattache un chantier au bâtiment, ou l'en détache. */
export async function linkSite(ctx: Ctx, input: { buildingId: string; siteId: string; on: boolean }) {
  guard(ctx, true);
  const d = parse(z.object({ buildingId: zId, siteId: zId, on: z.boolean() }), input);
  return mutate(ctx, async (tx) => {
    const b = await find(tx, ctx, d.buildingId, "sites.write");
    await assertSiteAccess(tx, ctx, "sites.write", d.siteId);
    const [s] = await tx.update(sites).set({ buildingId: d.on ? b.id : null }).where(and(eq(sites.id, d.siteId), isNull(sites.deletedAt), d.on ? undefined : eq(sites.buildingId, b.id))).returning({ name: sites.name });
    if (!s) throw notFound("Chantier");
    await record(tx, ctx, { type: d.on ? "building.site_linked" : "building.site_unlinked", entityType: "building", entityId: b.id, payload: { siteId: d.siteId, name: s.name } });
  });
}

export async function deleteBuilding(ctx: Ctx, id: string) {
  guard(ctx, true);
  requirePerm(ctx, "sites.delete");
  return mutate(ctx, async (tx) => {
    const b = await find(tx, ctx, id, "sites.write", true);
    await tx.update(sites).set({ buildingId: null }).where(eq(sites.buildingId, b.id));
    await tx.update(buildings).set({ deletedAt: new Date(), tokenHash: null, expiresAt: null }).where(eq(buildings.id, b.id));
    await record(tx, ctx, { type: "building.deleted", entityType: "building", entityId: b.id, payload: { name: b.name } });
  });
}

/** Le document doit venir d'un chantier de ce bâtiment. */
async function checkDocument(tx: Tx, ctx: Ctx, documentId: string, buildingId: string) {
  const [doc] = await tx.select({ siteId: documents.siteId }).from(documents).innerJoin(sites, eq(sites.id, documents.siteId)).where(and(eq(documents.id, documentId), eq(sites.buildingId, buildingId), isNull(documents.deletedAt), ne(documents.visibility, "chat")));
  if (!doc?.siteId) throw new AppError("Choisissez un document d'un chantier de ce bâtiment", "invalid");
  await assertSiteAccess(tx, ctx, "documents.read", doc.siteId);
}
/** Équipement de ce bâtiment, posé sur un de ses chantiers ou déjà là. */
async function findEquipment(tx: Tx, equipmentId: string, buildingId: string) {
  const [r] = await tx.select({ e: installedEquipment, home: sql<string | null>`coalesce(${sites.buildingId}, ${installedEquipment.buildingId})` }).from(installedEquipment).leftJoin(sites, eq(sites.id, installedEquipment.siteId)).where(eq(installedEquipment.id, equipmentId));
  if (r?.home !== buildingId) throw notFound("Équipement");
  return r.e;
}

export const eventInput = z.object({ buildingId: zId, equipmentId: zId.nullish(), kind: z.enum(EVENT_KIND_KEYS), title: zText(200), detail: zOptText(4000), happenedOn: zDate, doneBy: zOptText(200), nextOn: zDate.nullish(), documentId: zId.nullish(), shared: z.boolean().default(true) });
/** Intervention, entretien, panne ou diagnostic. Un entretien met à jour l'échéance de l'équipement. */
export async function addBuildingEvent(ctx: Ctx, input: z.input<typeof eventInput>) {
  guard(ctx);
  requirePerm(ctx, "documents.write");
  const d = parse(eventInput, input);
  if (d.happenedOn > today()) throw new AppError("La date ne peut pas être dans le futur", "invalid");
  if (d.nextOn && d.nextOn <= d.happenedOn) throw new AppError("La prochaine échéance doit suivre l'intervention", "invalid");
  return mutate(ctx, async (tx) => {
    const b = await find(tx, ctx, d.buildingId, "sites.read");
    if (d.documentId) await checkDocument(tx, ctx, d.documentId, b.id);
    const e = d.equipmentId ? await findEquipment(tx, d.equipmentId, b.id) : null;
    const [row] = await tx.insert(buildingEvents).values({ ...d, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    // Une saisie en retard ne fait pas reculer la date du dernier entretien.
    if (e && d.kind === "care" && (!e.lastCareOn || e.lastCareOn < d.happenedOn)) await tx.update(installedEquipment).set({ lastCareOn: d.happenedOn }).where(eq(installedEquipment.id, e.id));
    await record(tx, ctx, { type: `building.${d.kind}_added`, entityType: "building", entityId: b.id, payload: { eventId: row.id, title: row.title, equipmentId: e?.id ?? null, happenedOn: row.happenedOn } });
    return { ...row, building: b.name, url: `/passeports/${b.id}` };
  });
}
export async function deleteBuildingEvent(ctx: Ctx, id: string) {
  guard(ctx, true);
  return mutate(ctx, async (tx) => {
    const [e] = await tx.select().from(buildingEvents).where(eq(buildingEvents.id, parse(zId, id)));
    if (!e) throw notFound("Ligne");
    await find(tx, ctx, e.buildingId, "sites.write");
    await tx.delete(buildingEvents).where(eq(buildingEvents.id, e.id));
    if (e.equipmentId && e.kind === "care") {
      const [last] = await tx.select({ on: buildingEvents.happenedOn }).from(buildingEvents).where(and(eq(buildingEvents.equipmentId, e.equipmentId), eq(buildingEvents.kind, "care"))).orderBy(desc(buildingEvents.happenedOn)).limit(1);
      await tx.update(installedEquipment).set({ lastCareOn: last?.on ?? null }).where(eq(installedEquipment.id, e.equipmentId));
    }
    await record(tx, ctx, { type: "building.event_removed", entityType: "building", entityId: e.buildingId, payload: { title: e.title, happenedOn: e.happenedOn } });
  });
}

const kitInput = z.object({ buildingId: zId, name: zText(200), brand: zOptText(120), model: zOptText(120), serial: zOptText(120), place: zOptText(200), installedOn: zDate.nullish(), warrantyMonths: z.number().int().min(1).max(600).nullish(), maintenance: zOptText(1000), careMonths: z.number().int().min(1).max(240).nullish(), lastCareOn: zDate.nullish() });
/** Équipement déjà là avant les travaux, ou réglage de l'entretien d'un équipement posé (id donné). */
export async function saveBuildingEquipment(ctx: Ctx, input: z.input<typeof kitInput>, id?: string) {
  guard(ctx, true);
  const { buildingId, ...d } = parse(kitInput, input);
  return mutate(ctx, async (tx) => {
    const b = await find(tx, ctx, buildingId, "sites.write");
    if (id) {
      const e = await findEquipment(tx, parse(zId, id), b.id);
      if (e.siteId) await assertSiteAccess(tx, ctx, "sites.write", e.siteId);
    }
    const [row] = id ? await tx.update(installedEquipment).set(d).where(eq(installedEquipment.id, id)).returning() : await tx.insert(installedEquipment).values({ ...d, buildingId: b.id, companyId: ctx.companyId, createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: id ? "equipment.updated" : "equipment.recorded", entityType: "building", entityId: b.id, payload: { equipmentId: row.id, name: row.name } });
    return row;
  });
}
/** Seul un équipement déjà là se retire ici ; un équipement posé se retire dans son chantier. */
export async function removeBuildingEquipment(ctx: Ctx, input: { buildingId: string; id: string }) {
  guard(ctx, true);
  return mutate(ctx, async (tx) => {
    const b = await find(tx, ctx, input.buildingId, "sites.write");
    const e = await findEquipment(tx, parse(zId, input.id), b.id);
    if (e.siteId) throw new AppError("Cet équipement a été posé sur un chantier : retirez-le depuis son dossier de fin de chantier", "conflict");
    await tx.delete(installedEquipment).where(eq(installedEquipment.id, e.id));
    await record(tx, ctx, { type: "equipment.removed", entityType: "building", entityId: b.id, payload: { name: e.name } });
  });
}

/* ---------- Transmission ---------- */

/**
 * Ce que voit la personne qui reçoit le passeport : travaux, équipements, matériaux, garanties, vie du bâtiment.
 * Documents : seulement ceux déjà remis dans un dossier de fin de chantier, ou joints à une ligne partagée. Jamais de montant.
 */
async function sharedContent(tx: Tx, b: typeof buildings.$inferSelect) {
  const c = await collect(tx, b, null);
  const events = c.events.filter((e) => e.shared);
  // Un chantier pas encore reçu ni fini n'a rien de durable à transmettre.
  const works = c.works.filter((w) => w.delivered || w.receptionOn || w.status === "completed");
  const shown = new Set(works.map((w) => w.id));
  const equipment = c.equipment.filter((e) => !e.siteId || shown.has(e.siteId));
  const ids = [...new Set([...works.flatMap((w) => w.deliveredIds), ...events.flatMap((e) => e.documentId ?? [])])];
  const docs = ids.length ? await tx.select().from(documents).where(and(inArray(documents.id, ids), eq(documents.companyId, b.companyId), isNull(documents.deletedAt), ne(documents.visibility, "chat"))).orderBy(asc(documents.name)) : [];
  return { works, equipment, events, docs };
}
type Shared = Awaited<ReturnType<typeof sharedContent>>;

const eventLine = (e: Shared["events"][number]) => ({ text: `${EVENT_KINDS[e.kind as EventKind] ?? "Autre"} : ${e.title}`, note: [dateFr(e.happenedOn), e.doneBy, e.detail, e.nextOn && `prochaine échéance le ${dateFr(e.nextOn)}`].filter(Boolean).join(", ") });
const facts = (b: typeof buildings.$inferSelect): [string, string][] =>
  ([["Type", BUILDING_KINDS[b.kind as BuildingKind]], ["Adresse", place(b)], ["Construction", b.builtYear ? String(b.builtYear) : null], ["Surface", b.surfaceM2 ? `${b.surfaceM2.toLocaleString("fr-FR")} m²` : null], ["Référence cadastrale", b.cadastralRef]] as [string, string | null][]).filter((f): f is [string, string] => !!f[1]);
const NOTICE = "Ce passeport réunit ce que l'entreprise a enregistré. Il ne remplace pas les documents d'origine ni le carnet d'information du logement, établi par le propriétaire.";

function reportOf(b: typeof buildings.$inferSelect, company: typeof companies.$inferSelect, s: Shared): ReportInput {
  const section = (title: string, rows: ReportInput["sections"][number]["rows"]) => (rows.length ? [{ title, rows }] : []);
  const each = (k: "materials" | "changes" | "suppliers") => s.works.flatMap((w) => (w.section[k] ?? []).map((i) => ({ text: i.label, note: [i.detail, s.works.length > 1 && w.name].filter(Boolean).join(", ") || undefined })));
  return {
    company: { name: company.legalName || company.name, address: company.address, phone: company.phone, email: company.email },
    kind: "Passeport numérique du bâtiment", title: b.name, period: `Établi le ${dateFr(today())}`, progress: null, notice: NOTICE, facts: facts(b), photos: [],
    sections: [
      ...section("Travaux réalisés", s.works.map((w) => ({ text: w.name, note: [w.workType, w.period, w.receptionOn && `reçus le ${dateFr(w.receptionOn)}`, (w.section.works ?? []).slice(0, 12).map((i) => i.label).join(" ; ")].filter(Boolean).join(", ") }))),
      ...section("Équipements et entretien", s.equipment.map((e) => ({ text: [e.name, e.brand, e.model].filter(Boolean).join(" "), note: [e.place, e.serial && `n° ${e.serial}`, e.installedOn && `posé le ${dateFr(e.installedOn)}`, e.warrantyUntil && `garantie du fabricant jusqu'au ${dateFr(e.warrantyUntil)}`, e.maintenance?.replace(/[.\s]+$/, ""), e.lastCareOn && `dernier entretien le ${dateFr(e.lastCareOn)}`, e.nextCare && `prochain entretien le ${dateFr(e.nextCare)}`].filter(Boolean).join(", ") }))),
      ...section("Matériaux posés", each("materials")),
      ...section("Garanties légales", s.works.flatMap((w) => w.warranties.map((g) => ({ text: `${g.label}, jusqu'au ${dateFr(g.until)}`, note: `${g.covers}. ${w.name}. ${g.source}` })))),
      ...section("Modifications", each("changes")),
      ...section("Vie du bâtiment", s.events.map(eventLine)),
      ...section("Fournisseurs", [...new Map(each("suppliers").map((x) => [x.text, x])).values()]),
      ...section("Documents remis", s.docs.filter((d) => d.kind !== "photo").map((d) => ({ text: d.name }))),
    ],
  };
}

async function forExport(ctx: Ctx, id: string) {
  guard(ctx, true);
  const { b, s } = await read(ctx, async (tx) => {
    const b = await find(tx, ctx, id, "sites.write");
    // Le passeport couvre tous les chantiers du bâtiment : il faut avoir accès à chacun pour l'exporter ou le transmettre.
    const reach = await accessibleSiteIds(tx, ctx, "sites.write");
    if (reach !== null) for (const w of await tx.select({ id: sites.id }).from(sites).where(and(eq(sites.buildingId, b.id), isNull(sites.deletedAt)))) if (!reach.includes(w.id)) throw forbidden("Un chantier de ce bâtiment ne vous est pas ouvert : demandez au responsable de transmettre le passeport");
    return { b, s: await sharedContent(tx, b) };
  });
  const [company] = await withSystem((tx) => tx.select().from(companies).where(eq(companies.id, ctx.companyId)));
  return { b, s, company };
}
const fileName = (b: { name: string }, ext: string) => `Passeport ${b.name.replace(/[\\/:*?"<>|]/g, " ").slice(0, 120)}.${ext}`;

export async function passportPdf(ctx: Ctx, id: string) {
  const { b, s, company } = await forExport(ctx, id);
  return { bytes: await renderReportPdf(reportOf(b, company, s)), filename: fileName(b, "pdf") };
}

/** Format ouvert, pour reprendre le passeport dans un autre outil. */
function openFormat(b: typeof buildings.$inferSelect, company: string, s: Shared) {
  return {
    format: "btp-ia/passeport-batiment", version: 1, etabliLe: today(), etabliPar: company, avertissement: NOTICE,
    batiment: { nom: b.name, type: b.kind, adresse: b.address, codePostal: b.postalCode, ville: b.city, anneeConstruction: b.builtYear, surfaceM2: b.surfaceM2, referenceCadastrale: b.cadastralRef },
    travaux: s.works.map((w) => ({ nom: w.name, nature: w.workType, periode: w.period, receptionLe: w.receptionOn, realisations: (w.section.works ?? []).map((i) => ({ libelle: i.label, detail: i.detail })), materiaux: (w.section.materials ?? []).map((i) => ({ libelle: i.label, detail: i.detail })), modifications: (w.section.changes ?? []).map((i) => ({ libelle: i.label, detail: i.detail })), fournisseurs: (w.section.suppliers ?? []).map((i) => i.label), garanties: w.warranties.map((g) => ({ libelle: g.label, jusquAu: g.until, source: g.source })) })),
    equipements: s.equipment.map((e) => ({ nom: e.name, marque: e.brand, modele: e.model, numeroSerie: e.serial, emplacement: e.place, poseLe: e.installedOn, garantieJusquAu: e.warrantyUntil, entretien: e.maintenance, entretienTousLesMois: e.careMonths, dernierEntretien: e.lastCareOn, prochainEntretien: e.nextCare })),
    vieDuBatiment: s.events.map((e) => ({ date: e.happenedOn, nature: e.kind, titre: e.title, detail: e.detail, realisePar: e.doneBy, prochaineEcheance: e.nextOn })),
    documents: s.docs.map((d) => ({ nom: d.name, type: d.mimeType, octets: d.sizeBytes })),
  };
}
export async function passportJson(ctx: Ctx, id: string) {
  const { b, s, company } = await forExport(ctx, id);
  return { text: JSON.stringify(openFormat(b, company.legalName || company.name, s), null, 2), filename: fileName(b, "json") };
}

/** Ce qui sera visible, à relire avant de créer le lien. */
export async function sharePreview(ctx: Ctx, id: string) {
  const { s } = await forExport(ctx, id);
  return { works: s.works.map((w) => w.name), equipment: s.equipment.length, events: s.events.length, documents: s.docs.map((d) => d.name) };
}

/** Crée le lien du propriétaire (le précédent est coupé) ou le coupe. Rien n'est envoyé d'ici. */
export async function sharePassport(ctx: Ctx, input: { id: string; action: "share" | "revoke"; sharedWith?: string | null; confirm?: boolean }) {
  const d = parse(z.object({ id: zId, action: z.enum(["share", "revoke"]), sharedWith: zOptText(200), confirm: z.boolean().default(false) }), input);
  if (d.action === "share") {
    if (!d.sharedWith) throw new AppError("Indiquez à qui le passeport est remis", "invalid");
    if (!d.confirm) throw new AppError("Confirmez d'abord que vous avez relu ce qui sera visible", "invalid");
    await forExport(ctx, d.id);
  } else guard(ctx, true);
  const token = randomToken();
  await mutate(ctx, async (tx) => {
    const b = await find(tx, ctx, d.id, "sites.write", true);
    await tx.update(buildings).set(d.action === "share" ? { tokenHash: sha256(token), expiresAt: new Date(Date.now() + DAYS * 86_400_000), sharedWith: d.sharedWith, sharedAt: new Date(), sharedBy: ctx.userId, openedAt: null } : { tokenHash: null, expiresAt: null }).where(eq(buildings.id, b.id));
    await record(tx, ctx, { type: d.action === "share" ? "building.shared" : "building.link_revoked", entityType: "building", entityId: b.id, payload: d.action === "share" ? { recipient: d.sharedWith } : {} });
  });
  return { url: d.action === "share" ? `${base()}/passeport/${token}` : null };
}

async function byToken(tx: Tx, token: string) {
  const [r] = await tx.select({ b: buildings, company: companies }).from(buildings).innerJoin(companies, eq(companies.id, buildings.companyId)).where(and(eq(buildings.tokenHash, sha256(token)), sql`${buildings.expiresAt} > now()`, isNull(buildings.deletedAt), eq(companies.status, "active")));
  return r ?? null;
}
/** Passeport ouvert sans compte. null : lien inconnu, expiré ou coupé. */
export async function openPassport(token: string) {
  if (!/^[\w-]{40,50}$/.test(token)) return null;
  // La lecture passe par la cloison de l'entreprise, pas par un accès général.
  const r = await withSystem((tx) => byToken(tx, token));
  if (!r) return null;
  const s = await read({ companyId: r.b.companyId } as Ctx, (tx) => sharedContent(tx, r.b));
  if (!r.b.openedAt) await withSystem((tx) => tx.update(buildings).set({ openedAt: new Date() }).where(eq(buildings.id, r.b.id)));
  return { building: { name: r.b.name, facts: facts(r.b), expiresAt: r.b.expiresAt! }, company: r.company.legalName || r.company.name, contact: [r.company.phone, r.company.email].filter(Boolean).join(" · "), ...s };
}
export async function readPassportFile(token: string, id: string): Promise<{ name: string; mimeType: string; bytes: Uint8Array } | null> {
  if (!/^[\w-]{40,50}$/.test(token)) return null;
  const r = await withSystem((tx) => byToken(tx, token));
  if (!r) return null;
  const s = await read({ companyId: r.b.companyId } as Ctx, (tx) => sharedContent(tx, r.b));
  if (id === "pdf") return { name: fileName(r.b, "pdf"), mimeType: "application/pdf", bytes: await renderReportPdf(reportOf(r.b, r.company, s)) };
  if (id === "json") return { name: fileName(r.b, "json"), mimeType: "application/json", bytes: new TextEncoder().encode(JSON.stringify(openFormat(r.b, r.company.legalName || r.company.name, s), null, 2)) };
  const doc = s.docs.find((d) => d.id === id);
  return doc ? { name: doc.name, mimeType: doc.mimeType, bytes: await storage().get(doc.storageKey) } : null;
}

/** Chantiers sans passeport, à rattacher. */
export async function sitesToLink(ctx: Ctx) {
  guard(ctx, true);
  return read(ctx, async (tx) => {
    const ids = await accessibleSiteIds(tx, ctx, "sites.write");
    return tx.select({ id: sites.id, name: sites.name, address: sites.address, city: sites.city }).from(sites).where(and(isNull(sites.deletedAt), isNull(sites.buildingId), ids === null ? undefined : ids.length ? inArray(sites.id, ids) : sql`false`)).orderBy(desc(sites.createdAt)).limit(200);
  });
}
