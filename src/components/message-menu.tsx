"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import clsx from "clsx";
import { ChevronLeft, Copy, Flag, Info, Plus, Reply, Trash2 } from "lucide-react";
import { dayFr, hourFr, REACTIONS } from "@/lib/messages";
import { Emoji } from "./emoji";
import { EmojiPicker } from "./emoji-picker";
import { MessageBubble, type Shown } from "./message-bubble";

export interface MenuTarget { m: Shown; first: boolean; rect: DOMRect; view?: "info" }
interface Props {
  at: MenuTarget; group: boolean; canWrite: boolean; canRemove: boolean; canReport: boolean;
  onClose: () => void; onReact: (emoji: string) => void; onReply: () => void; onCopy: () => void; onReport: () => void; onRemove: () => void;
}
const noop = () => {};
const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Menu d'un message : la conversation s'efface, le message reste à sa place entre la barre de réactions et les actions. */
export function MessageMenu({ at, group, canWrite, canRemove, canReport, onClose, onReact, onReply, onCopy, onReport, onRemove }: Props) {
  const { m, rect } = at;
  const dialog = useRef<HTMLDialogElement>(null), area = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<"actions" | "info" | "remove" | "emojis">(at.view ?? "actions");
  const [place, setPlace] = useState<{ top: number; max: number } | null>(null);

  useIso(() => { dialog.current!.showModal(); dialog.current!.focus(); }, []);
  // Le message garde sa hauteur à l'écran ; il ne bouge que si le menu n'a pas la place, et un très long message est coupé.
  useIso(() => {
    const fit = () => {
      if (view === "emojis") return;
      const a = area.current!.getBoundingClientRect(), over = bar.current ? bar.current.offsetHeight + 8 : 0, under = card.current!.offsetHeight + 8;
      const max = Math.max(72, a.height - 24 - over - under), h = Math.min(rect.height, max);
      setPlace({ top: Math.max(12, Math.min(rect.top - a.top - over, a.height - 12 - over - h - under)), max });
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [view, rect]);

  const shade = "border border-line-2 bg-paper shadow-2xl";
  const mineReaction = m.reactions.find((r) => r.mine)?.emoji;
  const people = m.reactions.flatMap((r) => r.names.map((name) => ({ name, emoji: r.emoji }))).sort((a, b) => Number(b.name === "Vous") - Number(a.name === "Vous"));
  return (
    <dialog ref={dialog} tabIndex={-1} aria-label="Actions sur le message" onClose={onClose}
      onClick={(e) => { if (!(e.target as HTMLElement).closest("[data-panel]")) dialog.current?.close(); }}
      onContextMenu={(e) => e.preventDefault()}
      className="m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-transparent p-0 text-ink outline-none backdrop:bg-black/50 backdrop:backdrop-blur-md md:backdrop:bg-black/45 md:backdrop:backdrop-blur-[3px]">
      <div ref={area} className="absolute inset-x-0 bottom-[var(--safe-bottom,0px)] top-[var(--safe-top,0px)]">
        {view === "emojis" ? (
          <div data-panel className={clsx("absolute inset-x-0 bottom-0 flex h-[62%] rounded-t-3xl md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:h-[28rem] md:max-h-[90%] md:w-96 md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl", shade)}>
            <EmojiPicker onPick={onReact} className="w-full pt-1" />
          </div>
        ) : (
          <div className={clsx("absolute flex flex-col gap-2", m.mine ? "items-end" : "items-start", !place && "invisible")} style={{ top: place?.top ?? 0, ...(m.mine ? { right: `calc(100% - ${rect.right}px)` } : { left: rect.left }) }}>
            {canWrite && view === "actions" && (
              <div ref={bar} data-panel role="group" aria-label="Réagir" className={clsx("flex items-center gap-0.5 rounded-full p-1.5", shade)}>
                {REACTIONS.map((e) => <button key={e} type="button" aria-pressed={mineReaction === e} aria-label={`Réagir ${e}`} onClick={() => onReact(e)} className={clsx("press flex h-10 w-10 items-center justify-center rounded-full text-[1.7rem] leading-none", mineReaction === e ? "bg-accent-soft" : "hover:bg-soft")}><Emoji e={e} /></button>)}
                <button type="button" onClick={() => setView("emojis")} aria-label="Autres emojis" title="Autres emojis" className="press ml-0.5 flex h-10 w-10 items-center justify-center rounded-full bg-soft text-ink-2"><Plus size={21} aria-hidden /></button>
              </div>
            )}
            <div inert className={clsx("pointer-events-none", place && rect.height > place.max && "overflow-hidden rounded-2xl")} style={{ width: Math.ceil(rect.width) + 1, maxHeight: place?.max }}>
              <MessageBubble m={m} first={at.first} group={group} onPhoto={noop} onQuote={noop} />
            </div>
            <div ref={card} data-panel className={clsx("w-64 overflow-hidden rounded-2xl", shade)}>
              {view === "actions" && (
                <div className="divide-y divide-line">
                  {canWrite && <Item icon={Reply} onClick={onReply}>Répondre</Item>}
                  {m.body && <Item icon={Copy} onClick={onCopy}>Copier</Item>}
                  {(m.mine || people.length > 0) && <Item icon={Info} onClick={() => setView("info")}>Infos</Item>}
                  {canReport && <Item icon={Flag} onClick={onReport}>Signaler</Item>}
                  {canRemove && <Item danger icon={Trash2} onClick={() => setView("remove")}>Supprimer</Item>}
                </div>
              )}
              {view === "remove" && (
                <div className="divide-y divide-line text-center">
                  <p className="px-4 py-3.5 text-sm text-ink-2">Supprimer ce message pour tout le monde ?</p>
                  <button type="button" onClick={onRemove} className="block min-h-12 w-full font-semibold text-danger hover:bg-soft">Supprimer</button>
                  <button type="button" autoFocus onClick={() => setView("actions")} className="block min-h-12 w-full hover:bg-soft">Annuler</button>
                </div>
              )}
              {view === "info" && (
                <div>
                  <button type="button" onClick={() => setView("actions")} className="flex min-h-11 w-full items-center gap-1 border-b border-line px-2.5 text-[15px] font-semibold hover:bg-soft"><ChevronLeft size={19} aria-hidden />Infos</button>
                  <div className="max-h-56 overflow-y-auto overscroll-contain py-1.5">
                    {people.map((p, i) => p.name === "Vous" && canWrite
                      ? <button key={i} type="button" onClick={() => onReact(p.emoji)} className="flex min-h-11 w-full items-center gap-3 px-4 text-left hover:bg-soft"><span className="min-w-0 flex-1"><span className="block text-[15px]">Vous</span><span className="block text-xs text-muted">Toucher pour retirer</span></span><Emoji e={p.emoji} className="text-2xl" /></button>
                      : <p key={i} className="flex min-h-11 items-center gap-3 px-4 text-[15px]"><span className="min-w-0 flex-1 truncate">{p.name}</span><Emoji e={p.emoji} className="text-2xl" /></p>)}
                    {m.mine && (
                      <div className={clsx("px-4 py-1.5 text-[15px]", people.length > 0 && "mt-1.5 border-t border-line pt-3")}>
                        <p className="text-[13px] font-semibold text-muted">Vu par</p>
                        {m.seenBy.length ? m.seenBy.map((n, i) => <p key={i} className="truncate py-1">{n}</p>) : <p className="py-1">{m.seen === "none" ? "Personne pour l'instant" : "Le destinataire"}</p>}
                        <p className="mt-1.5 text-[13px] text-muted">Envoyé {dayFr(m.at).toLowerCase()} à {hourFr(m.at)}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}

function Item({ icon: Icon, danger, onClick, children }: { icon: typeof Reply; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className={clsx("flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left text-base hover:bg-soft active:bg-soft md:min-h-10 md:text-[15px]", danger && "text-danger")}>{children}<Icon size={19} strokeWidth={1.8} aria-hidden /></button>;
}
