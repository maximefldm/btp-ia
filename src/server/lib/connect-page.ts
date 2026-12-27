import "server-only";
import { notFound } from "next/navigation";
import { requireCtx } from "../auth/session";
import { can } from "../permissions";
import type { Permission } from "../permissions/catalog";
import { canConnect } from "../services/connect";

/** Entrée commune des pages Connect : la personne, et les onglets qu'elle peut ouvrir. */
export async function connectPage(perm?: Permission) {
  const ctx = await requireCtx();
  if (!canConnect(ctx) || (perm && !can(ctx, perm))) notFound();
  return { ctx, see: { devices: can(ctx, "devices.read"), orders: can(ctx, "purchasing.request"), measure: can(ctx, "documents.write") && can(ctx, "sites.read") } };
}
