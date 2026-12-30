import "server-only";
import { z } from "zod";
import { and, desc, eq, gt, inArray, isNotNull, ne } from "drizzle-orm";
import { OFFLINE_CALLS, OFFLINE_FORMS } from "@/app/_actions/offline";
import { replaying } from "@/app/_actions/run";
import { domainEvents, syncMutations, users } from "../db/schema";
import { AppError } from "../lib/errors";
import type { Ctx } from "../permissions";
import { read } from "./_base";
import { getClient } from "./clients";
import { getDrawing } from "./drawings";
import { getProspect } from "./prospects";
import { getSite360 } from "./sites";
import { getStockItem } from "./stock";
import { getTask } from "./tasks";
import { getWorker } from "./workers";

/**
 * Rejoue une action faite sans réseau (`_actions/offline.ts`) : même code que la page, donc mêmes droits et mêmes contrôles.
 * Avant d'écrire, elle vérifie si un collègue a changé la fiche depuis que la personne l'a vue.
 */
const pair = z.tuple([z.string().max(120), z.string().max(200_000)]);
export const actionPayload = z.object({
  name: z.string().max(60),
  fields: z.array(pair).max(500).optional(),
  args: z.array(z.unknown()).max(10).optional(),
  base: z.array(pair).max(500).optional(),
  seen: z.iso.datetime({ offset: true }).optional(),
  force: z.boolean().optional(),
});
type Payload = z.infer<typeof actionPayload>;
type Fields = [string, string][];
export interface Conflict {
  who: string | null;
  at: string | null;
  message: string;
  fields: { name: string; label: string; mine: string; theirs: string }[];
}

type Row = Record<string, unknown>;
/** Fiches comparées champ par champ : deux personnes qui changent deux champs différents gardent chacune leur changement. */
const EDITS: Record<string, { entity: string; load: (ctx: Ctx, id: string) => Promise<Row> }> = {
  client_update: { entity: "client", load: async (ctx, id) => (await getClient(ctx, id)).client },
  site_update: { entity: "site", load: async (ctx, id) => (await getSite360(ctx, id)).site },
  task_update: {
    entity: "task",
    load: async (ctx, id) => {
      const t = await getTask(ctx, id);
      return { ...t, assigneeIds: t.assignees.map((a) => a.id), dependsOnIds: t.dependsOn.map((d) => d.id) };
    },
  },
  worker_update: { entity: "worker", load: async (ctx, id) => (await getWorker(ctx, id)).worker },
  stock_save: { entity: "stock_item", load: async (ctx, id) => (await getStockItem(ctx, id)).item },
  prospect_update: { entity: "prospect", load: async (ctx, id) => (await getProspect(ctx, id)).prospect },
};

/** Fiches suivies en entier : si quelqu'un d'autre y a touché depuis, la personne confirme avant que sa saisie passe. */
const WATCH: Record<string, [entity: string, field: string]> = {
  absence_update: ["absence", "id"],
  site_shift: ["site", "id"],
  quote_lines: ["quote", "id"],
  quote_legal: ["quote", "id"],
  quote_deposit: ["quote", "id"],
  quote_extend: ["quote", "id"],
  quote_send: ["quote", "id"],
  quote_withdraw: ["quote", "id"],
  invoice_from_quote: ["quote", "quoteId"],
  invoice_send: ["invoice", "id"],
  invoice_payment: ["invoice", "id"],
  order_state: ["purchase_order", "id"],
  order_receive: ["purchase_order", "id"],
  order_date: ["purchase_order", "id"],
  supplier_save: ["supplier", "id"],
  opportunity_save: ["opportunity", "id"],
  prospect_convert: ["prospect", "id"],
  prospect_delete: ["prospect", "id"],
  document_update: ["document", "id"],
  template_update: ["quote_template", "id"],
  task_delete: ["task", "id"],
  handover_save: ["site", "siteId"],
  building_save: ["building", "id"],
};
/** Gestes qui citent la version de la fiche : elle peut avoir avancé depuis, par la même personne ou par un collègue. */
const VERSIONED: Record<string, { entity: string; load: (ctx: Ctx, id: string) => Promise<{ version: number }> }> = {
  task_place: { entity: "task", load: getTask },
  task_plan: { entity: "task", load: getTask },
  drawing_save: { entity: "drawing", load: getDrawing },
};
/** Ce qui part chez un client ou un fournisseur : après deux jours, la personne confirme que c'est toujours voulu. */
const SENT = new Set(["quote_send", "invoice_send", "inbox_reply"]);
const STALE_MS = 48 * 3600_000;

const LABELS: Record<string, string> = {
  name: "Nom", contactName: "Contact", email: "Email", phone: "Téléphone", address: "Adresse", city: "Ville", postalCode: "Code postal", siret: "SIRET", vatNumber: "N° de TVA", notes: "Notes", kind: "Type", status: "Statut",
  progress: "Avancement", startDate: "Début", endDate: "Fin", actualStartDate: "Début réel", actualEndDate: "Fin réelle", workType: "Type de travaux", managerEmployeeId: "Responsable", agencyId: "Établissement", budget: "Budget", instructions: "Consignes", accessInfo: "Accès au chantier", clientId: "Client",
  title: "Titre", description: "Description", dueDate: "Échéance", priority: "Priorité", estimatedHours: "Heures estimées", leadWorkerId: "Responsable", assigneeIds: "Participants", dependsOnIds: "À faire après", requiresProof: "Preuve demandée", requiresValidation: "Validation demandée",
  firstName: "Prénom", lastName: "Nom", jobTitle: "Métier", companyName: "Société", hourlyCost: "Coût horaire", skills: "Compétences", active: "En activité", sku: "Référence", unit: "Unité", minQuantity: "Seuil d'alerte", unitCost: "Coût unitaire", location: "Emplacement", condition: "État", supplierId: "Fournisseur",
  segment: "Activité", legalBasis: "Origine de l'accord", consentAt: "Date de l'accord", consentSource: "Preuve de l'accord", nextActionAt: "Prochaine action",
};

const group = (list: Fields) => {
  const m = new Map<string, string[]>();
  for (const [k, v] of list) m.set(k, [...(m.get(k) ?? []), v.trim()]);
  return m;
};
/** Même valeur, quelle que soit l'écriture : « 12,50 » et « 12.5 », ou des personnes cochées dans un autre ordre. */
const canon = (v: string[] | undefined) => {
  const list = (v ?? []).filter(Boolean);
  if (list.length === 1 && /^-?[\d\s]+([.,]\d+)?$/.test(list[0]) && !/^0\d/.test(list[0])) return String(Number(list[0].replace(/\s/g, "").replace(",", ".")));
  return [...list].sort().join("\u0001").replace(/\r\n/g, "\n");
};
/** Valeur actuelle d'une fiche, écrite comme dans le formulaire. `undefined` : ce champ n'appartient pas à la fiche. */
function current(row: Row, name: string): string[] | undefined {
  const v = name in row ? row[name] : `${name}Cents` in row ? (row[`${name}Cents`] == null ? null : Number(row[`${name}Cents`]) / 100) : undefined;
  if (v === undefined) return undefined;
  if (v === null || v === "") return [];
  if (typeof v === "boolean") return v ? ["on"] : [];
  if (v instanceof Date) return [v.toISOString().slice(0, 10)];
  if (Array.isArray(v)) return name === "skills" ? (v.length ? [v.join(", ")] : []) : v.map(String);
  return [String(v)];
}
const TECHNICAL = new Set(["id", "version", "teamShown", "depsShown", "terms"]);

/** Dernier changement fait par une autre personne depuis que la fiche a été vue. */
async function changedBy(ctx: Ctx, entity: string, id: string, seen: string) {
  const [e] = await read(ctx, (tx) =>
    tx.select({ at: domainEvents.createdAt, who: users.name }).from(domainEvents).leftJoin(users, eq(users.id, domainEvents.actorUserId))
      .where(and(eq(domainEvents.entityType, entity), eq(domainEvents.entityId, id), gt(domainEvents.createdAt, new Date(seen)), isNotNull(domainEvents.actorUserId), ne(domainEvents.actorUserId, ctx.userId)))
      .orderBy(desc(domainEvents.createdAt)).limit(1));
  return e ? { who: e.who, at: e.at.toISOString() } : null;
}

const isId = (v: string | undefined): v is string => z.uuid().safeParse(v).success;

/** Fusionne la saisie avec la fiche actuelle, ou décrit ce qui se contredit. */
async function merge(ctx: Ctx, name: string, p: Payload, fields: Fields): Promise<{ fields: Fields } | { conflict: Conflict }> {
  const edit = EDITS[name];
  const mine = group(fields), id = mine.get("id")?.[0];
  if (!edit || !p.base || !isId(id)) return { fields };
  const row = await edit.load(ctx, id);
  const base = group(p.base);
  const out: Fields = [], clash: Conflict["fields"] = [];
  for (const k of new Set([...mine.keys(), ...base.keys()])) {
    const now = TECHNICAL.has(k) ? undefined : current(row, k);
    const m = mine.get(k);
    if (now === undefined) {
      if (k === "version" && typeof row.version === "number") out.push([k, String(row.version)]);
      else for (const v of m ?? []) out.push([k, v]);
      continue;
    }
    const iChanged = canon(m) !== canon(base.get(k)), theyChanged = canon(now) !== canon(base.get(k));
    if (iChanged && theyChanged && !p.force && canon(m) !== canon(now)) clash.push({ name: k, label: LABELS[k] ?? k, mine: await shown(ctx, k, m), theirs: await shown(ctx, k, now) });
    const keep = iChanged ? (m ?? []) : now;
    // Un champ vidé reste présent et vide : absent, le service croirait qu'il n'était pas dans le formulaire.
    if (keep.length) keep.forEach((v) => out.push([k, v]));
    else if (m) out.push([k, ""]);
  }
  if (!clash.length) return { fields: out };
  const by = p.seen ? await changedBy(ctx, edit.entity, id, p.seen) : null;
  return { conflict: { who: by?.who ?? null, at: by?.at ?? null, message: `${by?.who ?? "Quelqu'un"} a changé la même chose entre-temps`, fields: clash } };
}

/** Une personne ou un client s'affiche par son nom, pas par son numéro. */
async function shown(ctx: Ctx, name: string, v: string[] | undefined): Promise<string> {
  if (!v?.length || (v.length === 1 && !v[0])) return "vide";
  if (/^(managerEmployeeId|leadWorkerId|assigneeIds)$/.test(name)) return (await Promise.all(v.map((id) => getWorker(ctx, id).then((w) => `${w.worker.firstName} ${w.worker.lastName}`.trim(), () => "une personne")))).join(", ");
  if (/Ids?$/.test(name)) return v.length > 1 ? `${v.length} choix` : "un autre choix";
  return v[0] === "on" ? "oui" : v.join(", ");
}

const LOCAL = /^local:([\w-]{8,80})$/;
/** Une fiche créée sans réseau est citée par le numéro de sa saisie : il devient ici celui de la vraie fiche. */
async function resolveLocal(ctx: Ctx, fields: Fields): Promise<Fields> {
  const wanted = [...new Set(fields.map(([, v]) => LOCAL.exec(v)?.[1]).filter((x): x is string => !!x))];
  if (!wanted.length) return fields;
  const rows = await read(ctx, (tx) => tx.select({ id: syncMutations.clientMutationId, status: syncMutations.status, result: syncMutations.result }).from(syncMutations).where(and(eq(syncMutations.companyId, ctx.companyId), eq(syncMutations.userId, ctx.userId), inArray(syncMutations.clientMutationId, wanted))));
  const real = new Map(rows.filter((r) => r.status === "applied").map((r) => [r.id, String(r.result.go ?? "").match(/[0-9a-f-]{36}(?=$|[/?#])/)?.[0]]));
  return fields.map(([k, v]) => {
    const id = LOCAL.exec(v)?.[1];
    if (!id) return [k, v];
    const found = real.get(id);
    if (!found) throw new AppError("La fiche créée juste avant, dont dépend cette saisie, n'a pas été enregistrée", "invalid");
    return [k, found];
  });
}

/** Adresse visée par un `redirect()` d'une action : la page de la fiche créée. */
const redirectOf = (e: unknown) => {
  const digest = (e as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && digest.startsWith("NEXT_REDIRECT;") ? digest.split(";").slice(2, -2).join(";") : null;
};

export async function replayAction(ctx: Ctx, p: Payload, at: string, files: [string, File][] = []): Promise<{ message: string; go?: string } | { conflict: Conflict }> {
  const known = Object.hasOwn(OFFLINE_FORMS, p.name) ? OFFLINE_FORMS[p.name] : null;
  const call = Object.hasOwn(OFFLINE_CALLS, p.name) ? OFFLINE_CALLS[p.name] : null;
  if (!known && !call) throw new AppError("Cette saisie n'est plus reconnue. Refaites-la dans la page", "invalid");
  let fields = await resolveLocal(ctx, p.fields ?? []);
  if (known && !p.force) {
    if (SENT.has(p.name) && Date.now() - Date.parse(at) > STALE_MS) return { conflict: { who: null, at: null, message: "Cet envoi attend depuis plus de deux jours. Toujours d'accord pour l'envoyer ?", fields: [] } };
    const watch = Object.hasOwn(WATCH, p.name) ? WATCH[p.name] : null;
    const id = watch && fields.find(([k]) => k === watch[1])?.[1];
    if (watch && p.seen && isId(id ?? undefined)) {
      const by = await changedBy(ctx, watch[0], id!, p.seen);
      if (by) return { conflict: { ...by, message: `${by.who ?? "Quelqu'un"} a modifié cette fiche entre-temps`, fields: [] } };
    }
  }
  if (known) {
    const m = await merge(ctx, p.name, p, fields);
    if ("conflict" in m) return m;
    fields = m.fields;
  }
  let args = p.args ?? [];
  const versioned = Object.hasOwn(VERSIONED, p.name) ? VERSIONED[p.name] : null;
  const target = z.object({ id: z.uuid() }).loose().safeParse(args[0]).data;
  if (versioned && target) {
    const by = p.seen && !p.force ? await changedBy(ctx, versioned.entity, target.id, p.seen) : null;
    if (by) return { conflict: { ...by, message: `${by.who ?? "Quelqu'un"} a modifié la même chose entre-temps`, fields: [] } };
    args = [{ ...target, version: (await versioned.load(ctx, target.id)).version }, ...args.slice(1)];
  }
  try {
    const r = await replaying.run(true, () => {
      if (!known) return (call as (...a: unknown[]) => Promise<{ error?: string; ok?: string } | null>)(...args);
      const fd = new FormData();
      for (const [k, v] of fields) fd.append(k, v);
      for (const [k, f] of files) fd.append(k, f);
      return known[0](null, fd);
    });
    if (r?.error) throw new AppError(r.error, "invalid");
    return { message: r?.ok || "Enregistré" };
  } catch (e) {
    const go = redirectOf(e);
    if (go && !/^\/(login|signup|suspended|essai-termine|onboarding)/.test(go)) return { message: "Enregistré", go };
    throw e;
  }
}
