"use client";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { ChevronDown, ChevronLeft, ChevronRight, CheckCheck, Copy, Flag, Info, Reply, RotateCw, Trash2, X } from "lucide-react";
import { dayFr, isPhoto, REACTIONS, sameDay, summary, type MessageView } from "@/lib/messages";
import { deleteMessageAction, olderMessagesAction, postMessageAction, postVoiceMessageAction, reactAction } from "@/app/_actions/messaging";
import { reportContentAction } from "@/app/_actions/support";
import type { ActionState } from "@/lib/forms";
import { fileUrl, MessageBubble, type Shown } from "./message-bubble";
import { MessageComposer, type Draft } from "./message-composer";

interface Props {
  channelId: string;
  messages: MessageView[];
  more: boolean;
  group: boolean;
  canWrite: boolean;
  canModerate: boolean;
  native: boolean;
  /** Dernière lecture avant cette visite : place le repère « non lus ». */
  readBefore: string | null;
  closed: string;
}
type Pending = Shown & { cmid: string; draft: Draft; replyToId?: string };
const GAP = 5 * 60_000;
const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function Conversation({ channelId, messages, more, group, canWrite, canModerate, native, readBefore, closed }: Props) {
  const router = useRouter();
  const [older, setOlder] = useState<{ list: MessageView[]; more: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [reply, setReply] = useState<MessageView | null>(null);
  const [menu, setMenu] = useState<{ m: MessageView; top: number; left: number } | null>(null);
  const [photo, setPhoto] = useState<{ m: Shown; i: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [away, setAway] = useState(false);
  const [marked, setMarked] = useState<string | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const bottom = useRef(true);

  // Repère figé à l'ouverture : il ne disparaît pas dès que la page se rafraîchit.
  const [firstUnread] = useState(() => (readBefore ? messages.find((m) => !m.mine && m.at > readBefore)?.id : undefined) ?? null);
  const unreadCount = firstUnread ? messages.slice(messages.findIndex((m) => m.id === firstUnread)).filter((m) => !m.mine).length : 0;

  // Le serveur renvoie les 80 derniers messages : ceux qui en sortent pendant la visite restent affichés.
  const [seen, setSeen] = useState(messages);
  const [slid, setSlid] = useState<MessageView[]>([]);
  if (seen !== messages) {
    setSeen(messages);
    const start = messages[0]?.at;
    if (start && seen[0] && seen[0].at < start) setSlid([...slid, ...seen.filter((m) => m.at < start)]);
  }
  const all: Shown[] = useMemo(() => {
    const byId = new Map<string, Shown>();
    for (const m of [...(older?.list ?? []), ...slid, ...messages]) byId.set(m.id, m);
    const sent = new Set(messages.map((m) => m.cmid));
    return [...byId.values(), ...pending.filter((p) => !sent.has(p.cmid))];
  }, [older, slid, messages, pending]);

  const jump = useCallback((id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    setMarked(id);
    setTimeout(() => setMarked((x) => (x === id ? null : x)), 1800);
  }, []);
  // Ouverture : message visé par l'adresse, sinon premier non lu, sinon le bas.
  useIso(() => {
    const box = list.current!, target = location.hash.slice(1);
    if (target && document.getElementById(target)) jump(target);
    else if (firstUnread) document.getElementById("non-lus")?.scrollIntoView({ block: "center" });
    else box.scrollTop = box.scrollHeight;
  }, []);
  const last = all.at(-1)?.id;
  useIso(() => {
    if (bottom.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [last]);

  // Clavier, réponse citée, photos choisies : la zone rétrécit, le dernier message reste visible.
  useEffect(() => {
    const box = list.current!, o = new ResizeObserver(() => { if (bottom.current) box.scrollTop = box.scrollHeight; });
    o.observe(box);
    return () => o.disconnect();
  }, []);

  // Téléphone : la conversation occupe la zone laissée libre par le clavier.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const fit = () => {
      const s = document.documentElement.style;
      s.setProperty("--vv-height", `${vv.height}px`);
      s.setProperty("--vv-top", `${vv.offsetTop}px`);
    };
    fit();
    vv.addEventListener("resize", fit);
    vv.addEventListener("scroll", fit);
    return () => {
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", fit);
      for (const p of ["--vv-height", "--vv-top"]) document.documentElement.style.removeProperty(p);
    };
  }, []);

  async function loadOlder() {
    const box = list.current!, from = box.scrollHeight - box.scrollTop;
    if (!all[0]) return;
    setLoading(true);
    try {
      const r = await olderMessagesAction(channelId, all[0].at);
      setOlder({ list: [...r.messages, ...(older?.list ?? [])], more: r.more });
      // La lecture reste au même endroit : les messages s'ajoutent au-dessus.
      requestAnimationFrame(() => requestAnimationFrame(() => { box.scrollTop = box.scrollHeight - from; }));
    } catch {
      setError("Messages plus anciens indisponibles. Vérifiez le réseau.");
    } finally {
      setLoading(false);
    }
  }

  async function push(p: Pending) {
    const fd = new FormData();
    fd.set("channelId", channelId);
    fd.set("cmid", p.cmid);
    if (p.replyToId) fd.set("replyToId", p.replyToId);
    let res: ActionState;
    try {
      if (p.draft.voice) {
        fd.set("audio", p.draft.voice.file);
        fd.set("seconds", String(p.draft.voice.seconds));
        fd.set("peaks", p.draft.voice.peaks.join(","));
        res = await postVoiceMessageAction(fd);
      } else {
        fd.set("body", p.draft.body);
        p.draft.files.forEach((f) => fd.append("files", f));
        res = await postMessageAction(null, fd);
      }
    } catch {
      res = { error: "Pas de réseau" };
    }
    if (res?.error) setPending((l) => l.map((x) => (x.cmid === p.cmid ? { ...x, state: "failed", error: res.error } : x)));
    else router.refresh();
  }
  function send(draft: Draft) {
    const cmid = crypto.randomUUID(), files = draft.voice ? [draft.voice.file] : draft.files;
    const p: Pending = {
      id: cmid, cmid, mine: true, kind: "user", author: "Vous", who: null, body: draft.body, places: [], at: new Date().toISOString(), reactions: [], seen: "none", seenBy: [], state: "sending", draft,
      attachments: files.map((f) => ({ documentId: "", name: f.name, mimeType: f.type, seconds: draft.voice?.seconds, peaks: draft.voice?.peaks })),
      urls: files.map((f) => URL.createObjectURL(f)),
      reply: reply ? { id: reply.id, author: reply.mine ? "Vous" : reply.author, who: reply.who, text: summary(reply) } : null,
      replyToId: reply?.id,
    };
    bottom.current = true;
    setPending((l) => [...l, p]);
    setReply(null);
    setError(null);
    void push(p);
  }
  const retry = (p: Pending) => {
    setPending((l) => l.map((x) => (x.cmid === p.cmid ? { ...x, state: "sending", error: undefined } : x)));
    void push(p);
  };

  async function act(run: () => Promise<ActionState>) {
    setMenu(null);
    const res = await run().catch((): ActionState => ({ error: "Pas de réseau. Réessayez." }));
    setError(res?.error ?? null);
    if (!res?.error) router.refresh();
    return !res?.error;
  }
  const withId = (id: string, more?: Record<string, string>) => { const fd = new FormData(); fd.set("id", id); for (const [k, v] of Object.entries(more ?? {})) fd.set(k, v); return fd; };
  async function remove(m: MessageView) {
    if (await act(() => deleteMessageAction(null, withId(m.id)))) {
      setOlder((o) => o && { ...o, list: o.list.filter((x) => x.id !== m.id) });
      setSlid((l) => l.filter((x) => x.id !== m.id));
    }
  }
  const openMenu = (m: Shown, el: HTMLElement) => {
    if (m.state) return;
    const r = el.getBoundingClientRect();
    setMenu({ m, top: r.top, left: m.mine ? r.right - 256 : r.left });
  };

  return (
    <>
      <div className="chat-wall flex min-h-0 flex-1 flex-col">
        <ol
          ref={list}
          aria-label="Messages"
          tabIndex={0}
          onScroll={(e) => { const b = e.currentTarget, near = b.scrollHeight - b.scrollTop - b.clientHeight < 80; bottom.current = near; setAway(!near); }}
          className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-contain px-3.5 pb-2 pt-3 outline-none [overflow-anchor:none] md:px-6"
        >
          {/* Peu de messages : ils se posent en bas, près de la saisie. */}
          <li aria-hidden className="mt-auto" />
          {(older ? older.more : more) && <li className="py-2 text-center"><button type="button" onClick={loadOlder} disabled={loading} className="press rounded-full bg-bubble-in px-4 py-2 text-[13px] font-medium text-accent shadow-sm">{loading ? "Chargement…" : "Messages plus anciens"}</button></li>}
          {!all.length && <li className="mx-auto my-6 rounded-xl bg-bubble-in px-4 py-2.5 text-center text-sm text-muted">{canWrite ? "Aucun message. Écrivez le premier." : "Aucun message pour l'instant."}</li>}
          {all.map((m, i) => {
            const prev = all[i - 1], day = !prev || !sameDay(prev.at, m.at);
            const first = day || m.id === firstUnread || prev.mine !== m.mine || prev.who !== m.who && !(prev.mine && m.mine) || prev.kind !== m.kind || Date.parse(m.at) - Date.parse(prev.at) > GAP;
            return (
              <Fragment key={m.cmid ?? m.id}>
                {day && <li className="sticky top-0 z-10 mx-auto my-2.5"><span suppressHydrationWarning className="rounded-full bg-bubble-in px-3 py-1 text-xs font-medium text-ink-2 shadow-sm">{dayFr(m.at)}</span></li>}
                {m.id === firstUnread && <li id="non-lus" className="-mx-3.5 my-2 bg-accent-soft py-1.5 text-center text-xs font-semibold text-accent md:-mx-6">{unreadCount > 1 ? `${unreadCount} messages non lus` : "1 message non lu"}</li>}
                <Row m={m} first={first} group={group} marked={marked === m.id} canReply={canWrite} onMenu={openMenu} onReply={() => setReply(m)} onPhoto={(n) => setPhoto({ m, i: n })} onQuote={jump}
                  onReact={(e) => void act(() => reactAction(m.id, e))} onRetry={() => retry(m as Pending)} onDrop={() => setPending((l) => l.filter((x) => x.id !== m.id))} />
              </Fragment>
            );
          })}
        </ol>
        {away && <button type="button" onClick={() => { list.current!.scrollTop = list.current!.scrollHeight; }} aria-label="Aller au dernier message" className="press absolute bottom-20 right-4 z-10 flex h-11 w-11 items-center justify-center rounded-full border border-line bg-bubble-in shadow-lg"><ChevronDown size={22} aria-hidden /></button>}
        {error && <p role="alert" className="mx-3 mb-1 flex items-center gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger"><span className="flex-1">{error}</span><button type="button" onClick={() => setError(null)} aria-label="Fermer"><X size={16} aria-hidden /></button></p>}
        {canWrite ? <MessageComposer onSend={send} reply={reply} onCancelReply={() => setReply(null)} /> : <p className="px-4 pb-[calc(0.9rem+var(--safe-bottom))] pt-3 text-center text-sm text-muted">{closed}</p>}
        <p className="sr-only" role="status">{all.at(-1) && !all.at(-1)!.mine ? `${all.at(-1)!.author} : ${summary(all.at(-1)!)}` : ""}</p>
      </div>
      {menu && (
        <Sheet label="Actions sur le message" at={menu} onClose={() => setMenu(null)}>
          {canWrite && (
            <div className="flex justify-between border-b border-line p-2" role="group" aria-label="Réagir">
              {REACTIONS.map((e) => { const on = menu.m.reactions.some((r) => r.emoji === e && r.mine); return <button key={e} type="button" aria-pressed={on} aria-label={`Réagir ${e}`} onClick={() => void act(() => reactAction(menu.m.id, e))} className={clsx("press flex h-11 w-11 items-center justify-center rounded-full text-2xl md:h-9 md:w-9 md:text-xl", on ? "bg-accent-soft" : "hover:bg-soft")}>{e}</button>; })}
            </div>
          )}
          <div className="p-1.5">
            {canWrite && <Item icon={<Reply size={18} aria-hidden />} onClick={() => { setReply(menu.m); setMenu(null); }}>Répondre</Item>}
            {menu.m.body && <Item icon={<Copy size={18} aria-hidden />} onClick={() => { void navigator.clipboard?.writeText(menu.m.body).catch(() => setError("Copie impossible sur cet appareil.")); setMenu(null); }}>Copier le texte</Item>}
            {menu.m.mine && menu.m.seen !== "none" && <p className="flex items-start gap-3 px-3 py-2.5 text-sm text-ink-2"><CheckCheck size={18} className="shrink-0" aria-hidden /><span>{menu.m.seenBy.length ? `Vu par ${menu.m.seenBy.join(", ")}` : "Vu"}</span></p>}
            {native && !menu.m.mine && menu.m.kind !== "system" && <Item icon={<Flag size={18} aria-hidden />} onClick={() => void act(() => reportContentAction(null, withId(menu.m.id, { kind: "message" })))}>Signaler</Item>}
            {(menu.m.mine || canModerate) && <Item danger icon={<Trash2 size={18} aria-hidden />} onClick={() => void remove(menu.m)}>Retirer pour tout le monde</Item>}
          </div>
        </Sheet>
      )}
      {photo && <PhotoView m={photo.m} start={photo.i} onClose={() => setPhoto(null)} />}
    </>
  );
}

function Item({ icon, danger, onClick, children }: { icon: React.ReactNode; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} className={clsx("flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-[15px] hover:bg-soft md:min-h-10 md:text-sm", danger && "text-danger")}>{icon}{children}</button>;
}

/** Feuille en bas de l'écran sur téléphone, petit menu à côté du message sur ordinateur. */
function Sheet({ label, at, onClose, children }: { label: string; at: { top: number; left: number }; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  const [top, setTop] = useState(at.top);
  useIso(() => {
    const d = box.current!;
    d.showModal();
    d.focus();
    setTop(Math.max(12, Math.min(at.top, window.innerHeight - d.offsetHeight - 12)));
  }, [at]);
  return (
    <dialog ref={box} tabIndex={-1} aria-label={label} onClose={onClose} onClick={(e) => e.target === e.currentTarget && box.current?.close()} style={{ "--top": `${top}px`, "--left": `${Math.max(12, at.left)}px` } as React.CSSProperties}
      className="m-0 mt-auto w-full max-w-none rounded-t-2xl border border-line-2 bg-paper p-0 pb-[var(--safe-bottom)] text-ink shadow-2xl outline-none backdrop:bg-black/55 md:fixed md:left-[var(--left)] md:top-[var(--top)] md:mt-0 md:w-64 md:rounded-2xl md:backdrop:bg-transparent">
      {children}
    </dialog>
  );
}

interface RowProps {
  m: Shown; first: boolean; group: boolean; marked: boolean; canReply: boolean;
  onMenu: (m: Shown, el: HTMLElement) => void; onReply: () => void; onPhoto: (i: number) => void; onQuote: (id: string) => void; onReact: (emoji: string) => void; onRetry: () => void; onDrop: () => void;
}
/** Une ligne : appui long pour les actions, glisser vers la droite pour répondre. */
function Row({ m, first, group, marked, canReply, onMenu, onReply, onPhoto, onQuote, onReact, onRetry, onDrop }: RowProps) {
  const box = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number; dx: number; mode: "wait" | "swipe" | "off"; timer: ReturnType<typeof setTimeout> } | null>(null);
  const held = useRef(false);
  const [dx, setDx] = useState(0);
  const end = (cancel = false) => {
    const t = touch.current;
    if (!t) return;
    clearTimeout(t.timer);
    if (!cancel && t.mode === "swipe" && t.dx > 52) onReply();
    touch.current = null;
    setDx(0);
  };
  useEffect(() => () => clearTimeout(touch.current?.timer), []);
  return (
    <li id={m.id} className={clsx("group/row relative flex scroll-my-20 flex-col", m.mine ? "items-end" : "items-start", first ? "mt-2.5" : "mt-0.5", marked && "-mx-3.5 bg-accent-soft px-3.5 md:-mx-6 md:px-6")}>
      {dx > 8 && <span aria-hidden className={clsx("absolute left-1 top-1/2 -translate-y-1/2 rounded-full bg-bubble-in p-1.5", dx > 52 ? "text-accent" : "text-muted")}><Reply size={17} /></span>}
      <div className={clsx("flex max-w-[86%] items-center gap-1 md:max-w-[68%]", m.mine && "flex-row-reverse")} style={dx ? { transform: `translateX(${dx}px)` } : undefined}>
        <div
          ref={box}
          className="min-w-0 touch-pan-y"
          onContextMenu={(e) => { if (matchMedia("(pointer: coarse)").matches) e.preventDefault(); }}
          onTouchStart={(e) => {
            held.current = false;
            if (e.touches.length > 1 || m.state) return end(true);
            const p = e.touches[0];
            touch.current = { x: p.clientX, y: p.clientY, dx: 0, mode: (e.target as HTMLElement).closest("input") ? "off" : "wait", timer: setTimeout(() => { if (touch.current?.mode !== "wait") return; held.current = true; touch.current = null; onMenu(m, box.current!); }, 450) };
          }}
          onTouchMove={(e) => {
            const t = touch.current;
            if (!t) return;
            const x = e.touches[0].clientX - t.x, y = Math.abs(e.touches[0].clientY - t.y);
            if (t.mode === "wait" && (Math.abs(x) > 10 || y > 10)) { clearTimeout(t.timer); t.mode = canReply && x > 10 && x > y * 1.5 ? "swipe" : "off"; }
            if (t.mode === "swipe") { t.dx = Math.max(0, Math.min(72, x - 10)); setDx(t.dx); }
          }}
          onTouchEnd={(e) => { if (held.current) { e.preventDefault(); held.current = false; } end(); }} // Le doigt levé après un appui long ne doit pas cliquer sur le menu qui vient de s'ouvrir.
          onTouchCancel={() => end(true)}
        >
          <MessageBubble m={m} first={first} group={group} onPhoto={onPhoto} onQuote={onQuote} />
        </div>
        {!m.state && <button type="button" onClick={() => onMenu(m, box.current!)} aria-label="Actions sur ce message" aria-haspopup="dialog" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bubble-in text-muted opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100 pointer-coarse:sr-only"><ChevronDown size={17} aria-hidden /></button>}
      </div>
      {m.reactions.length > 0 && (
        <div className={clsx("relative -mt-1.5 flex gap-1", m.mine ? "mr-2" : "ml-2")}>
          {m.reactions.map((r) => <button key={r.emoji} type="button" disabled={!canReply} aria-pressed={r.mine} onClick={() => onReact(r.emoji)} title={r.names.join(", ")} aria-label={`${r.emoji} par ${r.names.join(", ")}`} className={clsx("flex h-7 items-center gap-1 rounded-full border px-2 text-sm leading-none", r.mine ? "border-accent bg-accent-soft" : "border-line-2 bg-bubble-in")}>{r.emoji}{r.names.length > 1 && <span className="text-xs font-semibold tabular-nums">{r.names.length}</span>}</button>)}
        </div>
      )}
      {m.state === "failed" && (
        <p role="alert" className="mt-1 flex items-center gap-1 text-[13px] text-danger">
          Non envoyé{m.error ? ` : ${m.error}` : ""}
          <button type="button" onClick={onRetry} className="ml-1 flex min-h-9 items-center gap-1 rounded-full bg-bubble-in px-3 font-semibold text-ink"><RotateCw size={14} aria-hidden />Réessayer</button>
          <button type="button" onClick={onDrop} aria-label="Supprimer ce message non envoyé" className="flex h-9 w-9 items-center justify-center rounded-full bg-bubble-in text-ink"><Trash2 size={15} aria-hidden /></button>
        </p>
      )}
    </li>
  );
}

/** Photo en plein écran, avec les autres photos du même message. */
function PhotoView({ m, start, onClose }: { m: Shown; start: number; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const photos = m.attachments.flatMap((a, i) => (isPhoto(a) ? [i] : []));
  const [n, setN] = useState(Math.max(0, photos.indexOf(start)));
  const from = useRef<number | null>(null);
  useEffect(() => { box.current!.showModal(); }, []);
  const go = (d: number) => setN((v) => Math.min(photos.length - 1, Math.max(0, v + d)));
  const a = m.attachments[photos[n]];
  const round = "press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/12 text-white";
  return (
    <dialog ref={box} aria-label="Photo" onClose={onClose} onKeyDown={(e) => { if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); }} className="m-0 h-dvh max-h-none w-screen max-w-none bg-black p-0 text-white outline-none">
      <div className="flex h-full flex-col pb-[var(--safe-bottom)] pt-[var(--safe-top)]">
        <div className="flex items-center gap-3 p-3">
          <button type="button" onClick={() => box.current?.close()} aria-label="Fermer" className={round}><X size={21} aria-hidden /></button>
          <p className="min-w-0 flex-1 text-sm"><span className="block truncate font-semibold">{m.mine ? "Vous" : m.author}</span><span className="block text-white/70">{dayFr(m.at)}{photos.length > 1 ? `, photo ${n + 1} sur ${photos.length}` : ""}</span></p>
          {a.documentId && <Link href={`/documents/${a.documentId}`} aria-label="Fiche de la photo" title="Fiche de la photo" className={round}><Info size={20} aria-hidden /></Link>}
        </div>
        <div className="relative min-h-0 flex-1" onTouchStart={(e) => { from.current = e.touches.length === 1 ? e.touches[0].clientX : null; }} onTouchEnd={(e) => { const d = from.current === null ? 0 : e.changedTouches[0].clientX - from.current; if (Math.abs(d) > 50) go(d < 0 ? 1 : -1); }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi après contrôle d'accès */}
          <img src={fileUrl(m, photos[n])} alt={a.name} className="h-full w-full object-contain" />
          {n > 0 && <button type="button" onClick={() => go(-1)} aria-label="Photo précédente" className={`${round} absolute left-3 top-1/2 -translate-y-1/2`}><ChevronLeft size={22} aria-hidden /></button>}
          {n < photos.length - 1 && <button type="button" onClick={() => go(1)} aria-label="Photo suivante" className={`${round} absolute right-3 top-1/2 -translate-y-1/2`}><ChevronRight size={22} aria-hidden /></button>}
        </div>
        {m.body && <p className="max-h-32 overflow-auto px-4 py-3 text-center text-[15px]">{m.body}</p>}
      </div>
    </dialog>
  );
}
