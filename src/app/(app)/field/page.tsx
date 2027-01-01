import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { canCall, listCallable } from "@/server/services/calls";
import { LinkButton, PageHeader } from "@/components/ui";
import { QuickCall } from "@/components/quick-call";
import { ROLE_LABELS } from "@/server/permissions/catalog";
import { FieldApp } from "@/components/field-app";

export const metadata = { title: "Terrain" };

/** Espace terrain mobile, utilisable sans réseau (page gardée en cache par le service worker). */
export default async function FieldPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const people = canCall(ctx) ? (await listCallable(ctx)).map((p) => ({ membershipId: p.membershipId, name: p.name, job: p.job || ROLE_LABELS[p.role as keyof typeof ROLE_LABELS] })) : [];
  return (
    <>
      <PageHeader title="Terrain" subtitle="Pointage, tâches, photos et messages, même sans réseau." actions={<>{canCall(ctx) && <QuickCall people={people} />}{can(ctx, "stock.read") && <LinkButton href="/stock/scan">Scanner un matériel</LinkButton>}</>} />
      <FieldApp />
    </>
  );
}
