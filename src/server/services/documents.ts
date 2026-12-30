import "server-only";
import { assertQuota } from "./support";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { and, asc, desc, eq, ilike, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { absences, auditLogs, clients, documentComments, documents, folders, inboxMessages, sites, users, supportTickets, workerCertifications } from "../db/schema";
import { accessibleSiteIds, assertSiteAccess, can, isLeader, requirePerm, siteFilter, type Ctx } from "../permissions";
import type { Permission } from "../permissions/catalog";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { storage } from "../lib/storage";
import { sign, verifySignature } from "../lib/crypto";
import { photoVersion } from "../lib/photo-versions";
import { scanBytes } from "../lib/antivirus";
import { mutate, parse, read, zId, zOptText, zText } from "./_base";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
/** Maquettes et relevés, envoyés directement au stockage. */
export const MAX_DIRECT_BYTES = 100 * 1024 * 1024;
export const DOCUMENT_KINDS = ["file", "photo", "plan", "contract", "report", "quote_pdf", "invoice_pdf", "render", "model", "survey", "video"] as const;
export const VISIBILITIES = ["internal", "shared", "client"] as const;

export const IFC_MIME = "model/ifc";
/** Pas « image/… » : ces fichiers ne s'affichent pas comme une photo. */
export const TIFF_MIME = "application/geotiff";
export const LAS_MIME = "application/vnd.las";
export const DXF_MIME = "application/dxf";
export const GLB_MIME = "model/gltf-binary";

/** Justificatif privé (arrêt maladie) : PDF ou photo, contrôlé puis stocké hors du module Documents. */
export async function storePrivateFile(ctx: Ctx, file: FileInput) {
  if (!file.bytes.length) throw new AppError("Fichier vide", "invalid");
  if (file.bytes.length > 10 * 1024 * 1024) throw new AppError("Fichier trop volumineux (10 Mo maximum)", "limit");
  const type = sniff(file.bytes);
  if (!type || !/^(application\/pdf|image\/(jpeg|png|webp|heic))$/.test(type.mime)) throw new AppError("Envoyez un PDF ou une photo", "invalid");
  await assertQuota(ctx.companyId, "storage", file.bytes.length);
  if ((await scanBytes(file.bytes)).status === "infected") throw new AppError("Fichier refusé : menace détectée", "invalid");
  const key = `${ctx.companyId}/${randomUUID()}`;
  await storage().put(key, file.bytes, type.mime);
  return { key, mime: type.mime, name: `justificatif.${type.ext}` };
}

/** Type réel déterminé par les premiers octets : le type annoncé par le navigateur n'est pas fiable. */
export function sniff(b: Uint8Array): { mime: string; ext: string } | null {
  const hex = Buffer.from(b.subarray(0, 12)).toString("hex");
  const ascii = Buffer.from(b.subarray(0, 12)).toString("latin1");
  if (ascii.startsWith("%PDF")) return { mime: "application/pdf", ext: "pdf" };
  if (hex.startsWith("ffd8ff")) return { mime: "image/jpeg", ext: "jpg" };
  if (hex.startsWith("89504e470d0a1a0a")) return { mime: "image/png", ext: "png" };
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return { mime: "image/webp", ext: "webp" };
  if (ascii.slice(4, 8) === "ftyp" && /hei[cfx]|mif1|msf1/.test(ascii.slice(8, 12))) return { mime: "image/heic", ext: "heic" };
  // Vidéo de l'iPhone.
  if (ascii.slice(4, 12) === "ftypqt  ") return { mime: "video/quicktime", ext: "mov" };
  // Maquette BIM : fichier texte STEP dont l'en-tête annonce un schéma IFC.
  if (ascii === "ISO-10303-21" && /FILE_SCHEMA\s*\(\s*\(\s*'IFC/i.test(Buffer.from(b.subarray(0, 20_000)).toString("latin1"))) return { mime: IFC_MIME, ext: "ifc" };
  // Relevés de drone : orthophoto ou modèle d'élévation (TIFF, BigTIFF), nuage de points (LAS, LAZ).
  if (/^(49492a00|4d4d002a|49492b00|4d4d002b)/.test(hex)) return { mime: TIFF_MIME, ext: "tif" };
  if (ascii.startsWith("LASF")) return { mime: LAS_MIME, ext: (b[104] ?? 0) & 0x80 ? "laz" : "las" };
  // Plan DXF en texte : une section dès les premières lignes, parfois après des commentaires.
  if (/^\uFEFF?(\s*999\r?\n[^\n]*\n)*\s*0\r?\n\s*SECTION\b/.test(Buffer.from(b.subarray(0, 4000)).toString("utf8"))) return { mime: DXF_MIME, ext: "dxf" };
  if (ascii.startsWith("glTF")) return { mime: GLB_MIME, ext: "glb" };
  if (ascii.startsWith("AC10")) return { mime: "image/vnd.dwg", ext: "dwg" };
  if (hex.startsWith("504b0304")) return { mime: "application/zip", ext: "zip" }; // docx, xlsx, odt… (conteneur zip)
  // Messages vocaux : WebM/Opus (Chrome, Android), MP4/AAC (Safari, iPhone), Ogg.
  if (hex.startsWith("1a45dfa3")) return { mime: "video/webm", ext: "webm" };
  if (ascii.startsWith("OggS")) return { mime: "audio/ogg", ext: "ogg" };
  if (ascii.slice(4, 8) === "ftyp" && /M4A |isom|iso[2-6]|mp4[12]|dash/.test(ascii.slice(8, 12))) return { mime: "video/mp4", ext: "mp4" };
  return null;
}

/** Tableau ou texte brut : aucun octet de contrôle au début. Toujours téléchargé, jamais affiché comme une page. */
function textFile(f: FileInput) {
  const ext = f.name.split(".").pop()?.toLowerCase();
  if (ext !== "csv" && ext !== "txt") return null;
  return f.bytes.subarray(0, 8000).some((b) => b < 9 || (b > 13 && b < 32)) ? null : { mime: ext === "csv" ? "text/csv" : "text/plain", ext };
}

const OFFICE: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet",
};

export const INLINE_MIMES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "audio/webm", "audio/mp4", "audio/ogg", "video/mp4", "video/webm", "video/quicktime"]);
export const AUDIO_MIMES = new Set(["audio/webm", "audio/mp4", "audio/ogg"]);

const outsider = (ctx: Ctx) => ctx.role === "client" || ctx.role === "subcontractor";

/** Clients et sous-traitants ne voient que les documents explicitement partagés. */
export function visibilityScope(ctx: Ctx) {
  if (ctx.role === "client") return eq(documents.visibility, "client");
  if (ctx.role === "subcontractor") return inArray(documents.visibility, ["shared", "client"]);
  return undefined;
}

/**
 * Un document qui porte des montants suit le droit du module qui l'a produit, en plus du droit « documents ».
 * PDF de facture ou de devis : sans exception. Fichiers des dossiers Factures, Devis et Contrats, contrats, justificatifs de dépense :
 * restent ouverts à leur auteur, à ceux qui ont la tâche ou la conversation où ils ont été envoyés, et au sous-traitant avec qui l'entreprise les partage.
 */
export async function moneyScope(tx: Tx, ctx: Ctx) {
  const sees = async (perm: Permission) => {
    if (!can(ctx, perm)) return sql`false`;
    const ids = await accessibleSiteIds(tx, ctx, perm);
    return ids === null ? null : sql`coalesce(${siteFilter(documents.siteId, ids)}, false)`;
  };
  const [bills, offers, spent] = [await sees("invoices.read"), await sees("quotes.read"), await sees("expenses.read")];
  const strict = and(bills ? or(ne(documents.kind, "invoice_pdf"), bills) : undefined, offers ? or(ne(documents.kind, "quote_pdf"), offers) : undefined);
  // Le client ne voit que ce qu'on lui a ouvert exprès.
  if (ctx.role === "client") return strict;
  const inFolder = (...names: string[]) => sql`coalesce(${documents.folderId} in (select f.id from folders f where lower(f.name) in (${sql.join(names.map((n) => sql`${n}`), sql`, `)})), false)`;
  const closed = [
    offers && and(or(eq(documents.kind, "contract"), inFolder("devis", "contrats")), sql`not ${offers}`),
    // Client ou fournisseur : le dossier Factures reçoit les deux.
    bills && spent && and(inFolder("factures"), sql`not ${bills}`, sql`not ${spent}`),
    spent && and(sql`${documents.id} in (select e.document_id from expenses e where e.document_id is not null)`, sql`not ${spent}`),
  ].filter((x) => !!x);
  if (!closed.length) return strict;
  const sub = ctx.role === "subcontractor";
  const given = or(
    eq(documents.uploadedBy, ctx.userId),
    sql`${documents.taskId} is not null`,
    sub ? sql`(${documents.visibility} = 'shared' and not exists (select 1 from memberships m where m.company_id = ${ctx.companyId} and m.user_id = ${documents.uploadedBy} and m.role = 'subcontractor'))` : undefined,
    sql`exists (select 1 from channels c join messages m on m.channel_id = c.id and m.deleted_at is null
      where c.site_id = ${documents.siteId} and c.kind in (${sub ? sql`'subcontractors'` : sql`'site', 'subcontractors', 'client'`}, 'topic')
        and (${isLeader(ctx)} or (c.audience = '[]'::jsonb and c.kind <> 'topic') or c.audience @> ${JSON.stringify([ctx.role])}::jsonb)
        and m.attachments @> jsonb_build_array(jsonb_build_object('documentId', ${documents.id})))`,
  );
  // « case » : la recherche dans les conversations ne se fait que pour un document fermé.
  return and(strict, sql`case when ${or(...closed)} then ${given} else true end`);
}

/** Fichier envoyé hors chantier, dans une conversation directe, un groupe ou un sujet : visible seulement de ceux qui la lisent. */
export const CHAT = "chat";
const inMyChats = (ctx: Ctx) =>
  and(
    isNull(documents.deletedAt),
    eq(documents.visibility, CHAT),
    sql`exists (select 1 from channel_members cm join channels c on c.id = cm.channel_id join messages m on m.channel_id = c.id and m.deleted_at is null
      where cm.membership_id = ${ctx.membershipId} and c.site_id is null and c.kind in ('direct', 'group', 'topic')
        and (c.kind <> 'topic' or ${ctx.role === "owner" || ctx.role === "admin"} or c.audience @> ${JSON.stringify([ctx.role])}::jsonb)
        and m.attachments @> jsonb_build_array(jsonb_build_object('documentId', ${documents.id})))`,
  );

async function docScope(tx: Tx, ctx: Ctx, perm: "documents.read" | "documents.write" | "documents.delete") {
  const ids = await accessibleSiteIds(tx, ctx, perm);
  // Documents sans chantier (niveau entreprise) : réservés aux personnes à périmètre complet.
  // Un fichier de conversation privée n'apparaît nulle part ailleurs, même pour la direction (voir inMyChats).
  const normal = and(siteFilter(documents.siteId, ids), visibilityScope(ctx), ne(documents.visibility, CHAT));
  // Pièces d'une tâche : lisibles par ceux à qui la tâche est confiée.
  const task = perm === "documents.read" && ctx.workerId && normal ? sql`${documents.taskId} in (select task_id from task_assignees where worker_id = ${ctx.workerId})` : undefined;
  return and(isNull(documents.deletedAt), task ? or(normal, task) : normal, await moneyScope(tx, ctx));
}
export const visibleDocumentScope = (tx: Tx, ctx: Ctx) => docScope(tx, ctx, "documents.read");

/** Dernière photo de chaque chantier que la personne a le droit de voir : adresse de sa version légère. */
export async function siteCovers(ctx: Ctx, siteIds: string[]): Promise<Map<string, string>> {
  if (!siteIds.length || !can(ctx, "documents.read")) return new Map();
  const rows = await read(ctx, async (tx) =>
    tx.selectDistinctOn([documents.siteId], { siteId: documents.siteId, id: documents.id }).from(documents)
      .where(and(inArray(documents.siteId, siteIds), eq(documents.kind, "photo"), isNull(documents.replacedAt), await visibleDocumentScope(tx, ctx)))
      .orderBy(documents.siteId, desc(documents.createdAt)));
  return new Map(rows.map((r) => [r.siteId!, `/api/documents/${r.id}?size=thumb`]));
}

export async function listFolders(ctx: Ctx, siteId: string) {
  requirePerm(ctx, "documents.read");
  return read(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "documents.read", siteId);
    return tx.select().from(folders).where(eq(folders.siteId, siteId)).orderBy(asc(folders.name));
  });
}

export async function createFolder(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "documents.write");
  const d = parse(z.object({ siteId: zId, name: zText(120) }), input);
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "documents.write", d.siteId);
    const [f] = await tx.insert(folders).values({ companyId: ctx.companyId, siteId: d.siteId, name: d.name }).returning();
    await record(tx, ctx, { type: "folder.created", entityType: "folder", entityId: f.id, payload: { siteId: d.siteId, name: d.name } });
    return f;
  });
}

export async function listDocuments(ctx: Ctx, opts: { siteId?: string; clientId?: string; folderId?: string; kind?: string; fromId?: string; q?: string; limit?: number } = {}) {
  requirePerm(ctx, "documents.read");
  return read(ctx, async (tx) => {
    if (opts.siteId) await assertSiteAccess(tx, ctx, "documents.read", opts.siteId);
    const q = opts.q?.trim();
    return tx
      .select({
        id: documents.id,
        name: documents.name,
        kind: documents.kind,
        mimeType: documents.mimeType,
        sizeBytes: documents.sizeBytes,
        siteId: documents.siteId,
        siteName: sites.name,
        clientId: documents.clientId,
        clientName: clients.name,
        versionNo: documents.versionNo,
        folderId: documents.folderId,
        visibility: documents.visibility,
        description: documents.description,
        createdAt: documents.createdAt,
        uploadedByName: users.name,
        durationS: documents.durationS,
        /** S'affiche comme une image : photo lisible par un navigateur, ou version légère déjà reçue. */
        viewable: sql<boolean>`(${documents.kind} = 'video' or ${documents.previewKey} is not null or ${documents.mimeType} in ('image/jpeg', 'image/png', 'image/webp'))`,
      })
      .from(documents)
      .leftJoin(sites, eq(sites.id, documents.siteId))
      .leftJoin(clients, eq(clients.id, documents.clientId))
      .leftJoin(users, eq(users.id, documents.uploadedBy))
      .where(
        and(
          await docScope(tx, ctx, "documents.read"),
          isNull(documents.replacedAt), // seule la version en cours ; les anciennes sont sur la fiche du document
          opts.clientId ? or(eq(documents.clientId, opts.clientId), sql`${documents.siteId} in (select id from sites where client_id = ${opts.clientId})`) : undefined,
          opts.siteId ? eq(documents.siteId, opts.siteId) : undefined,
          opts.folderId ? eq(documents.folderId, opts.folderId) : undefined,
          opts.kind ? eq(documents.kind, opts.kind) : undefined,
          opts.fromId ? eq(documents.annotatedFromId, opts.fromId) : undefined,
          q ? or(ilike(documents.name, `%${q}%`), ilike(documents.description, `%${q}%`), ilike(documents.textContent, `%${q}%`)) : undefined,
        ),
      )
      .orderBy(desc(documents.createdAt))
      .limit(Math.min(opts.limit ?? 200, 500));
  });
}

export const uploadMeta = z.object({
  siteId: zId.nullish().transform((v) => v ?? null),
  folderId: zId.nullish().transform((v) => v ?? null),
  clientId: zId.nullish().transform((v) => v ?? null),
  kind: z.enum(DOCUMENT_KINDS).optional(),
  visibility: z.enum(VISIBILITIES).default("internal"),
  description: zOptText(2000),
});

export interface FileInput {
  name: string;
  bytes: Uint8Array;
}

/** Dossier standard d'après le type et le nom du fichier (règles simples et prévisibles). */
export function autoFolder(kind: string | undefined, mime: string, name: string): string | null {
  const n = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (kind === "quote_pdf" || /\bdevis\b/.test(n)) return "Devis";
  if (kind === "invoice_pdf" || /\b(facture|avoir)\b/.test(n)) return "Factures";
  if (kind === "plan" || ["image/vnd.dwg", DXF_MIME, IFC_MIME, GLB_MIME, TIFF_MIME, LAS_MIME].includes(mime) || /\b(plan|coupe|facade|elevation)s?\b/.test(n)) return "Plans";
  if (kind === "report" || /compte[ -]?rendu|\bcr\b|proces[ -]verbal|\bpv\b/.test(n)) return "Comptes rendus";
  if (kind === "contract" || /\b(contrat|avenant|marche)\b/.test(n)) return "Contrats";
  if (/\b(kbis|attestation|assurance|urssaf|decennale|dict|permis)\b/.test(n)) return "Documents administratifs";
  if (kind === "photo" || kind === "video" || /^(image|video)\//.test(mime)) return "Photos";
  return null;
}

/**
 * Date de prise de vue écrite par l'appareil dans l'en-tête de la photo. L'appareil peut être mal réglé :
 * une date future ou d'avant 2000 est ignorée, et la date de réception reste toujours enregistrée à côté.
 */
export function takenDate(bytes: Uint8Array): Date | null {
  const head = Buffer.from(bytes.subarray(0, 65_536)).toString("latin1");
  if (!head.includes("Exif\0")) return null;
  const all = [...head.matchAll(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})\0/g)];
  if (!all.length) return null;
  // La plus ancienne : une retouche ajoute une date plus récente.
  const [y, mo, d, h, mi, se] = all.map((m) => m.slice(1)).sort((a, b) => a.join("").localeCompare(b.join("")))[0];
  // L'en-tête donne l'heure du téléphone, sans fuseau : on la lit comme une heure de Paris.
  const utc = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${se}Z`);
  if (Number.isNaN(utc)) return null;
  const shown = Date.parse(`${new Date(utc).toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).replace(" ", "T")}Z`);
  const at = new Date(utc - (shown - utc));
  return at.getTime() > Date.now() + 3_600_000 || Number(y) < 2000 ? null : at;
}

/** Ce que le téléphone sait d'une photo ou d'une vidéo dont l'original suit. */
export interface MediaInfo { video: boolean; width: number | null; height: number | null; durationS: number | null; takenAt: Date | null; pending: boolean }

export const mediaInfo = z.object({
  video: z.boolean().default(false),
  width: z.number().int().min(1).max(100_000).nullish().transform((v) => v ?? null),
  height: z.number().int().min(1).max(100_000).nullish().transform((v) => v ?? null),
  durationS: z.number().min(0).max(86_400).nullish().transform((v) => (v == null ? null : Math.max(1, Math.round(v)))),
  takenAt: z.iso.datetime().nullish().transform((v) => {
    const d = v ? new Date(v) : null;
    return d && d.getTime() <= Date.now() + 3_600_000 && d.getFullYear() >= 2000 ? d : null;
  }),
});

/** Écrit le fichier puis la ligne en base. Utilisé par l'upload et par la génération de PDF. */
export async function storeDocument(
  tx: Tx,
  ctx: Ctx,
  meta: Omit<z.output<typeof uploadMeta>, "clientId" | "visibility"> & { clientId?: string | null; visibility: (typeof VISIBILITIES)[number] | typeof CHAT },
  file: FileInput,
  extra: { textContent?: string | null; annotatedFromId?: string; storedKey?: string; taskId?: string; taskProof?: boolean; versionGroupId?: string; versionNo?: number; id?: string; media?: MediaInfo } = {},
) {
  if (!file.bytes.length) throw new AppError("Fichier vide", "invalid");
  const max = extra.storedKey ? MAX_DIRECT_BYTES : MAX_UPLOAD_BYTES;
  if (file.bytes.length > max) throw new AppError(`Fichier trop volumineux (${max / 1024 / 1024} Mo maximum)`, "limit");
  await assertQuota(ctx.companyId, "storage", file.bytes.length, tx);
  const type = sniff(file.bytes) ?? textFile(file);
  if (!type) throw new AppError("Type de fichier non accepté (PDF, images, plans DWG ou DXF, maquettes IFC ou GLB, relevés TIFF, LAS ou LAZ, documents Office, CSV, audio, vidéo)", "invalid");

  let mime = type.mime;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (mime === "application/zip") {
    if (!OFFICE[ext]) throw new AppError("Archive non acceptée : seuls les documents Office sont pris en charge", "invalid");
    mime = OFFICE[ext];
  }
  // Un conteneur vidéo nommé comme un fichier audio (enregistrement vocal) est servi comme audio.
  if ((mime === "video/webm" || mime === "video/mp4") && ["weba", "m4a", "oga", "opus"].includes(ext)) mime = mime === "video/webm" ? "audio/webm" : "audio/mp4";
  const name = file.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 200) || `document.${type.ext}`;

  const scan = await scanBytes(file.bytes);
  if (scan.status === "infected") {
    // Journalisé hors transaction : l'erreur annule la transaction en cours.
    await withSystem((s) => s.insert(auditLogs).values({ companyId: ctx.companyId, userId: ctx.userId, actor: "system", action: "document.virus_blocked", entityType: "document", data: { name, signature: scan.signature, siteId: meta.siteId } }));
    throw new AppError(`Fichier refusé : menace détectée (${scan.signature})`, "invalid");
  }

  if (meta.folderId) {
    const [f] = await tx.select().from(folders).where(eq(folders.id, meta.folderId));
    if (!f || f.siteId !== meta.siteId) throw new AppError("Dossier invalide pour ce chantier", "invalid");
  } else if (meta.siteId) {
    // Classement automatique dans le dossier standard du chantier (modifiable ensuite).
    const target = autoFolder(meta.kind, mime, name);
    if (target) {
      const [f] = await tx.select({ id: folders.id }).from(folders).where(and(eq(folders.siteId, meta.siteId), ilike(folders.name, target))).limit(1);
      if (f) meta = { ...meta, folderId: f.id };
    }
  }

  if (meta.clientId) {
    const [c] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, meta.clientId));
    if (!c) throw notFound("Client");
  }

  const id = extra.storedKey?.split("/")[1] ?? extra.id ?? randomUUID();
  const key = `${ctx.companyId}/${id}`;
  if (!extra.storedKey) await storage().put(key, file.bytes, mime);
  const media = extra.media;
  const kind = meta.kind ?? (media?.video || (mime.startsWith("video/") && !AUDIO_MIMES.has(mime)) ? "video" : mime === IFC_MIME || mime === GLB_MIME ? "model" : mime === TIFF_MIME || mime === LAS_MIME ? "survey" : mime === "image/vnd.dwg" || mime === DXF_MIME ? "plan" : mime.startsWith("image/") ? "photo" : "file");
  const [doc] = await tx
    .insert(documents)
    .values({
      id,
      companyId: ctx.companyId,
      siteId: meta.siteId,
      folderId: meta.folderId,
      clientId: meta.clientId,
      taskId: extra.taskId,
      taskProof: extra.taskProof ?? false,
      versionGroupId: extra.versionGroupId,
      versionNo: extra.versionNo ?? 1,
      kind,
      name,
      mimeType: mime,
      sizeBytes: file.bytes.length,
      storageKey: key,
      description: meta.description,
      visibility: meta.visibility,
      textContent: extra.textContent ?? null,
      annotatedFromId: extra.annotatedFromId,
      takenAt: (mime === "image/jpeg" ? takenDate(file.bytes) : null) ?? media?.takenAt ?? null,
      width: media?.width ?? null,
      height: media?.height ?? null,
      durationS: media?.durationS ?? null,
      originalPending: media?.pending ?? false,
      uploadedBy: ctx.userId,
    })
    .returning();
  await record(tx, ctx, {
    type: "document.added",
    entityType: "document",
    entityId: doc.id,
    payload: { siteId: doc.siteId, name: doc.name, kind: doc.kind, sha256: createHash("sha256").update(file.bytes).digest("hex") },
  });
  // Déclencheur dédié « nouvelle photo » pour les automatisations.
  if (doc.kind === "photo") await record(tx, ctx, { type: "photo.added", entityType: "document", entityId: doc.id, payload: { siteId: doc.siteId, name: doc.name }, audit: false });
  return doc;
}

export async function uploadDocument(ctx: Ctx, metaInput: unknown, file: FileInput, extra: { storedKey?: string; media?: MediaInfo } = {}) {
  requirePerm(ctx, "documents.write");
  const meta = parse(uploadMeta, metaInput);
  if (ctx.role === "client" || ctx.role === "subcontractor") meta.visibility = ctx.role === "client" ? "client" : "shared";
  return mutate(ctx, async (tx) => {
    if (meta.siteId) await assertSiteAccess(tx, ctx, "documents.write", meta.siteId);
    else if ((await accessibleSiteIds(tx, ctx, "documents.write")) !== null) throw forbidden("Un document doit être rattaché à un de vos chantiers");
    return storeDocument(tx, ctx, meta, file, extra);
  });
}

/**
 * Envoi direct vers le stockage, pour les fichiers trop lourds pour l'application. null : stockage local, passer par l'envoi normal.
 * Le ticket signé lie la clé, la personne et l'échéance : on ne peut pas enregistrer le fichier d'un autre.
 */
export async function startDirectUpload(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "documents.write");
  const d = parse(z.object({ siteId: zId.nullish(), size: z.number().int().positive() }), input);
  const st = storage();
  if (!st.putUrl) return null;
  if (d.size > MAX_DIRECT_BYTES) throw new AppError(`Fichier trop volumineux (${MAX_DIRECT_BYTES / 1024 / 1024} Mo maximum)`, "limit");
  await assertQuota(ctx.companyId, "storage", d.size);
  if (d.siteId) await read(ctx, (tx) => assertSiteAccess(tx, ctx, "documents.write", d.siteId!));
  const key = `${ctx.companyId}/${randomUUID()}`;
  const until = Date.now() + 60 * 60_000;
  return { url: await st.putUrl(key, "application/octet-stream"), key, until, ticket: sign(`upload:${ctx.userId}:${key}:${until}`) };
}

/** Contrôle le fichier reçu (taille, type réel, antivirus) puis l'enregistre. Refusé : il est effacé. */
export async function finishDirectUpload(ctx: Ctx, metaInput: unknown, up: { key: string; until: number; ticket: string; name: string }, light?: { bytes: Uint8Array; info: unknown }) {
  const st = storage();
  if (!st.size || !up.key.startsWith(`${ctx.companyId}/`) || !verifySignature(`upload:${ctx.userId}:${up.key}:${up.until}`, up.ticket) || up.until < Date.now()) throw new AppError("Envoi expiré : recommencez", "invalid");
  const known = await read(ctx, (tx) => tx.select({ id: documents.id }).from(documents).where(eq(documents.storageKey, up.key)));
  if (known.length) throw new AppError("Fichier déjà enregistré", "conflict");
  try {
    if ((await st.size(up.key)) > MAX_DIRECT_BYTES) throw new AppError("Fichier trop volumineux", "limit");
    const info = light && sniff(light.bytes)?.mime === "image/jpeg" ? parse(mediaInfo, light.info) : null;
    const doc = await uploadDocument(ctx, metaInput, { name: up.name, bytes: await st.get(up.key) }, { storedKey: up.key, media: info ? { ...info, pending: false } : undefined });
    if (info && light) {
      const key = `${ctx.companyId}/${randomUUID()}`;
      // L'original est enregistré : un aperçu manqué ne doit pas le faire effacer.
      await st.put(key, light.bytes, "image/jpeg").then(() => mutate(ctx, (tx) => tx.update(documents).set({ previewKey: key }).where(eq(documents.id, doc.id)))).catch((e) => console.error("[aperçu]", e));
    }
    return doc;
  } catch (e) {
    await st.remove(up.key).catch(() => undefined);
    throw e;
  }
}

async function loadDoc(tx: Tx, ctx: Ctx, id: string, perm: "documents.read" | "documents.write" | "documents.delete") {
  const [doc] = await tx.select().from(documents).where(and(eq(documents.id, id), perm === "documents.read" ? or(await docScope(tx, ctx, perm), inMyChats(ctx)) : await docScope(tx, ctx, perm)));
  if (!doc) throw notFound("Document");
  return doc;
}

export async function getDocument(ctx: Ctx, id: string) {
  requirePerm(ctx, "documents.read");
  return read(ctx, async (tx) => {
    const doc = await loadDoc(tx, ctx, id, "documents.read");
    const comments = await tx
      .select({ id: documentComments.id, body: documentComments.body, visibility: documentComments.visibility, createdAt: documentComments.createdAt, author: users.name })
      .from(documentComments)
      .leftJoin(users, eq(users.id, documentComments.userId))
      .where(and(eq(documentComments.documentId, id), outsider(ctx) ? eq(documentComments.visibility, "shared") : undefined))
      .orderBy(asc(documentComments.createdAt));
    const versions = doc.versionGroupId
      ? await tx.select({ id: documents.id, versionNo: documents.versionNo, name: documents.name, createdAt: documents.createdAt, replacedAt: documents.replacedAt, sizeBytes: documents.sizeBytes, author: users.name }).from(documents).leftJoin(users, eq(users.id, documents.uploadedBy)).where(and(eq(documents.versionGroupId, doc.versionGroupId), await docScope(tx, ctx, "documents.read"))).orderBy(desc(documents.versionNo))
      : [];
    const history = outsider(ctx) ? [] : await tx.select({ id: auditLogs.id, action: auditLogs.action, actor: auditLogs.actor, createdAt: auditLogs.createdAt, author: users.name }).from(auditLogs).leftJoin(users, eq(users.id, auditLogs.userId)).where(and(eq(auditLogs.companyId, ctx.companyId), eq(auditLogs.entityType, "document"), eq(auditLogs.entityId, id))).orderBy(desc(auditLogs.createdAt)).limit(40);
    return { doc, comments, versions, history };
  });
}

/** Fiche d'un document, après contrôle d'accès. */
export async function openDocument(ctx: Ctx, id: string) {
  requirePerm(ctx, "documents.read");
  return read(ctx, (tx) => loadDoc(tx, ctx, id, "documents.read"));
}

/** Contenu binaire, après contrôle d'accès. `view` : la version légère d'une photo suffit (analyse par l'IA, publicité), l'original d'un iPhone n'étant pas toujours lisible ici. */
export async function readDocumentFile(ctx: Ctx, id: string, opts: { view?: boolean } = {}) {
  const doc = await openDocument(ctx, id);
  const light = opts.view && doc.mimeType.startsWith("image/") ? await photoVersion(doc, "view") : null;
  if (light) return { doc: { ...doc, mimeType: light.mime }, bytes: light.bytes ?? (await storage().get(light.key)) };
  return { doc, bytes: await storage().get(doc.storageKey) };
}

export async function updateDocument(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "documents.write");
  const d = parse(
    z.object({
      id: zId,
      name: zText(200).optional(),
      folderId: zId.nullish(),
      clientId: zId.nullish(),
      kind: z.enum(["file", "photo", "plan", "contract", "report"]).optional(),
      visibility: z.enum(VISIBILITIES).optional(),
      description: zOptText(2000).optional(),
    }),
    input,
  );
  return mutate(ctx, async (tx) => {
    const doc = await loadDoc(tx, ctx, d.id, "documents.write");
    if (d.visibility && (ctx.role === "client" || ctx.role === "subcontractor")) throw forbidden("Vous ne pouvez pas changer la visibilité");
    if (d.folderId) {
      const [f] = await tx.select().from(folders).where(eq(folders.id, d.folderId));
      if (!f || f.siteId !== doc.siteId) throw new AppError("Dossier invalide pour ce chantier", "invalid");
    }
    if (d.clientId) {
      const [c] = await tx.select({ id: clients.id }).from(clients).where(eq(clients.id, d.clientId));
      if (!c) throw notFound("Client");
    }
    // Un devis, une facture ou un relevé garde sa nature : elle porte des règles (conservation, lecteur dédié).
    if (d.kind && d.kind !== doc.kind && !["file", "photo", "plan", "contract", "report"].includes(doc.kind)) throw new AppError("La catégorie de ce document ne se change pas", "conflict");
    const [out] = await tx
      .update(documents)
      .set({
        kind: d.kind ?? doc.kind,
        clientId: d.clientId === undefined ? doc.clientId : d.clientId,
        name: d.name ?? doc.name,
        folderId: d.folderId === undefined ? doc.folderId : d.folderId,
        visibility: d.visibility ?? doc.visibility,
        description: d.description === undefined ? doc.description : d.description,
        updatedAt: new Date(),
      })
      .where(eq(documents.id, d.id))
      .returning();
    await record(tx, ctx, { type: "document.updated", entityType: "document", entityId: d.id, payload: { siteId: doc.siteId } });
    return out;
  });
}

/** Nouvelle version d'un document : l'ancienne reste consultable, partage, dossier et rattachements sont repris. */
export async function addDocumentVersion(ctx: Ctx, id: string, file: FileInput) {
  requirePerm(ctx, "documents.write");
  return mutate(ctx, async (tx) => {
    const seen = await loadDoc(tx, ctx, id, "documents.write");
    // Verrou sur le premier document du groupe : deux envois simultanés prennent des numéros différents.
    const groupId = seen.versionGroupId ?? seen.id;
    await tx.select({ id: documents.id }).from(documents).where(eq(documents.id, groupId)).for("update");
    const [cur] = await tx.select().from(documents).where(and(or(eq(documents.versionGroupId, groupId), eq(documents.id, groupId)), isNull(documents.replacedAt), isNull(documents.deletedAt)));
    if (!cur) throw notFound("Document");
    if (["invoice_pdf", "quote_pdf"].includes(cur.kind)) throw new AppError("Le PDF d'un devis ou d'une facture est produit par l'application", "conflict");
    const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${documents.versionNo}), 1)::int` }).from(documents).where(eq(documents.versionGroupId, groupId));
    await tx.update(documents).set({ versionGroupId: groupId, replacedAt: new Date() }).where(eq(documents.id, cur.id));
    const doc = await storeDocument(tx, ctx, { siteId: cur.siteId, folderId: cur.folderId, clientId: cur.clientId, kind: cur.kind as (typeof DOCUMENT_KINDS)[number], visibility: cur.visibility as (typeof VISIBILITIES)[number], description: cur.description }, file, {
      taskId: cur.taskId ?? undefined, taskProof: cur.taskProof, versionGroupId: groupId, versionNo: last + 1,
    });
    await record(tx, ctx, { type: "document.version_added", entityType: "document", entityId: doc.id, payload: { siteId: doc.siteId, name: doc.name, versionNo: doc.versionNo, previousId: cur.id } });
    return doc;
  });
}

/** Suppression logique : le fichier reste récupérable (purge différée). Les PDF de factures émises ne se suppriment pas. */
export async function deleteDocument(ctx: Ctx, id: string) {
  requirePerm(ctx, "documents.delete");
  return mutate(ctx, async (tx) => {
    const doc = await loadDoc(tx, ctx, id, "documents.delete");
    if (doc.kind === "invoice_pdf") throw new AppError("Le PDF d'une facture émise doit être conservé", "conflict");
    await tx.update(documents).set({ deletedAt: new Date() }).where(eq(documents.id, id));
    // La version en cours est supprimée : la précédente redevient la version en cours.
    if (doc.versionGroupId && !doc.replacedAt) {
      const [prev] = await tx.select({ id: documents.id }).from(documents).where(and(eq(documents.versionGroupId, doc.versionGroupId), isNull(documents.deletedAt))).orderBy(desc(documents.versionNo)).limit(1);
      if (prev) await tx.update(documents).set({ replacedAt: null }).where(eq(documents.id, prev.id));
    }
    await record(tx, ctx, { type: "document.deleted", entityType: "document", entityId: id, payload: { siteId: doc.siteId, name: doc.name } });
    return { ok: true, siteId: doc.siteId };
  });
}

export async function addDocumentComment(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "documents.read");
  const d = parse(z.object({ documentId: zId, body: zText(4000), visibility: z.enum(["internal", "shared"]).default("internal") }), input);
  return mutate(ctx, async (tx) => {
    const doc = await loadDoc(tx, ctx, d.documentId, "documents.read");
    // Client et sous-traitant : toujours partagé. Équipe : interne, sauf choix contraire sur un document déjà partagé.
    const visibility = outsider(ctx) ? "shared" : doc.visibility === "internal" ? "internal" : d.visibility;
    const [c] = await tx.insert(documentComments).values({ companyId: ctx.companyId, documentId: d.documentId, userId: ctx.userId, body: d.body, visibility }).returning();
    await record(tx, ctx, { type: "document.commented", entityType: "document", entityId: d.documentId, payload: { siteId: doc.siteId, name: doc.name } });
    return c;
  });
}

/** Son d'un message vocal reçu ou envoyé (services/inbox-voice.ts). */
export const inboxVoiceKey = sql<string>`${inboxMessages.meta}->'voice'->>'key'`;

/**
 * Purge planifiée (worker) :
 * - documents supprimés depuis plus de DOCUMENT_RETENTION_DAYS jours (30 par défaut) : fichier et fiche effacés ;
 * - fichiers orphelins de plus de 24 h (dépôt interrompu, transaction annulée) : fichier effacé.
 * Les PDF de factures émises ne sont jamais supprimés (ils ne peuvent pas être mis à la corbeille).
 */
export async function purgeDocuments(limit = 2000) {
  const days = Math.max(1, Number(process.env.DOCUMENT_RETENTION_DAYS) || 30);
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const expired = await withSystem((tx) =>
    tx.select({ id: documents.id, key: documents.storageKey, preview: documents.previewKey, thumb: documents.thumbKey }).from(documents).where(and(lt(documents.deletedAt, cutoff), ne(documents.kind, "invoice_pdf"))).limit(limit),
  );
  for (const d of expired) {
    for (const key of [d.key, d.preview, d.thumb]) if (key) await storage().remove(key);
    await withSystem((tx) => tx.delete(documents).where(eq(documents.id, d.id)));
  }

  let orphans = 0;
  const batch: string[] = [];
  const flush = async () => {
    const known = new Set((await withSystem(async (tx) => [
      ...(await tx.select({ key: documents.storageKey }).from(documents).where(inArray(documents.storageKey, batch))),
      ...(await tx.select({ key: documents.previewKey }).from(documents).where(inArray(documents.previewKey, batch))),
      ...(await tx.select({ key: documents.thumbKey }).from(documents).where(inArray(documents.thumbKey, batch))),
      ...(await tx.select({ key: absences.proofKey }).from(absences).where(inArray(absences.proofKey, batch))),
      ...(await tx.select({ key: workerCertifications.fileKey }).from(workerCertifications).where(inArray(workerCertifications.fileKey, batch))),
      ...(await tx.select({ key: supportTickets.fileKey }).from(supportTickets).where(inArray(supportTickets.fileKey, batch))),
      ...(await tx.select({ key: inboxVoiceKey }).from(inboxMessages).where(inArray(inboxVoiceKey, batch))),
    ])).map((r) => r.key));
    for (const key of batch) if (!known.has(key)) {
      await storage().remove(key);
      orphans++;
    }
    batch.length = 0;
  };
  for await (const key of storage().listOlderThan(new Date(Date.now() - 86_400_000))) {
    batch.push(key);
    if (batch.length >= 500) await flush();
  }
  if (batch.length) await flush();
  return { expired: expired.length, orphans };
}

/**
 * Version annotée d'une photo (flèches, traits, textes dessinés sur le téléphone ou l'ordinateur).
 * L'originale est conservée et reliée ; elle n'est retirée que si l'utilisateur le demande et en a le droit.
 */
export async function saveAnnotatedPhoto(ctx: Ctx, originalId: string, png: Uint8Array, annotations: unknown[], replaceOriginal: boolean) {
  requirePerm(ctx, "documents.write");
  if (replaceOriginal) requirePerm(ctx, "documents.delete");
  if (annotations.length > 500) throw new AppError("Trop d'annotations", "limit");
  return mutate(ctx, async (tx) => {
    const orig = await loadDoc(tx, ctx, originalId, "documents.write");
    if (!orig.mimeType.startsWith("image/") || orig.mimeType === "image/vnd.dwg") throw new AppError("Seules les photos peuvent être annotées");
    if (sniff(png)?.mime !== "image/png") throw new AppError("Image annotée invalide");
    const base = orig.name.replace(/\.[^.]+$/, "").replace(/ \(annotée\)$/, "");
    const doc = await storeDocument(tx, ctx, { siteId: orig.siteId, folderId: orig.folderId, clientId: orig.clientId, kind: "photo", visibility: orig.visibility as (typeof VISIBILITIES)[number], description: orig.description }, { name: `${base} (annotée).png`, bytes: png });
    const [out] = await tx.update(documents).set({ annotatedFromId: orig.annotatedFromId ?? orig.id, annotations }).where(eq(documents.id, doc.id)).returning();
    if (replaceOriginal) {
      if (orig.kind === "invoice_pdf") throw new AppError("Document protégé", "conflict");
      await tx.update(documents).set({ deletedAt: new Date() }).where(eq(documents.id, orig.id));
      await record(tx, ctx, { type: "document.deleted", entityType: "document", entityId: orig.id, payload: { siteId: orig.siteId, name: orig.name, replacedBy: out.id } });
    }
    await record(tx, ctx, { type: "document.annotated", entityType: "document", entityId: out.id, payload: { siteId: out.siteId, originalId: orig.id, replaced: replaceOriginal } });
    return out;
  });
}
