import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { LinkButton, PageHeader } from "@/components/ui";
import { FieldApp } from "@/components/field-app";

export const metadata = { title: "Terrain" };

/** Espace terrain mobile, utilisable sans réseau (page gardée en cache par le service worker). */
export default async function FieldPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  return (
    <>
      <PageHeader title="Terrain" subtitle="Pointage, tâches, photos et messages, même sans réseau." actions={can(ctx, "stock.read") ? <LinkButton href="/stock/scan">Scanner un matériel</LinkButton> : undefined} />
      <FieldApp />
    </>
  );
}
