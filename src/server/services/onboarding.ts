import "server-only";
import { z } from "zod";
import { and, count, eq, isNull, sql } from "drizzle-orm";
import { withSystem } from "../db";
import { automations, clients, companies, memberships, priceItems, sites, suppliers, workers } from "../db/schema";
import { assertSiteAccess, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { AppError } from "../lib/errors";
import { createClient } from "./clients";
import { createWorker } from "./workers";
import { updateCompanySettings } from "./accounts";
import { mutate, parse, read, zId } from "./_base";

/**
 * Onboarding intelligent, jamais bloquant : l'état est calculé à partir des données réelles,
 * ce qui évite de reposer une question déjà réglée ailleurs dans l'application.
 */
export interface OnboardingStep {
  key: string;
  label: string;
  done: boolean;
  detail: string;
  href: string;
  ask: string; // consigne à donner à l'assistant pour traiter l'étape en conversation
}

export async function onboardingStatus(ctx: Ctx) {
  const [company] = await withSystem((tx) => tx.select().from(companies).where(eq(companies.id, ctx.companyId)));
  const n = await read(ctx, async (tx) => {
    const c = async (t: typeof clients | typeof workers | typeof priceItems | typeof suppliers | typeof sites) => (await tx.select({ n: count() }).from(t))[0].n;
    const [members] = await tx.select({ n: count() }).from(memberships).where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active")));
    const [autos] = await tx.select({ n: count() }).from(automations).where(eq(automations.enabled, true));
    return { clients: await c(clients), workers: await c(workers), prices: await c(priceItems), suppliers: await c(suppliers), sites: await c(sites), members: members.n, automations: autos.n };
  });
  const legal = company.settings.legal ?? {};
  const steps: OnboardingStep[] = [
    {
      key: "identity",
      label: "Identité de l'entreprise",
      done: !!(company.siret && company.address),
      detail: company.siret ? `SIRET ${company.siret}` : "SIRET et adresse manquants",
      href: "/settings/entreprise",
      ask: "Aide-moi à compléter l'identité de mon entreprise (SIRET, adresse, téléphone, email). Pose-moi les questions une par une.",
    },
    {
      key: "activity",
      label: "Activité et métiers",
      done: company.trades.length > 0,
      detail: company.trades.length ? company.trades.join(", ") : "Métiers non renseignés",
      href: "/setup?vue=liste",
      ask: "Demande-moi quels métiers et types de travaux fait mon entreprise, puis enregistre-les.",
    },
    {
      key: "legal",
      label: "Mentions légales des devis et factures",
      done: !!(legal.insurer && (legal.rcs || legal.legalForm)),
      detail: legal.insurer ? `Décennale : ${legal.insurer}` : "Assurance décennale et RCS manquants",
      href: "/settings/mentions",
      ask: "Aide-moi à renseigner les mentions légales de mes devis et factures : forme juridique, capital, RCS, assurance décennale, IBAN.",
    },
    {
      key: "team",
      label: "Salariés et sous-traitants",
      done: n.workers > 0,
      detail: `${n.workers} fiche(s)`,
      href: "/setup?vue=liste#import",
      ask: "Aide-moi à créer les fiches de mes salariés et sous-traitants : demande-moi leurs noms, métiers et coûts horaires.",
    },
    {
      key: "clients",
      label: "Clients",
      done: n.clients > 0,
      detail: `${n.clients} client(s)`,
      href: "/setup?vue=liste#import",
      ask: "Aide-moi à enregistrer mes clients actuels.",
    },
    {
      key: "prices",
      label: "Base de prix",
      done: n.prices >= 5,
      detail: `${n.prices} prix enregistré(s)`,
      href: "/quotes/prices",
      ask: "Aide-moi à construire ma base de prix : demande-moi mes prestations courantes avec unité, prix de vente et TVA.",
    },
    {
      key: "suppliers",
      label: "Fournisseurs",
      done: n.suppliers > 0,
      detail: `${n.suppliers} fournisseur(s)`,
      href: "/purchases",
      ask: "Demande-moi mes fournisseurs habituels (nom, contact, délai de livraison) et enregistre-les.",
    },
    {
      key: "invites",
      label: "Inviter l'équipe",
      done: n.members > 1,
      detail: `${n.members} compte(s) actif(s)`,
      href: "/settings/membres",
      ask: "Explique-moi comment inviter mon équipe et quel rôle donner à chacun.",
    },
    {
      key: "automations",
      label: "Automatisations",
      done: n.automations > 0,
      detail: `${n.automations} active(s)`,
      href: "/automations",
      ask: "Quelles automatisations me conseilles-tu pour une entreprise comme la mienne ? Propose-les, je validerai.",
    },
  ];
  return { steps, done: steps.filter((s) => s.done).length, total: steps.length, completed: !!company.settings.onboarding?.completed, trades: company.trades, company: { siret: company.siret, address: company.address, phone: company.phone, email: company.email } };
}

export async function completeOnboarding(ctx: Ctx, completed = true) {
  requirePerm(ctx, "admin.settings");
  await updateCompanySettings(ctx, { onboarding: { ...(ctx.settings.onboarding ?? {}), completed } });
}

// ---------- Import CSV ----------

/** Lecteur CSV (séparateur « ; » ou « , », guillemets, retours à la ligne dans les champs). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some((c) => c)) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c)) rows.push(row);
  return rows;
}

export const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");

/** Associe les colonnes du fichier aux champs, d'après des intitulés courants (FR/EN). */
export function mapColumns(header: string[], aliases: Record<string, string[]>) {
  const idx: Record<string, number> = {};
  header.forEach((h, i) => {
    const k = norm(h);
    for (const [field, names] of Object.entries(aliases)) if (idx[field] === undefined && names.includes(k)) idx[field] = i;
  });
  return idx;
}

export const CLIENT_COLS = {
  name: ["nom", "name", "client", "raisonsociale", "societe", "nomclient"],
  contactName: ["contact", "interlocuteur", "nomcontact"],
  email: ["email", "mail", "courriel", "adressemail", "emailaddress"],
  phone: ["telephone", "tel", "phone", "portable", "mobile"],
  address: ["adresse", "address", "rue"],
  postalCode: ["codepostal", "cp", "postalcode", "zip"],
  city: ["ville", "city", "commune"],
  kind: ["type", "typeclient"],
};
const WORKER_COLS = {
  firstName: ["prenom", "firstname"],
  lastName: ["nom", "lastname", "nomdefamille"],
  fullName: ["nomcomplet", "salarie", "fullname", "intervenant"],
  jobTitle: ["poste", "fonction", "jobtitle"],
  trade: ["metier", "trade", "specialite"],
  email: ["email", "mail", "courriel"],
  phone: ["telephone", "tel", "phone", "portable", "mobile"],
  hourlyCost: ["couthoraire", "tauxhoraire", "hourlycost", "cout"],
  kind: ["type", "statut"],
  companyName: ["entreprise", "societe", "raisonsociale"],
};

const MAX_ROWS = 2000;
export interface ImportReport {
  created: number;
  skipped: { line: number; reason: string }[];
  errors: { line: number; reason: string }[];
  unmappedColumns: string[];
}

export async function importCsv(ctx: Ctx, kind: "clients" | "workers", text: string): Promise<ImportReport> {
  requirePerm(ctx, kind === "clients" ? "clients.write" : "team.write");
  if (text.length > 2_000_000) throw new AppError("Fichier trop volumineux (2 Mo maximum)", "limit");
  const rows = parseCsv(text);
  if (rows.length < 2) throw new AppError("Le fichier doit contenir une ligne d'en-têtes puis au moins une ligne", "invalid");
  if (rows.length - 1 > MAX_ROWS) throw new AppError(`${MAX_ROWS} lignes maximum par import`, "limit");
  const [header, ...data] = rows;
  const cols = mapColumns(header, kind === "clients" ? CLIENT_COLS : WORKER_COLS);
  const report: ImportReport = { created: 0, skipped: [], errors: [], unmappedColumns: header.filter((_, i) => !Object.values(cols).includes(i)) };
  const get = (r: string[], f: string) => (cols[f] !== undefined ? r[cols[f]]?.trim() || null : null);

  // Doublons : email, sinon nom.
  const existing = await read(ctx, async (tx) =>
    kind === "clients"
      ? (await tx.select({ name: clients.name, email: clients.email }).from(clients).where(isNull(clients.deletedAt))).map((x) => [norm(x.name), x.email?.toLowerCase() ?? ""])
      : (await tx.select({ name: sql<string>`${workers.firstName} || ' ' || ${workers.lastName}`, email: workers.email }).from(workers).where(isNull(workers.deletedAt))).map((x) => [norm(x.name), x.email?.toLowerCase() ?? ""]),
  );
  const seenNames = new Set(existing.map((e) => e[0]));
  const seenEmails = new Set(existing.map((e) => e[1]).filter(Boolean));

  if (kind === "clients" && cols.name === undefined) throw new AppError("Colonne « Nom » introuvable dans l'en-tête", "invalid");
  if (kind === "workers" && cols.lastName === undefined && cols.fullName === undefined) throw new AppError("Colonnes « Prénom »/« Nom » introuvables dans l'en-tête", "invalid");

  for (let i = 0; i < data.length; i++) {
    const r = data[i];
    const line = i + 2;
    try {
      const email = get(r, "email")?.toLowerCase() ?? null;
      if (kind === "clients") {
        const name = get(r, "name");
        if (!name) {
          report.skipped.push({ line, reason: "Nom vide" });
          continue;
        }
        if ((email && seenEmails.has(email)) || seenNames.has(norm(name))) {
          report.skipped.push({ line, reason: `« ${name} » existe déjà` });
          continue;
        }
        const t = norm(get(r, "kind") ?? "");
        await createClient(ctx, {
          name,
          kind: ["societe", "entreprise", "pro", "professionnel", "company"].includes(t) ? "company" : "individual",
          contactName: get(r, "contactName"),
          email,
          phone: get(r, "phone"),
          address: get(r, "address"),
          postalCode: get(r, "postalCode"),
          city: get(r, "city"),
          source: "import",
        });
        seenNames.add(norm(name));
        if (email) seenEmails.add(email);
      } else {
        let first = get(r, "firstName");
        let last = get(r, "lastName");
        const full = get(r, "fullName");
        if (!first && full) {
          const parts = full.split(/\s+/);
          first = parts[0];
          last = parts.slice(1).join(" ");
        }
        if (!first && last) {
          first = last;
          last = "";
        }
        if (!first) {
          report.skipped.push({ line, reason: "Nom vide" });
          continue;
        }
        const display = `${first} ${last ?? ""}`.trim();
        if ((email && seenEmails.has(email)) || seenNames.has(norm(display))) {
          report.skipped.push({ line, reason: `« ${display} » existe déjà` });
          continue;
        }
        const cost = get(r, "hourlyCost");
        const costNum = cost ? Number(cost.replace(/[€\s]/g, "").replace(",", ".")) : NaN;
        const t = norm(get(r, "kind") ?? "");
        await createWorker(ctx, {
          firstName: first,
          lastName: last ?? "",
          kind: t.startsWith("soustrait") || t === "subcontractor" ? "subcontractor" : "employee",
          companyName: get(r, "companyName"),
          jobTitle: get(r, "jobTitle"),
          trade: get(r, "trade"),
          email,
          phone: get(r, "phone"),
          hourlyCostCents: Number.isFinite(costNum) && costNum > 0 ? Math.round(costNum * 100) : null,
        });
        seenNames.add(norm(display));
        if (email) seenEmails.add(email);
      }
      report.created++;
    } catch (e) {
      report.errors.push({ line, reason: e instanceof AppError ? e.message : "Erreur technique" });
    }
  }
  await mutate(ctx, (tx) => record(tx, ctx, { type: `import.${kind}`, payload: { created: report.created, skipped: report.skipped.length, errors: report.errors.length } }));
  return report;
}

// ---------- Onboarding contextuel du chantier ----------

export const SITE_SETUP_QUESTIONS: { key: string; label: string; hint: string }[] = [
  { key: "nature", label: "Nature et complexité des travaux", hint: "Ex. rénovation lourde en site occupé, 3 corps d'état" },
  { key: "organisation", label: "Organisation prévue", hint: "Phases, ordre d'intervention des équipes" },
  { key: "people", label: "Personnes impliquées et responsabilités", hint: "Chef de chantier, sous-traitants, architecte, interlocuteur client" },
  { key: "skills", label: "Compétences nécessaires", hint: "Habilitations, métiers" },
  { key: "constraints", label: "Dates et contraintes", hint: "Horaires, voisinage, délais impératifs" },
  { key: "access", label: "Accès au chantier", hint: "Codes, clés, stationnement, livraison" },
  { key: "instructions", label: "Consignes particulières", hint: "Sécurité, protections, propreté" },
  { key: "equipment", label: "Matériel et équipements", hint: "Échafaudage, benne, location" },
  { key: "documents", label: "Documents obligatoires", hint: "PPSPS, DICT, plans, permis" },
  { key: "teamInfo", label: "Informations à transmettre aux équipes", hint: "Ce que chaque intervenant doit savoir en arrivant" },
];

export async function saveSiteSetup(ctx: Ctx, input: unknown) {
  requirePerm(ctx, "sites.write");
  const d = parse(z.object({ siteId: zId, answers: z.record(z.enum(SITE_SETUP_QUESTIONS.map((q) => q.key) as [string, ...string[]]), z.string().trim().max(2000)) }), input);
  return mutate(ctx, async (tx) => {
    await assertSiteAccess(tx, ctx, "sites.write", d.siteId);
    const [s] = await tx.select({ setup: sites.setup, accessInfo: sites.accessInfo, instructions: sites.instructions }).from(sites).where(eq(sites.id, d.siteId));
    const setup = { ...s.setup, ...Object.fromEntries(Object.entries(d.answers).filter(([, v]) => v !== "")) };
    await tx
      .update(sites)
      .set({
        setup,
        // Les réponses utiles au terrain alimentent aussi les champs affichés aux équipes.
        ...(d.answers.access ? { accessInfo: d.answers.access } : {}),
        ...(d.answers.instructions ? { instructions: d.answers.instructions } : {}),
        updatedAt: new Date(),
      })
      .where(eq(sites.id, d.siteId));
    await record(tx, ctx, { type: "site.setup_updated", entityType: "site", entityId: d.siteId, payload: { keys: Object.keys(d.answers) } });
    return { siteId: d.siteId, answered: Object.keys(setup).length, total: SITE_SETUP_QUESTIONS.length };
  });
}
