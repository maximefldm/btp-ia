import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { collectView } from "@/server/services/invoice-payments";
import { Collect } from "@/components/collect";

export const metadata = { title: "Encaisser sur place" };

/** Sur le chantier : le client scanne l'écran de l'artisan et paie sur son propre téléphone. */
export default async function CollectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await orNotFound(collectView(await requireCtx(), id));
  if (!v.link && v.status !== "paid") redirect(`/invoices/${id}`);
  const qr = v.link ? await QRCode.toDataURL(v.link, { margin: 2, width: 640 }) : null;
  return <Collect id={id} qr={qr} link={v.link} number={v.number!} client={v.client} dueCents={v.dueCents} paidCents={v.paidCents} done={v.status === "paid"} />;
}
