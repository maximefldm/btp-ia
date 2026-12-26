"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { decideAction, undoAssistantAction } from "@/app/_actions/ai";

export type AssistantAction = { status: string; tool: string; summary?: string; error?: string; pendingActionId?: string; callId?: string };

const LABEL: Record<string, string> = { executed: "Fait", pending_approval: "À valider", proposed: "Proposé", error: "Échec", undone: "Annulé", rejected: "Refusé" };
const TONE: Record<string, string> = { executed: "text-ok", error: "text-danger", pending_approval: "text-warn" };

/** Ce que l'assistant a fait ou préparé : OK et Refuser sur place, Annuler quand l'action peut vraiment être défaite. */
export function AssistantActions({ actions, conversationId, large }: { actions: AssistantAction[]; conversationId: string; large?: boolean }) {
  return (
    <ul className={clsx("mt-2", large ? "space-y-3" : "space-y-1")}>
      {actions.map((a, i) => <Row key={a.pendingActionId ?? a.callId ?? i} a={a} conversationId={conversationId} large={large} />)}
    </ul>
  );
}

function Row({ a, conversationId, large }: { a: AssistantAction; conversationId: string; large?: boolean }) {
  const router = useRouter();
  const [status, setStatus] = useState(a.status);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const act = (next: string, call: () => Promise<{ error?: string } | null | undefined>) =>
    start(async () => {
      setError(null);
      const res = await call().catch(() => ({ error: "Connexion perdue : réessayez" }));
      if (res?.error) setError(res.error);
      else {
        setStatus(next);
        router.refresh();
      }
    });
  const decide = (decision: string) => {
    const fd = new FormData();
    fd.set("id", a.pendingActionId!);
    fd.set("decision", decision);
    return decideAction(null, fd);
  };
  const btn = clsx("press rounded-lg font-semibold disabled:opacity-50", large ? "h-14 flex-1 px-4 text-lg" : "px-2.5 py-1 text-xs");
  return (
    <li className={clsx("rounded-lg bg-soft", large ? "p-4 text-base" : "px-2 py-1.5 text-xs")}>
      <div className="flex items-start gap-2">
        <span className={clsx("shrink-0 font-semibold", TONE[status])}>{LABEL[status] ?? status}</span>
        <span className={clsx("min-w-0 flex-1 [overflow-wrap:anywhere]", (status === "undone" || status === "rejected") && "line-through")}>{a.summary ?? a.error ?? "Action"}</span>
      </div>
      {status === "pending_approval" && a.pendingActionId && (
        <div className="mt-2 flex gap-2">
          <button type="button" disabled={pending} onClick={() => act("executed", () => decide("approve"))} className={clsx(btn, "bg-brand text-white")}>OK</button>
          <button type="button" disabled={pending} onClick={() => act("rejected", () => decide("reject"))} className={clsx(btn, "border border-line-2 bg-paper")}>Refuser</button>
        </div>
      )}
      {status === "executed" && a.callId && (
        <div className="mt-2 flex">
          <button type="button" disabled={pending} onClick={() => act("undone", () => undoAssistantAction(conversationId, a.callId!))} className={clsx(btn, "border border-line-2 bg-paper")}>Annuler</button>
        </div>
      )}
      {error && <p role="alert" className="mt-1 text-danger">{error}</p>}
    </li>
  );
}
