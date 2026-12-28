import "server-only";
import { notFound } from "next/navigation";
import { requireCtx } from "../auth/session";
import { can } from "../permissions";
import type { Permission } from "../permissions/catalog";
import { canConnect } from "../services/connect";
import { storefront } from "../services/connect-shop";
import { nativeApp } from "./native";

/** Entrée commune des pages Connect : la personne, et les onglets qu'elle peut ouvrir. */
export async function connectPage(perm?: Permission) {
  const ctx = await requireCtx();
  if (!canConnect(ctx) || (perm && !can(ctx, perm))) notFound();
  // Les magasins refusent une boutique où rien ne s'achète : dans l'application, elle attend l'ouverture des ventes.
  const shop = !(await nativeApp()) || (await storefront()).open;
  return { ctx, shop, see: { devices: can(ctx, "devices.read"), orders: shop && can(ctx, "purchasing.request"), measure: can(ctx, "documents.write") && can(ctx, "sites.read") } };
}
