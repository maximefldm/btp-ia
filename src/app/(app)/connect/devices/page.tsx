import Link from "@/components/link";
import { connectPage } from "@/server/lib/connect-page";
import { can } from "@/server/permissions";
import { listConnected, type DeviceView } from "@/server/services/connect";
import { listDevices } from "@/server/services/assistant-devices";
import { ConnectTabs, DeviceIcon } from "@/components/connect-parts";
import { Badge, Card, Empty, IconTile, LinkButton, PageHeader } from "@/components/ui";
import { DEVICE_CATEGORIES, HEALTH, metricLabel, metricText } from "@/lib/connect";
import { dateTimeFr } from "@/lib/format";

export const metadata = { title: "Mes appareils" };

function Row({ d }: { d: DeviceView }) {
  const h = HEALTH[d.health];
  return (
    <li>
      <Link href={`/connect/devices/${d.id}`} className="press -mx-2 flex items-center gap-3 rounded-lg px-2 py-3 hover:bg-soft">
        <IconTile><DeviceIcon category={d.category} product={d.productKey} size={17} /></IconTile>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{d.name}</span>
          <span className="block truncate text-[13px] text-ink-2">{[d.siteName ?? "Sans chantier", d.worker, d.equipment].filter(Boolean).join(" · ")}</span>
          {Object.keys(d.lastValues).length > 0 && <span className="block truncate text-[13px] text-muted">{Object.entries(d.lastValues).slice(0, 3).map(([k, v]) => `${metricLabel(k)} ${metricText(k, v)}`).join(" · ")}</span>}
        </span>
        <span className="shrink-0 text-right">
          <Badge tone={h.tone}>{d.health === "never" ? "En attente" : h.label}</Badge>
          {d.lastSeenAt && <span className="mt-1 block text-xs text-muted">{dateTimeFr(d.lastSeenAt)}</span>}
        </span>
      </Link>
    </li>
  );
}

export default async function DevicesPage() {
  const { ctx, see } = await connectPage("devices.read");
  const writes = can(ctx, "devices.write");
  const [devices, voice] = await Promise.all([listConnected(ctx), can(ctx, "ai.use") ? listDevices(ctx) : []]);
  const pending = devices.filter((d) => d.status === "pending");
  const groups = Object.entries(DEVICE_CATEGORIES).map(([k, c]) => ({ k, label: c.label, items: devices.filter((d) => d.category === k && d.status !== "pending") })).filter((g) => g.items.length);
  return (
    <>
      <PageHeader title="Mes appareils" subtitle="L'inventaire de vos appareils : où ils sont, à qui, et s'ils répondent." actions={writes && <LinkButton href="/connect/devices/new" variant="primary">Ajouter un appareil</LinkButton>} />
      <ConnectTabs current="/connect/devices" see={see} />
      <div className="space-y-4">
        {pending.length > 0 && <Card title="À identifier" count={pending.length}><p className="text-sm text-ink-2">Une passerelle a vu ces appareils. Leurs données sont ignorées tant que vous ne les avez pas acceptés.</p><ul className="divide-y divide-line">{pending.map((d) => <Row key={d.id} d={d} />)}</ul></Card>}
        {groups.map((g) => <Card key={g.k} title={g.label} count={g.items.length} icon={null}><ul className="divide-y divide-line">{g.items.map((d) => <Row key={d.id} d={d} />)}</ul></Card>)}
        {!devices.length && <Card><Empty>Aucun appareil. Ajoutez le vôtre, ou choisissez-en un dans le catalogue.</Empty></Card>}
        {can(ctx, "ai.use") && (
          <Card title="Mes appareils vocaux" actions={<LinkButton href="/settings/assistant">Régler</LinkButton>}>
            <p className="text-sm">{voice.length ? `${voice.map((v) => v.name).join(", ")} : relié${voice.length > 1 ? "s" : ""} à votre assistant.` : "Aucun. Un raccourci du téléphone ou un appareil qui envoie du texte peut parler à votre assistant."} Ce qu&apos;il a le droit de faire seul se règle au même endroit.</p>
          </Card>
        )}
      </div>
    </>
  );
}
