import { headers } from "next/headers";
import { openHandover } from "@/server/services/handover";
import { rateLimit } from "@/server/lib/rate-limit";
import { clientIp } from "@/server/lib/limits";
import { HANDOVER_SECTIONS, SECTION_KEYS, legalWarranties, monthsAfter } from "@/lib/handover";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Dossier de fin de chantier", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

/** Dossier de fin de chantier remis au client : page personnelle, sans compte. */
export default async function HandoverPublicPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const allowed = await rateLimit(`remise:${clientIp(await headers())}`, 60, 60_000);
  const r = allowed ? await openHandover(token) : null;
  if (!r) return <main className="mx-auto max-w-md px-4 py-16 text-center text-sm">{allowed ? "Ce lien n'est plus valide. Demandez-en un nouveau à l'entreprise." : "Trop de demandes, patientez une minute."}</main>;
  const h = r.handover;
  const pdf = r.docs.find((d) => d.id === h.pdfId);
  const groups = SECTION_KEYS.map((key) => ({ key, title: HANDOVER_SECTIONS[key].title, docs: r.docs.filter((d) => d.section === key) })).filter((g) => g.docs.length);
  return (
    <main className="mx-auto w-full max-w-2xl space-y-4 px-4 py-10">
      <header>
        <p className="text-sm">{r.company}</p>
        <h1 className="mt-1 text-2xl font-semibold">{r.siteName}</h1>
        {r.place && <p className="mt-1 text-sm">{r.place}</p>}
        {h.receptionOn && <p className="mt-1 text-sm">Travaux reçus le <b className="font-semibold">{dateFr(h.receptionOn)}</b>, {h.receptionReserves ? "avec" : "sans"} réserves</p>}
      </header>
      {h.intro && <p className="whitespace-pre-wrap text-sm">{h.intro}</p>}
      {pdf && <a href={`/api/remise/${token}/${pdf.id}`} className="inline-flex rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white">Télécharger le dossier complet (PDF)</a>}
      {h.receptionOn && (
        <section className="card p-5">
          <h2 className="mb-2 font-semibold">Garanties</h2>
          <ul className="divide-y divide-line text-sm">{legalWarranties(h.receptionOn).map((w) => <li key={w.label} className="py-2"><span className="flex justify-between gap-3"><b className="font-semibold">{w.label}</b><span className="shrink-0">jusqu&apos;au {dateFr(w.until)}</span></span><span className="text-ink-2">{w.covers}. {w.source}</span></li>)}</ul>
          <p className="mt-2 text-[13px] text-ink-2">Elles s&apos;appliquent selon la nature des travaux.</p>
        </section>
      )}
      {r.equipment.length > 0 && (
        <section className="card p-5">
          <h2 className="mb-2 font-semibold">Équipements posés</h2>
          <ul className="divide-y divide-line text-sm">{r.equipment.map((e) => { const from = e.installedOn ?? h.receptionOn; return <li key={e.id} className="py-2"><b className="font-semibold">{[e.name, e.brand, e.model].filter(Boolean).join(" ")}</b><p className="text-ink-2">{[e.place, e.serial && `n° ${e.serial}`, e.warrantyMonths && from && `garantie du fabricant jusqu'au ${dateFr(monthsAfter(from, e.warrantyMonths))}`].filter(Boolean).join(" · ")}</p>{e.maintenance && <p>Entretien : {e.maintenance}</p>}</li>; })}</ul>
        </section>
      )}
      {groups.map((g) => (
        <section key={g.key} className="card p-5">
          <h2 className="mb-2 font-semibold">{g.title}</h2>
          <ul className="divide-y divide-line text-sm">{g.docs.map((d) => <li key={d.id} className="py-2"><a href={`/api/remise/${token}/${d.id}`} className="text-accent hover:underline">{d.name}</a> <span className="text-xs">{Math.max(1, Math.round(d.sizeBytes / 1024)).toLocaleString("fr-FR")} Ko</span></li>)}</ul>
        </section>
      ))}
      <p className="text-[13px] text-ink-2">Lien personnel, valable jusqu&apos;au {dateFr(h.expiresAt!)}. Téléchargez les documents pour les garder. {r.contact && `Contact : ${r.contact}`}</p>
    </main>
  );
}
