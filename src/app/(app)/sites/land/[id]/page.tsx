import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { getLandStudy } from "@/server/services/land";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, LinkButton, PageHeader } from "@/components/ui";
import { deleteLandStudyAction } from "@/app/_actions/trades";
import { ZONE_TYPES, toMeters } from "@/lib/land";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Étude de terrain" };

const m = (n: number, digits = 0) => n.toLocaleString("fr-FR", { maximumFractionDigits: digits });

/** Contour de la parcelle à l'échelle, avec la longueur des grands côtés. */
function ParcelOutline({ ring }: { ring: [number, number][] }) {
  const pts = toMeters(ring);
  const w = Math.max(...pts.map((p) => p[0]), 1);
  const h = Math.max(...pts.map((p) => p[1]), 1);
  const size = Math.max(w, h);
  const pad = size * 0.12;
  const font = size * 0.045;
  const y = (v: number) => h - v;
  const sides = pts.slice(1).map((b, i) => ({ a: pts[i], b, len: Math.hypot(b[0] - pts[i][0], b[1] - pts[i][1]) }));
  return (
    <svg viewBox={`${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}`} role="img" aria-label="Contour de la parcelle, nord en haut" className="max-h-80 w-full">
      <polygon points={pts.map(([a, b]) => `${a},${y(b)}`).join(" ")} className="fill-accent-soft stroke-accent" strokeWidth={size * 0.006} strokeLinejoin="round" />
      {sides.filter((s) => s.len > size * 0.12).map((s, i) => (
        <text key={i} x={(s.a[0] + s.b[0]) / 2} y={y((s.a[1] + s.b[1]) / 2)} fontSize={font} textAnchor="middle" dominantBaseline="middle" className="fill-ink stroke-paper" strokeWidth={font * 0.25} paintOrder="stroke">{m(s.len, 1)} m</text>
      ))}
    </svg>
  );
}

export default async function LandStudyPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const s = await orNotFound(getLandStudy(ctx, id));
  const r = s.result;
  const present = (r.risks?.filter((x) => x.level !== "none") ?? []).sort((a, b) => (a.level === b.level ? 0 : a.level === "here" ? -1 : 1));
  const slope = r.relief ? r.relief.max - r.relief.min : 0;
  const has = (re: RegExp) => present.some((x) => re.test(x.label));
  const checks = [
    r.rnu && "Commune sans plan local d'urbanisme : demandez un certificat d'urbanisme en mairie.",
    r.zones?.some((z) => /^(A|N)/.test(z.type ?? "") && !/^AU/.test(z.type ?? "")) && "Zone agricole ou naturelle : vérifiez en mairie que le projet est possible avant tout devis.",
    r.zones?.some((z) => z.type === "AUs") && "Zone à urbaniser plus tard : elle n'est en principe pas encore constructible.",
    r.constraints?.some((c) => /^AC[1-4]$/.test(c.code ?? "")) && "Secteur protégé (monument ou site) : l'accord de l'architecte des Bâtiments de France peut être demandé, avec un délai plus long.",
    present.some((x) => /argile/i.test(x.label) && !/faible/i.test(x.detail ?? "")) && "Sols argileux signalés : voyez si une étude de sol est nécessaire avant de chiffrer les fondations.",
    r.constraints?.some((c) => c.code === "PM1" || c.code === "PM3") && "Plan de prévention des risques : lisez son règlement, il peut imposer ou interdire certains travaux.",
    r.constraints?.some((c) => ["I1", "I3", "I4"].includes(c.code ?? "")) && "Ligne électrique ou canalisation à proximité : contactez l'exploitant avant les travaux.",
    has(/inond|nappe|côtier/i) && "Risque lié à l'eau à vérifier : niveau de plancher, sous-sol, évacuation.",
    has(/pollution/i) && "Pollution des sols signalée à proximité : prévoyez un contrôle avant d'évacuer des terres.",
    has(/canalisation/i) && "Canalisation de matières dangereuses à proximité.",
    slope >= 1.5 && `Dénivelé d'environ ${m(slope, 1)} m : chiffrez le terrassement.`,
    "Déposez une DT/DICT avant de creuser : les réseaux enterrés ne figurent pas dans cette étude.",
  ].filter((x): x is string => !!x);

  return (
    <>
      <PageHeader title={s.address} subtitle={`Données publiques lues le ${dateFr(s.createdAt)}`} actions={<LinkButton href="/sites/land">Toutes les études</LinkButton>} />
      {r.missing.length > 0 && <p role="status" className="mb-4 rounded-lg border border-line bg-paper px-4 py-3 text-sm text-warn">Pas de réponse pour : {r.missing.join(", ")}. Cela ne veut pas dire qu&apos;il n&apos;y a rien : vérifiez en mairie, ou refaites l&apos;étude plus tard.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Parcelle">
          {r.parcel ? (
            <>
              <p className="text-sm">Section <strong>{r.parcel.section}</strong>, numéro <strong>{r.parcel.number}</strong>{r.parcel.areaM2 && <> · <strong className="tabular-nums">{m(r.parcel.areaM2)} m²</strong> au cadastre</>}</p>
              {r.parcel.doubt && <p className="mt-1 text-sm text-warn">{r.parcel.doubt === "nearest" ? "L'adresse tombe sur la rue : c'est la parcelle la plus proche. Vérifiez, ou refaites l'étude avec la section et le numéro." : "Plusieurs parcelles de la commune portent cette référence : c'est la plus proche de l'adresse. Vérifiez que c'est la bonne."}</p>}
              <ParcelOutline ring={r.parcel.ring} />
              <p className="text-xs text-muted">Nord en haut. Longueurs indicatives : le cadastre ne fixe pas les limites de propriété, seul un géomètre-expert peut les borner.</p>
            </>
          ) : <p className="text-sm text-muted">{r.missing.includes("cadastre") ? "Le cadastre n'a pas répondu." : "Aucune parcelle à ce point précis, l'adresse tombe sans doute sur la rue. Refaites l'étude avec la section et le numéro."}</p>}
          {r.relief && <p className="mt-3 text-sm">Altitude : {m(r.relief.min, 1)} à {m(r.relief.max, 1)} m{r.relief.points > 1 && <>, soit <strong>{m(slope, 1)} m</strong> de dénivelé</>}</p>}
        </Card>
        <Card title="À vérifier avant de chiffrer">
          <ul className="list-disc space-y-2 pl-5 text-sm">{checks.map((c) => <li key={c}>{c}</li>)}</ul>
        </Card>
        <Card title="Urbanisme">
          {r.zones?.length ? (
            <ul className="space-y-3 text-sm">
              {r.zones.map((z, i) => (
                <li key={i}>
                  <span className="font-medium">Zone {z.label}</span>{z.type && ZONE_TYPES[z.type] && <span className="text-muted"> · {ZONE_TYPES[z.type]}</span>}
                  {z.description && <p className="text-ink-2">{z.description}</p>}
                  {z.url && <a href={z.url} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">Lire le règlement</a>}
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">{r.zones === null ? "Le zonage n'a pas répondu." : r.rnu ? "Pas de plan local d'urbanisme : le règlement national s'applique." : "Aucun zonage publié à cet endroit. Renseignez-vous en mairie."}</p>}
          {!!r.constraints?.length && (
            <>
              <h3 className="mb-1 mt-4 text-xs font-medium text-muted">Servitudes et prescriptions</h3>
              <ul className="space-y-1 text-sm">{r.constraints.map((c, i) => <li key={i}>{c.label}</li>)}</ul>
            </>
          )}
        </Card>
        <Card title={r.risks ? `Risques signalés (${present.length})` : "Risques"}>
          {r.risks ? (
            present.length ? (
              <ul className="space-y-2 text-sm">
                {present.map((x) => (
                  <li key={x.label} className="flex flex-wrap items-center gap-2">
                    <span>{x.label}</span>
                    <Badge tone={x.level === "here" ? "amber" : "gray"}>{x.level === "here" ? "À cette adresse" : "Dans la commune, adresse à vérifier"}</Badge>
                    {x.detail && <span className="text-xs text-muted">niveau {x.detail}</span>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Géorisques ne signale aucun risque ici.</p>
          ) : <p className="text-sm text-muted">Géorisques n&apos;a pas répondu.</p>}
          <p className="mt-3 text-xs text-muted">Source : Géorisques. Ce n&apos;est pas un état des risques réglementaire.</p>
        </Card>
      </div>
      {s.notes && <Card title="Notes" className="mt-4"><p className="whitespace-pre-wrap text-sm">{s.notes}</p></Card>}
      <p className="mt-4 text-xs text-muted">Sources : IGN (cadastre, altitude), Géoportail de l&apos;urbanisme, Géorisques. Étude indicative : elle ne remplace ni un certificat d&apos;urbanisme, ni une étude de sol. {s.siteId && <Link href={`/sites/${s.siteId}`} className="text-accent hover:underline">Voir le chantier</Link>}</p>
      {can(ctx, "quotes.write") && (
        <ActionForm action={deleteLandStudyAction} submit="Supprimer l'étude" variant="danger" className="mt-4">
          <input type="hidden" name="id" value={s.id} />
        </ActionForm>
      )}
    </>
  );
}
