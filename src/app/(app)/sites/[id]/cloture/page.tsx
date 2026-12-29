import Link from "@/components/link";
import { notFound } from "next/navigation";
import { CircleCheck, CircleDashed, FileCheck2, ListTodo, Package } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { orNotFound } from "@/server/lib/page";
import { handoverView } from "@/server/services/handover";
import { canTwin, zoneChoices } from "@/server/services/twin";
import { listSuppliers } from "@/server/services/stock";
import { ActionForm } from "@/components/action-form";
import { Check } from "@/components/check";
import { Badge, Card, Empty, Field, LinkButton, PageHeader, Select, Stat, TextArea } from "@/components/ui";
import { Progress } from "@/components/charts";
import { deleteEquipmentAction, deliverHandoverAction, handoverChoiceAction, handoverLinkAction, saveEquipmentAction, saveHandoverAction } from "@/app/_actions/followup";
import { HANDOVER_SECTIONS, monthsAfter } from "@/lib/handover";
import { dateFr } from "@/lib/format";

export const maxDuration = 120;
export const metadata = { title: "Dossier de fin de chantier" };
type Equipment = { id: string; name: string; brand: string | null; model: string | null; serial: string | null; place: string | null; supplierId: string | null; installedOn: string | null; warrantyMonths: number | null; maintenance: string | null; noticeId: string | null; zoneId: string | null; careMonths: number | null };
type Opts = { value: string; label: string }[];

function EquipmentForm({ siteId, e, suppliers, docs, zones }: { siteId: string; e?: Equipment; suppliers: Opts; docs: Opts; zones: Opts }) {
  return (
    <ActionForm action={saveEquipmentAction} offline={{ form: "equipment_save", label: `Équipement${e ? ` : ${e.name}` : ""}` }} submit={e ? "Enregistrer" : "Ajouter"} variant="secondary" className="mt-2 grid gap-2 sm:grid-cols-3">
      <input type="hidden" name="siteId" value={siteId} />{e && <input type="hidden" name="id" value={e.id} />}
      <Field label="Équipement" name="name" required maxLength={200} defaultValue={e?.name} placeholder="Chaudière, VMC…" />
      <Field label="Marque" name="brand" maxLength={120} defaultValue={e?.brand ?? ""} />
      <Field label="Modèle" name="model" maxLength={120} defaultValue={e?.model ?? ""} />
      <Field label="Numéro de série" name="serial" maxLength={120} defaultValue={e?.serial ?? ""} />
      {zones.length > 0 && <Select label="Zone" name="zoneId" defaultValue={e?.zoneId ?? ""} options={[{ value: "", label: "—" }, ...zones]} />}
      <Field label="Emplacement" name="place" maxLength={200} defaultValue={e?.place ?? ""} />
      <Field label="Posé le" name="installedOn" type="date" defaultValue={e?.installedOn ?? ""} />
      <Field label="Garantie fabricant (mois)" name="warrantyMonths" inputMode="numeric" defaultValue={e?.warrantyMonths ?? ""} />
      <Field label="Entretien tous les (mois)" name="careMonths" inputMode="numeric" defaultValue={e?.careMonths ?? ""} />
      {suppliers.length > 0 && <Select label="Fournisseur" name="supplierId" defaultValue={e?.supplierId ?? ""} options={[{ value: "", label: "—" }, ...suppliers]} />}
      {docs.length > 0 && <Select label="Notice" name="noticeId" defaultValue={e?.noticeId ?? ""} options={[{ value: "", label: "—" }, ...docs]} />}
      <TextArea label="Entretien conseillé" name="maintenance" rows={2} className="sm:col-span-3" defaultValue={e?.maintenance ?? ""} />
    </ActionForm>
  );
}

export default async function ClosingPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  const { id } = await params;
  if (ctx.role === "client" || !can(ctx, "documents.read")) notFound();
  const v = await orNotFound(handoverView(ctx, id));
  const h = v.handover;
  const delivered = h?.status === "delivered";
  const manage = can(ctx, "sites.write");
  const edit = manage && !delivered;
  const suppliers = manage && can(ctx, "stock.read") ? (await listSuppliers(ctx)).map((s) => ({ value: s.id, label: s.name })) : [];
  const zones = edit && canTwin(ctx) ? (await zoneChoices(ctx, [id])).map((z) => ({ value: z.id, label: z.name })) : [];
  const docOpts = v.docs.filter((d) => !d.mimeType.startsWith("image/")).map((d) => ({ value: d.id, label: d.name }));
  const chosen = v.docs.filter((d) => d.on);
  const missing = v.sections.filter((s) => s.status === "missing");
  return (
    <>
      <PageHeader title="Dossier de fin de chantier" subtitle={v.site.name}
        actions={<><a href={`/api/sites/${id}/cloture`} target="_blank" className="press inline-flex items-center rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium">Voir le PDF</a><LinkButton href={`/sites/${id}`}>Fiche chantier</LinkButton></>}
        stats={<>
          <Stat label="Dossier prêt" icon={<FileCheck2 size={17} />} value={`${v.ready} %`} visual={<Progress value={v.ready} label={`${v.ready} % des rubriques remplies`} className="w-24" />} />
          <Stat label="Rubriques vides" icon={<CircleDashed size={17} />} value={missing.length} tone={missing.length ? "danger" : "ok"} />
          <Stat label="Documents joints" icon={<ListTodo size={17} />} value={chosen.length} />
          <Stat label="Équipements" icon={<Package size={17} />} value={v.equipment.length} />
        </>} />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <Card title="Contenu">
            <ul className="divide-y divide-line">
              {v.sections.map((s) => (
                <li key={s.key} className="py-2.5 text-sm first:pt-0 last:pb-0">
                  <details>
                    <summary className="flex cursor-pointer items-center gap-2">
                      {s.status === "ok" ? <CircleCheck size={17} className="shrink-0 text-ok" aria-label="Prêt" /> : <CircleDashed size={17} className={`shrink-0 ${s.status === "missing" ? "text-warn" : ""}`} aria-label={s.status === "missing" ? "Vide" : "Sans objet"} />}
                      <b className="flex-1 font-semibold">{s.title}</b>
                      <span className="tabular-nums">{s.status === "not_needed" ? "Sans objet" : s.items.length || "Aucun"}</span>
                    </summary>
                    {s.items.length ? <ul className="mt-2 space-y-1 pl-6">{s.items.slice(0, 60).map((i, n) => <li key={n}>{i.documentId ? <Link href={`/documents/${i.documentId}`} className="font-medium hover:underline">{i.label}</Link> : <span className="font-medium">{i.label}</span>}{i.detail && <span className="text-ink-2"> · {i.detail}</span>}</li>)}{s.items.length > 60 && <li>et {s.items.length - 60} autres</li>}</ul> : <p className="mt-1 pl-6">{s.hint}</p>}
                  </details>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Équipements posés" count={v.equipment.length || undefined}>
            {v.equipment.length ? <ul className="divide-y divide-line">{v.equipment.map((e) => { const from = e.installedOn ?? h?.receptionOn; return (
              <li key={e.id} className="py-3 text-sm first:pt-0">
                <b className="font-semibold">{[e.name, e.brand, e.model].filter(Boolean).join(" ")}</b>
                <p className="text-ink-2">{[e.place, e.serial && `n° ${e.serial}`, e.warrantyMonths && from && `garantie jusqu'au ${dateFr(monthsAfter(from, e.warrantyMonths))}`, e.noticeName && `notice : ${e.noticeName}`].filter(Boolean).join(" · ")}</p>
                {edit && <details><summary className="cursor-pointer font-medium text-accent">Modifier</summary><EquipmentForm siteId={id} e={e} suppliers={suppliers} docs={docOpts} zones={zones} /><ActionForm action={deleteEquipmentAction} submit="Retirer" variant="danger" className="mt-2"><input type="hidden" name="id" value={e.id} /></ActionForm></details>}
              </li>); })}</ul> : <Empty>Aucun équipement noté.</Empty>}
            {edit && <details className="mt-2 text-sm"><summary className="cursor-pointer font-medium text-accent">Ajouter un équipement</summary><EquipmentForm siteId={id} suppliers={suppliers} docs={docOpts} zones={zones} /></details>}
          </Card>
          <Card title="Documents joints" count={chosen.length || undefined}>
            {edit ? (
              <ActionForm key={chosen.map((d) => d.id).join()} action={handoverChoiceAction} submit="Enregistrer la liste" className="space-y-3">
                <input type="hidden" name="siteId" value={id} />
                {v.docs.length ? <ul className="max-h-96 space-y-2 overflow-auto rounded-lg border border-line p-3">{v.docs.map((d) => <li key={d.id}><Check name="documentIds" value={d.id} defaultChecked={d.on} label={<><b className="font-medium">{d.name}</b> <span className="text-ink-2">{HANDOVER_SECTIONS[d.section].title}, {dateFr(d.at)}</span> {d.internal && <Badge tone="amber">Interne</Badge>}</>} /></li>)}</ul> : <Empty>Aucun document sur ce chantier.</Empty>}
                <fieldset><legend className="mb-1.5 text-sm font-semibold">Rubriques sans objet</legend><div className="grid gap-1.5 sm:grid-cols-2">{v.sections.filter((s) => s.status !== "ok" || !s.items.length).map((s) => <Check key={s.key} name="notNeeded" value={s.key} defaultChecked={s.status === "not_needed"} label={s.title} />)}</div></fieldset>
              </ActionForm>
            ) : chosen.length ? <ul className="space-y-1 text-sm">{chosen.map((d) => <li key={d.id}><Link href={`/documents/${d.id}`} className="hover:underline">{d.name}</Link></li>)}</ul> : <Empty>Aucun document joint.</Empty>}
          </Card>
        </div>
        <div className="space-y-4">
          {edit && (
            <Card title="Réception des travaux">
              <ActionForm action={saveHandoverAction} className="space-y-2">
                <input type="hidden" name="siteId" value={id} />
                <Field label="Date de réception" name="receptionOn" type="date" defaultValue={h?.receptionOn ?? ""} />
                <Check name="receptionReserves" label="Avec réserves" defaultChecked={h?.receptionReserves} />
                <TextArea label="Mot pour le client" name="intro" rows={3} maxLength={3000} defaultValue={h?.intro ?? ""} />
              </ActionForm>
            </Card>
          )}
          {manage && can(ctx, "documents.write") && (
            <Card title={delivered ? "Dossier remis" : "Remettre au client"}>
              {delivered && <p className="mb-3 text-sm"><b className="font-semibold">{h!.recipientName}</b>, le {dateFr(h!.deliveredAt!)}. {h!.openedAt ? `Ouvert le ${dateFr(h!.openedAt)}.` : "Pas encore ouvert."} {!h!.linked && "Lien coupé ou expiré."}</p>}
              {!delivered && v.blockers.length > 0 && <ul className="mb-3 list-disc space-y-0.5 pl-5 text-sm font-medium">{v.blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
              {/* Même formulaire avant et après la remise : le lien affiché une seule fois reste à l'écran. */}
              <ActionForm action={delivered ? handoverLinkAction : deliverHandoverAction} submit={delivered ? "Créer un nouveau lien" : "Remettre le dossier"} variant={delivered ? "secondary" : "primary"} className="space-y-2">
                <input type="hidden" name="siteId" value={id} />
                {delivered ? <input type="hidden" name="action" value="renew" /> : <>
                  <Field label="Remis à" name="recipientName" required maxLength={200} defaultValue={v.client?.name ?? ""} />
                  <Field label="Son email (facultatif)" name="recipientEmail" type="email" />
                  <Check name="confirm" label="J'ai relu la liste des documents : le client les verra tous." />
                </>}
              </ActionForm>
              {delivered && <div className="mt-3 flex flex-wrap gap-2">
                {h!.linked && <ActionForm action={handoverLinkAction} submit="Couper le lien" variant="secondary"><input type="hidden" name="siteId" value={id} /><input type="hidden" name="action" value="revoke" /></ActionForm>}
                <ActionForm action={handoverLinkAction} submit="Rouvrir le dossier" variant="secondary"><input type="hidden" name="siteId" value={id} /><input type="hidden" name="action" value="reopen" /></ActionForm>
              </div>}
              <p className="mt-3 text-[13px] text-ink-2">Lien personnel valable un an, à transmettre vous-même.</p>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
