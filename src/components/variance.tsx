import Link from "@/components/link";
import type { SiteVariance } from "@/server/services/variance";
import { TASK_STATUS, dateFr, euros } from "@/lib/format";
import { Bars, Legend, Measure, PALETTE } from "./charts";
import { Badge, Card, Empty, KeyPoints, Table, Td, type KeyPoint } from "./ui";

const h = (n: number) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} h`;

/** Prévu et réel d'un chantier. Ce qui manque pour comparer est écrit, jamais remplacé par un zéro. */
export function VarianceView({ v }: { v: SiteVariance }) {
  const late = Math.max(v.overdueDays, v.forecast?.lateDays ?? 0);
  const projected = v.forecast?.projectedCostCents;
  const points: KeyPoint[] = [];
  if (late) points.push({ tone: "red", title: `${late} jour${late > 1 ? "s" : ""} de retard`, detail: v.overdueDays ? `La fin était prévue le ${dateFr(v.site.endDate)}.` : `Au rythme actuel, fin le ${dateFr(v.forecast?.projectedEnd)} au lieu du ${dateFr(v.site.endDate)}.` });
  if (v.hours.abnormal) points.push({ tone: "red", title: `${Math.round((v.hours.ratio! - 1) * 100)} % d'heures en trop`, detail: `${h(v.hours.pointed)} pointées pour ${v.site.progress} % d'avancement. Il en était prévu ${h(v.hours.earned!)}.` });
  if (projected && v.money?.budget && projected > v.money.budget * 1.05) points.push({ tone: "red", title: "Budget en danger", detail: `Coût final prévu ${euros(projected)} pour ${euros(v.money.budget)} de budget.` });
  if (v.billing && v.site.progress - v.billing.billedRate >= 20) points.push({ tone: "amber", title: "Facturation en retard", detail: `${v.site.progress} % des travaux faits, ${Math.round(v.billing.billedRate)} % facturés.` });
  if (v.billing && v.billing.billedRate - v.site.progress >= 30 && v.site.progress < 100) points.push({ tone: "amber", title: "Facturé en avance sur les travaux", detail: `${Math.round(v.billing.billedRate)} % facturés pour ${v.site.progress} % faits.` });
  if (!points.length) points.push({ tone: "green", title: "Pas d'écart important", detail: "D'après ce qui est enregistré." });
  const hoursMax = Math.max(v.hours.planned ?? 0, v.hours.pointed);
  return (
    <div className="space-y-4">
      <KeyPoints points={points} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Avancement">
          <Measure label={`${v.site.progress} % faits${v.forecast ? `, ${v.forecast.expectedProgress} % attendus` : ""}`} max={100} parts={[{ label: "Fait", value: v.site.progress, color: PALETTE.revenue }]} mark={v.forecast?.expectedProgress} markLabel={v.forecast ? `attendu : ${v.forecast.expectedProgress} %` : undefined} />
          <p className="mt-2 text-sm"><b className="font-semibold">{v.site.progress} % faits</b>{v.photo && <span className="text-ink-2"> · {v.photo.percent} % d&apos;après les photos du {dateFr(v.photo.at)}</span>}</p>
        </Card>
        <Card title="Heures">
          {hoursMax ? (
            <>
              <Measure label={`${h(v.hours.pointed)} pointées${v.hours.planned ? ` sur ${h(v.hours.planned)} prévues` : ""}`} max={hoursMax} parts={[{ label: "Pointées", value: v.hours.pointed, color: v.hours.abnormal ? PALETTE.danger : PALETTE.revenue }]} mark={v.hours.planned} markLabel={v.hours.planned ? `prévu : ${h(v.hours.planned)}` : undefined} />
              <p className="mt-2 text-sm"><b className="font-semibold">{h(v.hours.pointed)} pointées</b></p>
            </>
          ) : <p className="text-sm">Aucune heure prévue ni pointée.</p>}
        </Card>
        {v.money && (
          <Card title="Coûts" className="lg:col-span-2">
            {v.money.costs.length ? (
              <>
                <Bars rows={v.money.costs.flatMap((c) => [
                  ...(c.planned == null ? [] : [{ id: `${c.label}-p`, label: c.label, parts: [{ label: "Prévu", value: c.planned, color: PALETTE.neutral }], text: euros(c.planned) }]),
                  { id: `${c.label}-r`, label: c.planned == null ? c.label : "", parts: [{ label: "Réel", value: c.actual, color: c.planned != null && c.actual > c.planned * 1.05 ? PALETTE.danger : PALETTE.revenue }], text: euros(c.actual) },
                ])} />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><Legend series={[{ label: "Prévu", color: PALETTE.neutral }, { label: "Réel", color: PALETTE.revenue }, { label: "Dépassé", color: PALETTE.danger }]} /><p className="text-sm"><b className="font-semibold tabular-nums">{euros(v.money.spent)}</b> dépensés{v.money.budget ? ` sur ${euros(v.money.budget)}` : ""}</p></div>
              </>
            ) : <Empty>Aucun coût enregistré.</Empty>}
          </Card>
        )}
      </div>
      {v.next.length > 0 && (
        <Card title="Ce qui peut gêner les 14 prochains jours">
          <ul className="divide-y divide-line">
            {v.next.map((n, i) => (
              <li key={i} className="flex items-start gap-3 py-2.5 text-sm">
                <Badge tone={n.tone}>{n.tone === "red" ? "Bloquant" : "À surveiller"}</Badge>
                <span className="min-w-0">{n.href ? <Link href={n.href} className="font-semibold hover:underline">{n.title}</Link> : <b className="font-semibold">{n.title}</b>}<span className="block text-ink-2">{n.detail}</span></span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {v.tasks.length > 0 && (
        <Card title="Tâche par tâche">
          <Table head={["Tâche", "Prévu", "Pointé", "Échéance"]}>
            {v.tasks.map((t) => (
              <tr key={t.id}>
                <Td><Link href={`/planning/tasks/${t.id}`} className="font-medium hover:underline">{t.title}</Link> <Badge tone={TASK_STATUS[t.status]?.tone}>{TASK_STATUS[t.status]?.label}</Badge></Td>
                <Td className="tabular-nums">{t.planned != null ? h(t.planned) : "—"}</Td>
                <Td className={`tabular-nums ${t.over ? "font-semibold text-danger" : ""}`}>{t.actual ? h(t.actual) : "—"}</Td>
                <Td className={t.late ? "font-semibold text-danger" : ""}>{t.due ? `${dateFr(t.due)}${t.late ? ` (${t.late} j de retard)` : ""}` : "—"}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {v.changes.length > 0 && (
          <Card title="Changements depuis le devis">
            <ul className="divide-y divide-line text-sm">{v.changes.map((c, i) => <li key={i} className="flex items-baseline justify-between gap-3 py-2"><Link href={c.href} className="font-medium hover:underline">{c.label}</Link><span className="shrink-0 text-ink-2">{c.detail}</span></li>)}</ul>
          </Card>
        )}
        {v.deliveries.length > 0 && (
          <Card title="Livraisons en retard">
            <ul className="divide-y divide-line text-sm">{v.deliveries.map((d) => <li key={d.id} className="flex items-baseline justify-between gap-3 py-2"><Link href={`/purchases/${d.id}`} className="font-medium hover:underline">{d.number} · {d.supplier}</Link><span className="shrink-0 text-ink-2">{d.delivered ? `reçue le ${dateFr(d.delivered)}` : "pas reçue"}, prévue le {dateFr(d.expected)}</span></li>)}</ul>
          </Card>
        )}
        {v.trend.length > 1 && (
          <Card title="Évolution">
            <Table head={["Date", "Fait", "Attendu", "Retard"]}>
              {[...v.trend].reverse().filter((_, i, l) => i === 0 || i === l.length - 1 || i % Math.max(Math.ceil(l.length / 8), 1) === 0).map((t) => <tr key={t.day}><Td>{dateFr(t.day)}</Td><Td className="font-semibold tabular-nums">{t.progress} %</Td><Td className="tabular-nums">{t.expected != null ? `${t.expected} %` : "—"}</Td><Td className={`tabular-nums ${t.lateDays ? "text-danger" : ""}`}>{t.lateDays ? `${t.lateDays} j` : "—"}</Td></tr>)}
            </Table>
          </Card>
        )}
      </div>
      {v.missing.length > 0 && <p className="text-sm"><b className="font-semibold">Pour une comparaison complète, il manque :</b> {v.missing.join(", ")}.</p>}
    </div>
  );
}
