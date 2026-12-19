"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowUp, Sparkles, X } from "lucide-react";
import clsx from "clsx";

type Action = { status: string; tool: string; summary?: string; error?: string; pendingActionId?: string };
type Msg = { role: "user" | "assistant"; content: string; actions?: Action[] };

const LABEL: Record<string, string> = { executed: "Fait", pending_approval: "À valider", proposed: "Proposé", error: "Échec" };

/** Chatbot accessible depuis toutes les pages ; garde le contexte de la page ouverte. */
const DEFAULT_STARTERS = ["Quels sont mes chantiers en retard ?", "Paul est absent demain, réorganise les équipes.", "Combien ai-je gagné ce mois-ci ?"];

export function ChatPanel({ inline = false, intro, starters = DEFAULT_STARTERS }: { inline?: boolean; intro?: string; starters?: string[] }) {
  const [open, setOpen] = useState(inline);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const end = useRef<HTMLDivElement>(null);
  // Les navigateurs récents renvoient une promesse depuis scrollIntoView : l'effet ne doit rien renvoyer.
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, busy]);

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const message = input.trim();
    if (!message || busy) return;
    setInput("");
    setMsgs((m) => [...m, { role: "user", content: message }]);
    setBusy(true);
    try {
      const siteId = path.match(/^\/sites\/([0-9a-f-]{36})/)?.[1];
      const res = await fetch("/api/ai/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId, message, path, siteId }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Erreur");
      setConversationId(data.conversationId);
      const actions: Action[] = (data.actions ?? []).filter((a: Action) => a.status !== "executed" || !a.tool.startsWith("search_") && !a.tool.startsWith("get_") && !a.tool.startsWith("list_"));
      setMsgs((m) => [...m, { role: "assistant", content: data.reply || "(pas de réponse)", actions }]);
      if (actions.length) router.refresh();
    } catch (err) {
      setMsgs((m) => [...m, { role: "assistant", content: `⚠ ${err instanceof Error ? err.message : "Erreur"}` }]);
    } finally {
      setBusy(false);
    }
  }

  const panel = (
    <div className={clsx("flex flex-col bg-paper", inline ? "h-[calc(100vh-10rem)] rounded-[var(--radius-card)] border border-line" : "h-full")}>
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles size={16} /> Assistant BTP Pro
        </div>
        <div className="flex items-center gap-2">
          {msgs.length > 0 && (
            <button className="text-xs text-muted hover:text-ink" onClick={() => (setMsgs([]), setConversationId(null))}>
              Nouvelle conversation
            </button>
          )}
          {!inline && (
            <button onClick={() => setOpen(false)} aria-label="Fermer l'assistant" className="press rounded-md p-1">
              <X size={18} />
            </button>
          )}
        </div>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {!msgs.length && (
          <div className="space-y-2 text-sm text-muted">
            <p>{intro ?? "Donnez une consigne en français, je l'exécute dans les bons modules."}</p>
            {starters.map((s) => (
              <button key={s} onClick={() => setInput(s)} className="press block w-full rounded-lg border border-line px-3 py-2 text-left text-ink-2 hover:bg-soft">
                {s}
              </button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={clsx("max-w-[92%] text-sm", m.role === "user" ? "ml-auto rounded-2xl rounded-br-md bg-ink px-3.5 py-2 text-white" : "")}>
            <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
            {m.actions?.length ? (
              <ul className="mt-2 space-y-1">
                {m.actions.map((a, j) => (
                  <li key={j} className="flex items-center gap-2 rounded-md bg-soft px-2 py-1 text-xs">
                    <span className={clsx("font-medium", a.status === "executed" && "text-ok", a.status === "error" && "text-danger", a.status === "pending_approval" && "text-warn")}>{LABEL[a.status] ?? a.status}</span>
                    <span className="text-ink-2">{a.summary ?? a.error ?? a.tool}</span>
                    {a.status === "pending_approval" && (
                      <Link href="/" className="ml-auto text-accent">
                        Valider
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ))}
        {busy && <div className="text-sm text-muted">L&apos;assistant travaille…</div>}
        <div ref={end} />
      </div>
      <form onSubmit={send} className="border-t border-line p-3">
        <div className="flex items-end gap-2 rounded-xl border border-line px-3 py-2 focus-within:border-accent">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) send(e);
            }}
            rows={1}
            placeholder="Ex. Crée un chantier pour M. Bernard…"
            className="max-h-40 flex-1 resize-none bg-transparent text-sm outline-none"
            aria-label="Message à l'assistant"
          />
          <button type="submit" disabled={busy || !input.trim()} aria-label="Envoyer" className="press rounded-lg bg-ink p-1.5 text-white disabled:opacity-40">
            <ArrowUp size={16} />
          </button>
        </div>
      </form>
    </div>
  );

  if (inline) return panel;
  return (
    <>
      {!open && (
        <button onClick={() => setOpen(true)} className="press fixed bottom-5 right-5 z-30 flex items-center gap-2 rounded-full bg-ink px-4 py-3 text-sm font-medium text-white shadow-lg" aria-label="Ouvrir l'assistant">
          <Sparkles size={16} /> Assistant
        </button>
      )}
      {open && <div className="fixed inset-y-0 right-0 z-40 w-full border-l border-line shadow-2xl sm:w-[420px]">{panel}</div>}
    </>
  );
}
