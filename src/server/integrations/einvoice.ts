import "server-only";
import { createHash } from "node:crypto";
import { AppError } from "../lib/errors";
import { httpJson, readSecrets, type Connection } from "./connections";

/**
 * Facturation électronique (réforme française) : dépôt des factures Factur-X auprès de la plateforme agréée (PA)
 * choisie par l'entreprise, puis suivi du cycle de vie (déposée, reçue, acceptée, refusée, payée).
 * Adaptateur par défaut : API normalisée AFNOR XP Z12-013 (service « flux »), authentification OAuth2
 * client_credentials. Les chemins sont réglables car chaque plateforme publie sa propre base d'URL.
 * D'autres adaptateurs propriétaires se branchent ici sur la même interface.
 */

export interface EInvoiceConfig { platform: string; baseUrl: string; tokenUrl: string; clientId: string; flowsPath?: string; scope?: string }
export type EInvoiceStatus = "submitted" | "delivered" | "accepted" | "refused" | "paid" | "error";

export interface EInvoiceAdapter {
  submit(c: Connection, file: { bytes: Uint8Array; filename: string; trackingId: string }): Promise<{ externalId: string }>;
  status(c: Connection, externalId: string): Promise<{ status: EInvoiceStatus; detail?: string }>;
  test(c: Connection): Promise<void>;
}

async function token(c: Connection) {
  const cfg = c.config as unknown as EInvoiceConfig;
  const { clientSecret } = readSecrets<{ clientSecret: string }>(c);
  const body = new URLSearchParams({ grant_type: "client_credentials", client_id: cfg.clientId, client_secret: clientSecret, ...(cfg.scope ? { scope: cfg.scope } : {}) });
  const t = await httpJson<{ access_token: string }>(cfg.tokenUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  return t.access_token;
}
const flowsUrl = (c: Connection) => {
  const cfg = c.config as unknown as EInvoiceConfig;
  return `${cfg.baseUrl.replace(/\/$/, "")}${cfg.flowsPath ?? "/v1/flows"}`;
};

/** Statuts du cycle de vie (codes de la réforme) ramenés à ceux affichés dans BTP Pro. */
export function mapLifecycle(raw: string | undefined | null): EInvoiceStatus {
  const s = (raw ?? "").toLowerCase();
  if (/(refus|reject|rejet|21[0-3]|error|erreur)/.test(s)) return /error|erreur/.test(s) ? "error" : "refused";
  if (/(pai|paid|212)/.test(s)) return "paid";
  if (/(accept|approuv|205|204)/.test(s)) return "accepted";
  if (/(recu|reçu|received|deliver|mise.?a.?disposition|200|201|202|203)/.test(s)) return "delivered";
  return "submitted";
}

export const afnorAdapter: EInvoiceAdapter = {
  async submit(c, file) {
    const form = new FormData();
    const flowInfo = { trackingId: file.trackingId, name: file.filename, flowSyntax: "Factur-X", sha256: createHash("sha256").update(file.bytes).digest("hex") };
    form.append("flowInfo", new Blob([JSON.stringify(flowInfo)], { type: "application/json" }));
    form.append("file", new Blob([Buffer.from(file.bytes)], { type: "application/pdf" }), file.filename);
    const r = await httpJson<{ flowId?: string; id?: string }>(flowsUrl(c), { method: "POST", headers: { Authorization: `Bearer ${await token(c)}` }, body: form, timeoutMs: 30_000 });
    const externalId = r.flowId ?? r.id;
    if (!externalId) throw new AppError("La plateforme n'a pas renvoyé d'identifiant de dépôt", "invalid");
    return { externalId };
  },
  async status(c, externalId) {
    const r = await httpJson<{ acknowledgement?: { status?: string; details?: { reasonMessage?: string }[] }; status?: string; lifecycleStatus?: string }>(`${flowsUrl(c)}/${encodeURIComponent(externalId)}`, { headers: { Authorization: `Bearer ${await token(c)}` } });
    const raw = r.lifecycleStatus ?? r.acknowledgement?.status ?? r.status;
    return { status: mapLifecycle(raw), detail: r.acknowledgement?.details?.[0]?.reasonMessage ?? raw ?? undefined };
  },
  async test(c) {
    await token(c);
  },
};

const ADAPTERS: Record<string, EInvoiceAdapter> = { afnor: afnorAdapter };
/** Adaptateur choisi dans la configuration de la connexion (AFNOR par défaut). */
export const einvoiceAdapter = (c: Connection): EInvoiceAdapter => ADAPTERS[(c.config as { adapter?: string }).adapter ?? "afnor"] ?? afnorAdapter;
