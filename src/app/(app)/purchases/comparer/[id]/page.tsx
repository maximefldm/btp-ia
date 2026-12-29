import Link from "@/components/link";
import { notFound } from "next/navigation";
import { Clock, Euro, PackageCheck, Recycle } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { orNotFound } from "@/server/lib/page";
import { canSource, getComparison } from "@/server/services/sourcing";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Field, LinkButton, PageHeader, Stat } from "@/components/ui";
import { Progress } from "@/components/charts";
import { chooseSupplierAction } from "@/app/_actions/followup";
import { dateFr, euros, qtyFr } from "@/lib/format";

export const metadata = { title: "Comparaison" };
const CRITERIA = [["price", "Prix"], ["delay", "Délai"], ["reliability", "Ponctualité"], ["quality", "Qualité"]] as const;

export default async function ComparisonPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (!canSource(ctx)) notFound();
  const { c, siteName, order, chooser, spare } = await orNotFound(getComparison(ctx, (await params).id));
  const { rows, recommended, split } = c.result;
  const best = rows.find((r) => r.id === recommended?.id);
  const canOrder = can(ctx, "purchasing.request") && !c.chosenAt;
  return (
    <>
      <PageHeader title={c.title} subtitle={[siteName, c.neededOn && `sur place le ${dateFr(c.neededOn)}`, `comparé le ${dateFr(c.createdAt)}`].filter(Boolean).join(" · ")} actions={<LinkButton href="/purchases/comparer">Autres comparaisons</LinkButton>}
        stats={best && <>
          <Stat label="Conseillé" icon={<PackageCheck size={17} />} value={best.name} />
          <Stat label="Rendu chantier, HT" icon={<Euro size={17} />} value={euros(best.totalCents)} hint={best.transportCents == null ? "transport pas connu" : best.transportCents ? `dont ${euros(best.transportCents)} de transport` : "transport compris"} />
          <Stat label="Arrivée estimée" icon={<Clock size={17} />} value={best.arrival ? dateFr(best.arrival) : "Pas connue"} tone={best.lateDays ? "danger" : undefined} hint={best.lateDays ? `${best.lateDays} j trop tard` : undefined} />
          <Stat label="Déjà en trop ailleurs" icon={<Recycle size={17} />} value={spare.length} />
        </>} />
      {spare.length > 0 && (
        <Card title="Avant d'acheter" className="mb-4">
          <ul className="space-y-1.5 text-sm">{spare.map((s) => <li key={s.id}><b className="font-semibold">{qtyFr(s.quantity)} {s.unit} de {s.label}</b> en trop : {s.siteName ?? "dépôt"}</li>)}</ul>
          <p className="mt-2 text-sm"><Link href="/materiaux" className="font-medium text-accent hover:underline">Proposer un transfert</Link></p>
        </Card>
      )}
      {c.chosenAt && <Card className="mb-4"><p className="text-sm"><b className="font-semibold">{rows.find((r) => r.id === c.chosenId)?.name}</b> choisi par {chooser ?? "une personne supprimée"} le {dateFr(c.chosenAt)}{c.chosenWhy ? ` : ${c.chosenWhy}` : ""}. {c.purchaseOrderId && <Link href={`/purchases/${c.purchaseOrderId}`} className="font-medium text-accent hover:underline">Commande {order}</Link>}</p></Card>}
      <div className="grid gap-4 xl:grid-cols-2">
        {rows.map((r) => (
          <Card key={r.id} className={r.id === recommended?.id ? "ring-2 ring-accent" : undefined}
            title={<Link href={`/purchases/fournisseurs/${r.id}`} className="hover:underline">{r.name}</Link>}
            actions={<span className="flex flex-wrap items-center gap-1.5">{r.id === recommended?.id && <Badge tone="green">Conseillé</Badge>}{r.id === c.result.cheapest && <Badge tone="blue">Le moins cher</Badge>}{!r.usable && <Badge tone="amber">Incomplet</Badge>}</span>}>
            {r.id === recommended?.id && <ul className="mb-3 list-disc space-y-0.5 pl-5 text-sm font-medium">{recommended.why.map((w) => <li key={w}>{w}</li>)}</ul>}
            <dl className="grid grid-cols-3 gap-3 text-sm">
              <div><dt className="text-xs text-muted">Marchandise</dt><dd className="font-semibold tabular-nums">{euros(r.goodsCents)}</dd></div>
              <div><dt className="text-xs text-muted">Transport</dt><dd className="font-semibold tabular-nums">{r.transportCents == null ? "Pas connu" : euros(r.transportCents)}</dd></div>
              <div><dt className="text-xs text-muted">Arrivée</dt><dd className={`font-semibold tabular-nums ${r.lateDays ? "text-danger" : ""}`}>{r.arrival ? dateFr(r.arrival) : "Pas connue"}</dd></div>
            </dl>
            <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2">
              {CRITERIA.map(([k, label]) => <li key={k} className="text-[13px]"><span className="flex justify-between"><span>{label}</span><span className="tabular-nums">{Math.round(r.scores[k])}</span></span><Progress value={r.scores[k]} label={`${label} : ${Math.round(r.scores[k])} sur 100`} /></li>)}
            </ul>
            {r.warnings.length > 0 && <ul className="mt-3 space-y-0.5 text-sm text-danger">{r.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
            {r.reasons.length > 0 && <ul className="mt-2 space-y-0.5 text-sm">{r.reasons.map((w) => <li key={w}>{w}</li>)}</ul>}
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer font-medium text-accent">Détail et conditions</summary>
              <ul className="mt-2 divide-y divide-line">{r.lines.map((l, i) => <li key={i} className="flex justify-between gap-3 py-1.5"><span>{l.label}, {qtyFr(l.quantity)} {l.unit}</span><span className="shrink-0 tabular-nums">{l.problem ?? euros(l.cents ?? 0)}</span></li>)}</ul>
              {r.terms.length > 0 && <p className="mt-2">{r.terms.join(" · ")}</p>}
              {r.unknown.length > 0 && <p className="mt-2 text-ink-2">Pas connu, compté comme moyen : {r.unknown.join(", ")}.</p>}
            </details>
            {canOrder && r.covered > 0 && (
              <ActionForm action={chooseSupplierAction} submit="Préparer la commande" variant={r.id === recommended?.id ? "primary" : "secondary"} className="mt-3">
                <input type="hidden" name="id" value={c.id} /><input type="hidden" name="supplierId" value={r.id} />
                {r.id !== recommended?.id && <Field label="Pourquoi ce choix ?" name="why" required maxLength={1000} />}
              </ActionForm>
            )}
          </Card>
        ))}
      </div>
      {split && (
        <Card title="Répartir entre deux fournisseurs" className="mt-4">
          <p className="text-sm"><b className="font-semibold">{euros(split.totalCents)} HT rendu</b>{split.savingCents > 0 ? `, soit ${euros(split.savingCents)} de moins.` : ", car aucun n'a tout."}</p>
          <ul className="mt-2 space-y-1 text-sm"><li><b className="font-semibold">{split.aName}</b> : {split.aLines.join(", ")}</li><li><b className="font-semibold">{split.bName}</b> : {split.bLines.join(", ")}</li></ul>
        </Card>
      )}
      <p className="mt-4 text-[13px] text-ink-2">La commande reste chez vous : rien n&apos;est envoyé au fournisseur avant votre accord. Date d&apos;arrivée : délai annoncé, plus le retard habituel constaté.</p>
    </>
  );
}
