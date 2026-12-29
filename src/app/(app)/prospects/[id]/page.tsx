import { notFound, redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { getProspect, PROSPECT_STATUSES, REFUSAL_REASONS, TOUCH_CHANNELS } from "@/server/services/prospects";
import { AppError } from "@/server/lib/errors";
import { ActionForm } from "@/components/action-form";
import { ProspectFields } from "@/components/prospect-fields";
import { Badge, Card, Empty, Field, PageHeader, Select, TextArea } from "@/components/ui";
import { convertProspectAction, deleteProspectAction, logTouchAction, setProspectStatusAction, updateProspectAction } from "@/app/_actions/prospects";
import { phoneRule } from "@/lib/prospecting";
import { dateTimeFr, PROSPECT_SOURCE, PROSPECT_STATUS, TOUCH_CHANNEL } from "@/lib/format";

export const metadata = { title: "Prospect" };

export default async function ProspectPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { id } = await params;
  const d = await getProspect(ctx, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const p = d.prospect;
  const phone = phoneRule(p);
  const write = can(ctx, "prospects.write") && !p.optedOutAt;
  return (
    <>
      <PageHeader
        title={p.name}
        subtitle={<><Badge tone={PROSPECT_STATUS[p.status]?.tone}>{PROSPECT_STATUS[p.status]?.label}</Badge> · {PROSPECT_SOURCE[p.source] ?? p.source}{p.phone && <> · {phone.ok ? <a href={`tel:${p.phone}`} className="underline">{p.phone}</a> : p.phone}</>}{p.refusalReason ? ` · ${p.refusalReason}` : ""}{p.optedOutAt ? ` · opposition le ${dateTimeFr(p.optedOutAt)}` : ""} · {p.legalBasis === "consent" && p.consentAt ? `accord du ${dateTimeFr(p.consentAt).split(" ")[0]} (${p.consentSource})` : p.legalBasis === "request" ? "vous a contacté : répondez-lui, sans campagne email" : "pas d'accord enregistré : aucune campagne email"}</>}
      />
      {p.phone && phone.note && <p className={`mb-4 rounded-lg border px-3 py-2 text-sm ${phone.ok ? "border-line bg-soft" : "border-danger-line bg-danger-soft"}`}>{phone.note}</p>}
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          {write && (
            <Card title="Noter un échange">
              <ActionForm action={logTouchAction} submit="Enregistrer l'échange" className="grid gap-3 sm:grid-cols-3">
                <input type="hidden" name="prospectId" value={p.id} />
                <Select label="Canal" name="channel" options={TOUCH_CHANNELS.map((c) => ({ value: c, label: TOUCH_CHANNEL[c] }))} />
                <Select label="Sens" name="direction" options={[{ value: "out", label: "Envoyé / passé" }, { value: "in", label: "Reçu (réponse)" }]} />
                <Field label="Prochaine action le" name="nextActionAt" type="date" />
                <Field label="Objet" name="subject" maxLength={200} className="sm:col-span-3" />
                <TextArea label="Contenu ou compte rendu" name="body" rows={3} maxLength={5000} className="sm:col-span-3" />
              </ActionForm>
            </Card>
          )}
          <Card title="Historique">
            {d.touches.length === 0 ? (
              <Empty>Aucun échange.</Empty>
            ) : (
              <ol className="space-y-3">
                {d.touches.map((t) => (
                  <li key={t.id} className="border-l-2 border-line pl-3">
                    <div className="text-xs text-muted">
                      {TOUCH_CHANNEL[t.channel] ?? t.channel} · {t.direction === "in" ? "reçu" : "envoyé"} · {dateTimeFr(t.createdAt)}
                      {t.status === "failed" && <> · <Badge tone="red">Échec d&apos;envoi</Badge></>}
                    </div>
                    {t.subject && <div className="text-sm font-medium">{t.subject}</div>}
                    {t.body && <p className="whitespace-pre-wrap text-sm">{t.body}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
        <div className="space-y-4">
          {write && (
            <Card title="Statut">
              <ActionForm action={setProspectStatusAction} submit="Changer" className="space-y-3">
                <input type="hidden" name="id" value={p.id} />
                <Select label="Statut" name="status" defaultValue={p.status} options={PROSPECT_STATUSES.filter((s) => s !== "converted").map((s) => ({ value: s, label: PROSPECT_STATUS[s].label }))} />
                <Select label="Raison du refus (si refus)" name="refusalReason" defaultValue={p.refusalReason ?? ""} options={[{ value: "", label: "—" }, ...REFUSAL_REASONS.map((r) => ({ value: r, label: r }))]} />
              </ActionForm>
              {!p.clientId && (
                <ActionForm action={convertProspectAction} submit="Convertir en client" variant="secondary">
                  <input type="hidden" name="id" value={p.id} />
                </ActionForm>
              )}
            </Card>
          )}
          {write && (
            <Card title="Fiche">
              <ActionForm action={updateProspectAction}>
                <input type="hidden" name="id" value={p.id} />
                <ProspectFields p={p} />
              </ActionForm>
            </Card>
          )}
          {can(ctx, "prospects.write") && (
            <Card title="Effacer">
              <ActionForm action={deleteProspectAction} submit="Supprimer la fiche" variant="danger">
                <input type="hidden" name="id" value={p.id} />
                <p className="text-sm text-muted">Droit à l&apos;effacement. Si la personne s&apos;est opposée, seule une empreinte de son email est gardée pour ne jamais la recontacter.</p>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
