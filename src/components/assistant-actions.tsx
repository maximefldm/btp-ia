"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import Link from "@/components/link";
import type { ShownCard } from "@/lib/assistant-cards";
import { pageHref } from "@/lib/assistant-views";
import { House, Page } from "./assistant-views";
import { RecordCard } from "./record-card";
import { approveCardAction, decideAction, undoAssistantAction } from "@/app/_actions/ai";

export type AssistantAction = { status: string; tool: string; summary?: string; error?: string; pendingActionId?: string; callId?: string; card?: ShownCard };

const LABEL: Record<string, string> = { executed: "Fait", pending_approval: "À valider", proposed: "Proposé", error: "Échec", undone: "Annulé", rejected: "Refusé" };
const TONE: Record<string, string> = { executed: "text-ok", error: "text-danger", pending_approval: "text-warn" };

/** Ce que l'assistant a fait ou préparé : OK et Refuser sur place, Annuler quand l'action peut vraiment être défaite. */
export function AssistantActions({ actions, conversationId, large, onAsk }: { actions: AssistantAction[]; conversationId: string; large?: boolean; /** Envoie la suite logique d'une fiche à l'assistant. */ onAsk?: (text: string) => void }) {
  return (
    <ul className={clsx("mt-2", large ? "space-y-3" : "space-y-2")}>
      {actions.map((a, i) => <Row key={a.pendingActionId ?? a.callId ?? i} a={a} conversationId={conversationId} large={large} onAsk={onAsk} />)}
    </ul>
  );
}

function Row({ a, conversationId, large, onAsk }: { a: AssistantAction; conversationId: string; large?: boolean; onAsk?: (text: string) => void }) {
  const router = useRouter();
  const [status, setStatus] = useState(a.status);
  const [card, setCard] = useState(a.card);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [here, setHere] = useState(false);
  const plan = card?.href?.match(/^\/sites\/drawings\/([0-9a-f-]{36})/)?.[1];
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
  if (card && !large) {
    const wait = status === "pending_approval" && a.pendingActionId, off = status === "undone" || status === "rejected";
    const b = "press inline-flex min-h-10 items-center justify-center rounded-xl px-4 text-sm font-semibold disabled:opacity-50", soft = clsx(b, "border border-line-2 bg-paper hover:bg-soft"), main = clsx(b, "bg-brand text-brand-ink");
    return (
      <li className={off ? "opacity-60" : undefined}>
        <RecordCard card={card} state={{ label: status === "executed" ? (card.changed ? "Modifié" : "Créé") : (LABEL[status] ?? ""), tone: TONE[status] ?? "text-ink-2" }}>
          {(wait || (!off && ((card.href && !(plan && a.status === "executed")) || a.callId || card.next))) && (
            <div className="flex flex-wrap gap-2">
              {wait && <button type="button" disabled={pending} onClick={() => act("executed", async () => { const r = await approveCardAction(a.pendingActionId!); if (r.card) setCard(r.card); return r; })} className={main}>Valider</button>}
              {wait && <button type="button" disabled={pending} onClick={() => act("rejected", () => decide("reject"))} className={soft}>Refuser</button>}
              {status === "executed" && card.next && onAsk && <button type="button" onClick={() => onAsk(`${card.next!.ask} (${card.kind.toLowerCase()} « ${card.title} »)`)} className={main}>{card.next.label}</button>}
              {status === "executed" && card.href && (plan && a.status === "executed" ? null : pageHref(card.href) ? <button type="button" aria-expanded={here} onClick={() => setHere(!here)} className={soft}>{here ? "Refermer" : plan ? "Voir en 3D" : "Ouvrir ici"}</button> : <Link href={card.href} className={soft}>Ouvrir</Link>)}
              {status === "executed" && a.callId && <button type="button" disabled={pending} onClick={() => act("undone", () => undoAssistantAction(conversationId, a.callId!))} className={soft}>Annuler</button>}
            </div>
          )}
          {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
        </RecordCard>
        {here && card.href && <div className="mt-2">{plan ? <House id={plan} live /> : <Page href={card.href} title={card.title} live />}</div>}
      </li>
    );
  }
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
