import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { orNotFound } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { canDispute, getDispute } from "@/server/services/disputes";
import { ActionForm } from "@/components/action-form";
import { EvidenceTag } from "@/components/evidence-icon";
import { FileInput } from "@/components/file-input";
import { Modal } from "@/components/modal";
import { Check } from "@/components/check";
import { FileUp } from "lucide-react";
import { Badge, Card, Empty, Field, LinkButton, PageHeader, Select, TextArea } from "@/components/ui";
import { addDisputeItemsAction, addDisputeNoteAction, addDisputePieceAction, disputeAiSummaryAction, disputeStatusAction, disputeSummaryAction, removeDisputeItemAction } from "@/app/_actions/followup";
import { EVIDENCE_KINDS, EVIDENCE_LIMIT, NATURES } from "@/lib/evidence";
import { actionLabel, dateFr } from "@/lib/format";

export const maxDuration = 300;
export const metadata = { title: "Dossier de litige" };
const STATE = { changed: { label: "Original modifié depuis", tone: "amber" as const }, gone: { label: "Original supprimé", tone: "red" as const } };

export default async function DisputePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; kind?: string; all?: string }> }) {
  const ctx = await requireCtx();
  if (!canDispute(ctx)) notFound();
  const { id } = await params;
  const { q, kind, all } = await searchParams;
  const v = await orNotFound(getDispute(ctx, id, { q, kind, all: all === "1" }));
  const d = v.dispute;
  const open = d.status === "open";
  const period = d.fromDate || d.toDate ? `${d.fromDate ? `du ${dateFr(d.fromDate)} ` : ""}${d.toDate ? `au ${dateFr(d.toDate)}` : ""}` : null;
  return (
    <>
      <PageHeader title={d.title} subtitle={[d.number, v.siteName ?? v.clientName, period].filter(Boolean).join(" · ")} actions={<><a href={`/api/litiges/${id}/pdf`} target="_blank" className="press inline-flex items-center rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">Dossier PDF</a><LinkButton href="/litiges">Tous les litiges</LinkButton></>} />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-4">
          <Card title="Chronologie" count={v.items.length || undefined}>
            {v.items.length ? (
              <ol className="divide-y divide-line">
                {v.items.map((i) => (
                  <li key={i.id} className="grid gap-x-4 gap-y-1 py-3 text-sm first:pt-0 last:pb-0 sm:grid-cols-[6.5rem_1fr]">
                    <time className="font-semibold tabular-nums">{dateFr(i.at)}</time>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5"><EvidenceTag kind={i.kind} />{i.href ? <Link href={i.href} className="font-semibold hover:underline">{i.title}</Link> : <b className="font-semibold">{i.title}</b>}<Badge tone={NATURES[i.nature].tone}>{NATURES[i.nature].label}</Badge>{(i.state === "changed" || i.state === "gone") && <Badge tone={STATE[i.state].tone}>{STATE[i.state].label}</Badge>}</div>
                      {i.excerpt && <p className="mt-1 whitespace-pre-wrap break-words">{i.excerpt}</p>}
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-ink-2">{[i.author, `versé par ${i.addedByName ?? "un compte supprimé"} le ${dateFr(i.addedAt)}`].filter(Boolean).join(" · ")}{open && <ActionForm action={removeDisputeItemAction} hideSubmit><input type="hidden" name="id" value={i.id} /><button className="font-medium text-accent hover:underline">Retirer</button></ActionForm>}</div>
                    </div>
                  </li>
                ))}
              </ol>
            ) : <Empty>Cochez ci-dessous les éléments utiles.</Empty>}
          </Card>
          {open && (
            <Card title="Éléments trouvés dans BTP IA" count={v.total || undefined}>
              <form className="mb-3 flex flex-wrap items-end gap-2">
                <Field label="Chercher" name="q" defaultValue={q} className="min-w-40 flex-1" />
                <Select label="Type" name="kind" defaultValue={kind ?? ""} options={[{ value: "", label: "Tous" }, ...Object.entries(EVIDENCE_KINDS).map(([value, label]) => ({ value, label }))]} />
                <button className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium">Filtrer</button>
              </form>
              {v.candidates.length ? (
                <ActionForm key={v.items.length} action={addDisputeItemsAction} submit="Verser au dossier" className="space-y-3">
                  <input type="hidden" name="id" value={id} />
                  <ul className="max-h-[32rem] space-y-2.5 overflow-auto rounded-lg border border-line p-3">{v.candidates.map((c) => <li key={`${c.entityType}:${c.entityId}`}><Check name="refs" value={`${c.entityType}:${c.entityId}`} label={<><span className="mr-1.5 inline-flex align-middle"><EvidenceTag kind={c.kind} /></span><b className="font-medium">{dateFr(c.at)} · {c.title}</b>{c.close && <> <Badge tone="blue">En rapport</Badge></>}{c.excerpt && <span className="line-clamp-2 text-ink-2">{c.excerpt}</span>}</>} /></li>)}</ul>
                </ActionForm>
              ) : <Empty>Rien à verser avec ces critères.</Empty>}
              {v.total > v.candidates.length && <p className="mt-2 text-sm"><Link href={`/litiges/${id}?${new URLSearchParams({ ...(q && { q }), ...(kind && { kind }), all: "1" })}`} className="font-medium text-accent hover:underline">Voir les {v.total} éléments</Link></p>}
            </Card>
          )}
        </div>
        <div className="space-y-4">
          {v.missing.length > 0 && (
            <Card title="Pièces qui manquent" count={v.missing.length}>
              <ul className="divide-y divide-line text-sm">
                {v.missing.map((m) => (
                  <li key={m.key} className="py-3 first:pt-0 last:pb-0">
                    <b className="font-semibold">{m.title}</b>
                    <p className="text-ink-2">{m.detail}</p>
                    {open && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {can(ctx, "documents.write") && (
                          <Modal label={<><FileUp size={16} aria-hidden />Ajouter</>} title={m.title}>
                            <ActionForm action={addDisputePieceAction} submit="Ajouter au dossier" className="space-y-3">
                              <input type="hidden" name="id" value={id} />
                              <input type="hidden" name="piece" value={m.key} />
                              <FileInput label="PDF ou photo du document" required multiple />
                              <p className="text-[13px] text-ink-2">Le fichier est aussi rangé dans les documents {v.siteName ? "du chantier" : "du client"}.</p>
                            </ActionForm>
                          </Modal>
                        )}
                        {m.prepare && <Link href={m.prepare.href} className="press rounded-lg px-2 py-2 font-medium text-accent hover:underline">{m.prepare.label}</Link>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="Résumé" actions={d.summaryBy === "ai" ? <Badge tone="blue">Écrit par l&apos;IA, à relire</Badge> : undefined}>
            {open ? (
              <>
                <ActionForm key={String(d.summaryAt)} action={disputeSummaryAction} variant="secondary" className="space-y-2"><input type="hidden" name="id" value={id} /><TextArea label="Les faits, puis votre lecture" name="summary" rows={8} maxLength={12000} defaultValue={d.summary ?? ""} /></ActionForm>
                {v.items.length > 0 && can(ctx, "ai.use") && <ActionForm action={disputeAiSummaryAction} submit="Rédiger avec l'IA" variant="secondary" className="mt-2"><input type="hidden" name="id" value={id} /></ActionForm>}
              </>
            ) : <p className="whitespace-pre-wrap text-sm">{d.summary ?? "Aucun résumé."}</p>}
          </Card>
          {open && (
            <Card title="Ajouter votre version">
              <ActionForm action={addDisputeNoteAction} offline={{ form: "dispute_note", label: `Litige ${d.number}` }} submit="Ajouter" variant="secondary" className="space-y-2">
                <input type="hidden" name="id" value={id} />
                <Field label="Date" name="on" type="date" required /><Field label="Titre" name="title" required maxLength={200} /><TextArea label="Détail" name="text" rows={3} />
              </ActionForm>
              <p className="mt-2 text-[13px] text-ink-2">Marqué « Interprétation » dans le dossier.</p>
            </Card>
          )}
          <Card title={open ? "Clore" : "Issue"}>
            {!open && <p className="mb-2 whitespace-pre-wrap text-sm">{d.outcome ?? "Pas précisée."}</p>}
            <ActionForm action={disputeStatusAction} submit={open ? "Clore le dossier" : "Rouvrir"} variant="secondary" className="space-y-2"><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={open ? "closed" : "open"} />{open && <TextArea label="Comment cela s'est terminé" name="outcome" rows={2} maxLength={2000} />}</ActionForm>
          </Card>
          <Card title="Accès et modifications"><details className="text-sm"><summary className="cursor-pointer font-medium text-accent">Voir l&apos;historique</summary><ul className="mt-2 space-y-1.5">{v.log.map((l) => <li key={l.id}><b className="font-medium">{l.who ?? "Assistant"}</b> · {actionLabel(l.action)}<span className="block text-ink-2">{dateFr(l.at)}, {l.at.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })}</span></li>)}</ul></details></Card>
          <p className="text-[13px] text-ink-2">{EVIDENCE_LIMIT}</p>
        </div>
      </div>
    </>
  );
}
