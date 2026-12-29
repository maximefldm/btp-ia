"use client";
import Link from "@/components/link";
import { useState } from "react";
import clsx from "clsx";
import { Search, X } from "lucide-react";
import { summary, summaryIcon, whenFr, type MessageAttachment } from "@/lib/messages";
import { EmojiText } from "./emoji";
import { ChatAvatar, SummaryMark } from "./chat-parts";

export interface ChannelRow {
  channel: { id: string; kind: string; readOnly: boolean; siteId: string | null };
  title: string;
  siteName: string | null;
  otherId: string | null;
  lastAt: Date | null;
  lastBody: string | null;
  lastAttachments: MessageAttachment[] | null;
  lastAuthorId: string | null;
  lastAuthor: string | null;
  unread: number;
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const FILTERS = [["all", "Toutes"], ["unread", "Non lues"], ["site", "Chantiers"], ["people", "Personnes"]] as const;
type Filter = (typeof FILTERS)[number][0];
const keep = (r: ChannelRow, f: Filter) => f === "all" || (f === "unread" ? r.unread > 0 : f === "site" ? !!r.channel.siteId : r.channel.kind === "direct" || r.channel.kind === "group");

/** Toutes les conversations, la plus récente en haut. La saisie filtre les noms ; Entrée cherche dans les messages. */
export function ChannelList({ rows, activeId, me, query = "", children }: { rows: ChannelRow[]; activeId?: string; me: string; query?: string; children?: React.ReactNode }) {
  const [q, setQ] = useState(query);
  const [filter, setFilter] = useState<Filter>("all");
  const words = plain(q.trim());
  const shown = rows.filter((r) => keep(r, filter) && (!words || plain(r.title).includes(words)));
  const unread = rows.filter((r) => r.unread > 0).length;
  return (
    <>
      <div className="shrink-0 space-y-2.5 px-4 pb-2.5 md:px-3.5">
        <form role="search" action="/messages" className="flex h-10 items-center gap-2 rounded-full bg-soft px-3.5 focus-within:outline-2 focus-within:outline-accent">
          <Search size={17} className="shrink-0 text-muted" aria-hidden />
          <input name="q" value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} enterKeyHint="search" autoComplete="off" placeholder="Rechercher" aria-label="Rechercher une conversation ou un message" className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted" />
          {query ? <Link href="/messages" aria-label="Effacer la recherche" className="press text-muted"><X size={17} aria-hidden /></Link> : q && <button type="button" onClick={() => setQ("")} aria-label="Effacer" className="text-muted"><X size={17} aria-hidden /></button>}
        </form>
        {!query && rows.length > 4 && (
          <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Filtrer les conversations">
            {FILTERS.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={clsx("shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium", filter === k ? "bg-accent-soft text-accent" : "bg-soft text-ink-2")}>
                {label}{k === "unread" && unread ? ` ${unread}` : ""}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {children}
        {!query && words.length >= 2 && (
          <Link href={`/messages?q=${encodeURIComponent(q.trim())}`} className="flex items-center gap-3 px-4 py-3 text-sm font-medium text-accent hover:bg-soft"><Search size={17} aria-hidden /><span className="min-w-0 truncate">Chercher « {q.trim()} » dans les messages</span></Link>
        )}
        {!query && !shown.length && <p className="px-4 py-6 text-center text-sm text-muted">{rows.length ? "Aucune conversation ici." : "Aucune conversation pour l'instant."}</p>}
        {!query && (
          <ul className="pb-2 md:px-1.5">
            {shown.map((r) => {
              const text = summary({ body: r.lastBody ?? "", attachments: r.lastAttachments ?? [] });
              const from = !r.lastAuthorId ? "" : r.lastAuthorId === me ? "Vous : " : r.channel.kind !== "direct" && r.lastAuthor ? `${r.lastAuthor.split(" ")[0]} : ` : "";
              const on = r.channel.id === activeId;
              return (
                <li key={r.channel.id}>
                  <Link href={`/messages/${r.channel.id}`} aria-current={on ? "page" : undefined} className={clsx("flex items-center gap-3 px-4 md:rounded-xl md:px-2.5", on ? "bg-accent-soft" : "hover:bg-soft active:bg-soft")}>
                    <ChatAvatar kind={r.channel.kind} readOnly={r.channel.readOnly} name={r.title} seed={r.channel.siteId ?? r.otherId ?? r.channel.id} />
                    <span className="min-w-0 flex-1 border-b border-line py-3 md:border-0 md:py-2.5">
                      <span className="flex items-baseline gap-2">
                        <span className={clsx("min-w-0 flex-1 truncate text-[15px]", r.unread ? "font-bold" : "font-semibold")}>{r.title}</span>
                        {r.lastAt && <span suppressHydrationWarning className={clsx("shrink-0 text-xs tabular-nums", r.unread ? "font-semibold text-accent" : "text-muted")}>{whenFr(r.lastAt)}</span>}
                      </span>
                      <span className="mt-0.5 flex items-center gap-2">
                        <span className={clsx("min-w-0 flex-1 truncate text-sm", r.unread ? "text-ink" : "text-muted")}>{from}{!r.lastBody && <SummaryMark icon={summaryIcon(r.lastAttachments ?? [])} />}<EmojiText>{text || "Aucun message"}</EmojiText></span>
                        {r.unread > 0 && <span className="min-w-5 shrink-0 rounded-full bg-brand px-1.5 text-center text-[11px] font-bold leading-5 text-brand-ink"><span className="sr-only">Non lus : </span>{r.unread > 99 ? "99+" : r.unread}</span>}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
