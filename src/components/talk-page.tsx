"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { MessagesSquare, Plus, Send, SquarePen } from "lucide-react";
import Link from "@/components/link";
import type { ShownCard } from "@/lib/assistant-cards";
import { onAskAssistant, onVoiceTalkClosed, takeDemand, type Demand } from "@/lib/assistant";
import { euros } from "@/lib/format";
import { DEFAULT_STARTERS, TEAM_STARTERS, TrustFirst, type TrustProps } from "./chat-panel";
import { LINKED } from "./assistant-views";
import { ChatMessages, follow } from "./chat-messages";
import { Composer } from "./composer";
import { useAssistant } from "./use-assistant";
import { TalkButton } from "./voice-talk";

/** L'assistant en pleine page : une conversation, ses fiches, et le document en cours à droite sur grand écran. */
export function TalkPage({ name, company, talks, team, confidence }: { name: string; company: string; talks: { id: string; title: string; when: string }[]; team: boolean; confidence: TrustProps }) {
  const router = useRouter();
  const query = useSearchParams(), asked = query.get("c");
  // Demande écrite à la fin de l'inscription : posée dans le champ, jamais envoyée toute seule.
  const draft = query.get("demande")?.slice(0, 500) ?? "";
  const [chosen, setChosen] = useState(false);
  const [past, setPast] = useState(false);
  const mustChoose = !!confidence.groups.length && !confidence.trust && !chosen;
  const { msgs, conversationId, busy, loading, send, reset, load } = useAssistant({ path: "/assistant", page: false });
  const held = useRef<Demand | null>(null), list = useRef<HTMLDivElement>(null), opened = useRef<string | null>(null);

  const linked = query.get("ok"), failed = query.get("error");
  // Liaison refusée : dit une fois, effacé au message suivant.
  const [notice, setNotice] = useState<string | null>(failed?.slice(0, 200) ?? null);
  const ask = (d: Demand) => { setNotice(null); if (mustChoose) held.current = d; else void send(d); };
  const askNow = useRef(ask);
  useEffect(() => { askNow.current = ask; });

  // L'adresse dit quelle conversation est ouverte : elle se partage entre le menu, le bouton Retour et un rechargement.
  useEffect(() => {
    if (asked === opened.current) return;
    opened.current = asked;
    if (asked) void load(asked);
    else reset();
  }, [asked, load, reset]);
  // Fin d'une réponse : l'adresse suit, et la conversation apparaît dans le menu.
  const worked = useRef(false);
  useEffect(() => {
    if (busy) { worked.current = true; return; }
    if (!worked.current || !conversationId) return;
    worked.current = false;
    if (conversationId !== opened.current) {
      opened.current = conversationId;
      router.replace(`/assistant?c=${conversationId}`, { scroll: false });
    }
    router.refresh();
  }, [busy, conversationId, router]);
  // Conversation à voix haute terminée : on la relit ici.
  useEffect(() => onVoiceTalkClosed((id) => {
    opened.current = id;
    void load(id);
    router.replace(`/assistant?c=${id}`, { scroll: false });
    router.refresh();
  }), [load, router]);
  // Demande écrite sur l'accueil.
  useEffect(() => { const d = takeDemand(); if (d) askNow.current(d); }, []);
  // Question posée depuis une page affichée dans la conversation.
  useEffect(() => onAskAssistant((text) => askNow.current({ text, files: [] })), []);
  // Retour de Gmail, d'Outlook ou d'un autre service : la conversation rouverte, l'assistant reprend sa tâche. Seule une phrase fixe part, jamais un texte de l'adresse.
  const resumed = useRef(false);
  useEffect(() => {
    if ((!linked && !failed) || !conversationId || loading || resumed.current) return;
    resumed.current = true;
    router.replace(`/assistant?c=${conversationId}`, { scroll: false });
    if (linked) askNow.current({ text: LINKED, files: [] });
  }, [linked, failed, conversationId, loading, router]);
  useEffect(() => { if (msgs.length) follow(list.current, !!msgs.at(-1)?.views?.length); }, [msgs]);

  const doc = useMemo<ShownCard | null>(() => msgs.flatMap((m) => m.actions ?? []).findLast((a) => a.card?.lines && ["executed", "pending_approval"].includes(a.status))?.card ?? null, [msgs]);
  const empty = !msgs.length && !loading;

  return (
    <div className="talk-page">
      <div className="mb-2 flex items-center gap-2 md:hidden">
        <h1 className="flex-1 text-lg font-semibold">Assistant</h1>
        {talks.length > 0 && <button type="button" aria-expanded={past} onClick={() => setPast(!past)} className="press flex h-10 items-center gap-2 rounded-xl border border-line-2 bg-paper px-3 text-sm font-medium"><MessagesSquare size={17} aria-hidden />Conversations</button>}
        {!empty && <Link href="/assistant" aria-label="Nouvelle conversation" className="press flex h-10 w-10 items-center justify-center rounded-xl border border-line-2 bg-paper"><Plus size={19} aria-hidden /></Link>}
      </div>
      <div className="flex min-h-0 flex-1 gap-6">
        <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
          {past ? (
            <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
              {talks.map((t) => <li key={t.id}><Link href={`/assistant?c=${t.id}`} onClick={() => setPast(false)} className="press block py-3.5"><span className="block truncate font-medium">{t.title}</span><span className="text-sm text-ink-2">{t.when}</span></Link></li>)}
            </ul>
          ) : (
            <div ref={list} role="log" aria-live="polite" aria-label="Conversation avec l'assistant" tabIndex={0} className={`min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-0.5 pb-6 outline-none ${empty ? "flex flex-col [justify-content:safe_center]" : ""}`}>
              {loading && <p className="py-10 text-center text-ink-2">J&apos;ouvre la conversation…</p>}
              {mustChoose ? <TrustFirst groups={confidence.groups} onDone={() => { setChosen(true); if (held.current) void send(held.current); held.current = null; }} /> : empty && (
                <div className="text-center">
                  <h2 className="text-3xl font-semibold leading-tight sm:text-4xl">{name}, on fait quoi ?</h2>
                  <p className="mt-2 text-ink-2">Je crée, je remplis et j&apos;envoie. Vous gardez le dernier mot.</p>
                  <ul className="mx-auto mt-7 grid max-w-2xl gap-2.5 text-left sm:grid-cols-2">
                    {(team ? TEAM_STARTERS : DEFAULT_STARTERS).map((s) => <li key={s}><button type="button" onClick={() => ask({ text: s, files: [] })} className="press h-full w-full rounded-2xl border border-line-2 bg-paper px-4 py-3.5 text-left font-medium hover:bg-soft">{s}</button></li>)}
                  </ul>
                </div>
              )}
              <ChatMessages msgs={msgs} busy={busy} conversationId={conversationId} onAsk={(text) => ask({ text, files: [] })} />
            </div>
          )}
          {notice && <p role="alert" className="mb-2 rounded-xl border border-warn-line bg-warn-soft px-3.5 py-2.5 text-[15px]">Le compte n&apos;a pas pu être relié : {notice}. Vous pouvez réessayer avec le bouton ci-dessus.</p>}
          <Composer talk={<TalkButton conversationId={conversationId} />} big={empty} onSend={(d) => { setPast(false); ask(d); }} busy={busy || loading} blocked={mustChoose} draft={draft} autoFocus={!!draft || query.has("ecrire")} placeholder="Écrivez à l'assistant…" />
          <p className="mt-2 text-center text-xs text-muted">L&apos;assistant peut se tromper. Relisez avant d&apos;envoyer.</p>
        </div>
        {doc && <Sheet card={doc} company={company} onAsk={busy ? undefined : (text) => ask({ text, files: [] })} />}
      </div>
    </div>
  );
}

/** Le devis ou la facture tel qu'il vient d'être préparé, comme une feuille posée à côté. */
function Sheet({ card, company, onAsk }: { card: ShownCard; company: string; onAsk?: (text: string) => void }) {
  return (
    <aside aria-label={card.title} className="hidden w-[26rem] shrink-0 flex-col gap-3 xl:flex">
      <div className="doc-sheet min-h-0 flex-1 overflow-y-auto rounded-2xl p-6 text-sm">
        <div className="flex items-start justify-between gap-4 border-b border-[#0c0e1622] pb-4"><b className="text-base">{company}</b><span className="text-right font-semibold">{card.kind}<span className="block font-normal text-[#565c70]">{card.fields.find((f) => f.label === "Numéro")?.value ?? "Brouillon"}</span></span></div>
        <h2 className="mt-4 text-lg font-semibold leading-snug">{card.title}</h2>
        <table className="mt-4 w-full">
          <tbody className="divide-y divide-[#0c0e1614]">
            {card.lines!.map((l, i) => <tr key={i}><td className="py-2.5 pr-3 font-normal!">{l.label}<span className="block text-xs text-[#565c70]">{l.quantity}</span></td><td className="py-2.5 text-right align-top font-medium tabular-nums">{euros(l.totalCents)}</td></tr>)}
          </tbody>
        </table>
        {card.totalCents != null && <p className="mt-3 flex justify-between border-t-2 border-[#0c0e16] pt-3 text-lg font-bold"><span>Total HT</span><span className="tabular-nums">{euros(card.totalCents)}</span></p>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {card.href && <Link href={card.href} className="press flex h-12 items-center justify-center gap-2 rounded-xl border border-line-2 bg-paper font-semibold"><SquarePen size={17} aria-hidden />Modifier</Link>}
        {card.next && card.href && <button type="button" disabled={!onAsk} onClick={() => onAsk?.(`${card.next!.ask} (${card.kind.toLowerCase()} « ${card.title} »)`)} className="press flex h-12 items-center justify-center gap-2 rounded-xl bg-brand font-semibold text-brand-ink disabled:opacity-50"><Send size={17} aria-hidden />{card.next.label}</button>}
      </div>
    </aside>
  );
}
