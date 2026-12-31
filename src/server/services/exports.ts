import "server-only";
import { APP_VERSION, licenseOf } from "@/lib/version";
import { parisDay } from "./time";
import { and, asc, eq, gte, inArray, isNotNull, lt, ne, sql } from "drizzle-orm";
import { companies, clients, expenses, invoiceLines, invoices, payments, suppliers, timeEntries, workers } from "../db/schema";
import { withSystem } from "../db";
import { AppError, forbidden } from "../lib/errors";
import { requirePerm, type Ctx } from "../permissions";
import { read, zDate } from "./_base";
import { computeTotals } from "./billing";

/**
 * Exports pour le cabinet comptable et la paie.
 * - FEC (art. A47 A-1 du LPF) : 18 colonnes séparées par des tabulations, montants à virgule, dates AAAAMMJJ.
 *   Comptes par défaut du plan comptable général, modifiables dans settings.accounting.
 * - Heures pour la paie : par salarié et par semaine, heures normales et supplémentaires (25 % puis 50 %).
 */

export interface AccountingAccounts {
  sales: string;
  vatCollected: string;
  vatDeductible: string;
  bank: string;
  clients: string;
  suppliers: string;
  expenses: Record<string, string>;
}
const DEFAULT_ACCOUNTS: AccountingAccounts = {
  sales: "706000",
  vatCollected: "445710",
  vatDeductible: "445660",
  bank: "512000",
  clients: "411000",
  suppliers: "401000",
  expenses: { material: "601000", subcontracting: "604000", equipment: "613500", fuel: "606100", other: "628000" },
};

const COLS = ["JournalCode", "JournalLib", "EcritureNum", "EcritureDate", "CompteNum", "CompteLib", "CompAuxNum", "CompAuxLib", "PieceRef", "PieceDate", "EcritureLib", "Debit", "Credit", "EcritureLet", "DateLet", "ValidDate", "Montantdevise", "Idevise"];
const fecDate = (d: string | Date) => (typeof d === "string" ? d : d.toISOString()).slice(0, 10).replace(/-/g, "");
const fecAmount = (c: number) => (Math.abs(c) / 100).toFixed(2).replace(".", ",");
// Le format interdit tabulations et retours à la ligne dans les champs.
const fecText = (s: string | null | undefined) => (s ?? "").replace(/[\t\r\n|]+/g, " ").trim().slice(0, 200);
const aux = (prefix: string, id: string) => `${prefix}${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
const EXPENSE_LABEL: Record<string, string> = { material: "Achats de matériaux", subcontracting: "Sous-traitance", equipment: "Locations de matériel", fuel: "Carburant", other: "Autres charges externes" };

interface Line {
  journal: "VT" | "BQ" | "AC";
  num: string;
  date: string;
  account: string;
  accountLabel: string;
  auxNum?: string;
  auxLabel?: string;
  piece: string;
  pieceDate: string;
  label: string;
  /** Montant signé : positif = débit, négatif = crédit. */
  amount: number;
}
const JOURNALS = { VT: "Ventes", BQ: "Banque", AC: "Achats" };

function period(from: string, to: string) {
  const f = zDate.parse(from);
  const t = zDate.parse(to);
  if (t < f) throw new AppError("La date de fin précède la date de début", "invalid");
  const days = (Date.parse(t) - Date.parse(f)) / 86_400_000;
  if (days > 400) throw new AppError("Période limitée à un exercice (400 jours)", "invalid");
  return { from: f, to: t, toExclusive: new Date(Date.parse(t) + 86_400_000).toISOString().slice(0, 10) };
}

export async function buildFec(ctx: Ctx, fromInput: string, toInput: string) {
  if (requirePerm(ctx, "finance.read").scope !== "all") throw forbidden("Export réservé aux personnes qui voient toute la comptabilité");
  const { from, to, toExclusive } = period(fromInput, toInput);
  const [company] = await withSystem((tx) => tx.select({ siret: companies.siret, settings: companies.settings }).from(companies).where(eq(companies.id, ctx.companyId)));
  const acc: AccountingAccounts = { ...DEFAULT_ACCOUNTS, ...((company.settings as { accounting?: Partial<AccountingAccounts> }).accounting ?? {}) };
  acc.expenses = { ...DEFAULT_ACCOUNTS.expenses, ...(acc.expenses ?? {}) };

  const data = await read(ctx, async (tx) => {
    const inv = await tx
      .select({ i: invoices, clientName: clients.name })
      .from(invoices)
      .innerJoin(clients, eq(clients.id, invoices.clientId))
      .where(and(isNotNull(invoices.number), ne(invoices.status, "draft"), gte(invoices.issueDate, from), lt(invoices.issueDate, toExclusive)))
      .orderBy(asc(invoices.issueDate), asc(invoices.number));
    const lines = inv.length ? await tx.select().from(invoiceLines).where(inArray(invoiceLines.invoiceId, inv.map((x) => x.i.id))) : [];
    const pay = await tx
      .select({ p: payments, number: invoices.number, clientId: invoices.clientId, clientName: clients.name })
      .from(payments)
      .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
      .innerJoin(clients, eq(clients.id, invoices.clientId))
      .where(and(gte(payments.paidOn, from), lt(payments.paidOn, toExclusive)))
      .orderBy(asc(payments.paidOn));
    const exp = await tx
      .select({ e: expenses, supplierName: suppliers.name })
      .from(expenses)
      .leftJoin(suppliers, eq(suppliers.id, expenses.supplierId))
      .where(and(gte(expenses.spentOn, from), lt(expenses.spentOn, toExclusive)))
      .orderBy(asc(expenses.spentOn));
    return { inv, lines, pay, exp };
  });

  const out: Line[] = [];
  // Séquence continue par journal.
  const seq: Record<string, number> = {};
  const next = (j: string) => `${j}${String((seq[j] = (seq[j] ?? 0) + 1)).padStart(6, "0")}`;
  const exempt = !!(company.settings as { legal?: { vatExempt?: boolean } }).legal?.vatExempt;

  for (const { i, clientName } of data.inv) {
    const t = computeTotals(data.lines.filter((l) => l.invoiceId === i.id));
    const num = next("VT");
    const lib = fecText(`${i.kind === "credit_note" ? "Avoir" : "Facture"} ${i.number} ${clientName}`);
    const base = { journal: "VT" as const, num, date: i.issueDate!, piece: i.number!, pieceDate: i.issueDate!, label: lib };
    const ttc = exempt ? t.totalHtCents : t.totalTtcCents;
    out.push({ ...base, account: acc.clients, accountLabel: "Clients", auxNum: aux("C", i.clientId), auxLabel: fecText(clientName), amount: ttc });
    for (const b of t.vatBreakdown) out.push({ ...base, account: acc.sales, accountLabel: `Prestations de services${exempt ? "" : ` TVA ${b.rate} %`}`, amount: -b.baseCents });
    if (!exempt)
      for (const b of t.vatBreakdown) {
        const vat = Math.round((b.baseCents * b.rate) / 100);
        if (vat) out.push({ ...base, account: acc.vatCollected, accountLabel: `TVA collectée ${b.rate} %`, amount: -vat });
      }
  }
  for (const { p, number, clientId, clientName } of data.pay) {
    const base = { journal: "BQ" as const, num: next("BQ"), date: p.paidOn, piece: p.reference ? fecText(p.reference) : number ?? "", pieceDate: p.paidOn, label: fecText(`Règlement ${number ?? ""} ${clientName}${p.method ? ` (${p.method})` : ""}`) };
    out.push({ ...base, account: acc.bank, accountLabel: "Banque", amount: p.amountCents });
    out.push({ ...base, account: acc.clients, accountLabel: "Clients", auxNum: aux("C", clientId), auxLabel: fecText(clientName), amount: -p.amountCents });
  }
  for (const { e, supplierName } of data.exp) {
    const base = { journal: "AC" as const, num: next("AC"), date: e.spentOn, piece: aux("D", e.id), pieceDate: e.spentOn, label: fecText(`${e.label}${supplierName ? ` ${supplierName}` : ""}`) };
    out.push({ ...base, account: acc.expenses[e.category] ?? acc.expenses.other, accountLabel: EXPENSE_LABEL[e.category] ?? EXPENSE_LABEL.other, amount: e.amountHtCents });
    if (e.vatCents) out.push({ ...base, account: acc.vatDeductible, accountLabel: "TVA déductible sur autres biens et services", amount: e.vatCents });
    out.push({ ...base, account: acc.suppliers, accountLabel: "Fournisseurs", auxNum: e.supplierId ? aux("F", e.supplierId) : "FDIVERS", auxLabel: fecText(supplierName ?? "Fournisseurs divers"), amount: -(e.amountHtCents + e.vatCents) });
  }

  // Contrôle d'équilibre par écriture : une écriture déséquilibrée ne doit jamais sortir.
  const byNum = new Map<string, number>();
  for (const l of out) byNum.set(l.num, (byNum.get(l.num) ?? 0) + l.amount);
  const unbalanced = [...byNum].filter(([, v]) => v !== 0);
  if (unbalanced.length) throw new AppError(`Écritures déséquilibrées : ${unbalanced.map(([k]) => k).slice(0, 5).join(", ")}`, "invalid");

  const today = fecDate(new Date());
  const rows = out.map((l) =>
    [l.journal, JOURNALS[l.journal], l.num, fecDate(l.date), l.account, l.accountLabel, l.auxNum ?? "", l.auxLabel ?? "", l.piece, fecDate(l.pieceDate), l.label, l.amount > 0 ? fecAmount(l.amount) : "0,00", l.amount < 0 ? fecAmount(l.amount) : "0,00", "", "", today, "", ""].join("\t"),
  );
  const siren = (company.siret ?? "").replace(/\D/g, "").slice(0, 9) || "000000000";
  return {
    filename: `${siren}FEC${to.replace(/-/g, "")}.txt`,
    content: [COLS.join("\t"), ...rows].join("\r\n") + "\r\n",
    summary: { invoices: data.inv.length, payments: data.pay.length, expenses: data.exp.length, lines: out.length },
  };
}

/**
 * Journal des paiements reçus, chaque ligne avec son empreinte, recalculée par la base au moment de l'export.
 * Sert de contrôle et d'archive (CGI, art. 286, I, 3° bis) : total de la période et total depuis le début.
 */
export async function buildPaymentJournal(ctx: Ctx, fromInput: string, toInput: string) {
  if (requirePerm(ctx, "finance.read").scope !== "all") throw forbidden("Export réservé aux personnes qui voient toute la comptabilité");
  const { from, to } = period(fromInput, toInput);
  const { rows } = await read(ctx, (tx) => tx.execute<{ seq: number; recorded: string; paid_on: string; number: string | null; client: string; amount: number; method: string | null; reference: string | null; seal: string; total: string; ok: boolean; broken: string }>(sql`
    with chain as (
      select p.*, sum(amount_cents) over (order by seq) as total,
        seq = row_number() over (order by seq) and seal = payment_seal(coalesce(lag(seal) over (order by seq), ''), seq, id, invoice_id, amount_cents, paid_on, method, reference, created_at) as ok
      from payments p where p.company_id = ${ctx.companyId}
    )
    select c.seq, to_char(c.created_at at time zone 'Europe/Paris', 'YYYY-MM-DD HH24:MI:SS') as recorded, c.paid_on::text as paid_on, i.number, k.name as client, c.amount_cents as amount, c.method, c.reference, c.seal, c.total::text as total, c.ok,
      (select count(*) from chain where not chain.ok)::text as broken
    from chain c join invoices i on i.id = c.invoice_id join clients k on k.id = i.client_id
    where (c.created_at at time zone 'Europe/Paris')::date between ${from}::date and ${to}::date order by c.seq`));
  const [company] = await withSystem((tx) => tx.select({ name: companies.name, siret: companies.siret }).from(companies).where(eq(companies.id, ctx.companyId)));
  const eur = (c: number) => (c / 100).toFixed(2).replace(".", ",");
  const sum = rows.reduce((n, r) => n + r.amount, 0), broken = Number(rows[0]?.broken ?? 0);
  const lines: (string | number)[][] = [
    ["Journal des paiements reçus", company.name, company.siret ?? ""],
    ["Enregistrés du", from, "au", to, "Exporté le", new Date().toISOString()],
    ["Logiciel", "BTP IA", "Version", APP_VERSION, "Licence", licenseOf(ctx.companyId)],
    ["Notice", "Chaque empreinte (SHA-256) est calculée avec celle du paiement précédent. Un paiement changé, retiré ou ajouté après coup casse la suite. Un paiement ne se modifie pas : une somme rendue est une ligne négative."],
    ["Contrôle de la suite complète", broken ? `${broken} ligne(s) altérée(s)` : "aucune altération"],
    [],
    ["Rang", "Enregistré le", "Payé le", "Facture", "Client", "Montant", "Moyen", "Référence", "Total depuis le début", "Empreinte", "Contrôle"],
    ...rows.map((r) => [r.seq, r.recorded, r.paid_on, r.number ?? "", r.client, eur(r.amount), r.method ?? "", r.reference ?? "", eur(Number(r.total)), r.seal, r.ok ? "conforme" : "ALTÉRÉ"]),
    [],
    ["Total de la période", eur(sum)],
  ];
  return { filename: `Journal des paiements ${from} ${to}.csv`.replace(/ /g, "-"), content: `\ufeff${lines.map((l) => l.map((v) => (/^-?\d+(,\d+)?$/.test(String(v)) ? v : csvCell(String(v)))).join(";")).join("\r\n")}\r\n`, broken };
}

/** Lundi (UTC) de la semaine d'une date. */
function weekStart(d: Date) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
}

/** Découpe un pointage par jour de Paris, avec les minutes de nuit (21 h à 6 h, période de nuit légale par défaut). */
export function splitShift(from: Date, to: Date) {
  const out = new Map<string, { day: string; minutes: number; night: number }>();
  for (let t = from.getTime(); t < to.getTime(); ) {
    // Tranches alignées sur le quart d'heure : minuit, 6 h et 21 h tombent toujours sur une limite.
    const next = Math.min(to.getTime(), (Math.floor(t / 900_000) + 1) * 900_000);
    const { day, time } = parisDay(new Date(t));
    const p = out.get(day) ?? { day, minutes: 0, night: 0 };
    const m = (next - t) / 60_000;
    p.minutes += m;
    if (time >= "21:00" || time < "06:00") p.night += m;
    out.set(day, p);
    t = next;
  }
  return [...out.values()];
}

/**
 * Heures validées par salarié et par semaine civile : 35 h normales, puis 8 h à +25 % (36e à 43e), puis +50 %.
 * Les semaines à cheval sur le mois sont rattachées au mois de leur lundi. Les sous-traitants sont exclus.
 */
export async function payrollHours(ctx: Ctx, month: string) {
  // La paie couvre tous les salariés : réservée à qui valide les heures de toute l'entreprise.
  if (requirePerm(ctx, "time.validate").scope !== "all") throw forbidden("Export de paie réservé aux personnes qui valident toutes les heures");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new AppError("Mois invalide (AAAA-MM)", "invalid");
  const start = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
  // Fenêtre élargie pour couvrir les semaines entières dont le lundi est dans le mois.
  const from = new Date(Date.parse(weekStart(start)) - 86_400_000);
  const to = new Date(end.getTime() + 7 * 86_400_000);
  const rows = await read(ctx, (tx) =>
    tx
      .select({ e: timeEntries, firstName: workers.firstName, lastName: workers.lastName, kind: workers.kind })
      .from(timeEntries)
      .innerJoin(workers, eq(workers.id, timeEntries.workerId))
      .where(and(eq(timeEntries.status, "validated"), isNotNull(timeEntries.endedAt), gte(timeEntries.startedAt, from), lt(timeEntries.startedAt, to)))
      .orderBy(asc(workers.lastName), asc(timeEntries.startedAt)),
  );
  const weeks = new Map<string, { workerId: string; name: string; week: string; minutes: number; night: number; days: Set<string> }>();
  for (const r of rows) {
    if (r.kind === "subcontractor") continue;
    const span = (r.e.endedAt!.getTime() - r.e.startedAt.getTime()) / 60_000;
    if (span <= 0) continue;
    // L'heure de la pause n'est pas connue : elle est répartie au prorata entre jour et nuit, et entre deux semaines.
    const worked = Math.max(0, span - r.e.breakMinutes) / span;
    for (const p of splitShift(r.e.startedAt, r.e.endedAt!)) {
      const week = weekStart(new Date(`${p.day}T00:00:00Z`));
      const ws = new Date(`${week}T00:00:00Z`);
      if (ws < start || ws >= end) continue;
      const key = `${r.e.workerId}|${week}`;
      const w = weeks.get(key) ?? { workerId: r.e.workerId, name: `${r.lastName} ${r.firstName}`.trim(), week, minutes: 0, night: 0, days: new Set<string>() };
      w.minutes += p.minutes * worked;
      w.night += p.night * worked;
      // Une nuit compte pour un seul jour travaillé, celui où elle commence, sauf si elle passe d'une semaine à l'autre.
      const first = parisDay(r.e.startedAt).day;
      w.days.add(weekStart(new Date(`${first}T00:00:00Z`)) === week ? first : p.day);
      weeks.set(key, w);
    }
  }
  for (const w of weeks.values()) w.minutes = Math.round(w.minutes);
  const h = (m: number) => Math.round((m / 60) * 100) / 100;
  const lines = [...weeks.values()]
    .sort((a, b) => a.name.localeCompare(b.name, "fr") || a.week.localeCompare(b.week))
    .map((w) => {
      const normal = Math.min(w.minutes, 35 * 60);
      const ot25 = Math.min(Math.max(w.minutes - 35 * 60, 0), 8 * 60);
      const ot50 = Math.max(w.minutes - 43 * 60, 0);
      return { workerId: w.workerId, name: w.name, week: w.week, days: w.days.size, total: h(w.minutes), night: h(w.night), normal: h(normal), overtime25: h(ot25), overtime50: h(ot50), over48: w.minutes > 48 * 60 };
    });
  const totals = new Map<string, { name: string; total: number; night: number; normal: number; overtime25: number; overtime50: number }>();
  for (const l of lines) {
    const t = totals.get(l.workerId) ?? { name: l.name, total: 0, night: 0, normal: 0, overtime25: 0, overtime50: 0 };
    t.total += l.total;
    t.night += l.night;
    t.normal += l.normal;
    t.overtime25 += l.overtime25;
    t.overtime50 += l.overtime50;
    totals.set(l.workerId, t);
  }
  return { month, lines, totals: [...totals.values()].map((t) => ({ ...t, total: h(t.total * 60), night: h(t.night * 60), normal: h(t.normal * 60), overtime25: h(t.overtime25 * 60), overtime50: h(t.overtime50 * 60) })) };
}

/** Texte d'une case : un nom qui commence par = + - @ serait exécuté comme une formule par le tableur. */
export const csvCell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;

export function payrollCsv(p: Awaited<ReturnType<typeof payrollHours>>) {
  const n = (x: number) => String(x).replace(".", ",");
  const q = csvCell;
  const head = ["Salarié", "Semaine du", "Jours travaillés", "Heures totales", "Heures normales", "Heures sup. 25 %", "Heures sup. 50 %", "Dont heures de nuit (21 h à 6 h)", "Plus de 48 h"].join(";");
  const body = p.lines.map((l) => [q(l.name), l.week, l.days, n(l.total), n(l.normal), n(l.overtime25), n(l.overtime50), n(l.night), l.over48 ? "oui" : ""].join(";"));
  // BOM : Excel ouvre directement le fichier en UTF-8.
  return "\ufeff" + [head, ...body].join("\r\n") + "\r\n";
}
