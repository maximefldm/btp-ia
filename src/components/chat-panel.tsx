"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Maximize2, Plus, Sparkles, X } from "lucide-react";
import { keepDemand, onAskAssistant, onOpenAssistant, onVoiceTalkClosed, pageStarters, type Demand } from "@/lib/assistant";
import { AssistantTrustForm } from "./assistant-trust";
import { ChatMessages, follow } from "./chat-messages";
import { Composer } from "./composer";
import { useAssistant } from "./use-assistant";
import { TalkButton } from "./voice-talk";
import type { AssistantTrust, TrustKey } from "@/lib/assistant-trust";
import clsx from "clsx";

/** Réglage de confiance : `trust` absent = première ouverture, la personne choisit d'abord. */
export type TrustProps = { groups: TrustKey[]; trust?: AssistantTrust };

/** Salariés : pas de questions sur l'argent ou les absences des autres. */
export const TEAM_STARTERS = ["Quelles sont mes tâches aujourd'hui ?", "Signale un problème sur mon chantier.", "Il me manque du matériel, prépare la demande."];
export const DEFAULT_STARTERS = ["Prépare un devis pour un client.", "Quels sont mes chantiers en retard ?", "Qui me doit de l'argent ?", "Paul est absent demain, réorganise les équipes."];

/** Première ouverture : ce que l'assistant peut faire seul, avant toute demande. */
export function TrustFirst({ groups, onDone }: { groups: TrustKey[]; onDone: () => void }) {
  return (
    <div>
      <h2 className="mb-1 text-lg font-semibold">Que peut-il faire seul ?</h2>
      <p className="mb-3 text-sm text-ink-2">Vous pourrez changer d&apos;avis dans Paramètres, Mon assistant.</p>
      <AssistantTrustForm groups={groups} submit="C'est parti" onSaved={onDone} />
    </div>
  );
}

/** L'assistant à côté de la page ouverte : il la voit, et peut en remplir le formulaire. `inline` : posé dans une page. */
export function ChatPanel({ inline = false, intro, team = false, starters, confidence }: { inline?: boolean; intro?: string; team?: boolean; starters?: string[]; confidence?: TrustProps }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(inline);
  const [chosen, setChosen] = useState(false);
  const mustChoose = !!confidence?.groups.length && !confidence.trust && !chosen;
  const { msgs, conversationId, busy, send, reset, load } = useAssistant({ path, page: !inline });
  const field = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<Element | null>(null);
  const held = useRef<Demand | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const suggestions = starters ?? (inline ? null : pageStarters(path)) ?? (team ? TEAM_STARTERS : DEFAULT_STARTERS);

  // Seule la liste des messages défile, jamais la page.
  useEffect(() => { if (msgs.length) follow(list.current, !!msgs.at(-1)?.views?.length); }, [msgs]);

  // Clavier : le focus entre dans le panneau à l'ouverture et revient sur le bouton à la fermeture.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (inline || wasOpen.current === open) return;
    wasOpen.current = open;
    if (open) field.current?.focus();
    else if (opener.current instanceof HTMLElement) opener.current.focus();
  }, [open, inline]);

  const ask = useCallback((d: Demand) => {
    if (mustChoose) held.current = d;
    else void send(d);
  }, [mustChoose, send]);
  useEffect(() => (inline ? undefined : onAskAssistant((text) => {
    // La conversation en pleine page reçoit elle-même la demande.
    if (path === "/assistant") return;
    // Depuis l'accueil, la conversation prend toute la page : il n'y a rien à garder à côté.
    if (path === "/") { keepDemand({ text, files: [] }); router.push("/assistant"); return; }
    setOpen(true);
    ask({ text, files: [] });
  })), [inline, path, router, ask]);
  useEffect(() => (inline ? undefined : onOpenAssistant(() => {
    if (path === "/") return router.push("/assistant?ecrire=1");
    opener.current = document.activeElement;
    setOpen(true);
  })), [inline, path, router]);

  // Conversation à voix haute terminée : elle se relit et continue ici, ou en pleine page là où ce panneau n'existe pas.
  useEffect(() => (inline ? undefined : onVoiceTalkClosed((id, write) => {
    if (hasOwnAssistant(path)) { if (write && path !== "/assistant") router.push(`/assistant?c=${id}`); return; }
    void load(id);
    if (write) setOpen(true);
  })), [inline, path, router, load]);

  const tool = "press flex h-9 w-9 items-center justify-center rounded-lg text-ink-2 hover:bg-soft";
  const panel = (
    <div className={clsx("flex flex-col bg-canvas", inline ? "card h-[calc(100dvh-16.5rem-var(--safe-top,0px)-var(--safe-bottom,0px))] min-h-80 overflow-hidden md:h-[calc(100dvh-13.5rem)]" : "h-full")}>
      <div className="flex items-center gap-1 border-b border-line py-2 pl-4 pr-2">
        <span className="flex flex-1 items-center gap-2.5 font-semibold"><span aria-hidden className="brand-fill flex h-8 w-8 items-center justify-center rounded-[10px]"><Sparkles size={16} /></span>Assistant</span>
        {msgs.length > 0 && <button type="button" onClick={reset} aria-label="Nouvelle conversation" title="Nouvelle conversation" className={tool}><Plus size={19} aria-hidden /></button>}
        {!inline && <button type="button" onClick={() => { setOpen(false); router.push(conversationId ? `/assistant?c=${conversationId}` : "/assistant"); }} aria-label="Ouvrir en grand" title="Ouvrir en grand" className={tool}><Maximize2 size={17} aria-hidden /></button>}
        {!inline && <button type="button" onClick={() => setOpen(false)} aria-label="Fermer l'assistant" className={tool}><X size={20} /></button>}
      </div>
      <div ref={list} className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4" role="log" aria-live="polite" aria-label="Conversation avec l'assistant" tabIndex={0}>
        {mustChoose ? <TrustFirst groups={confidence!.groups} onDone={() => { setChosen(true); if (held.current) void send(held.current); held.current = null; }} /> : !msgs.length && (
          <div className="space-y-2.5">
            <p className="mb-4 text-[15px]">{intro ?? "Je vois la page que vous avez ouverte. Je peux l'expliquer, la remplir ou agir à votre place."}</p>
            {suggestions.map((s) => <button key={s} type="button" onClick={() => ask({ text: s, files: [] })} className="press block w-full rounded-xl border border-line-2 bg-paper px-4 py-3 text-left text-[15px] font-medium hover:bg-soft">{s}</button>)}
          </div>
        )}
        <ChatMessages onShow={inline ? undefined : () => setOpen(false)} msgs={msgs} busy={busy} conversationId={conversationId} onAsk={(text) => ask({ text, files: [] })} />
      </div>
      <div className="p-3"><Composer talk={<TalkButton conversationId={conversationId} />} onSend={ask} busy={busy} blocked={mustChoose} field={field} siteId={path.match(/^\/sites\/([0-9a-f-]{36})/)?.[1]} placeholder="Écrivez à l'assistant…" /></div>
    </div>
  );

  if (inline) return panel;
  if (hasOwnAssistant(path) || !open) return null;
  return <div role="dialog" aria-label="Assistant BTP IA" onKeyDown={(e) => e.key === "Escape" && setOpen(false)} className="assistant-side fixed inset-y-0 right-0 z-40 w-full border-l border-line bg-canvas pb-[var(--safe-bottom)] pt-[var(--safe-top)] shadow-2xl sm:w-[460px]">{panel}</div>;
}

/** Ces pages affichent déjà l'assistant : pas de second bouton. */
export const hasOwnAssistant = (path: string) => path === "/" || path === "/assistant" || path === "/setup" || path === "/decouvrir";
