import Link from "@/components/link";
import { ChartLine, History } from "lucide-react";
import { connectPage } from "@/server/lib/connect-page";
import { deviceChoices } from "@/server/lib/device-choices";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getConnected } from "@/server/services/connect";
import { newDeviceKeyAction, setConnectedStatusAction } from "@/app/_actions/connect";
import { ActionForm } from "@/components/action-form";
import { DeviceIcon, MetricChart } from "@/components/connect-parts";
import { CopyButton } from "@/components/copy-button";
import { DeviceForm } from "@/components/device-form";
import { SiteMap } from "@/components/site-map";
import { Badge, Card, Empty, LinkButton, PageHeader, Stat } from "@/components/ui";
import { DEVICE_CATEGORIES, HEALTH, LINKED_CATEGORIES, metricLabel, metricText } from "@/lib/connect";
import { PRODUCT_MAP } from "@/lib/connect-catalog";
import { dateTimeFr } from "@/lib/format";

export const metadata = { title: "Appareil" };

const KIND: Record<string, string> = { data: "Relevé", position: "Position", image: "Photo", alarm: "Alerte", measure: "Cote" };

function LinkGuide({ category, url }: { category: string; url: string }) {
  if (category === "camera")
    return <p>Dans les réglages de la caméra, choisissez l&apos;envoi d&apos;images par HTTP (POST) vers l&apos;adresse ci-dessus, en JPEG. Nom d&apos;utilisateur : <code>btpia</code>. Mot de passe : la clé.</p>;
  return (
    <div className="space-y-2.5">
      <p><b>The Things Stack :</b> Intégrations, Webhooks, format JSON, adresse ci-dessus. Cochez « Use basic access authentication », nom <code>btpia</code>, mot de passe : la clé. Activez « Uplink message ».</p>
      <p><b>ChirpStack :</b> Integrations, HTTP, JSON, adresse ci-dessus, avec l&apos;en-tête <code>Authorization</code> et la valeur <code>Bearer</code> suivie de la clé.</p>
      <p><b>Traccar (GPS) :</b> <code className="break-all">forward.type=json</code>, <code className="break-all">forward.url={url}</code>, <code className="break-all">forward.header=Authorization: Bearer LA_CLÉ</code>.</p>
      <p><b>Autre appareil :</b> du JSON envoyé en POST, par exemple <code className="break-all">{'{"deviceId":"cave","temperature":4.5,"battery":80}'}</code>. Le champ <code>id</code>, différent à chaque message, évite les doublons.</p>
    </div>
  );
}

export default async function DevicePage({ params }: { params: Promise<{ id: string }> }) {
  const { ctx } = await connectPage("devices.read");
  const { device: d, readings, children } = await orNotFound(getConnected(ctx, (await params).id));
  const writes = can(ctx, "devices.write");
  const choices = writes ? await deviceChoices(ctx) : null;
  const h = HEALTH[d.health];
  const url = `${process.env.APP_URL?.replace(/\/$/, "") ?? ""}/api/connect/ingest`;
  const old = [...readings].reverse();
  const charts = [...new Set(readings.flatMap((r) => Object.keys(r.values)))].filter((k) => k !== "distance").map((k) => ({ k, points: old.flatMap((r) => (r.values[k] != null ? [{ at: r.at, v: r.values[k] }] : [])) })).filter((c) => c.points.length > 1);
  const linkable = LINKED_CATEGORIES.includes(d.category) && !d.hubId;
  const product = d.productKey ? PRODUCT_MAP.get(d.productKey) : undefined;
  return (
    <>
      <PageHeader
        title={d.name}
        subtitle={<span className="flex flex-wrap items-center gap-2"><Badge tone={h.tone}>{h.label}</Badge>{DEVICE_CATEGORIES[d.category].label} · {[d.siteName ?? "sans chantier", d.worker && `confié à ${d.worker}`, d.equipment && `suit : ${d.equipment}`].filter(Boolean).join(" · ")}</span>}
        actions={<LinkButton href="/connect/devices">Mes appareils</LinkButton>}
        stats={d.linked && d.lastSeenAt ? <>
          {Object.entries(d.lastValues).slice(0, 2).map(([k, v]) => <Stat key={k} label={metricLabel(k)} value={metricText(k, v)} tone={d.state.raised?.includes(k) ? "danger" : undefined} hint={d.state.raised?.includes(k) ? "hors limites" : undefined} />)}
          <Stat label="Dernier message" value={<span className="text-lg">{dateTimeFr(d.lastSeenAt)}</span>} />
          <Stat label="Batterie" value={d.battery != null ? `${d.battery} %` : "inconnue"} tone={d.battery != null && d.battery < 15 ? "danger" : undefined} />
        </> : undefined}
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-4">
          {d.status === "pending" && choices && <Card title="Identifier cet appareil"><p className="mb-4 text-sm">Il se présente sous l&apos;identifiant <code>{d.externalId}</code>. Donnez-lui un nom et une place ; ses données seront gardées à partir de là.</p><DeviceForm device={{ ...d, pending: true }} {...choices} /></Card>}
          {charts.length > 0 && <Card title="Évolution" icon={<ChartLine size={17} />}><div className="space-y-7">{charts.map((c) => <MetricChart key={c.k} metric={c.k} points={c.points} rule={d.rules.find((r) => r.metric === c.k)} />)}</div></Card>}
          {d.latitude != null && d.longitude != null && <Card title="Dernière position"><SiteMap label="Dernière position" points={[{ id: d.id, kind: "device", tone: h.tone, name: d.name, lat: d.latitude, lon: d.longitude, detail: dateTimeFr(d.positionAt) }]} /></Card>}
          {d.category === "hub" && <Card title="Appareils relayés" count={children.length}>{children.length ? <ul className="divide-y divide-line">{children.map((c) => <li key={c.id} className="flex items-center justify-between gap-3 py-2.5 text-sm"><Link href={`/connect/devices/${c.id}`} className="font-medium hover:underline">{c.name}</Link><Badge tone={HEALTH[c.health].tone}>{HEALTH[c.health].label}</Badge></li>)}</ul> : <Empty>Ils apparaîtront ici dès leur premier message.</Empty>}</Card>}
          {d.status !== "pending" && (
            <Card title="Derniers relevés" icon={<History size={17} />}>
              {readings.length ? (
                <ul className="divide-y divide-line text-sm">
                  {readings.slice(0, 8).map((r) => (
                    <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                      <span className="w-36 shrink-0 text-muted">{dateTimeFr(r.at)}</span>
                      <span className={r.kind === "alarm" ? "font-semibold text-danger" : "font-medium"}>{r.label ?? KIND[r.kind]}</span>
                      <span className="text-ink-2">{Object.entries(r.values).map(([k, v]) => (k === "distance" ? `${v} m` : `${metricLabel(k)} ${metricText(k, v)}`)).join(" · ")}</span>
                      {r.documentId && can(ctx, "documents.read") && <Link href={`/documents/${r.documentId}`} className="text-accent hover:underline">Voir la photo</Link>}
                    </li>
                  ))}
                </ul>
              ) : <Empty>{d.linked ? "En attente du premier message." : linkable ? "Reliez l'appareil pour recevoir ses données." : "Cet appareil s'utilise avec le téléphone : il n'envoie rien ici."}</Empty>}
            </Card>
          )}
          {writes && d.status !== "pending" && choices && <Card title="Réglages"><DeviceForm key={d.updatedAt.toISOString()} device={d} {...choices} /></Card>}
        </div>
        <div className="space-y-4">
          {product && <Card title="Mode d'emploi" icon={<DeviceIcon category={d.category} product={d.productKey} size={17} />}><p className="text-sm">{product.linkText}</p><ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-ink-2">{product.limits.map((l) => <li key={l}>{l}</li>)}</ul>{d.category === "measure" && <div className="mt-3"><LinkButton href="/connect/measure">Prendre des mesures</LinkButton></div>}</Card>}
          {writes && linkable && d.status !== "pending" && (
            <Card title="Liaison">
              <p className="mb-3 text-sm">{d.hasKey ? `Clé créée le ${dateTimeFr(d.tokenAt)}. En créer une nouvelle coupe l'ancienne.` : "Créez la clé, puis collez-la dans l'appareil ou sa plateforme. Elle ne donne accès qu'à cet appareil, et seulement pour envoyer."}</p>
              <ActionForm action={newDeviceKeyAction} submit={d.hasKey ? "Remplacer la clé" : "Créer la clé"} variant="secondary"><input type="hidden" name="id" value={d.id} /></ActionForm>
              <details className="mt-4 text-sm">
                <summary className="cursor-pointer text-muted">Pour la personne qui branche l&apos;appareil</summary>
                <div className="mt-3 flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded bg-soft px-2 py-1.5 text-xs">{url}</code><CopyButton text={url} /></div>
                <div className="mt-3"><LinkGuide category={d.category} url={url} /></div>
              </details>
            </Card>
          )}
          {d.hubId && <Card title="Liaison"><p className="text-sm">Relayé par <Link href={`/connect/devices/${d.hubId}`} className="font-medium text-accent hover:underline">sa passerelle</Link>. Identifiant : <code>{d.externalId}</code></p></Card>}
          {writes && (
            <Card title="Actions">
              <div className="space-y-2">
                {d.status !== "pending" && <ActionForm action={setConnectedStatusAction} submit={d.status === "paused" ? "Réactiver" : "Mettre en pause"} variant="secondary"><input type="hidden" name="id" value={d.id} /><input type="hidden" name="to" value={d.status === "paused" ? "active" : "paused"} /></ActionForm>}
                {d.status === "pending" && <ActionForm action={setConnectedStatusAction} submit="Ignorer" variant="secondary"><input type="hidden" name="id" value={d.id} /><input type="hidden" name="to" value="paused" /></ActionForm>}
                <details className="text-sm"><summary className="cursor-pointer text-danger">Retirer cet appareil</summary><p className="mt-2">Sa clé est coupée tout de suite. Son historique suit les durées de conservation.</p><ActionForm action={setConnectedStatusAction} submit="Retirer" variant="danger"><input type="hidden" name="id" value={d.id} /><input type="hidden" name="to" value="removed" /></ActionForm></details>
              </div>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
