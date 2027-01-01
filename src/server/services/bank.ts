import "server-only";
import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { bankLines, clients, expenses, invoiceDue, invoiceDueNow, invoices, payments } from "../db/schema";
import { record } from "../events/record";
import { AppError, forbidden, notFound } from "../lib/errors";
import { requirePerm, type Ctx } from "../permissions";
import { mutate, parse, read } from "./_base";
import { paymentInput, recordPaymentTx } from "./billing";
import { cashFromStatement } from "./cash";
import { mapColumns, norm, parseCsv } from "./onboarding";

/**
 * Rapprochement bancaire : import d'un relevé (CSV de la banque ou OFX), propositions
 * d'association (factures clients pour les crédits, dépenses pour les débits), validation.
 * Valider un crédit enregistre le paiement de la facture : le relevé fait foi.
 * Réservé aux personnes qui voient toute la trésorerie (finance.read « all ») et saisissent les paiements.
 */

const MAX_LINES = 5000;
const COLS = {
  date: ["date", "dateoperation", "datedoperation", "dateop", "datecomptable", "datedecomptabilisation", "bookingdate", "datevaleur"],
  label: ["libelle", "libelleoperation", "libellesimplifie", "label", "description", "operation", "detail", "intitule"],
  amount: ["montant", "montanteur", "montanteuros", "amount", "somme"],
  debit: ["debit", "debiteur", "debiteuros", "montantdebit", "sortie"],
  credit: ["credit", "crediteur", "crediteuros", "montantcredit", "entree"],
};

function guard(ctx: Ctx) {
  requirePerm(ctx, "payments.write");
  if (ctx.grants.get("finance.read")?.scope !== "all") throw forbidden();
}

/** "-1 234,56" → -123456 ; null si illisible. */
export function parseSignedCents(raw: string | null | undefined) {
  if (!raw) return null;
  let s = raw.replace(/[€\s\u00a0\u202f]/g, "").replace(/EUR$/i, "");
  const neg = /^-|^\(.*\)$|-$/.test(s);
  s = s.replace(/^[+-]|[-]$|[()]/g, "");
  if (s.includes(",") && s.includes(".")) s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else s = s.replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const c = Math.round(Number(s) * 100);
  return c <= 1_000_000_000 ? (neg ? -c : c) : null;
}

/** "31/12/2026", "31/12/26", "2026-12-31", "20261231" → "2026-12-31". */
export function parseBankDate(raw: string | null | undefined) {
  const s = raw?.trim() ?? "";
  let y: number, m: number, d: number;
  let r: RegExpMatchArray | null;
  if ((r = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = s.match(/^(\d{4})(\d{2})(\d{2})/))) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) [d, m, y] = [+r[1], +r[2], r[3].length === 2 ? 2000 + +r[3] : +r[3]];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || y < 2000 || y > 2100) return null;
  return dt.toISOString().slice(0, 10);
}

interface Parsed { bookedOn: string; label: string; amountCents: number; fitId?: string }

function parseOfx(text: string): Parsed[] {
  const tag = (block: string, name: string) => block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, "i"))?.[1]?.trim() ?? "";
  const out: Parsed[] = [];
  for (const b of text.split(/<STMTTRN>/i).slice(1)) {
    const block = b.split(/<\/STMTTRN>/i)[0];
    const bookedOn = parseBankDate(tag(block, "DTPOSTED"));
    const amountCents = parseSignedCents(tag(block, "TRNAMT"));
    const label = [tag(block, "NAME"), tag(block, "MEMO")].filter(Boolean).join(" ").replace(/\s+/g, " ").slice(0, 300);
    if (bookedOn && amountCents) out.push({ bookedOn, amountCents, label: label || "Opération", fitId: tag(block, "FITID") || undefined });
  }
  return out;
}

function parseBankCsv(text: string, skipped: { line: number; reason: string }[]): Parsed[] {
  const rows = parseCsv(text);
  // Certaines banques mettent quelques lignes d'en-tête (compte, période) avant le tableau.
  const headerAt = rows.findIndex((r) => {
    const c = mapColumns(r, COLS);
    return c.date !== undefined && c.label !== undefined && (c.amount !== undefined || c.debit !== undefined || c.credit !== undefined);
  });
  if (headerAt < 0) throw new AppError("Colonnes introuvables : il faut au moins une date, un libellé et un montant (ou débit / crédit)");
  const col = mapColumns(rows[headerAt], COLS);
  const out: Parsed[] = [];
  rows.slice(headerAt + 1).forEach((r, i) => {
    const line = headerAt + i + 2;
    const bookedOn = parseBankDate(r[col.date]);
    if (!bookedOn) return skipped.push({ line, reason: "Date illisible" });
    let amount: number | null = null;
    if (col.amount !== undefined && r[col.amount]) amount = parseSignedCents(r[col.amount]);
    else {
      const deb = col.debit !== undefined ? parseSignedCents(r[col.debit]) : null;
      const cred = col.credit !== undefined ? parseSignedCents(r[col.credit]) : null;
      amount = cred ? Math.abs(cred) : deb ? -Math.abs(deb) : null;
    }
    if (!amount) return skipped.push({ line, reason: "Montant illisible ou nul" });
    out.push({ bookedOn, amountCents: amount, label: (r[col.label] || "Opération").replace(/\s+/g, " ").slice(0, 300) });
  });
  return out;
}

/** Solde écrit dans le fichier : balise du relevé OFX, ligne d'en-tête (« Solde au 30/12/2026 ; 12 500,00 ») ou colonne « Solde » d'un CSV. */
export function statementBalance(text: string): { cents: number; on: string } | null {
  const ofx = text.split(/<LEDGERBAL>/i)[1];
  if (ofx) {
    const cents = parseSignedCents(ofx.match(/<BALAMT>([^<\r\n]*)/i)?.[1]?.trim()), on = parseBankDate(ofx.match(/<DTASOF>([^<\r\n]*)/i)?.[1]);
    return cents != null && on ? { cents, on } : null;
  }
  const rows = parseCsv(text);
  const at = rows.findIndex((r) => { const c = mapColumns(r, COLS); return c.date !== undefined && c.label !== undefined; });
  if (at < 0) return null;
  const dates = rows.slice(at + 1).map((r) => parseBankDate(r[mapColumns(rows[at], COLS).date]));
  const end = dates.reduce<string>((a, d) => (d && d > a ? d : a), "");
  const col = rows[at].findIndex((h) => /^solde/.test(norm(h)));
  if (col >= 0 && end) {
    // Relevé du plus récent au plus ancien, ou l'inverse : la dernière opération du dernier jour.
    const first = dates.find((d) => d), i = first === end && dates.filter((d) => d).at(-1) !== end ? dates.indexOf(end) : dates.lastIndexOf(end);
    const cents = parseSignedCents(rows[at + 1 + i][col]);
    if (cents != null) return { cents, on: end };
  }
  for (const r of rows.slice(0, at)) {
    const line = r.join(" ");
    if (!/solde/i.test(line) || /initial|ancien|debut|début|précédent|precedent/i.test(line)) continue;
    const on = parseBankDate(line.match(/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d{2}-\d{2}/)?.[0]) ?? end;
    const cents = r.map((c) => (/[/]/.test(c) || /\d{4}-\d{2}/.test(c) ? null : parseSignedCents(c))).find((c) => c != null) ?? parseSignedCents(line.match(/-?\d[\d\s.\u00a0\u202f]*,\d{2}(?=\s*(?:€|EUR)?\s*$)/i)?.[0]);
    if (cents != null && on) return { cents, on };
  }
  return null;
}

export interface BankImportReport { /** Solde lu dans le relevé et repris par la trésorerie. */ balance: { cents: number; on: string } | null; imported: number; duplicates: number; skipped: { line: number; reason: string }[]; autoMatched: number }

/** Importe un relevé. Réimporter le même fichier (ou un relevé qui chevauche) n'ajoute pas de doublons. */
export async function importStatement(ctx: Ctx, text: string): Promise<BankImportReport> {
  guard(ctx);
  const skipped: { line: number; reason: string }[] = [];
  const parsed = /<OFX>|<STMTTRN>/i.test(text) ? parseOfx(text) : parseBankCsv(text, skipped);
  if (!parsed.length) throw new AppError("Aucune opération lisible dans ce fichier");
  if (parsed.length > MAX_LINES) throw new AppError(`Relevé trop long (${MAX_LINES} opérations maximum par import)`, "limit");
  // Empreinte stable : identifiant OFX, sinon date + montant + libellé + rang parmi les opérations identiques.
  const seen = new Map<string, number>();
  const values = parsed.map((p) => {
    const base = p.fitId ? `ofx|${p.fitId}` : `${p.bookedOn}|${p.amountCents}|${norm(p.label)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { companyId: ctx.companyId, bookedOn: p.bookedOn, label: p.label, amountCents: p.amountCents, importHash: createHash("sha256").update(`${base}|${n}`).digest("hex"), importedBy: ctx.userId };
  });
  const inserted = await mutate(ctx, async (tx) => {
    let count = 0;
    for (let i = 0; i < values.length; i += 500) {
      const rows = await tx.insert(bankLines).values(values.slice(i, i + 500)).onConflictDoNothing().returning({ id: bankLines.id });
      count += rows.length;
    }
    await record(tx, ctx, { type: "bank.imported", entityType: "company", entityId: ctx.companyId, payload: { lines: count } });
    return count;
  });
  const autoMatched = inserted ? (await autoMatch(ctx)).matched : 0;
  const found = statementBalance(text);
  const balance = found && (await cashFromStatement(ctx, found)) ? found : null;
  return { balance, imported: inserted, duplicates: values.length - inserted, skipped: skipped.slice(0, 50), autoMatched };
}

type OpenInvoice = { id: string; number: string | null; title: string; clientName: string; remaining: number; now: number; dueDate: string | null };
type OpenExpense = { id: string; label: string; ttc: number; spentOn: string };
export type Suggestion = { kind: "invoice"; id: string; text: string; exact: boolean; strong: boolean } | { kind: "expense"; id: string; text: string; exact: boolean; strong: boolean };

function suggest(line: { label: string; amountCents: number; bookedOn: string }, inv: OpenInvoice[], exp: OpenExpense[]): Suggestion[] {
  const label = norm(line.label);
  if (line.amountCents > 0) {
    return inv
      .map((i) => {
        const numberIn = !!i.number && label.includes(norm(i.number));
        // Avec une retenue de garantie, le client paie d'abord le montant sans la retenue.
        const exact = i.remaining === line.amountCents || i.now === line.amountCents;
        const clientIn = norm(i.clientName).length >= 4 && label.includes(norm(i.clientName));
        const score = (exact ? 2 : 0) + (numberIn ? 3 : 0) + (clientIn ? 1 : 0);
        return { i, exact, strong: exact && (numberIn || clientIn), score, fits: line.amountCents <= i.remaining };
      })
      .filter((x) => x.fits && x.score >= 2)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ i, exact, strong }) => ({ kind: "invoice" as const, id: i.id, exact, strong, text: `${i.number ?? "Facture"} · ${i.clientName} · reste ${(i.remaining / 100).toFixed(2).replace(".", ",")} €` }));
  }
  const amount = -line.amountCents;
  return exp
    .filter((e) => e.ttc === amount && Math.abs(Date.parse(e.spentOn) - Date.parse(line.bookedOn)) <= 60 * 86_400_000)
    .slice(0, 3)
    .map((e) => ({ kind: "expense" as const, id: e.id, exact: true, strong: false, text: `${e.label} · ${e.spentOn.split("-").reverse().join("/")}` }));
}

async function openItems(ctx: Ctx) {
  return read(ctx, async (tx) => {
    const inv = await tx
      .select({ id: invoices.id, number: invoices.number, title: invoices.title, clientName: clients.name, remaining: invoiceDue, now: invoiceDueNow, dueDate: invoices.dueDate })
      .from(invoices)
      .innerJoin(clients, eq(clients.id, invoices.clientId))
      .where(and(inArray(invoices.status, ["issued", "partially_paid"]), sql`${invoices.kind} <> 'credit_note'`))
      .orderBy(asc(invoices.dueDate));
    const linked = tx.select({ id: bankLines.expenseId }).from(bankLines).where(sql`${bankLines.expenseId} is not null`);
    const exp = await tx
      .select({ id: expenses.id, label: expenses.label, ttc: sql<number>`${expenses.amountHtCents} + ${expenses.vatCents}`.mapWith(Number), spentOn: expenses.spentOn })
      .from(expenses)
      .where(sql`${expenses.id} not in (${linked})`)
      .orderBy(desc(expenses.spentOn))
      .limit(2000);
    return { inv, exp };
  });
}

export async function listBankLines(ctx: Ctx, opts: { status?: string } = {}) {
  guard(ctx);
  const status = ["unmatched", "matched", "ignored"].includes(opts.status ?? "") ? opts.status! : "unmatched";
  const [lines, open, counts] = await Promise.all([
    read(ctx, (tx) =>
      tx
        .select({ line: bankLines, invoiceNumber: invoices.number, expenseLabel: expenses.label })
        .from(bankLines)
        .leftJoin(payments, eq(payments.id, bankLines.paymentId))
        .leftJoin(invoices, eq(invoices.id, payments.invoiceId))
        .leftJoin(expenses, eq(expenses.id, bankLines.expenseId))
        .where(eq(bankLines.status, status))
        .orderBy(desc(bankLines.bookedOn), desc(bankLines.createdAt))
        .limit(300),
    ),
    status === "unmatched" ? openItems(ctx) : Promise.resolve({ inv: [], exp: [] }),
    read(ctx, (tx) => tx.select({ status: bankLines.status, n: sql<number>`count(*)`.mapWith(Number) }).from(bankLines).groupBy(bankLines.status)),
  ]);
  return {
    status,
    counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) as Record<string, number>,
    lines: lines.map((r) => ({ ...r, suggestions: status === "unmatched" ? suggest(r.line, open.inv, open.exp) : [] })),
    openInvoices: open.inv.map((i) => ({ value: i.id, label: `${i.number ?? "Facture"} · ${i.clientName} · reste ${(i.remaining / 100).toFixed(2).replace(".", ",")} €` })),
  };
}

/** Associe une ligne à une facture (enregistre le paiement), à une dépense, ou l'écarte. */
export async function matchBankLine(ctx: Ctx, lineId: string, target: { invoiceId?: string; expenseId?: string; ignore?: boolean }) {
  guard(ctx);
  return mutate(ctx, async (tx) => {
    const [line] = await tx.select().from(bankLines).where(eq(bankLines.id, lineId)).for("update");
    if (!line) throw notFound("Opération");
    if (line.status !== "unmatched") throw new AppError("Cette opération est déjà traitée", "conflict");
    let patch: Partial<typeof bankLines.$inferInsert>;
    if (target.invoiceId) {
      if (line.amountCents <= 0) throw new AppError("Un débit ne peut pas régler une facture client");
      requirePerm(ctx, "payments.write");
      const data = parse(paymentInput, { amountCents: line.amountCents, paidOn: line.bookedOn, method: "virement", reference: line.label.slice(0, 120) });
      const { payment } = await recordPaymentTx(tx, ctx, target.invoiceId, data);
      patch = { status: "matched", paymentId: payment.id };
    } else if (target.expenseId) {
      if (line.amountCents >= 0) throw new AppError("Un crédit ne peut pas correspondre à une dépense");
      const [e] = await tx.select({ id: expenses.id }).from(expenses).where(eq(expenses.id, target.expenseId));
      if (!e) throw notFound("Dépense");
      const [taken] = await tx.select({ id: bankLines.id }).from(bankLines).where(eq(bankLines.expenseId, e.id));
      if (taken) throw new AppError("Cette dépense est déjà rapprochée d'une autre opération", "conflict");
      patch = { status: "matched", expenseId: e.id };
    } else if (target.ignore) patch = { status: "ignored" };
    else throw new AppError("Choisissez une facture, une dépense ou « Ignorer »");
    const [l] = await tx.update(bankLines).set({ ...patch, matchedBy: ctx.userId, updatedAt: new Date() }).where(eq(bankLines.id, line.id)).returning();
    await record(tx, ctx, { type: "bank.matched", entityType: "bank_line", entityId: l.id, payload: { status: l.status, paymentId: l.paymentId, expenseId: l.expenseId, amountCents: l.amountCents } });
    return l;
  });
}

/** Annule un rapprochement de dépense ou un « ignorer ». Un paiement enregistré se corrige par un avoir, pas ici. */
export async function unmatchBankLine(ctx: Ctx, id: string) {
  guard(ctx);
  return mutate(ctx, async (tx) => {
    const [l] = await tx.select().from(bankLines).where(eq(bankLines.id, id));
    if (!l) throw notFound("Opération");
    if (l.paymentId) throw new AppError("Le paiement de facture est déjà enregistré : il ne peut pas être détaché ici", "conflict");
    await tx.update(bankLines).set({ status: "unmatched", expenseId: null, matchedBy: null, updatedAt: new Date() }).where(eq(bankLines.id, id));
    await record(tx, ctx, { type: "bank.unmatched", entityType: "bank_line", entityId: id, payload: {} });
  });
}

/** Valide seulement les correspondances sûres : montant exact et numéro de facture ou client cités, une seule candidate. */
export async function autoMatch(ctx: Ctx) {
  guard(ctx);
  const { lines } = await listBankLines(ctx, { status: "unmatched" });
  let matched = 0;
  const used = new Set<string>();
  for (const { line, suggestions } of lines) {
    const strong = suggestions.filter((s) => s.kind === "invoice" && s.strong);
    if (strong.length !== 1 || used.has(strong[0].id)) continue;
    used.add(strong[0].id);
    try {
      await matchBankLine(ctx, line.id, { invoiceId: strong[0].id });
      matched++;
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
    }
  }
  return { matched };
}

