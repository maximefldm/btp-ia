"use client";
import { Check, CircleAlert, LoaderCircle, Paperclip, PencilLine, Sparkles } from "lucide-react";
import clsx from "clsx";
import { reportContentAction } from "@/app/_actions/support";
import { isNative } from "@/lib/native";
import { ActionForm } from "./action-form";
import { AssistantActions } from "./assistant-actions";
import { AssistantViews } from "./assistant-views";
import type { ChatView } from "@/lib/assistant-views";
import { Markdown } from "./markdown";
import type { Msg, Step } from "./use-assistant";

/** Suit la conversation. Une réponse avec un bouton, une maquette ou une page se lit depuis son début, pas depuis le bas. */
export function follow(box: HTMLElement | null, fromStart: boolean) {
  if (!box) return;
  const asked = fromStart ? [...box.querySelectorAll<HTMLElement>("[data-asked]")].at(-1) ?? null : null;
  box.scrollTo({ top: asked ? box.scrollTop + asked.getBoundingClientRect().top - box.getBoundingClientRect().top - 4 : fromStart ? 0 : box.scrollHeight });
}

const sameThing = (a: ChatView, b: ChatView) => a.kind === b.kind && (a.kind === "house" ? a.id === (b as typeof a).id : a.kind === "page" && a.href.split("?")[0] === (b as typeof a).href.split("?")[0]);

/** Le fil de la conversation : les demandes à droite, le travail et les réponses de l'assistant en pleine largeur. */
export function ChatMessages({ msgs, busy, conversationId, onAsk, onShow }: { /** Referme l'assistant pour montrer la page remplie. */ onShow?: () => void; msgs: Msg[]; busy: boolean; conversationId: string | null; onAsk: (text: string) => void }) {
  const lastAnswer = msgs.findLastIndex((m) => m.role === "assistant");
  return (
    <>
      {msgs.map((m, i) => {
        const live = busy && i === msgs.length - 1;
        if (m.role === "user")
          return (
            <div key={i} data-asked className="ml-auto w-fit max-w-[88%] rounded-3xl rounded-br-lg bg-brand px-4 py-2.5 text-[15px] leading-relaxed text-brand-ink">
              {m.files?.map((f) => <span key={f} className="mb-1 mr-1.5 inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-2 py-0.5 text-sm"><Paperclip size={13} aria-hidden />{f}</span>)}
              {m.content && <div className="whitespace-pre-wrap">{m.content}</div>}
            </div>
          );
        return (
          <div key={i} className="flex gap-3">
            <span aria-hidden className="brand-fill mt-0.5 hidden h-8 w-8 shrink-0 items-center justify-center rounded-[10px] sm:flex"><Sparkles size={16} /></span>
            <div className="min-w-0 flex-1 space-y-3 text-[15px] leading-relaxed">
              {!!m.steps?.length && <Steps steps={m.steps} live={live} />}
              {live && !m.content && !m.steps?.some((s) => s.state === "run") && <p className="flex items-center gap-2 text-ink-2"><LoaderCircle size={17} className="animate-spin text-accent" aria-hidden />{m.steps?.length ? "Je prépare la réponse…" : "Je réfléchis…"}</p>}
              {m.error ? <p role="alert" className="flex items-start gap-2 rounded-xl border border-danger-line bg-danger-soft px-3.5 py-2.5"><CircleAlert size={18} className="mt-0.5 shrink-0 text-danger" aria-hidden />{m.content}</p> : m.content && <Markdown text={m.content} />}
              {!!m.filled && <p className="flex items-center gap-2 rounded-xl border border-accent-line bg-accent-soft px-3.5 py-2.5 font-medium"><PencilLine size={17} className="shrink-0 text-accent" aria-hidden />{m.filled} champ{m.filled > 1 ? "s remplis" : " rempli"} sur la page. Relisez, puis enregistrez.</p>}
              {!!m.filled && onShow && <button type="button" onClick={onShow} className="press h-12 w-full rounded-xl bg-brand font-semibold text-brand-ink min-[75rem]:hidden">Voir le formulaire</button>}
              {m.filled === 0 && <p className="text-sm text-ink-2">Je n&apos;ai pas trouvé ces champs sur la page ouverte.</p>}
              {m.actions?.length && conversationId ? <AssistantActions actions={m.actions} conversationId={conversationId} onAsk={busy ? undefined : onAsk} /> : null}
              {/* La même maison ou la même page, montrée de nouveau plus bas, ne reste qu'à sa dernière place. */}
              {!!m.views?.length && <AssistantViews views={m.views} conversationId={conversationId} live={i === lastAnswer} old={(v) => msgs.slice(i + 1).some((x) => x.views?.some((w) => sameThing(v, w)))} onAsk={busy ? undefined : onAsk} />}
              {!live && !m.error && m.content && isNative() && (
                <ActionForm action={reportContentAction} hideSubmit className="[&>div]:mt-0">
                  <input type="hidden" name="kind" value="ai" /><input type="hidden" name="text" value={m.content.slice(0, 4000)} />
                  <button className="text-xs text-muted hover:underline">Signaler cette réponse</button>
                </ActionForm>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** Étapes : visibles pendant le travail, repliées une fois la réponse donnée. */
function Steps({ steps, live }: { steps: Step[]; live: boolean }) {
  // La même recherche faite trois fois ne s'affiche qu'une fois.
  const list = steps.filter((s, i) => steps.findLastIndex((x) => x.label === s.label) === i);
  const rows = (
    <ul className="space-y-1.5">
      {list.map((s) => (
        <li key={s.id} className={clsx("flex items-center gap-2.5 text-sm", s.state === "run" ? "font-medium text-ink" : "text-ink-2")}>
          {s.state === "run" ? <LoaderCircle size={16} className="shrink-0 animate-spin text-accent" aria-hidden /> : s.state === "ok" ? <Check size={16} className="shrink-0 text-ok" aria-hidden /> : <CircleAlert size={16} className="shrink-0 text-warn" aria-hidden />}
          <span className="min-w-0">{s.label}{s.state === "error" && <span className="text-warn"> : pas abouti</span>}</span>
        </li>
      ))}
    </ul>
  );
  if (live) return rows;
  return <details className="text-sm"><summary className="w-fit cursor-pointer text-ink-2 hover:text-ink">{list.length} étape{list.length > 1 ? "s" : ""}</summary><div className="mt-2">{rows}</div></details>;
}
