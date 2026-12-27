"use server";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { applyForm } from "@/server/services/offline-ops";
import * as passport from "@/server/services/passport";
import * as twin from "@/server/services/twin";
import { list, num, str, type ActionState } from "@/lib/forms";
import type { BuildingKind } from "@/lib/passport";
import { run } from "./run";

/** Jumeau numérique du chantier et passeport du bâtiment. */

/** Mêmes règles avec ou sans réseau : ces formulaires sont décrits dans offline-ops.ts. */
async function form(name: string, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const fields = Object.fromEntries([...fd].filter((x): x is [string, string] => typeof x[1] === "string"));
  return run(() => applyForm(ctx, name, fields));
}
const id = (fd: FormData, k = "id") => str(fd, k) ?? "";
const n = (count: number, one: string, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;

// ---------- Jumeau ----------
export async function declareProgressAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("zone_progress", fd);
}
export async function placeMaterialAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("zone_material", fd);
}
export async function deleteMaterialAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await twin.deleteMaterial(ctx, id(fd)), "Retiré"));
}
export async function zonesFromDrawingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const made = await twin.zonesFromDrawing(ctx, { drawingId: id(fd, "drawingId") });
    return made ? n(made, "pièce reliée", "pièces reliées") : "Toutes les pièces étaient déjà reliées";
  });
}
export async function zonesFromIfcAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => {
    const made = await twin.zonesFromIfc(ctx, { documentId: id(fd, "documentId") });
    return made ? n(made, "zone créée", "zones créées") : "Toutes les pièces de la maquette étaient déjà des zones";
  });
}
export async function linkRoomAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const [drawingId, roomId] = split(str(fd, "room"));
  return run(async () => (await twin.linkRoom(ctx, { zoneId: id(fd, "zoneId"), drawingId, roomId }), roomId ? "Zone reliée au plan" : "Zone détachée du plan"));
}
/** « a:b:c » : seul le premier « : » sépare, un identifiant de pièce peut en contenir. */
const split = (v: string | null): [string | null, string | null] => {
  const i = v?.indexOf(":") ?? -1;
  return v && i > 0 ? [v.slice(0, i), v.slice(i + 1)] : [null, null];
};
/** Éléments cochés, rangés dans une zone. Avec une proposition par ligne (`type:id>zone`), chacun va dans la sienne. */
export async function moveItemsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const siteId = id(fd, "siteId"), to = new Map<string | null, { kind: twin.LinkKind; id: string }[]>();
  for (const v of list(fd, "items")) {
    const [item, own] = v.split(">"), [kind, itemId] = split(item);
    const zone = own ?? str(fd, "zoneId");
    to.set(zone, [...(to.get(zone) ?? []), { kind: kind as twin.LinkKind, id: itemId ?? "" }]);
  }
  return run(async () => {
    if (!to.size) return "Aucun élément coché";
    let count = 0;
    for (const [zoneId, items] of to) count += (await twin.linkToZone(ctx, { siteId, zoneId, items })).count;
    return n(count, "élément rangé", "éléments rangés");
  });
}

// ---------- Passeport du bâtiment ----------
export async function passportForSiteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  let to = "";
  const r = await run(async () => {
    to = (await passport.passportForSite(ctx, id(fd, "siteId"))).id;
  });
  if (to && !r?.error) redirect(`/passeports/${to}`);
  return r;
}
export async function saveBuildingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const was = str(fd, "id");
  let to = "";
  const r = await run(async () => {
    const row = await passport.saveBuilding(ctx, { name: id(fd, "name"), kind: (str(fd, "kind") ?? "house") as BuildingKind, clientId: str(fd, "clientId"), address: str(fd, "address"), postalCode: str(fd, "postalCode"), city: str(fd, "city"), builtYear: num(fd, "builtYear"), surfaceM2: num(fd, "surfaceM2"), cadastralRef: str(fd, "cadastralRef"), notes: str(fd, "notes") }, was ?? undefined);
    if (!was) to = row.id;
    return "Passeport enregistré";
  });
  if (to && !r?.error) redirect(`/passeports/${to}`);
  return r;
}
export async function deleteBuildingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const r = await run(() => passport.deleteBuilding(ctx, id(fd)));
  if (!r?.error) redirect("/passeports");
  return r;
}
export async function linkSiteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  const on = str(fd, "on") !== "no";
  return run(async () => (await passport.linkSite(ctx, { buildingId: id(fd, "buildingId"), siteId: id(fd, "siteId"), on }), on ? "Chantier rattaché" : "Chantier détaché"));
}
export async function buildingEventAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("building_event", fd);
}
export async function deleteBuildingEventAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await passport.deleteBuildingEvent(ctx, id(fd)), "Retiré"));
}
export async function buildingEquipmentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return form("building_equipment", fd);
}
export async function removeBuildingEquipmentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const ctx = await requireCtx();
  return run(async () => (await passport.removeBuildingEquipment(ctx, { buildingId: id(fd, "buildingId"), id: id(fd) }), "Retiré"));
}
export type ShareState = { error?: string; ok?: string; url?: string; qr?: string } | null;
export async function sharePassportAction(_: ShareState, fd: FormData): Promise<ShareState> {
  const ctx = await requireCtx();
  const action = str(fd, "action") === "revoke" ? "revoke" : "share";
  let url: string | null = null;
  const r = await run(async () => {
    url = (await passport.sharePassport(ctx, { id: id(fd), action, sharedWith: str(fd, "sharedWith"), confirm: str(fd, "confirm") === "on" })).url;
    return url ? undefined : "Lien coupé";
  });
  if (r?.error || !url) return r;
  return { url, qr: await (await import("qrcode")).toDataURL(url, { margin: 2, width: 600 }) };
}
