"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowUp, Paperclip, Sparkles, X } from "lucide-react";
import { onAskAssistant, onOpenAssistant, openAssistant, pageStarters, readPage } from "@/lib/assistant";
import { VoiceButton } from "./voice-button";
import clsx from "clsx";

type Action = { status: string; tool: string; summary?: string; error?: string; pendingActionId?: string };
type Msg = { role: "user" | "assistant"; content: string; actions?: Action[] };

const LABEL: Record<string, string> = { executed: "Fait", pending_approval: "À valider", proposed: "Proposé", error: "Échec" };

/** Chatbot accessible depuis toutes les pages ; garde le contexte de la page ouverte. */
/** Salariés : pas de questions sur l'argent ou les absences des autres. */
const TEAM_STARTERS = ["Quelles sont mes tâches aujourd'hui ?", "Signale un problème sur mon chantier.", "Il me manque du matériel, prépare la demande."];
const DEFAULT_STARTERS = ["Quels sont mes chantiers en retard ?", "Paul est absent demain, réorganise les équipes.", "Combien ai-je gagné ce mois-ci ?"];

export function ChatPanel({ inline = false, intro, team = false, starters }: { inline?: boolean; intro?: string; team?: boolean; starters?: string[] }) {
  const [open, setOpen] = useState(inline);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [attached, setAttached] = useState<{ id: string; name: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<Element | null>(null);
  const path = usePathname();
  const router = useRouter();
  const suggestions = starters ?? (inline ? null : pageStarters(path)) ?? (team ? TEAM_STARTERS : DEFAULT_STARTERS);
  const end = useRef<HTMLDivElement>(null);
  // Les navigateurs récents renvoient une promesse depuis scrollIntoView : l'effet ne doit rien renvoyer.
  // Seule la liste des messages défile : l'assistant intégré à une page ne doit pas déplacer la page à l'ouverture.
  useEffect(() => {
    const list = end.current?.parentElement;
    list?.scrollTo({ top: list.scrollHeight });
  }, [msgs, busy]);

  // Clavier : le focus entre dans le panneau à l'ouverture et revient sur le bouton à la fermeture.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (inline || wasOpen.current === open) return;
    wasOpen.current = open;
    if (open) field.current?.focus();
    else if (opener.current instanceof HTMLElement) opener.current.focus();
  }, [open, inline]);

  // Barre de l'accueil : la question ouvre le panneau et part tout de suite.
  const ask = useRef<(text: string) => void>(() => {});
  useEffect(() => {
    ask.current = (text) => {
      setOpen(true);
      if (busy) setInput(text);
      else void send(undefined, text);
    };
  });
  useEffect(() => (inline ? undefined : onAskAssistant((t) => ask.current(t))), [inline]);
  useEffect(() => (inline ? undefined : onOpenAssistant(() => {
    opener.current = document.activeElement;
    setOpen(true);
  })), [inline]);

  async function send(e?: React.FormEvent, direct?: string) {
    e?.preventDefault();
    const typed = (direct ?? input).trim();
    if ((!typed && !attached.length) || busy || uploading) return;
    // Les pièces jointes sont désignées par leur identifiant : l'assistant les ouvre avec view_document.
    const message = [typed || "Analyse la pièce jointe.", ...attached.map((a) => `[Pièce jointe : ${a.name}, document ${a.id}]`)].join("\n");
    if (direct === undefined) setInput("");
    setAttached([]);
    setMsgs((m) => [...m, { role: "user", content: [typed, ...attached.map((a) => `📎 ${a.name}`)].filter(Boolean).join("\n") }]);
    setBusy(true);
    try {
      const siteId = path.match(/^\/sites\/([0-9a-f-]{36})/)?.[1];
      const res = await fetch("/api/ai/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId, message, path, siteId, page: inline ? undefined : readPage(path) }) });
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

  async function attach(file: File) {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const siteId = path.match(/^\/sites\/([0-9a-f-]{36})/)?.[1];
      if (siteId) fd.append("siteId", siteId);
      const res = await fetch("/api/ai/attach", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Envoi impossible");
      setAttached((a) => [...a, { id: data.id, name: data.name }]);
    } catch (err) {
      setMsgs((m) => [...m, { role: "assistant", content: `⚠ ${err instanceof Error ? err.message : "Envoi impossible"}` }]);
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const panel = (
    <div className={clsx("flex flex-col bg-paper", inline ? "card h-[calc(100dvh-10rem)] overflow-hidden" : "h-full")}>
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles size={16} className="text-accent" aria-hidden /> Assistant BTP IA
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
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4" role="log" aria-live="polite" aria-label="Conversation avec l'assistant" tabIndex={0}>
        {!msgs.length && (
          <div className="space-y-2 text-sm text-muted">
            <p>{intro ?? (inline || path === "/" ? "Donnez une consigne en français, je l'exécute dans les bons modules." : "Je vois la page que vous avez ouverte. Dites « ce devis », « ce chantier » ou « ici », je comprends de quoi vous parlez.")}</p>
            {suggestions.map((s) => (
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
        {(attached.length > 0 || uploading) && (
          <ul className="mb-2 flex flex-wrap gap-1.5 text-xs" aria-label="Pièces jointes">
            {attached.map((a) => (
              <li key={a.id} className="flex items-center gap-1 rounded-full border border-line bg-soft px-2 py-0.5">
                <Paperclip size={12} aria-hidden /> {a.name}
                <button type="button" onClick={() => setAttached((x) => x.filter((y) => y.id !== a.id))} aria-label={`Retirer ${a.name}`} className="ml-0.5 text-muted hover:text-ink"><X size={12} /></button>
              </li>
            ))}
            {uploading && <li className="text-muted">Envoi du fichier…</li>}
          </ul>
        )}
        <div className="flex items-end gap-2 rounded-xl border border-line px-3 py-2 focus-within:border-accent">
          <input ref={fileInput} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => e.target.files?.[0] && void attach(e.target.files[0])} aria-hidden tabIndex={-1} />
          <button type="button" onClick={() => fileInput.current?.click()} disabled={busy || uploading} aria-label="Joindre une photo ou un PDF" title="Joindre une photo, un plan ou un document PDF" className="press rounded-lg p-1.5 text-ink-2 hover:bg-soft disabled:opacity-40">
            <Paperclip size={16} />
          </button>
          <textarea
            ref={field}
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
          <VoiceButton disabled={busy} onText={(t) => setInput((v) => (v ? `${v} ${t}` : t))} />
          <button type="submit" disabled={busy || uploading || (!input.trim() && !attached.length)} aria-label="Envoyer" className="press rounded-lg bg-ink p-1.5 text-white disabled:opacity-40">
            <ArrowUp size={16} />
          </button>
        </div>
      </form>
    </div>
  );

  if (inline) return panel;
  if (hasOwnAssistant(path) || !open) return null;
  return <div role="dialog" aria-label="Assistant BTP IA" onKeyDown={(e) => e.key === "Escape" && setOpen(false)} className="fixed inset-y-0 right-0 z-40 w-full border-l border-line shadow-2xl sm:w-[420px]">{panel}</div>;
}

/** Ces pages affichent déjà l'assistant : pas de second bouton. */
const hasOwnAssistant = (path: string) => path === "/assistant" || path === "/setup";

/** Bouton placé dans le menu (ordinateur) ou l'en-tête (téléphone) : il ne recouvre jamais la page. */
export function AssistantButton({ className, label = "Assistant" }: { className?: string; label?: string }) {
  if (hasOwnAssistant(usePathname())) return null;
  return (
    <button onClick={openAssistant} aria-label="Ouvrir l'assistant" className={clsx("press flex items-center justify-center gap-2 rounded-lg bg-ink px-3 py-2 text-sm font-medium text-white", className)}>
      <Sparkles size={16} aria-hidden /> {label}
    </button>
  );
}
