import Link from "@/components/link";
import { ArrowRight, Recycle, Trash2, TriangleAlert, Wallet } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { orNotFound, requirePage } from "@/server/lib/page";
import { materialsView } from "@/server/services/materials";
import { listSites } from "@/server/services/sites";
import { listDocuments } from "@/server/services/documents";
import { AddPanel } from "@/components/add-panel";
import { PhotoIntro } from "@/components/photo-card";
import { StockIcon } from "@/components/stock-icon";
import { Asks } from "@/components/asks";
import { asButtons, dayChoices } from "@/lib/ask-quick";
import { ActionForm } from "@/components/action-form";
import { Bars, PALETTE } from "@/components/charts";
import { Tabs } from "@/components/tabs";
import { Badge, Card, Empty, Field, LinkButton, PageHeader, Select, Stat, Table, Td } from "@/components/ui";
import { decideMoveAction, declareSurplusAction, moveSurplusAction, recordWasteAction, wasteProofAction } from "@/app/_actions/followup";
import { CONDITIONS, MOVE_KINDS, OUTCOMES, WASTE_CATEGORIES, WASTE_UNITS, weight, type Condition, type Outcome, type WasteCategory, type WasteUnit } from "@/lib/materials";
import { dateFr, euros, qtyFr } from "@/lib/format";

export const metadata = { title: "Matériaux et déchets" };
const opts = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));

const Tile = ({ name }: { name: string }) => <span aria-hidden className="tile-module flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"><StockIcon name={name} size={23} /></span>;

export default async function MaterialsPage({ searchParams }: { searchParams: Promise<{ site?: string; tab?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "stock.read");
  const { site, tab: asked } = await searchParams;
  const tab = asked === "dechets" ? "dechets" : "surplus";
  const write = can(ctx, "stock.write");
  const [v, sites] = await Promise.all([orNotFound(materialsView(ctx, site || null)), can(ctx, "sites.read") ? listSites(ctx, {}) : []]);
  const current = sites.find((s) => s.id === site);
  const open = sites.filter((s) => s.status !== "archived").map((s) => ({ value: s.id, label: s.name }));
  const targets = sites.filter((s) => ["planned", "in_progress", "delayed", "paused"].includes(s.status)).map((s) => ({ value: s.id, label: s.name }));
  const docs = tab === "dechets" && site && can(ctx, "documents.read") ? (await listDocuments(ctx, { siteId: site })).map((d) => ({ value: d.id, label: d.name })) : [];
  const q = site ? `&site=${site}` : "";
  const { stats, reused } = v;
  const siteField = site ? <input type="hidden" name="siteId" value={site} /> : null;
  const add = write && (site || open.length > 0) && (tab === "surplus" ? (
    <AddPanel key="surplus" label="Noter un surplus" intro="Ce qui reste d'un chantier peut servir au suivant.">
      <ActionForm action={declareSurplusAction} offline={{ form: "surplus_declare", label: "Surplus de matériaux" }} hideSubmit>
        {siteField}
        <Asks submit="Noter le surplus" asks={[
          ...(site ? [] : [{ q: "Sur quel chantier ?", bare: true, quick: [asButtons("siteId", open, 6)], fields: <Select label="Chantier" name="siteId" options={open} /> }]),
          { q: "Que reste-t-il ?", bare: true, fields: <Field label="Matériau" name="label" required maxLength={200} placeholder="Carrelage gris 60 x 60" /> },
          { q: "Combien ?", quick: [{ name: "unit", options: ["m²", "sac", "u", "m", "palette"].map((x) => ({ value: x, label: x })) }], fields: <><Field label="Quantité" name="quantity" inputMode="decimal" required /><Field label="Unité" name="unit" required maxLength={20} placeholder="m², sac, u" /></> },
          { q: "Dans quel état ?", bare: true, quick: [{ name: "condition", options: opts(CONDITIONS), only: true, go: true }], fields: <Select label="État" name="condition" options={opts(CONDITIONS)} /> },
          { q: "Où est-il rangé ?", why: "Rien n'est obligatoire.", fields: <><Field label="Où est-il rangé ?" name="place" maxLength={200} /><Field label="Prix unitaire (€)" name="unitCost" inputMode="decimal" /></> },
        ]} />
      </ActionForm>
    </AddPanel>
  ) : (
    <AddPanel key="dechets" label="Noter une évacuation">
      <ActionForm action={recordWasteAction} offline={{ form: "waste_record", label: "Évacuation de déchets" }} hideSubmit>
        {siteField}
        <Asks submit="Noter l'évacuation" asks={[
          ...(site ? [] : [{ q: "Sur quel chantier ?", bare: true, quick: [asButtons("siteId", open, 6)], fields: <Select label="Chantier" name="siteId" options={open} /> }]),
          { q: "Quel déchet ?", bare: true, quick: [{ name: "category", options: opts(WASTE_CATEGORIES), only: true, go: true }], fields: <Select label="Déchet" name="category" options={opts(WASTE_CATEGORIES)} /> },
          { q: "Combien ?", quick: [{ name: "unit", options: opts(WASTE_UNITS) }], fields: <><Field label="Quantité" name="quantity" inputMode="decimal" required /><Select label="Unité" name="unit" options={opts(WASTE_UNITS)} /></> },
          { q: "Parti quand ?", bare: true, quick: [{ name: "removedOn", options: dayChoices().slice(0, 1), go: true }], fields: <Field label="Date" name="removedOn" type="date" required /> },
          { q: "Où est-il allé ?", why: "Rien n'est obligatoire.", fields: <><Field label="Destination" name="destination" maxLength={200} /><Select label="Devenir" name="outcome" defaultValue="unknown" options={Object.entries(OUTCOMES).map(([value, o]) => ({ value, label: o.label }))} /><Field label="Coût HT (€)" name="cost" inputMode="decimal" />{docs.length > 0 && <Select label="Bordereau ou bon" name="documentId" options={[{ value: "", label: "Plus tard" }, ...docs]} />}</> },
        ]} />
      </ActionForm>
    </AddPanel>
  ));
  const blank = tab === "surplus" ? !v.surplus.length && !v.elsewhere.length && !v.matches.length && !v.pending.length && !v.likely.length : !v.waste.length;
  return (
    <>
      <PageHeader title="Matériaux et déchets" subtitle={current?.name ?? "Tous les chantiers"} actions={<>{add}{site ? <LinkButton href={`/sites/${site}`}>Fiche chantier</LinkButton> : null}</>}
        stats={<>
          <Stat label="Transferts possibles" icon={<Recycle size={17} />} value={v.matches.length + v.pending.length} hint={v.pending.length ? `${v.pending.length} en attente` : undefined} />
          <Stat label="Achats évités" icon={<Wallet size={17} />} value={reused.savedCents == null ? reused.count : euros(reused.savedCents)} hint={`${reused.count} réemploi${reused.count > 1 ? "s" : ""}`} tone={reused.savedCents ? "ok" : undefined} />
          <Stat label="Déchets évacués" icon={<Trash2 size={17} />} value={weight(stats.kg)} hint={stats.m3 ? `et ${qtyFr(stats.m3)} m³ non pesés` : undefined} />
          <Stat label="Réemployé ou recyclé" icon={<Recycle size={17} />} value={stats.goodRate == null ? "Pas connu" : `${Math.round(stats.goodRate * 100)} %`} hint={stats.knownRate != null && stats.knownRate < 1 ? `sur ${Math.round(stats.knownRate * 100)} % du poids suivi` : undefined} />
        </>} />
      <Tabs label="Matériaux" current={tab} items={[{ key: "surplus", href: `/materiaux?tab=surplus${q}`, label: "Surplus", count: v.surplus.length }, { key: "dechets", href: `/materiaux?tab=dechets${q}`, label: "Déchets", count: stats.records }]} />
      {blank ? (
        tab === "surplus" ? <PhotoIntro photo="/site-artisan/chantier-bois.webp" title="Ce qui reste ici manque ailleurs" text="Notez les matériaux restants. BTP IA les compare aux besoins des autres chantiers et vous évite de les racheter." /> : <PhotoIntro photo="/site-artisan/facade.webp" title="Vos déchets, avec leurs preuves" text="Notez chaque évacuation et joignez le bon de la déchèterie : le registre se remplit tout seul, prêt pour un contrôle." />
      ) : tab === "surplus" ? (
        <div className="space-y-4">
          <div className="space-y-4">
            {v.pending.length > 0 && (
              <Card title="À accepter" count={v.pending.length}>
                <ul className="divide-y divide-line">{v.pending.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <Tile name={p.label} /><div className="min-w-0 flex-1 text-sm"><b className="font-semibold">{qtyFr(p.quantity)} {p.unit} de {p.label}</b><p className="text-ink-2">{p.from} <ArrowRight size={13} className="inline" aria-label="vers" /> {p.to} · {p.author ?? "Assistant"}{p.savedCents ? ` · ${euros(p.savedCents)}` : ""}</p></div>
                    {write && <ActionForm action={decideMoveAction} offline={{ form: "surplus_decide", label: `Transfert : ${p.label}` }} hideSubmit className="flex gap-2"><input type="hidden" name="id" value={p.id} /><button name="accept" value="yes" className="press rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-white">Accepter</button><button name="accept" value="no" className="press rounded-md border border-line-2 px-3 py-1.5 text-sm font-medium">Refuser</button></ActionForm>}
                  </li>))}
                </ul>
              </Card>
            )}
            <Card title="À utiliser au lieu d'acheter" count={v.matches.length || undefined}>
              {v.matches.length ? <ul className="divide-y divide-line">{v.matches.map((m) => (
                <li key={`${m.surplusId}${m.toSiteId}${m.order?.id ?? ""}`} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <Tile name={m.label} /><div className="min-w-0 flex-1 text-sm">
                    <b className="font-semibold">{qtyFr(m.quantity)} {m.unit} de {m.label}</b>{!!m.savedCents && <span className="ml-2 font-semibold text-ok">{euros(m.savedCents)}</span>}
                    <p className="text-ink-2">{m.from} <ArrowRight size={13} className="inline" aria-label="vers" /> {m.to}, besoin de {qtyFr(m.needed)} {m.unit}</p>
                    {m.order && <p>Commande <Link href={`/purchases/${m.order.id}`} className="font-medium text-accent hover:underline">{m.order.number}</Link> pas encore envoyée : quantité à réduire.</p>}
                  </div>
                  {write && <ActionForm action={moveSurplusAction} offline={{ form: "surplus_move", label: `Transfert : ${m.label}` }} submit="Transférer" variant="secondary"><input type="hidden" name="surplusId" value={m.surplusId} /><input type="hidden" name="kind" value="transfer" /><input type="hidden" name="toSiteId" value={m.toSiteId} /><input type="hidden" name="quantity" value={m.quantity} /></ActionForm>}
                </li>))}
              </ul> : <Empty>Aucun surplus ne correspond à un besoin connu.</Empty>}
            </Card>
            {[{ title: "Surplus", rows: v.surplus }, { title: "Sur les autres chantiers", rows: v.elsewhere }].filter((g) => g.title === "Surplus" || g.rows.length).map((g) => (
              <Card key={g.title} title={g.title} count={g.rows.length || undefined}>
                {g.rows.length ? <ul className="divide-y divide-line">{g.rows.map((s) => (
                  <li key={s.id} className="relative py-3 pl-16 text-sm first:pt-0 last:pb-0">
                    <span aria-hidden className="tile-module absolute left-0 flex h-12 w-12 items-center justify-center rounded-xl"><StockIcon name={s.label} size={23} /></span>
                    <div className="flex flex-wrap items-center gap-2"><b className="font-semibold">{qtyFr(s.remaining)} {s.unit} de {s.label}</b><Badge tone={s.condition === "used" ? "gray" : "green"}>{CONDITIONS[s.condition as Condition]}</Badge></div>
                    <p className="text-ink-2">{[s.siteName, s.place, s.unitCostCents != null && `${euros(Math.round(s.unitCostCents * s.remaining))} payés`, dateFr(s.createdAt)].filter(Boolean).join(" · ")}</p>
                    {write && <details className="mt-1"><summary className="cursor-pointer font-medium text-accent">Sortir</summary>
                      <ActionForm action={moveSurplusAction} offline={{ form: "surplus_move", label: `Sortie : ${s.label}` }} submit="Enregistrer" className="mt-2 grid max-w-xl gap-2 sm:grid-cols-3">
                        <input type="hidden" name="surplusId" value={s.id} />
                        <Select label="Où ?" name="kind" options={opts(MOVE_KINDS)} />
                        <Select label="Chantier" name="toSiteId" options={[{ value: "", label: "—" }, ...targets.filter((t) => t.value !== s.siteId)]} />
                        <Field label={`Quantité (${s.unit})`} name="quantity" inputMode="decimal" required defaultValue={String(s.remaining).replace(".", ",")} />
                      </ActionForm></details>}
                  </li>))}
                </ul> : <Empty>Aucun surplus noté.</Empty>}
              </Card>
            ))}
            {v.likely.length > 0 && (
              <Card title="Surplus probables, à vérifier sur place" count={v.likely.length}>
                <ul className="divide-y divide-line">{v.likely.map((l) => (
                  <li key={`${l.siteId}${l.label}${l.why}`} className="flex flex-wrap items-center gap-3 py-3 text-sm first:pt-0 last:pb-0">
                    <Tile name={l.label} /><div className="min-w-0 flex-1"><b className="font-semibold">Jusqu&apos;à {qtyFr(l.quantity)} {l.unit} de {l.label}</b><p className="text-ink-2">{l.siteName} · {l.why}</p></div>
                    {write && <ActionForm action={declareSurplusAction} offline={{ form: "surplus_declare", label: `Surplus : ${l.label}` }} submit="Noter" variant="secondary" className="flex items-end gap-2"><input type="hidden" name="siteId" value={l.siteId} /><input type="hidden" name="label" value={l.label} /><input type="hidden" name="unit" value={l.unit} />{l.stockItemId && <input type="hidden" name="stockItemId" value={l.stockItemId} />}<Field label="Reste vraiment" name="quantity" inputMode="decimal" required className="w-28" /></ActionForm>}
                  </li>))}
                </ul>
              </Card>
            )}
          </div>
        </div>
      ) : (
        <div className={stats.kg > 0 ? "grid items-start gap-4 lg:grid-cols-[1fr_360px]" : "space-y-4"}>
          <div className="space-y-4">
            {stats.withoutProof > 0 && <p className="card flex items-center gap-2 p-4 text-sm"><TriangleAlert size={17} className="shrink-0 text-warn" /><span><b className="font-semibold">{stats.withoutProof} évacuation{stats.withoutProof > 1 ? "s" : ""} sans justificatif</b>{stats.hazardousWithoutProof ? `, dont ${stats.hazardousWithoutProof} de déchets dangereux` : ""}</span></p>}
            <Card title="Évacuations">
              {v.waste.length ? <Table head={["Déchet", ...(site ? [] : ["Chantier"]), "Quantité", "Devenir", "Justificatif", "Date"]}>{v.waste.map((w) => (
                <tr key={w.id}>
                  <Td><b className="font-semibold">{WASTE_CATEGORIES[w.category as WasteCategory]}</b>{w.destination && <span className="block text-ink-2">{w.destination}</span>}</Td>
                  {!site && <Td>{w.siteName}</Td>}
                  <Td>{qtyFr(w.quantity)} {WASTE_UNITS[w.unit as WasteUnit]}{w.costCents ? <span className="block text-ink-2">{euros(w.costCents)}</span> : null}</Td>
                  <Td><Badge tone={OUTCOMES[w.outcome as Outcome].good ? "green" : w.outcome === "landfill" ? "amber" : "gray"}>{OUTCOMES[w.outcome as Outcome].label}</Badge></Td>
                  <Td>{w.documentName ? <Link href={`/documents/${w.documentId}`} className="hover:underline">{w.documentName}</Link> : write && docs.length ? <details><summary className="cursor-pointer font-medium text-accent">Ajouter</summary><ActionForm action={wasteProofAction} submit="Ajouter" variant="secondary" className="mt-2 space-y-2"><input type="hidden" name="id" value={w.id} /><Select label="Document" name="documentId" options={docs} /></ActionForm></details> : <Badge tone={w.category === "hazardous" ? "red" : "amber"}>Manquant</Badge>}</Td>
                  <Td>{dateFr(w.removedOn)}</Td>
                </tr>))}
              </Table> : <Empty>Aucune évacuation notée.</Empty>}
            </Card>
          </div>
          <div className="space-y-4">
            {stats.kg > 0 && <Card title="Par type"><Bars rows={stats.byCategory.filter((c) => c.kg).map((c) => ({ id: c.category, label: WASTE_CATEGORIES[c.category], text: weight(c.kg), parts: [{ label: WASTE_CATEGORIES[c.category], value: c.kg, color: PALETTE.revenue }] }))} /></Card>}
          </div>
        </div>
      )}
    </>
  );
}
