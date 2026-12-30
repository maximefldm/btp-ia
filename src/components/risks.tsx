import Link from "@/components/link";
import { CalendarClock, HardHat } from "lucide-react";
import type { RiskRow } from "@/server/services/risks";
import { decideRiskAction, planRiskAction } from "@/app/_actions/followup";
import { RISK_LEVEL, RISK_RULES } from "@/lib/risks";
import { choiceClass } from "@/lib/choice";
import { dateFr } from "@/lib/format";
import { ActionForm } from "./action-form";
import { Choices } from "./choices";
import { Badge, Empty, Field, Select } from "./ui";

const BAR: Record<number, string> = { 1: "bg-danger", 2: "bg-warn-mark", 3: "bg-line-2" };

/** Ce qui peut arriver : le fait, les chiffres qui le montrent, puis trois décisions possibles. */
export function RiskList({ rows, now, plan, workers, empty }: { rows: RiskRow[]; now: string; plan: boolean; workers: { value: string; label: string }[]; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="space-y-4">
      {rows.map((r) => {
        const open = r.status === "open" || r.status === "accepted";
        const ids = <><input type="hidden" name="id" value={r.id} /><input type="hidden" name="seen" value={r.status} /></>;
        return (
          <li key={r.id} id={`risque-${r.id}`} className="card relative scroll-mt-20 overflow-hidden p-4 pl-6 sm:p-5 sm:pl-7">
            <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${open ? BAR[r.level] : "bg-line-2"}`} />
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={r.certainty === "confirmed" ? "red" : "amber"}>{r.certainty === "confirmed" ? "C'est arrivé" : "Peut arriver"}</Badge>
              {open && r.level === 1 && <Badge tone={RISK_LEVEL[1].tone}>Urgent</Badge>}
              <Badge>{RISK_RULES[r.rule].label}</Badge>
              {r.status === "accepted" && <Badge tone="blue">{r.decidedByName ? `${r.decidedByName} s'en occupe` : "Pris en charge"}</Badge>}
              {r.status === "gone" && <Badge tone="green">Ce n&apos;est plus un problème</Badge>}
              {r.status === "dismissed" && <Badge>Écarté{r.decidedByName ? ` par ${r.decidedByName}` : ""}</Badge>}
            </div>
            <h2 className="mt-2.5 text-lg font-semibold leading-snug">{r.title}</h2>
            <p className="mt-1 text-[15px]">{r.explanation}</p>
            {(r.siteName || r.expectedOn) && (
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
                {r.siteName && <Link href={`/sites/${r.siteId}`} className="inline-flex items-center gap-1.5 hover:underline"><HardHat size={15} aria-hidden />{r.siteName}</Link>}
                {r.expectedOn && <span className="inline-flex items-center gap-1.5"><CalendarClock size={15} aria-hidden />{r.certainty === "confirmed" && r.expectedOn < now ? "depuis le" : "vers le"} {dateFr(r.expectedOn)}</span>}
              </p>
            )}
            {r.data.length > 0 && (
              <dl className="mt-3 grid gap-px overflow-hidden rounded-xl bg-line [grid-template-columns:repeat(auto-fit,minmax(11rem,1fr))]">
                {r.data.map((d) => <div key={d.label} className="bg-soft px-3 py-2"><dt className="text-xs text-ink-2">{d.label}</dt><dd className="font-semibold tabular-nums">{d.href ? <Link href={d.href} className="hover:underline">{d.value}</Link> : d.value}</dd></div>)}
              </dl>
            )}
            {r.proposal && open && <p className="ask-line mt-3 rounded-xl px-3.5 py-2.5 text-sm"><b className="font-semibold">Ce que je vous conseille : </b>{r.proposal}</p>}
            {r.decisionNote && <p className="mt-2 text-sm text-ink-2">{r.decisionNote}</p>}
            {open ? (
              <Choices
                before={r.status === "open" && (
                  <ActionForm action={decideRiskAction} offline={{ form: "risk_decide", label: r.title }} hideSubmit className="[&>div]:mt-0">{ids}<button name="action" value="accept" className={`${choiceClass("ok")} w-full`}>Je m&apos;en occupe</button></ActionForm>
                )}
                after={r.taskId && <Link href={`/planning/tasks/${r.taskId}`} className={choiceClass()}>Voir la tâche</Link>}
                items={[
                  ...(plan && !r.taskId ? [{ key: "plan", label: "Confier à quelqu'un", icon: "person" as const, tone: "brand" as const, panel: (
                    <ActionForm action={planRiskAction} offline={{ form: "risk_plan", label: `Tâche : ${r.title}` }} submit="Confier" className="grid grid-cols-2 gap-3 [&>div:last-child]:col-span-2 [&>div:last-child]:mt-0">
                      <input type="hidden" name="id" value={r.id} />
                      {workers.length > 0 && <Select label="À qui ?" name="workerId" options={[{ value: "", label: "Plus tard" }, ...workers]} />}
                      <Field label="Avant le" name="dueDate" type="date" />
                    </ActionForm>) }] : []),
                  { key: "off", label: "Ce n'est pas un problème", icon: "off", tone: "plain", panel: (
                    <ActionForm action={decideRiskAction} offline={{ form: "risk_decide", label: r.title }} submit="Confirmer" className="space-y-1">
                      {ids}<input type="hidden" name="action" value="dismiss" /><Field label="Pourquoi ? Quelques mots suffisent." name="note" required maxLength={1000} placeholder="Le client a déjà prévenu…" />
                    </ActionForm>) },
                ]}
              />
            ) : r.status === "dismissed" && (
              <ActionForm action={decideRiskAction} offline={{ form: "risk_decide", label: r.title }} hideSubmit className="mt-3">{ids}<button name="action" value="reopen" className={choiceClass()}>Rouvrir</button></ActionForm>
            )}
          </li>
        );
      })}
    </ul>
  );
}
