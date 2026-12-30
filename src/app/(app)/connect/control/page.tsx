import Link from "@/components/link";
import { BatteryLow, Bot, Boxes, Cable, Radio, ShieldCheck, Siren, Zap } from "lucide-react";
import { connectPage } from "@/server/lib/connect-page";
import { can } from "@/server/permissions";
import { controlCenter } from "@/server/services/connect";
import { listAutomations } from "@/server/services/automations";
import { closeDeviceAlertAction, confirmMoveAction } from "@/app/_actions/connect";
import { ActionForm } from "@/components/action-form";
import { ConnectTabs } from "@/components/connect-parts";
import { SiteMap } from "@/components/site-map";
import { Badge, Card, Empty, LinkButton, PageHeader, Stat } from "@/components/ui";
import { HEALTH, metricLabel, metricText } from "@/lib/connect";
import { dateTimeFr } from "@/lib/format";

export const metadata = { title: "Centre de contrôle" };

function Layer({ n, icon, title, state, children, action }: { n: number; icon: React.ReactNode; title: string; state: React.ReactNode; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Card title={`${n}. ${title}`} icon={icon}>
      <p className="font-semibold">{state}</p>
      <p className="mt-1 text-sm text-ink-2">{children}</p>
      {action && <div className="mt-3">{action}</div>}
    </Card>
  );
}

export default async function ControlPage() {
  const { ctx, see } = await connectPage("devices.read");
  const [{ devices, alerts, day, last }, automations] = await Promise.all([controlCenter(ctx), can(ctx, "automations.read") ? listAutomations(ctx) : []]);
  const linked = devices.filter((d) => d.linked && d.status === "active");
  const ok = linked.filter((d) => d.health === "ok" || d.health === "alarm").length;
  const pending = devices.filter((d) => d.status === "pending").length;
  const low = devices.filter((d) => d.battery != null && d.battery < 15).length;
  const rules = automations.filter((a) => a.trigger.startsWith("device.") && a.enabled).length;
  const watched = devices.reduce((n, d) => n + d.rules.length, 0);
  const moved = new Set(devices.filter((d) => d.state.proposed && d.stockItemId).map((d) => d.id));
  const points = devices.flatMap((d) => (d.latitude != null && d.longitude != null ? [{ id: d.id, name: d.name, lat: d.latitude, lon: d.longitude, href: `/connect/devices/${d.id}`, kind: "device" as const, status: HEALTH[d.health].label, detail: [d.siteName, `vu le ${dateTimeFr(d.positionAt)}`].filter(Boolean).join(", "), tone: d.health === "alarm" ? ("red" as const) : d.health === "silent" ? ("amber" as const) : ("green" as const) }] : []));
  return (
    <>
      <PageHeader
        title="Centre de contrôle"
        subtitle="Ce que vos appareils voient en ce moment, et ce que BTP IA en fait."
        stats={<>
          <Stat label="Appareils qui répondent" icon={<Radio size={17} />} value={`${ok}/${linked.length}`} tone={ok < linked.length ? "danger" : undefined} />
          <Stat label="Alertes ouvertes" icon={<Siren size={17} />} value={alerts.length} tone={alerts.length ? "danger" : "ok"} />
          <Stat label="Relevés en 24 h" icon={<Cable size={17} />} value={day.n} hint={day.photos ? `dont ${day.photos} photo(s)` : undefined} />
          <Stat label="Batteries faibles" icon={<BatteryLow size={17} />} value={low} tone={low ? "danger" : undefined} />
        </>}
      />
      <ConnectTabs current="/connect/control" see={see} />
      <div className="space-y-4">
        <section aria-labelledby="ou">
          <h2 id="ou" className="mb-2.5 text-base font-semibold">Où est le matériel suivi</h2>
          {points.length ? <SiteMap points={points} label="Carte du matériel suivi" className="h-[26rem]" /> : <Empty>Aucune position reçue. Une balise ou un GPS sur un engin l&apos;affichera ici.</Empty>}
        </section>
        <div>
          <Card title="Alertes des appareils" count={alerts.length}>
            {alerts.length ? (
              <ul className="divide-y divide-line">
                {alerts.map((a) => (
                  <li key={a.id} className="py-3 first:pt-0">
                    <div className="flex items-start justify-between gap-3"><Link href={`/connect/devices/${a.entityId}`} className="font-semibold hover:underline">{a.title}</Link><Badge tone={a.severity === 1 ? "red" : "amber"}>{a.severity === 1 ? "Urgent" : "À voir"}</Badge></div>
                    <p className="text-sm text-ink-2">{a.body}</p>
                    <p className="text-xs text-muted">{dateTimeFr(a.lastSeenAt)}</p>
                    <div className="flex flex-wrap gap-2">
                      {a.type === "device_moved" && moved.has(a.entityId!) && can(ctx, "stock.write") && <ActionForm action={confirmMoveAction} submit="Confirmer le déplacement"><input type="hidden" name="id" value={a.entityId!} /></ActionForm>}
                      <ActionForm action={closeDeviceAlertAction} submit={a.type === "device_moved" ? "Ne pas déplacer" : "C'est réglé"} variant="secondary"><input type="hidden" name="id" value={a.id} />{a.type === "device_moved" && <input type="hidden" name="to" value="dismissed" />}</ActionForm>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <Empty>Aucune alerte en cours.</Empty>}
          </Card>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Layer n={1} icon={<Cable size={17} />} title="Connexion" state={pending ? `${pending} appareil(s) à identifier` : `${linked.length} appareil(s) relié(s)`} action={<LinkButton href="/connect/devices">Gérer les liaisons</LinkButton>}>Une seule entrée pour toutes les marques. Un appareil inconnu est écarté tant que vous ne l&apos;avez pas accepté.</Layer>
          <Layer n={2} icon={<Boxes size={17} />} title="Appareils" state={`${devices.length} à l'inventaire`} action={<LinkButton href="/connect/devices">Voir l&apos;inventaire</LinkButton>}>Lieu, personne, matériel suivi, limites, batterie et dernier message de chacun.</Layer>
          <Layer n={3} icon={<Zap size={17} />} title="Automatisations" state={`${watched} limite(s) surveillée(s), ${rules} règle(s) à vous`} action={can(ctx, "automations.read") && <LinkButton href="/automations">Créer une règle</LinkButton>}>Une mesure hors limites prévient le chef du chantier. Vous pouvez ajouter vos règles : créer une tâche, envoyer un message.</Layer>
          <Layer n={4} icon={<Bot size={17} />} title="Décisions de l'IA" state="Elle lit, explique et propose" action={can(ctx, "ai.configure") ? <LinkButton href="/agents">Régler l&apos;autonomie</LinkButton> : undefined}>Demandez « pourquoi l&apos;alerte au sous-sol ? » à l&apos;assistant. Ce qu&apos;il peut faire seul suit les réglages de l&apos;entreprise et les vôtres.</Layer>
          <Layer n={5} icon={<ShieldCheck size={17} />} title="Sécurité" state="Aucune machine n'est commandée d'ici" action={can(ctx, "audit.read") && <LinkButton href="/settings/audit">Journal d&apos;activité</LinkButton>}>Une clé par appareil, à couper à tout moment. BTP IA reçoit et prévient. Ni l&apos;IA ni la voix ne peuvent démarrer ou arrêter un engin.</Layer>
          <Card title="Dernières 24 heures" icon={null}>
            {last.length ? <ul className="divide-y divide-line text-sm">{last.slice(0, 4).map(({ r, device }) => <li key={r.id} className="py-2"><Link href={`/connect/devices/${r.deviceId}`} className="font-medium hover:underline">{device}</Link><span className="block text-[13px] text-ink-2">{dateTimeFr(r.at)} · {r.label ?? (Object.entries(r.values).slice(0, 2).map(([k, v]) => `${metricLabel(k)} ${metricText(k, v)}`).join(", ") || (r.kind === "image" ? "photo" : "position"))}</span></li>)}</ul> : <Empty>Rien reçu.</Empty>}
          </Card>
        </div>
      </div>
    </>
  );
}
