import Link from "@/components/link";
import { notFound } from "next/navigation";
import { Box, Layers, Radio, TriangleAlert } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { orNotFound } from "@/server/lib/page";
import { canTwin, linkRight, twinView } from "@/server/services/twin";
import { canCapture } from "@/server/services/captures";
import { TWIN_SOURCES, zoneState } from "@/lib/twin";
import { dateFr } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { Check } from "@/components/check";
import { TwinBoard } from "@/components/twin-board";
import { Badge, Card, Empty, Field, LinkButton, PageHeader, Select, Stat } from "@/components/ui";
import { moveItemsAction, zonesFromDrawingAction, zonesFromIfcAction } from "@/app/_actions/twin";
import { saveZoneAction } from "@/app/_actions/followup";

export const metadata = { title: "Jumeau du chantier" };
const KIND = { task: "Tâche", defect: "Réserve", equipment: "Équipement", device: "Appareil", measure: "Mesure", event: "Événement", photo: "Photo" };
const SOURCE = { auto: { title: "Tout seul", tone: "green" as const }, manual: { title: "Avec un geste de votre part", tone: "blue" as const }, no: { title: "Pas possible aujourd'hui", tone: "gray" as const } };

export default async function TwinPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ zone?: string }> }) {
  const ctx = await requireCtx();
  if (!canTwin(ctx)) notFound();
  const { id } = await params;
  const { zone } = await searchParams;
  const v = await orNotFound(twinView(ctx, id));
  const docs = can(ctx, "documents.write");
  const states = v.zones.map((z) => zoneState(z, v.now));
  const sum = (f: (s: (typeof states)[number]) => number) => states.reduce((n, s) => n + f(s), 0);
  const known = states.filter((s) => s.progress !== null);
  const issues = sum((s) => s.openDefects + s.late + s.blocked), devices = sum((s) => s.devices.length), alarms = sum((s) => s.alarms);
  const mine = v.loose.filter((l) => linkRight(ctx, l.kind));
  const names = new Map(v.zones.map((z) => [z.id, z.name]));
  const ready = mine.filter((l) => l.zoneId), rest = mine.filter((l) => !l.zoneId);
  const plans = [...new Map(v.levels.map((l) => [l.id, { id: l.id, name: l.plan, free: v.levels.filter((x) => x.id === l.id).reduce((n, x) => n + x.free, 0) }])).values()], free = plans.filter((l) => l.free > 0);
  return (
    <>
      <PageHeader title="Jumeau du chantier" subtitle={<>{v.site.name}, chaque pièce avec ce qui s&apos;y passe</>}
        actions={<>{v.site.buildingId && <LinkButton href={`/passeports/${v.site.buildingId}`}>Passeport du bâtiment</LinkButton>}<LinkButton href={`/sites/${id}`}>Fiche chantier</LinkButton></>}
        stats={<>
          <Stat label="Zones suivies" icon={<Layers size={17} />} value={v.zones.length} hint={plans.length ? `${plans.length} plan${plans.length > 1 ? "s" : ""} 3D` : "Aucun plan 3D"} />
          <Stat label="Zones terminées" icon={<Box size={17} />} value={known.filter((s) => s.progress === 100).length} hint={known.length < v.zones.length ? `${v.zones.length - known.length} sans information` : undefined} />
          <Stat label="Problèmes" icon={<TriangleAlert size={17} />} value={issues} tone={issues ? "danger" : "ok"} hint="Réserves, retards, blocages" />
          <Stat label="Appareils" icon={<Radio size={17} />} value={devices} tone={alarms ? "danger" : undefined} hint={alarms ? `${alarms} en alerte` : undefined} />
        </>} />
      {(docs && (free.length > 0 || !v.levels.length)) && (
        <Card title={v.levels.length ? "Relier un plan" : "Commencer"} className="mb-4">
          {!v.levels.length && <p className="mb-3 text-sm">Dessinez ou importez un plan 3D pour voir le chantier pièce par pièce. Vous pouvez aussi créer des zones sans plan.</p>}
          <div className="flex flex-wrap items-start gap-3">
            {free.map((l) => <ActionForm key={l.id} action={zonesFromDrawingAction} submit={`Relier ${l.free} pièce${l.free > 1 ? "s" : ""} : ${l.name}`} className="[&>div]:mt-0"><input type="hidden" name="drawingId" value={l.id} /></ActionForm>)}
            {!v.levels.length && <LinkButton href="/sites/drawings" variant="primary">Ouvrir « Plans et 3D »</LinkButton>}
          </div>
        </Card>
      )}
      <TwinBoard view={v} initialZone={zone ?? null} can={{ docs, tasks: can(ctx, "tasks.write"), sites: can(ctx, "sites.write"), capture: canCapture(ctx) }} />
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        {ready.length > 0 && (
          <Card title="Rangement proposé" count={ready.length}>
            <p className="mb-3 text-sm">Le nom de la zone est écrit dans l&apos;élément. Décochez ce qui ne va pas.</p>
            <ActionForm action={moveItemsAction} submit="Ranger" key={ready.map((l) => l.id).join()}>
              <input type="hidden" name="siteId" value={id} />
              <ul className="max-h-80 space-y-2 overflow-auto">{ready.map((l) => <li key={`${l.kind}${l.id}`}><Check name="items" value={`${l.kind}:${l.id}>${l.zoneId}`} defaultChecked label={<><b className="font-medium">{l.label}</b> <span className="text-ink-2">{KIND[l.kind]}, vers {names.get(l.zoneId!)}</span></>} /></li>)}</ul>
            </ActionForm>
          </Card>
        )}
        {rest.length > 0 && v.zones.length > 0 && (
          <Card title="Pas encore rangé" count={rest.length}>
            <ActionForm action={moveItemsAction} submit="Ranger dans cette zone" variant="secondary" key={rest.map((l) => l.id).join()} className="space-y-3">
              <input type="hidden" name="siteId" value={id} />
              <ul className="max-h-80 space-y-2 overflow-auto">{rest.slice(0, 150).map((l) => <li key={`${l.kind}${l.id}`}><Check name="items" value={`${l.kind}:${l.id}`} label={<><b className="font-medium">{l.label}</b> <span className="text-ink-2">{KIND[l.kind]}</span></>} /></li>)}</ul>
              <Select label="Zone" name="zoneId" options={v.zones.map((z) => ({ value: z.id, label: z.name }))} />
            </ActionForm>
          </Card>
        )}
        <Card title="Modifications des plans" count={v.changes.length || undefined}>
          {v.changes.length ? (
            <ul className="divide-y divide-line text-sm">{v.changes.map((c) => <li key={c.id} className="py-2.5 first:pt-0"><b className="font-semibold">{c.drawing}</b><span className="text-ink-2"> · {dateFr(c.at)}{c.by && `, ${c.by}`}</span><ul className="mt-1 list-disc pl-5">{c.changes.slice(0, 8).map((x, i) => <li key={i}>{x.text}</li>)}{c.changes.length > 8 && <li>et {c.changes.length - 8} autres</li>}</ul></li>)}</ul>
          ) : <Empty>Les changements de pièces et d&apos;ouvertures s&apos;affichent ici.</Empty>}
        </Card>
        {docs && (
          <Card title="Ajouter une zone">
            <ActionForm action={saveZoneAction} offline={{ form: "zone_save", label: "Nouvelle zone" }} submit="Ajouter" variant="secondary" className="space-y-2">
              <input type="hidden" name="siteId" value={id} />
              <Field label="Nom" name="name" required maxLength={120} placeholder="Façade nord, toiture, garage…" />
            </ActionForm>
            {v.models.length > 0 && (
              <ActionForm action={zonesFromIfcAction} submit="Créer les zones de la maquette" variant="secondary" className="mt-4 border-t border-line pt-4">
                <Select label="Maquette IFC" name="documentId" options={v.models.map((m) => ({ value: m.id, label: m.name }))} />
              </ActionForm>
            )}
          </Card>
        )}
        <Card title="Ce qui alimente le jumeau" className="lg:col-span-2">
          <div className="grid gap-5 md:grid-cols-3">
            {(["auto", "manual", "no"] as const).map((g) => (
              <section key={g}>
                <h3 className="mb-2"><Badge tone={SOURCE[g].tone}>{SOURCE[g].title}</Badge></h3>
                <ul className="space-y-2.5 text-sm">{TWIN_SOURCES.filter((s) => s.group === g).map((s) => <li key={s.title}><b className="block font-semibold">{s.title}</b><span className="text-[13px] text-ink-2">{s.detail}</span></li>)}</ul>
              </section>
            ))}
          </div>
          <p className="mt-4 text-sm">Un appareil se relie dans <Link href="/connect" className="font-medium text-accent hover:underline">Connect</Link>. Aucun n&apos;a encore été essayé en vrai.</p>
        </Card>
      </div>
    </>
  );
}
