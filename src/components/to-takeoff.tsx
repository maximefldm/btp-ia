"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { quantitiesToTakeoffAction } from "@/app/_actions/trades";

export type Quantity = { label: string; unit: string; quantity: number; source: string };

/** Envoie des quantités lues dans un fichier vers un métré, où chacune reste à vérifier. */
export function ToTakeoff({ documentId, items }: { documentId: string; items: Quantity[] }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <div>
      <button
        type="button"
        disabled={pending || !items.length}
        onClick={() => start(async () => {
          const r = await quantitiesToTakeoffAction({ documentId, items: items.map((i) => ({ ...i, label: i.label.slice(0, 200), quantity: Math.round(i.quantity * 100) / 100 })) });
          if (r.id) router.push(`/quotes/takeoffs/${r.id}`);
          else setError(r.error ?? "Métré non créé");
        })}
        className="press rounded-lg border border-line bg-paper px-3.5 py-2 text-sm font-medium disabled:opacity-50"
      >{pending ? "…" : "Reprendre dans un métré"}</button>
      {error && <p role="alert" className="mt-1 text-sm text-danger">{error}</p>}
    </div>
  );
}

export async function fileBytes(id: string) {
  const res = await fetch(`/api/documents/${id}`);
  if (!res.ok) throw new Error(`Fichier indisponible (${res.status})`);
  return res.arrayBuffer();
}
/** Laisse le navigateur afficher « Chargement » avant un calcul long. */
export const paint = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r)));
