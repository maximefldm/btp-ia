import "server-only";
import { notFound } from "next/navigation";
import { can, type Ctx } from "../permissions";
import type { Permission } from "../permissions/catalog";
import { AppError } from "./errors";

/** Dans une page : fiche absente, hors de portée ou adresse mal formée → écran « Introuvable », pas une erreur du serveur. */
export async function orNotFound<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    const badId = ((e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code) === "22P02";
    if (badId || (e instanceof AppError && (e.code === "not_found" || e.code === "forbidden"))) notFound();
    throw e;
  }
}

/** Page réservée à un droit : sans lui, écran « Introuvable » au lieu d'une erreur du serveur. */
export function requirePage(ctx: Ctx, perm: Permission) {
  if (!can(ctx, perm)) notFound();
}
