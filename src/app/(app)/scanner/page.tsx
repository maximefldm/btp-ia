import { notFound, redirect } from "next/navigation";
import { ChevronRight, FileText, Images, QrCode, Receipt, ScanLine } from "lucide-react";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { canCapture } from "@/server/services/captures";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Scanner" };

/** Tout ce que la caméra sait mettre dans l'application, au même endroit. */
export default async function ScannerPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const write = can(ctx, "documents.write") && ctx.role !== "subcontractor";
  const all = [
    { on: write, href: "/scanner/piece", icon: ScanLine, title: "Une pièce", text: "Visez les coins : le plan et la 3D se créent tout seuls.", tint: "#7c6cf5" },
    { on: canCapture(ctx), href: "/capture", icon: Images, title: "Le chantier, en parlant", text: "Montrez en photo ou en vidéo, l'IA prépare la suite.", tint: "#e58a1f" },
    { on: can(ctx, "expenses.write"), href: "/finance/receipt", icon: Receipt, title: "Un ticket ou une facture", text: "La dépense est lue et rangée au bon chantier.", tint: "#1a9c67" },
    { on: write && can(ctx, "ai.use"), href: "/sites/drawings", icon: FileText, title: "Un plan papier", text: "Photo ou PDF : l'IA le passe en 3D.", tint: "#2f8bff" },
    { on: can(ctx, "stock.read"), href: "/stock/scan", icon: QrCode, title: "Une étiquette de matériel", text: "Ouvre la fiche de l'outil pour le prendre ou le rendre.", tint: "#d1557f" },
  ].filter((x) => x.on);
  if (!all.length) notFound();
  return (
    <>
      <PageHeader title="Scanner" subtitle="Que voulez-vous mettre dans BTP IA ?" />
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {all.map(({ href, icon: Icon, title, text, tint }, i) => (
          <li key={href} className={i ? undefined : "sm:col-span-2 xl:col-span-1"}>
            <Link href={href} className="press flex h-full items-center gap-4 rounded-2xl border border-line bg-paper p-4 hover:border-line-2 hover:bg-soft sm:p-5">
              <span aria-hidden className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-white" style={{ background: tint }}><Icon size={28} /></span>
              <span className="min-w-0 flex-1"><b className="block text-base font-semibold">{title}</b><span className="block text-sm text-ink-2">{text}</span></span>
              <ChevronRight size={18} aria-hidden className="shrink-0 text-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
