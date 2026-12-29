import Link from "@/components/link";
import { notFound } from "next/navigation";
import { ListTodo, BookOpenCheck, CalendarClock, ExternalLink, ScanSearch } from "lucide-react";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { canDecideWatch, canWatch, watchView } from "@/server/services/watch";
import { ActionForm } from "@/components/action-form";
import { Check, PickList } from "@/components/check";
import { Badge, Card, Empty, Field, PageHeader, Select, Stat, TextArea } from "@/components/ui";
import { addRegulationAction, followRegulationAction, removeRegulationAction } from "@/app/_actions/followup";
import { FOLLOW_STATUS, REGULATION_KINDS, TOPICS, TOPIC_KEYS, TRADES, TRADE_KEYS } from "@/lib/watch";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Vigie réglementaire" };

export default async function WatchPage({ searchParams }: { searchParams: Promise<{ topic?: string; status?: string; q?: string; all?: string }> }) {
  const ctx = await requireCtx();
  if (!canWatch(ctx)) notFound();
  const { topic, status, q, all } = await searchParams;
  const v = await watchView(ctx, { topic: topic || undefined, status: status || undefined, q, all: all === "1" });
  const decide = canDecideWatch(ctx);
  return (
    <>
      <PageHeader title="Vigie réglementaire" subtitle={v.trades.length ? `Pour vos activités : ${v.trades.map((t) => TRADES[t].label.toLowerCase()).join(", ")}` : "Renseignez les métiers de l'équipe pour un tri plus juste."}
        stats={<>
          <Stat label="À lire" icon={<BookOpenCheck size={17} />} value={v.toRead} tone={v.toRead ? undefined : "ok"} />
          <Stat label="À venir" icon={<CalendarClock size={17} />} value={v.rows.filter((r) => r.upcoming).length} />
          <Stat label="À traiter" icon={<ListTodo size={17} />} value={v.rows.filter((r) => r.status === "todo").length} />
          <Stat label="Sources lues le" icon={<ScanSearch size={17} />} value={v.checkedOn ? dateFr(v.checkedOn) : "—"} />
        </>} />
      <p className="mb-4 rounded-lg border border-line bg-soft px-4 py-3 text-sm font-medium">{v.limit}</p>
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <Field label="Chercher" name="q" defaultValue={q} className="min-w-40 flex-1" />
        <Select label="Sujet" name="topic" defaultValue={topic ?? ""} options={[{ value: "", label: "Tous" }, ...TOPIC_KEYS.map((k) => ({ value: k, label: TOPICS[k] }))]} />
        <Select label="État" name="status" defaultValue={status ?? ""} options={[{ value: "", label: "Tous" }, ...Object.entries(FOLLOW_STATUS).map(([value, s]) => ({ value, label: s.label }))]} />
        {all === "1" && <input type="hidden" name="all" value="1" />}
        <button className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium">Filtrer</button>
      </form>
      {v.rows.length ? (
        <div className="space-y-3">
          {v.rows.map((r) => (
            <article key={r.id} id={`texte-${r.id}`} className="card scroll-mt-20 p-4 target:ring-2 target:ring-accent sm:p-5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone={REGULATION_KINDS[r.kind].tone}>{REGULATION_KINDS[r.kind].label}</Badge>
                {r.upcoming && <Badge tone="amber">Au {dateFr(r.effectiveOn)}</Badge>}
                {r.status !== "new" && <Badge tone={FOLLOW_STATUS[r.status].tone}>{FOLLOW_STATUS[r.status].label}</Badge>}
                {r.topics.map((t) => <Badge key={t}>{TOPICS[t]}</Badge>)}
                {!r.concerned && <Badge>Autre activité</Badge>}
                {r.origin === "company" && <Badge tone="blue">Ajouté par vous</Badge>}
              </div>
              <h2 className="mt-2 font-semibold">{r.title}</h2>
              <p className="mt-1 text-sm">{r.summary}</p>
              {r.action && <p className="mt-2 text-sm"><b className="font-semibold">À vérifier : </b>{r.action}</p>}
              {r.sites.length > 0 && <p className="mt-2 text-sm">Chantiers liés : {r.sites.map((s, i) => <span key={s.id}>{i > 0 && ", "}<Link href={`/sites/${s.id}`} className="font-medium hover:underline">{s.name}</Link></span>)}</p>}
              <p className="mt-2 text-[13px] text-ink-2">
                <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-accent hover:underline">{r.sourceName}<ExternalLink size={13} aria-hidden /></a>
                {[r.reference, r.publishedOn && `publié le ${dateFr(r.publishedOn)}`, r.effectiveOn && !r.upcoming && `en vigueur depuis le ${dateFr(r.effectiveOn)}`, `source lue le ${dateFr(r.checkedOn)}`].filter(Boolean).map((x) => ` · ${x}`)}
              </p>
              {(r.responsible || r.follow?.note) && <p className="mt-1 text-sm">{r.responsible && <b className="font-semibold">{r.responsible}</b>}{r.responsible && r.follow?.note && " : "}{r.follow?.note}</p>}
              {r.follow?.taskId && <Link href={`/planning/tasks/${r.follow.taskId}`} className="mt-1 inline-block text-sm font-medium text-accent hover:underline">Voir la tâche</Link>}
              {decide && (
                <details className="mt-2 text-sm"><summary className="cursor-pointer font-medium text-accent">Suite à donner</summary>
                  <ActionForm action={followRegulationAction} offline={{ form: "regulation_follow", label: r.title }} variant="secondary" className="mt-2 grid max-w-2xl gap-2 sm:grid-cols-3">
                    <input type="hidden" name="id" value={r.id} />
                    <Select label="État" name="status" defaultValue={r.follow?.status ?? "todo"} options={(["todo", "done", "not_concerned"] as const).map((k) => ({ value: k, label: FOLLOW_STATUS[k].label }))} />
                    <Select label="Responsable" name="responsibleId" defaultValue={r.follow?.responsibleId ?? ""} options={[{ value: "", label: "—" }, ...v.people.map((x) => ({ value: x.id, label: x.name }))]} />
                    <Field label="Avant le" name="dueDate" type="date" />
                    <Field label="Note" name="note" maxLength={1000} defaultValue={r.follow?.note ?? ""} className="sm:col-span-2" />
                    {can(ctx, "tasks.write") && !r.follow?.taskId && <div className="self-end pb-2"><Check name="task" label="Créer une tâche" /></div>}
                  </ActionForm>
                  {r.origin === "company" && <ActionForm action={removeRegulationAction} submit="Retirer ce texte" variant="danger" className="mt-2"><input type="hidden" name="id" value={r.id} /></ActionForm>}
                </details>
              )}
            </article>
          ))}
        </div>
      ) : <Empty>Aucun texte avec ces critères.</Empty>}
      {v.hidden > 0 && all !== "1" && <p className="mt-3 text-sm"><Link href="/vigie?all=1" className="font-medium text-accent hover:underline">Voir aussi {v.hidden} texte{v.hidden > 1 ? "s" : ""} d&apos;autres activités</Link></p>}
      {decide && (
        <Card title="Ajouter un texte officiel" className="mt-4">
          <details><summary className="cursor-pointer text-sm font-medium text-accent">Ouvrir</summary>
            <ActionForm action={addRegulationAction} submit="Ajouter" className="mt-3 grid gap-2 sm:grid-cols-2">
              <Field label="Titre" name="title" required maxLength={300} /><Field label="Adresse officielle (https)" name="sourceUrl" type="url" required />
              <TextArea label="Ce que dit le texte" name="summary" required rows={3} className="sm:col-span-2" /><Field label="À vérifier chez vous" name="action" className="sm:col-span-2" />
              <Select label="Nature" name="kind" options={Object.entries(REGULATION_KINDS).map(([value, k]) => ({ value, label: k.label }))} /><Field label="Référence" name="reference" />
              <Field label="Publié le" name="publishedOn" type="date" required /><Field label="Applicable le" name="effectiveOn" type="date" />
              <PickList label="Sujets" name="topics" options={TOPIC_KEYS.map((k) => ({ value: k, label: TOPICS[k] }))} /><PickList label="Activités (aucune : toutes)" name="trades" options={TRADE_KEYS.map((k) => ({ value: k, label: TRADES[k].label }))} />
            </ActionForm>
          </details>
        </Card>
      )}
    </>
  );
}
