import Link from "@/components/link";
import { notFound } from "next/navigation";
import { CircleCheck, CircleDashed } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can, grantOf } from "@/server/permissions";
import { orNotFound } from "@/server/lib/page";
import { listClients } from "@/server/services/clients";
import { buildingView, canPassport, sharePreview, sitesToLink, type BuildingView } from "@/server/services/passport";
import { siteCovers } from "@/server/services/documents";
import { AddPanel } from "@/components/add-panel";
import { ActionForm } from "@/components/action-form";
import { BuildingFields } from "@/components/building-fields";
import { Check } from "@/components/check";
import { SharePassport } from "@/components/share-passport";
import { Badge, Card, Empty, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { buildingEquipmentAction, buildingEventAction, deleteBuildingAction, deleteBuildingEventAction, linkSiteAction, removeBuildingEquipmentAction, saveBuildingAction } from "@/app/_actions/twin";
import { EVENT_KINDS, HOME_LOG_SOURCE, type EventKind } from "@/lib/passport";
import { SITE_STATUS, dateFr } from "@/lib/format";

export const maxDuration = 60;
export const metadata = { title: "Passeport du bâtiment" };
type Equipment = BuildingView["equipment"][number];

function EquipmentForm({ buildingId, e }: { buildingId: string; e?: Equipment }) {
  return (
    <ActionForm action={buildingEquipmentAction} offline={{ form: "building_equipment", label: `Équipement${e ? ` : ${e.name}` : ""}` }} submit={e ? "Enregistrer" : "Ajouter"} variant="secondary" className="mt-2 grid gap-2 sm:grid-cols-3">
      <input type="hidden" name="buildingId" value={buildingId} />{e && <input type="hidden" name="id" value={e.id} />}
      <Field label="Équipement" name="name" required maxLength={200} defaultValue={e?.name} placeholder="Chaudière, VMC, portail…" />
      <Field label="Marque" name="brand" maxLength={120} defaultValue={e?.brand ?? ""} />
      <Field label="Modèle" name="model" maxLength={120} defaultValue={e?.model ?? ""} />
      <Field label="Numéro de série" name="serial" maxLength={120} defaultValue={e?.serial ?? ""} />
      <Field label="Emplacement" name="place" maxLength={200} defaultValue={e?.place ?? ""} />
      <Field label="Posé le" name="installedOn" type="date" defaultValue={e?.installedOn ?? ""} />
      <Field label="Garantie fabricant (mois)" name="warrantyMonths" inputMode="numeric" defaultValue={e?.warrantyMonths ?? ""} />
      <Field label="Entretien tous les (mois)" name="careMonths" inputMode="numeric" defaultValue={e?.careMonths ?? ""} />
      <Field label="Dernier entretien" name="lastCareOn" type="date" defaultValue={e?.lastCareOn ?? ""} />
      <TextArea label="Entretien conseillé" name="maintenance" rows={2} className="sm:col-span-3" defaultValue={e?.maintenance ?? ""} />
    </ActionForm>
  );
}

export default async function PassportPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (!canPassport(ctx)) notFound();
  const { id } = await params;
  const v = await orNotFound(buildingView(ctx, id));
  const b = v.building, write = can(ctx, "sites.write"), note = can(ctx, "documents.write");
  const [free, clients, preview] = await Promise.all([
    write ? sitesToLink(ctx) : [],
    write && grantOf(ctx, "sites.write")?.scope === "all" && can(ctx, "clients.read") ? listClients(ctx) : [],
    // Un chantier fermé à cette personne : elle garde la page, sans pouvoir transmettre.
    write ? sharePreview(ctx, id).catch(() => null) : null,
  ]);
  const day = new Date().toISOString().slice(0, 10);
  const cares = v.equipment.filter((e) => e.nextCare).sort((x, y) => x.nextCare!.localeCompare(y.nextCare!));
  const late = cares.filter((e) => e.careLate).length;
  const papers = v.works.flatMap((w) => w.documents.map((d) => ({ ...d, site: w.name })));
  const cover = (await siteCovers(ctx, v.works.map((w) => w.id)).then((m) => v.works.map((w) => m.get(w.id)).find(Boolean))) ?? "/site-artisan/maison.webp";
  const guarantees = [
    ...v.works.flatMap((w) => w.warranties.map((g) => ({ label: g.label, about: w.name, from: w.receptionOn ?? null, until: g.until }))),
    ...v.equipment.filter((e) => e.warrantyUntil).map((e) => ({ label: e.name, about: "Garantie du fabricant", from: e.installedOn ?? null, until: e.warrantyUntil! })),
  ].filter((g) => g.until >= day);
  const used = (g: { from: string | null; until: string }) => (g.from ? Math.min(100, Math.max(0, ((Date.parse(day) - Date.parse(g.from)) / (Date.parse(g.until) - Date.parse(g.from))) * 100)) : 0);
  const facts = [["Adresse", b.place], ["Client", v.client?.name], ["Construction", b.builtYear], ["Surface", b.surfaceM2 && `${b.surfaceM2.toLocaleString("fr-FR")} m²`], ["Cadastre", b.cadastralRef], ["Notes internes", b.notes]].filter((f): f is [string, string | number] => !!f[1]);
  return (
    <>
      <PageHeader title={b.name} subtitle="Le carnet de santé de la maison : ce qui a été fait, avec les notices et les garanties."
        actions={preview && <><a href={`/api/passeports/${id}`} target="_blank" className="press inline-flex min-h-10 items-center rounded-xl border border-line-2 bg-paper px-4 text-sm font-semibold hover:bg-soft">Voir le PDF</a><a href={`/api/passeports/${id}?format=json`} className="press inline-flex min-h-10 items-center rounded-xl border border-line-2 bg-paper px-4 text-sm font-semibold hover:bg-soft">Exporter</a></>} />
      <section aria-label="En bref" className="photo relative mb-4 overflow-hidden rounded-card">
        {/* eslint-disable-next-line @next/next/no-img-element -- photo du chantier, servie après contrôle des droits. */}
        <img src={cover} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="relative z-1 flex min-h-64 flex-col justify-end p-5 text-white md:min-h-80 md:p-7">
          <p className="text-sm text-white/85">{[b.kindLabel, b.builtYear && `construit en ${b.builtYear}`, b.surfaceM2 && `${b.surfaceM2.toLocaleString("fr-FR")} m²`].filter(Boolean).join(" · ")}</p>
          <p className="text-2xl font-semibold md:text-4xl">{b.place || b.name}</p>
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 sm:flex sm:gap-10">
            {([["Travaux", v.works.length], ["Équipements", v.equipment.length], ["Garanties en cours", guarantees.length], ["Prochain entretien", late ? `${late} en retard` : cares[0] ? dateFr(cares[0].nextCare, { day: "numeric", month: "long", year: "numeric" }) : "Aucun"]] as const).map(([l, x]) => <div key={l}><dt className="text-[13px] text-white/85">{l}</dt><dd className="text-xl font-semibold tabular-nums">{x}</dd></div>)}
          </dl>
        </div>
      </section>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <Card title="Équipements et entretien" count={v.equipment.length || undefined}>
            {v.equipment.length ? <ul className="divide-y divide-line">{v.equipment.map((e) => (
              <li key={e.id} className="py-3 text-sm first:pt-0">
                <div className="flex flex-wrap items-start justify-between gap-2"><b className="font-semibold">{[e.name, e.brand, e.model].filter(Boolean).join(" ")}</b>{e.nextCare && <Badge tone={e.careLate ? "red" : "gray"}>{e.careLate ? "Entretien en retard depuis le" : "Entretien avant le"} {dateFr(e.nextCare)}</Badge>}</div>
                <p className="text-ink-2">{[e.place, e.serial && `n° ${e.serial}`, e.installedOn && `posé le ${dateFr(e.installedOn)}`, e.lastCareOn && `entretenu le ${dateFr(e.lastCareOn)}`, e.warrantyUntil && `garantie jusqu'au ${dateFr(e.warrantyUntil)}`, e.siteName ?? "déjà là"].filter(Boolean).join(" · ")}</p>
                {e.maintenance && <p>{e.maintenance}</p>}
                {e.noticeName && <Link href={`/documents/${e.noticeId}`} className="font-medium text-accent hover:underline">{e.noticeName}</Link>}
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                  {note && <details className="grow"><summary className="cursor-pointer font-medium text-accent">Noter un entretien</summary>
                    <ActionForm action={buildingEventAction} offline={{ form: "building_event", label: `Entretien : ${e.name}` }} submit="Enregistrer" variant="secondary" className="mt-2 grid gap-2 sm:grid-cols-3">
                      <input type="hidden" name="buildingId" value={id} /><input type="hidden" name="equipmentId" value={e.id} /><input type="hidden" name="kind" value="care" /><input type="hidden" name="title" value={`Entretien : ${e.name}`} /><input type="hidden" name="shared" value="on" />
                      <Field label="Fait le" name="happenedOn" type="date" required defaultValue={day} max={day} /><Field label="Par" name="doneBy" maxLength={200} defaultValue={ctx.companyName} /><Field label="Détail" name="detail" maxLength={4000} />
                    </ActionForm></details>}
                  {write && <details className="grow"><summary className="cursor-pointer font-medium text-accent">Modifier</summary><EquipmentForm buildingId={id} e={e} />{!e.siteId && <ActionForm action={removeBuildingEquipmentAction} submit="Retirer" variant="danger" className="mt-2"><input type="hidden" name="buildingId" value={id} /><input type="hidden" name="id" value={e.id} /></ActionForm>}</details>}
                </div>
              </li>
            ))}</ul> : <Empty>Les équipements posés sur les chantiers s&apos;affichent ici.</Empty>}
            {write && <div className="mt-4"><AddPanel label="Ajouter un équipement" variant="secondary" intro="Un équipement déjà en place dans le bâtiment."><EquipmentForm buildingId={id} /></AddPanel></div>}
          </Card>
          <Card title="Vie du bâtiment" count={v.events.length || undefined}>
            {v.events.length ? <ol className="divide-y divide-line">{v.events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-3 text-sm first:pt-0">
                <time dateTime={e.happenedOn} className="w-24 shrink-0 font-medium tabular-nums">{dateFr(e.happenedOn)}</time>
                <div className="min-w-0 flex-1 basis-60"><b className="font-semibold">{e.title}</b> <Badge tone={e.kind === "breakdown" ? "red" : "gray"}>{EVENT_KINDS[e.kind as EventKind] ?? "Autre"}</Badge>{!e.shared && <> <Badge tone="amber">Interne</Badge></>}
                  <p className="text-ink-2">{[e.doneBy, e.author && `noté par ${e.author}`, e.nextOn && `à refaire le ${dateFr(e.nextOn)}`].filter(Boolean).join(" · ")}</p>{e.detail && <p className="whitespace-pre-wrap">{e.detail}</p>}{e.documentName && <Link href={`/documents/${e.documentId}`} className="font-medium text-accent hover:underline">{e.documentName}</Link>}</div>
                {write && <ActionForm action={deleteBuildingEventAction} submit="Retirer" variant="secondary" className="[&>div]:mt-0"><input type="hidden" name="id" value={e.id} /></ActionForm>}
              </li>
            ))}</ol> : <Empty>Interventions, pannes, entretiens et diagnostics après les travaux.</Empty>}
            {note && <details className="mt-2 text-sm"><summary className="cursor-pointer font-medium text-accent">Ajouter une ligne</summary>
              <ActionForm action={buildingEventAction} offline={{ form: "building_event", label: "Vie du bâtiment" }} submit="Ajouter" variant="secondary" className="mt-2 grid gap-2 sm:grid-cols-3">
                <input type="hidden" name="buildingId" value={id} />
                <Select label="Nature" name="kind" options={Object.entries(EVENT_KINDS).map(([value, label]) => ({ value, label }))} />
                <Field label="Titre" name="title" required maxLength={200} className="sm:col-span-2" />
                <Field label="Date" name="happenedOn" type="date" required defaultValue={day} max={day} />
                <Field label="Fait par" name="doneBy" maxLength={200} defaultValue={ctx.companyName} />
                <Field label="À refaire le" name="nextOn" type="date" />
                {v.equipment.length > 0 && <Select label="Équipement" name="equipmentId" options={[{ value: "", label: "Aucun" }, ...v.equipment.map((e) => ({ value: e.id, label: e.name }))]} />}
                {papers.length > 0 && <Select label="Document" name="documentId" options={[{ value: "", label: "Aucun" }, ...papers.map((d) => ({ value: d.id, label: d.name }))]} className="sm:col-span-2" />}
                <TextArea label="Détail" name="detail" rows={2} className="sm:col-span-3" />
                <div className="sm:col-span-3"><Check name="shared" defaultChecked label="Visible par la personne qui reçoit le passeport" /></div>
              </ActionForm></details>}
          </Card>
          <Card title="Travaux réalisés" count={v.works.length || undefined}>
            {v.works.length ? <ul className="divide-y divide-line">{v.works.map((w) => (
              <li key={w.id} className="py-3 text-sm first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-2"><Link href={`/sites/${w.id}`} className="font-semibold hover:underline">{w.name}</Link><Badge tone={SITE_STATUS[w.status]?.tone}>{SITE_STATUS[w.status]?.label ?? w.status}</Badge></div>
                <p className="text-ink-2">{[w.workType, w.period, w.receptionOn && `reçu le ${dateFr(w.receptionOn)}`, `${w.photos} photo${w.photos > 1 ? "s" : ""}`].filter(Boolean).join(" · ")}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1"><Link href={`/sites/${w.id}/jumeau`} className="font-medium text-accent hover:underline">Jumeau</Link><Link href={`/sites/${w.id}/cloture`} className="font-medium text-accent hover:underline">Dossier de fin de chantier</Link></div>
                {(["works", "changes", "suppliers"] as const).map((k) => (w.section[k]?.length ? <details key={k} className="mt-1"><summary className="cursor-pointer">{{ works: "Réalisations", changes: "Modifications", suppliers: "Fournisseurs" }[k]} ({w.section[k].length})</summary><ul className="mt-1 list-disc pl-5">{w.section[k].slice(0, 60).map((i, n) => <li key={n}>{i.label}{i.detail && <span className="text-ink-2"> · {i.detail}</span>}</li>)}</ul></details> : null))}
                {write && <ActionForm action={linkSiteAction} submit="Détacher de ce passeport" variant="secondary"><input type="hidden" name="buildingId" value={id} /><input type="hidden" name="siteId" value={w.id} /><input type="hidden" name="on" value="no" /></ActionForm>}
              </li>
            ))}</ul> : <Empty>Aucun chantier rattaché.</Empty>}
            {write && free.length > 0 && <details className="mt-2 text-sm"><summary className="cursor-pointer font-medium text-accent">Rattacher un chantier</summary><ActionForm action={linkSiteAction} submit="Rattacher" variant="secondary" className="mt-2"><input type="hidden" name="buildingId" value={id} /><Select label="Chantier" name="siteId" options={free.map((s) => ({ value: s.id, label: [s.name, s.city].filter(Boolean).join(", ") }))} /></ActionForm></details>}
          </Card>
          <Card title="Matériaux posés" count={v.materials.length || undefined}>
            {v.materials.length ? <ul className="divide-y divide-line text-sm">{v.materials.slice(0, 200).map((m, i) => <li key={i} className="py-2 first:pt-0"><b className="font-medium">{m.label}</b><span className="text-ink-2">{[m.detail, v.works.length > 1 && m.site].filter(Boolean).map((x) => ` · ${x}`)}</span></li>)}</ul> : <Empty>Notez les matériaux dans le jumeau du chantier : marque, référence, pièce.</Empty>}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Le bâtiment">
            <dl className="divide-y divide-line text-sm">{facts.map(([l, x]) => <div key={l} className="flex justify-between gap-4 py-2 first:pt-0"><dt className="shrink-0">{l}</dt><dd className="whitespace-pre-wrap text-right font-medium">{x}</dd></div>)}</dl>
            {write && <details className="mt-2 text-sm"><summary className="cursor-pointer font-medium text-accent">Modifier</summary>
              <ActionForm action={saveBuildingAction} variant="secondary" className="mt-2 grid grid-cols-2 gap-2 [&>div]:col-span-2"><input type="hidden" name="id" value={id} /><BuildingFields b={b} clients={clients.map((c) => ({ value: c.id, label: c.name }))} /></ActionForm>
              {can(ctx, "sites.delete") && <ActionForm action={deleteBuildingAction} submit="Supprimer ce passeport" variant="danger" className="mt-3"><input type="hidden" name="id" value={id} /></ActionForm>}
            </details>}
          </Card>
          {write && <Card title="Transmettre le passeport">
            {b.sharedAt && <p className="mb-3 text-sm"><b className="font-semibold">{b.sharedWith}</b>, le {dateFr(b.sharedAt)}. {b.linked ? (b.openedAt ? `Ouvert le ${dateFr(b.openedAt)}.` : "Pas encore ouvert.") : "Lien coupé ou expiré."}</p>}
            {preview ? <SharePassport id={id} linked={b.linked} sharedWith={b.sharedWith ?? v.client?.name ?? null} content={preview} /> : <p className="text-sm">Un chantier de ce bâtiment ne vous est pas ouvert. Demandez au responsable de le transmettre.</p>}
          </Card>}
          {v.homeLog && <Card title="Carnet du logement">
            <p className="mb-2 text-sm">Repères pour aider le propriétaire à remplir son carnet d&apos;information du logement.</p>
            <ul className="space-y-2 text-sm">{v.homeLog.map((h) => <li key={h.label} className="flex items-start gap-2">{h.ok ? <CircleCheck size={17} className="mt-0.5 shrink-0 text-ok" aria-label="Trouvé" /> : <CircleDashed size={17} className="mt-0.5 shrink-0 text-warn" aria-label="Pas trouvé" />}{h.label}</li>)}</ul>
            <p className="mt-3 text-[13px] text-ink-2">C&apos;est le propriétaire qui établit ce carnet. Le passeport ne le remplace pas. <a href={HOME_LOG_SOURCE.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">{HOME_LOG_SOURCE.label}</a></p>
          </Card>}
          <Card title="Garanties" count={guarantees.length || undefined}>
            {guarantees.length ? <ul className="space-y-4 text-sm">{guarantees.map((g, i) => <li key={i}><span className="flex justify-between gap-3"><b className="font-semibold">{g.label}</b><span className="shrink-0 tabular-nums">{dateFr(g.until, { month: "short", year: "numeric" })}</span></span><span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-track" role="img" aria-label={`Valable jusqu'au ${dateFr(g.until)}`}><span className="block h-full rounded-full bg-[var(--mod)]" style={{ width: `${Math.max(4, 100 - used(g))}%` }} /></span><span className="mt-1 block text-[13px] text-ink-2">{g.about}</span></li>)}</ul> : <p className="text-sm">Elles se calculent à partir de la date de réception, dans le dossier de fin de chantier.</p>}
          </Card>
          <Card title="Documents" count={papers.length || undefined}>
            {papers.length ? <ul className="max-h-80 space-y-1.5 overflow-auto text-sm">{papers.map((d) => <li key={d.id}><Link href={`/documents/${d.id}`} className="hover:underline">{d.name}</Link></li>)}</ul> : <p className="text-sm">Aucun pour l&apos;instant. Ceux du dossier de fin de chantier arrivent ici.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
