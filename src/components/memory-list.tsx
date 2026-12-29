"use client";
import Link from "@/components/link";
import { useState } from "react";
import { Search } from "lucide-react";
import type { MemoryRow } from "@/server/services/memory-bank";
import { removeLessonAction } from "@/app/_actions/insights";
import { dateFr } from "@/lib/format";
import { rankMemory } from "@/lib/memory-search";
import { ActionForm } from "./action-form";
import { Badge, Card, Empty } from "./ui";

/** Recherche dans la mémoire. Sans réseau, elle se fait sur les leçons gardées dans la page. */
export function MemoryList({ rows, q }: { rows: MemoryRow[]; q: string }) {
  const [local, setLocal] = useState<string | null>(null);
  const asked = local ?? q;
  const list = local ? rankMemory(rows, local) : rows.slice(0, 30);
  return (
    <>
      <form
        role="search"
        onSubmit={(e) => {
          if (navigator.onLine) return;
          e.preventDefault();
          setLocal(String(new FormData(e.currentTarget).get("q") ?? "").trim());
        }}
        className="card flex items-center gap-2 p-2.5"
      >
        <Search size={18} className="ml-1.5 shrink-0 text-muted" aria-hidden />
        <input name="q" defaultValue={q} aria-label="Chercher dans la mémoire" placeholder="Ex. infiltration, carrelage qui se décolle…" className="min-w-0 flex-1 bg-transparent px-1 py-1.5 text-sm outline-none" />
        <button className="press rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">Chercher</button>
      </form>
      <Card title={asked ? `Pour « ${asked} »` : "Dernières leçons"}>
        {local != null && <p className="mb-3 text-sm">Recherche dans les leçons gardées sur cet appareil. Avec du réseau, elle couvre aussi les incidents passés.</p>}
        {list.length ? (
          <ul className="divide-y divide-line">
            {list.map((x) => (
              <li key={`${x.type}${x.id}`} className="py-3.5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2"><Badge tone={x.solution ? "green" : "gray"}>{x.kind}</Badge>{x.workType && <span className="text-[13px] text-ink-2">{x.workType}</span>}</div>
                <h3 className="mt-1.5 font-semibold tracking-normal">{x.title}</h3>
                {x.problem && <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink-2 [overflow-wrap:anywhere]">{x.problem}</p>}
                {x.solution ? <p className="mt-1.5 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]"><b className="font-semibold">Solution :</b> {x.solution}</p> : <p className="mt-1.5 text-sm">Aucune solution notée.</p>}
                <p className="mt-1 text-[13px] text-ink-2">{x.siteId && x.site ? <><Link href={`/sites/${x.siteId}`} className="text-accent hover:underline">{x.site}</Link> · </> : null}{x.author ? `${x.author}, ` : ""}{dateFr(x.at)}</p>
                {x.type === "lesson" && x.mine && (
                  <ActionForm action={removeLessonAction} hideSubmit className="[&>div]:mt-1"><input type="hidden" name="id" value={x.id} /><button className="text-[13px] font-medium text-accent hover:underline">Retirer</button></ActionForm>
                )}
              </li>
            ))}
          </ul>
        ) : <Empty>{asked ? "Rien de proche dans vos chantiers passés." : "Notez une première leçon, ou écrivez la solution quand vous réglez un incident."}</Empty>}
      </Card>
    </>
  );
}
