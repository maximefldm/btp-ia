"use client";
import { useActionState } from "react";
import { decideAction } from "@/app/_actions/ai";

export function PendingAction({ id, summary, agent }: { id: string; summary: string; agent: string | null }) {
  const [state, action, pending] = useActionState(decideAction, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2 py-2">
      <input type="hidden" name="id" value={id} />
      <div className="min-w-0 flex-1 text-sm">
        {summary}
        {agent && <span className="ml-2 text-xs text-muted">agent {agent}</span>}
        {state?.error && <span className="ml-2 text-xs text-danger">{state.error}</span>}
        {state?.ok && <span className="ml-2 text-xs text-ok">{state.ok}</span>}
      </div>
      {!state?.ok && (
        <>
          <button name="decision" value="approve" disabled={pending} className="press rounded-md bg-brand px-2.5 py-1 text-xs font-medium text-white">
            Valider
          </button>
          <button name="decision" value="reject" disabled={pending} className="press rounded-md border border-line px-2.5 py-1 text-xs">
            Refuser
          </button>
        </>
      )}
    </form>
  );
}
