"use client";
import { startTransition, useActionState } from "react";
import clsx from "clsx";
import type { SimState } from "@/app/_actions/simulations";
import type { ActionState } from "@/lib/forms";
import { ActionForm } from "./action-form";
import { fmtMetric } from "@/lib/format";


/** Formulaire de simulation : le résultat s'affiche avec ses hypothèses, sans rien modifier dans l'entreprise. */
export function Simulator({
  kind,
  children,
  action,
  saveAction,
}: {
  kind: string;
  children: React.ReactNode;
  action: (p: SimState, fd: FormData) => Promise<SimState>;
  saveAction: (p: ActionState, fd: FormData) => Promise<ActionState>;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const r = state?.result;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {/* Envoi manuel : les valeurs restent dans le formulaire pour ajuster une hypothèse et relancer. */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          startTransition(() => formAction(fd));
        }}
        className="space-y-3"
      >
        <input type="hidden" name="kind" value={kind} />
        {children}
        <button disabled={pending} className="press rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white disabled:opacity-50">
          {pending ? "Calcul…" : "Simuler"}
        </button>
        {state?.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      </form>
      <div aria-live="polite">
        {r ? (
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">{r.title}</h3>
            <p className={clsx("rounded-lg border px-3 py-2 text-sm", r.verdict.tone === "ok" && "border-ok-line bg-ok-soft", r.verdict.tone === "warn" && "border-warn-line bg-warn-soft", r.verdict.tone === "bad" && "border-danger-line bg-danger-soft")}>{r.verdict.text}</p>
            <dl className="grid grid-cols-2 gap-2">
              {r.metrics.map((m) => (
                <div key={m.key} className="rounded-lg border border-line p-2.5">
                  <dt className="text-xs text-muted">{m.label}</dt>
                  <dd className={clsx("text-lg font-semibold tabular-nums", m.unit === "cents" && m.value < 0 && "text-danger")}>{fmtMetric(m)}</dd>
                </div>
              ))}
            </dl>
            {r.warnings.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 text-sm text-danger">
                {r.warnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            )}
            <details className="text-sm">
              <summary className="cursor-pointer text-muted">Hypothèses</summary>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-muted">
                {r.assumptions.map((a) => <li key={a}>{a}</li>)}
              </ul>
            </details>
            <p className="text-xs text-muted">Simulation uniquement : rien n&apos;a été modifié.</p>
            <ActionForm action={saveAction} submit="Enregistrer pour comparer" variant="secondary" className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="kind" value={kind} />
              <input type="hidden" name="inputs" value={JSON.stringify(state?.inputs ?? {})} />
              <label className="block min-w-48 flex-1">
                <span className="mb-1 block text-xs font-medium text-ink-2">Nom du scénario</span>
                <input name="name" required maxLength={120} defaultValue={r.title} className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm" />
              </label>
            </ActionForm>
          </div>
        ) : (
          <p className="text-sm text-muted">Renseignez les hypothèses puis lancez la simulation.</p>
        )}
      </div>
    </div>
  );
}
