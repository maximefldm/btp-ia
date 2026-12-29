import "server-only";
import { loadCtx, type Ctx } from "../permissions";
import { sign, verifySignature } from "./crypto";

/**
 * Clé jointe à l'appel envoyé au téléphone : elle permet de savoir si ça sonne encore et de refuser, application fermée,
 * sans laisser la session de la personne au code natif. Un seul appel, une seule personne, deux minutes.
 */
const LIFE_MS = 120_000;
const signed = (callId: string, body: string) => `call:${callId}:${body}`;

export function callKey(callId: string, userId: string, companyId: string) {
  const body = [userId, companyId, Date.now() + LIFE_MS].join("_");
  return `${body}.${sign(signed(callId, body))}`;
}

/** Contexte de la personne appelée, ou null. Ses droits sont relus : un accès coupé entre-temps ne passe pas. */
export async function callKeyCtx(key: string, callId: string): Promise<Ctx | null> {
  const [body, sig] = key.split(".");
  if (!body || !sig || !verifySignature(signed(callId, body), sig)) return null;
  const [userId, companyId, until] = body.split("_");
  if (Number(until) < Date.now()) return null;
  return loadCtx(userId, companyId).catch(() => null);
}
