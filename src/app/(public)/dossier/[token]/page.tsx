import { headers } from "next/headers";
import { openExpertLink } from "@/server/services/experts";
import { rateLimit } from "@/server/lib/rate-limit";
import { clientIp } from "@/server/lib/limits";
import { EXPERT_KINDS, dateFr } from "@/lib/format";

export const metadata = { title: "Dossier", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

/** Dossier transmis à un bureau d'études : page personnelle, sans compte. */
export default async function ExpertPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const allowed = await rateLimit(`dossier:${clientIp(await headers())}`, 60, 60_000);
  const r = allowed ? await openExpertLink(token) : null;
  if (!r) return <main className="mx-auto max-w-md px-4 py-16 text-center text-sm">{allowed ? "Ce lien n'est plus valide. Demandez-en un nouveau à l'entreprise." : "Trop de demandes, patientez une minute."}</main>;
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      <header className="mb-6">
        <p className="text-sm text-muted">{r.company}</p>
        <h1 className="mt-1 text-2xl font-semibold">{EXPERT_KINDS[r.request.kind] ?? "Dossier"} : {r.siteName}</h1>
        {r.place && <p className="mt-1 text-sm text-ink-2">{r.place}</p>}
      </header>
      <section className="rounded-[var(--radius-card)] border border-line bg-paper p-5">
        <h2 className="mb-2 text-sm font-semibold">Demande</h2>
        <p className="whitespace-pre-wrap text-sm">{r.request.message}</p>
      </section>
      <section className="mt-4 rounded-[var(--radius-card)] border border-line bg-paper p-5">
        <h2 className="mb-2 text-sm font-semibold">Documents ({r.docs.length})</h2>
        {r.docs.length ? (
          <ul className="divide-y divide-line text-sm">
            {r.docs.map((d) => <li key={d.id} className="py-2"><a href={`/api/dossier/${token}/${d.id}`} className="text-accent hover:underline">{d.name}</a> <span className="text-xs text-muted">{Math.max(1, Math.round(d.sizeBytes / 1024)).toLocaleString("fr-FR")} Ko</span></li>)}
          </ul>
        ) : <p className="text-sm text-muted">Aucun document joint.</p>}
      </section>
      <p className="mt-4 text-xs text-muted">Lien personnel, valable jusqu&apos;au {dateFr(r.request.expiresAt)}. Répondez à l&apos;entreprise par email. Votre nom et votre adresse email servent uniquement à cette demande et sont effacés après 3 ans.</p>
    </main>
  );
}
