"use client";
import { useState } from "react";
import { Phone, Video } from "lucide-react";
import { callColleague } from "@/lib/calls";
import Link from "./link";
import { Modal } from "./modal";

/** Appeler un collègue sans quitter la page : la liste s'ouvre dans un panneau, l'appel reste affiché ensuite. */
export function QuickCall({ people, label = "Appeler un collègue", className }: { people: { membershipId: string; name: string; job: string }[]; label?: string; className?: string }) {
  const [q, setQ] = useState("");
  const words = q.trim().toLowerCase();
  const shown = people.filter((p) => `${p.name} ${p.job}`.toLowerCase().includes(words));
  return (
    <Modal label={<><Phone size={16} aria-hidden />{label}</>} title="Appeler un collègue" className={className}>
        <>
          {people.length > 6 && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un nom" aria-label="Chercher un nom" className="mb-3 w-full rounded-lg border border-line-2 bg-canvas px-3 py-2.5 text-sm" />}
          {shown.length ? (
            <ul className="max-h-[55dvh] divide-y divide-line overflow-y-auto">
              {shown.map((p) => {
                const call = (video: boolean) => callColleague({ to: p.membershipId, name: p.name, video });
                return (
                  <li key={p.membershipId} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{p.name}</span><span className="block truncate text-[13px] text-ink-2">{p.job}</span></span>
                    <button type="button" data-close onClick={() => call(true)} aria-label={`Appel vidéo avec ${p.name}`} title="Appel vidéo" className="press flex h-11 w-11 items-center justify-center rounded-lg border border-line-2 hover:bg-soft"><Video size={18} aria-hidden /></button>
                    <button type="button" data-close onClick={() => call(false)} aria-label={`Appeler ${p.name}`} className="press flex h-11 items-center gap-2 rounded-lg bg-ok-fill px-4 text-sm font-semibold text-white"><Phone size={17} aria-hidden />Appeler</button>
                  </li>
                );
              })}
            </ul>
          ) : <p className="py-4 text-sm text-ink-2">{people.length ? "Personne à ce nom." : "Personne à appeler pour l'instant. Invitez vos collègues depuis Équipes : ils apparaîtront ici."}</p>}
          <p className="mt-3 border-t border-line pt-3 text-[13px] text-ink-2">Appel gratuit, par internet. <Link href="/messages/appels" data-close className="font-medium text-accent">Appels récents et réglages</Link></p>
        </>
    </Modal>
  );
}
