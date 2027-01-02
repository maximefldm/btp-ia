"use client";
import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { fillForm, readPage, type Demand } from "@/lib/assistant";
import type { ChatView } from "@/lib/assistant-views";
import type { AssistantAction } from "./assistant-actions";

export type Step = { id: string; label: string; state: "run" | "ok" | "error" };
export type Msg = { role: "user" | "assistant"; content: string; files?: string[]; actions?: AssistantAction[]; views?: ChatView[]; steps?: Step[]; filled?: number; error?: boolean };

const FILE = /^\[Pièce jointe : (.+), document [0-9a-f-]{36}\]$/;
/** Message enregistré : les pièces jointes redeviennent des étiquettes. */
export function splitFiles(content: string) {
  const rows = content.split("\n");
  return { content: rows.filter((r) => !FILE.test(r)).join("\n"), files: rows.flatMap((r) => r.match(FILE)?.[1] ?? []) };
}

/** Conversation avec l'assistant, partagée par le panneau de côté et la page de conversation. */
export function useAssistant({ path, page }: { path: string; /** Joindre ce que la personne a sous les yeux. */ page: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [conversationId, setId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const going = useRef(false), current = useRef(0);
  const router = useRouter();

  const send = useCallback(async ({ text, files }: Demand) => {
    if (going.current || (!text.trim() && !files.length)) return;
    going.current = true;
    const turn = current.current;
    // Une réponse encore en route pour une conversation quittée n'écrit pas dans la nouvelle.
    const last = (fn: (m: Msg) => Msg) => { if (turn === current.current) setMsgs((all) => all.map((m, i) => (i === all.length - 1 ? fn(m) : m))); };
    const message = [text.trim() || "Analyse la pièce jointe.", ...files.map((a) => `[Pièce jointe : ${a.name}, document ${a.id}]`)].join("\n");
    setMsgs((m) => [...m, { role: "user", content: text.trim(), files: files.map((f) => f.name) }, { role: "assistant", content: "", steps: [] }]);
    setBusy(true);
    const finish = (d: { conversationId: string; reply: string; actions?: AssistantAction[]; fill?: { label: string; value: string }[]; views?: ChatView[] }) => {
      const filled = d.fill?.length ? fillForm(path, d.fill) : undefined;
      last((m) => ({ ...m, content: d.reply || m.content || (d.actions?.length ? "C'est fait." : "Je n'ai pas de réponse. Reformulez votre demande."), actions: d.actions ?? [], views: d.views, filled }));
      if (turn === current.current) setId(d.conversationId);
      if (page && d.actions?.length) router.refresh();
    };
    try {
      const siteId = path.match(/^\/sites\/([0-9a-f-]{36})/)?.[1];
      const res = await fetch("/api/ai/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId, message, path, siteId, page: page ? readPage(path) : undefined, stream: true }) });
      if (!res.ok || !res.body || !res.headers.get("content-type")?.includes("ndjson")) throw new Error((await res.json().catch(() => ({}))).error ?? "La demande n'est pas partie. Réessayez.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "", ended = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const rows = (rest + value).split("\n");
        rest = rows.pop()!;
        for (const r of rows) {
          const e = JSON.parse(r);
          if (e.t === "text") last((m) => ({ ...m, content: m.content + e.d }));
          else if (e.t === "turn") last((m) => ({ ...m, content: "" }));
          else if (e.t === "step") last((m) => ({ ...m, steps: m.steps?.some((s) => s.id === e.id) ? m.steps.map((s) => (s.id === e.id ? { ...s, state: e.state } : s)) : [...(m.steps ?? []), { id: e.id, label: e.label, state: e.state }] }));
          else if (e.t === "start") { if (turn === current.current) setId(e.conversationId); }
          else if (e.t === "error") throw new Error(e.error);
          else if (e.t === "done") { ended = true; finish(e); }
        }
      }
      if (!ended) throw new Error("La réponse a été coupée. Rouvrez la conversation dans un instant pour lire la suite.");
    } catch (err) {
      const text = err instanceof TypeError ? "Pas de réseau. Votre demande n'est pas partie." : err instanceof Error ? err.message : "Erreur";
      last((m) => ({ ...m, content: text, error: true }));
    } finally {
      going.current = false;
      if (turn === current.current) setBusy(false);
    }
  }, [conversationId, path, page, router]);

  const reset = useCallback(() => { current.current++; going.current = false; setMsgs([]); setId(null); setBusy(false); setLoading(false); }, []);

  const load = useCallback(async (id: string) => {
    reset();
    const turn = current.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/ai/conversations/${id}`);
      const data = await res.json();
      if (turn !== current.current) return;
      if (!res.ok) throw new Error(data.error);
      setMsgs((data.messages as Msg[]).map((m) => ({ ...m, ...splitFiles(m.content) })));
      setId(id);
    } catch {
      if (turn === current.current) setMsgs([{ role: "assistant", content: "Cette conversation ne s'ouvre pas. Commencez-en une nouvelle.", error: true }]);
    } finally {
      if (turn === current.current) setLoading(false);
    }
  }, [reset]);

  return { msgs, conversationId, busy, loading, send, reset, load };
}
