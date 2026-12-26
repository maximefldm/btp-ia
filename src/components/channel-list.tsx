import Link from "next/link";
import clsx from "clsx";
import { dateTimeFr } from "@/lib/format";

export type ChannelRow = { channel: { id: string; kind: string }; title: string; lastAt: Date | string | null; lastBody: string | null; unread: number };

export function ChannelList({ rows, activeId }: { rows: ChannelRow[]; activeId?: string }) {
  if (!rows.length) return <p className="p-3 text-sm text-muted">Aucune conversation. Ouvrez celle d&apos;un chantier depuis sa fiche ou démarrez-en une.</p>;
  return (
    <ul className="divide-y divide-line">
      {rows.map((r) => (
        <li key={r.channel.id}>
          <Link href={`/messages/${r.channel.id}`} className={clsx("block px-3 py-2.5 hover:bg-soft", r.channel.id === activeId && "bg-soft")} aria-current={r.channel.id === activeId ? "page" : undefined}>
            <span className="flex items-center gap-2">
              <span className={clsx("min-w-0 flex-1 truncate text-sm", r.unread ? "font-semibold" : "font-medium")}>{r.title}</span>
              {r.unread > 0 && <span className="rounded-full bg-brand px-1.5 text-[10px] font-semibold text-white">{r.unread}</span>}
            </span>
            <span className="flex gap-2 text-xs text-muted">
              <span className="min-w-0 flex-1 truncate">{r.lastBody ?? "Aucun message"}</span>
              {r.lastAt && <span className="shrink-0">{dateTimeFr(r.lastAt)}</span>}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
