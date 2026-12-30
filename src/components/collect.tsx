"use client";
import { useEffect, useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { collectStateAction } from "@/app/_actions/payments";
import { euros } from "@/lib/format";
import { CopyButton } from "./copy-button";
import { Card, LinkButton } from "./ui";

/** Écran montré au client : le code à scanner, puis la confirmation lue sur le serveur. */
export function Collect({ id, qr, link, number, client, dueCents, paidCents, done }: { id: string; qr: string | null; link: string | null; number: string; client: string; dueCents: number; paidCents: number; done: boolean }) {
  // Valeurs à l'ouverture : la page peut se rafraîchir pendant l'attente.
  const [start] = useState({ paidCents, dueCents, qr, link });
  const [state, setState] = useState<{ got: number; processing: boolean; lost: boolean }>({ got: 0, processing: false, lost: false });
  const paid = state.got > 0;
  useEffect(() => {
    if (paid || done) return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      const s = await collectStateAction(id).catch(() => null);
      setState((o) => (s ? { got: Math.max(s.paidCents - start.paidCents, 0), processing: s.state === "processing", lost: false } : { ...o, lost: true }));
    }, 3000);
    return () => clearInterval(t);
  }, [id, paid, done, start]);
  return (
    <div className="mx-auto max-w-md">
      <Card className="text-center">
        <p className="text-sm">Facture {number}, {client}</p>
        {paid || done ? (
          <div role="status" className="py-8">
            <span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-ok-fill text-white"><Check size={44} aria-hidden /></span>
            <p className="mt-4 text-3xl font-semibold">Payé</p>
            {paid && <p className="mt-1 text-2xl tabular-nums">{euros(state.got)}</p>}
            {state.got > 0 && state.got < start.dueCents && <p className="mt-2 text-sm">Paiement en plusieurs fois : le reste sera débité tout seul.</p>}
          </div>
        ) : (
          <>
            <p className="mt-1 text-4xl font-semibold tabular-nums tracking-tight">{euros(start.dueCents)}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={start.qr!} alt="Code à scanner pour payer" className="mx-auto mt-4 aspect-square w-full max-w-72 rounded-xl bg-white" />
            <p className="mt-4 text-base font-medium">Scannez avec l&apos;appareil photo de votre téléphone</p>
            <p className="mt-1 text-sm">Apple Pay, Google Pay ou carte bancaire.</p>
            <p role="status" className="mt-5 flex items-center justify-center gap-2 text-sm"><LoaderCircle size={16} className="animate-spin" aria-hidden />{state.lost ? "Connexion perdue, nouvel essai…" : state.processing ? "Paiement en cours de vérification…" : "En attente du paiement"}</p>
          </>
        )}
      </Card>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <LinkButton href={`/invoices/${id}`}>Retour à la facture</LinkButton>
        {!paid && !done && <CopyButton text={start.link!} label="Copier le lien" />}
      </div>
    </div>
  );
}
