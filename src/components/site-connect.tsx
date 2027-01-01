import Link from "@/components/link";
import { RadioTower, X } from "lucide-react";
import { deleteMeasureAction } from "@/app/_actions/connect";
import { HEALTH, metricLabel, metricText } from "@/lib/connect";
import { dateTimeFr } from "@/lib/format";
import type { DeviceView, siteMeasures } from "@/server/services/connect";
import { ActionForm } from "./action-form";
import { DeviceIcon } from "./connect-parts";
import { Badge, Card, IconTile } from "./ui";

type Rows = Awaited<ReturnType<typeof siteMeasures>>;

export function SiteMeasures({ rows, edit }: { rows: Rows; edit?: boolean }) {
  return (
    <ul className="divide-y divide-line text-sm">
      {rows.map((m) => (
        <li key={m.id} className="flex items-center gap-3 py-2">
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{m.label ?? "Sans nom"}</span><span className="text-xs text-muted">{dateTimeFr(m.at)}{m.by && `, ${m.by}`}</span></span>
          <span className="font-semibold tabular-nums">{m.values.distance?.toLocaleString("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} m</span>
          {edit && <ActionForm action={deleteMeasureAction} hideSubmit className="[&>div]:mt-0"><input type="hidden" name="id" value={m.id} /><button aria-label={`Retirer la cote ${m.label ?? ""}`} className="press rounded-md p-1.5 text-muted hover:text-danger"><X size={15} aria-hidden /></button></ActionForm>}
        </li>
      ))}
    </ul>
  );
}

/** Appareils et cotes d'un chantier, dans sa fiche. Rien à montrer : la carte n'apparaît pas. */
export function SiteConnect({ siteId, devices, measures, canMeasure }: { siteId: string; devices: DeviceView[]; measures: Rows; canMeasure: boolean }) {
  if (!devices.length && !measures.length) return null;
  return (
    <Card title="Appareils et mesures" icon={<RadioTower size={17} />} actions={canMeasure && <Link href={`/connect/measure?site=${siteId}`} className="text-sm font-medium text-accent hover:underline">Prendre une mesure</Link>}>
      {devices.length > 0 && (
        <ul className="divide-y divide-line">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-2.5 text-sm">
              <IconTile><DeviceIcon category={d.category} product={d.productKey} size={16} /></IconTile>
              <span className="min-w-0 flex-1"><Link href={`/connect/devices/${d.id}`} className="block truncate font-medium hover:underline">{d.name}</Link><span className="block text-[13px] text-ink-2">{Object.entries(d.lastValues).slice(0, 3).map(([k, v]) => `${metricLabel(k)} ${metricText(k, v)}`).join(" · ") || d.equipment || d.worker}</span></span>
              <Badge tone={HEALTH[d.health].tone}>{d.health === "never" ? "En attente" : HEALTH[d.health].label}</Badge>
            </li>
          ))}
        </ul>
      )}
      {measures.length > 0 && <details className="mt-3 text-sm" open={!devices.length}><summary className="cursor-pointer font-medium">{measures.length} cote(s) prise(s)</summary><SiteMeasures rows={measures} /></details>}
    </Card>
  );
}
