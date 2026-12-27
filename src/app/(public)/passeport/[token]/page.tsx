import { headers } from "next/headers";
import { openPassport } from "@/server/services/passport";
import { rateLimit } from "@/server/lib/rate-limit";
import { clientIp } from "@/server/lib/limits";
import { EVENT_KINDS, type EventKind } from "@/lib/passport";
import { dateFr } from "@/lib/format";

export const maxDuration = 60;
export const metadata = { title: "Passeport du bâtiment", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="card p-5"><h2 className="mb-2 font-semibold">{title}</h2>{children}</section>;
const list = "divide-y divide-line text-sm";

/** Passeport remis au propriétaire : page personnelle, sans compte. */
export default async function PassportPublicPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const allowed = await rateLimit(`passeport:${clientIp(await headers())}`, 60, 60_000);
  const r = allowed ? await openPassport(token) : null;
  if (!r) return <main className="mx-auto max-w-md px-4 py-16 text-center text-sm">{allowed ? "Ce lien n'est plus valide. Demandez-en un nouveau à l'entreprise." : "Trop de demandes, patientez une minute."}</main>;
  const file = (id: string) => `/api/passeport/${token}/${id}`;
  const each = (k: "materials" | "changes") => r.works.flatMap((w) => (w.section[k] ?? []).map((i) => ({ ...i, site: w.name })));
  const materials = each("materials"), changes = each("changes"), warranties = r.works.flatMap((w) => w.warranties.map((g) => ({ ...g, site: w.name }))), papers = r.docs.filter((d) => d.kind !== "photo"), photos = r.docs.filter((d) => d.kind === "photo");
  return (
    <main className="mx-auto w-full max-w-2xl space-y-4 px-4 py-10">
      <header>
        <p className="text-sm">{r.company}</p>
        <h1 className="mt-1 text-2xl font-semibold">{r.building.name}</h1>
        <p className="mt-1 text-sm">{r.building.facts.map(([l, v]) => `${l} : ${v}`).join(" · ")}</p>
      </header>
      <p className="flex flex-wrap gap-2 text-sm"><a href={file("pdf")} className="rounded-lg bg-brand px-4 py-2.5 font-medium text-white">Télécharger le passeport (PDF)</a><a href={file("json")} className="rounded-lg border border-line-2 px-4 py-2.5 font-medium">Données (JSON)</a></p>
      {r.equipment.length > 0 && <Part title="Équipements et entretien"><ul className={list}>{r.equipment.map((e) => <li key={e.id} className="py-2"><b className="font-semibold">{[e.name, e.brand, e.model].filter(Boolean).join(" ")}</b><p className="text-ink-2">{[e.place, e.serial && `n° ${e.serial}`, e.installedOn && `posé le ${dateFr(e.installedOn)}`, e.warrantyUntil && `garantie du fabricant jusqu'au ${dateFr(e.warrantyUntil)}`].filter(Boolean).join(" · ")}</p>{e.maintenance && <p>{e.maintenance}</p>}{e.nextCare && <p className="font-medium">Prochain entretien conseillé : {dateFr(e.nextCare)}</p>}</li>)}</ul></Part>}
      {r.works.length > 0 && <Part title="Travaux réalisés"><ul className={list}>{r.works.map((w) => <li key={w.id} className="py-2"><b className="font-semibold">{w.name}</b><p className="text-ink-2">{[w.workType, w.period, w.receptionOn && `reçus le ${dateFr(w.receptionOn)}`].filter(Boolean).join(" · ")}</p>{!!w.section.works?.length && <details><summary className="cursor-pointer text-accent">Détail</summary><ul className="mt-1 list-disc pl-5">{w.section.works.map((i, n) => <li key={n}>{i.label}</li>)}</ul></details>}</li>)}</ul></Part>}
      {materials.length > 0 && <Part title="Matériaux posés"><ul className={list}>{materials.map((m, i) => <li key={i} className="py-2"><b className="font-medium">{m.label}</b>{m.detail && <span className="text-ink-2"> · {m.detail}</span>}</li>)}</ul></Part>}
      {warranties.length > 0 && <Part title="Garanties"><ul className={list}>{warranties.map((g, i) => <li key={i} className="py-2"><span className="flex justify-between gap-3"><b className="font-semibold">{g.label}</b><span className="shrink-0">jusqu&apos;au {dateFr(g.until)}</span></span><span className="text-ink-2">{g.covers}. {g.source}</span></li>)}</ul><p className="mt-2 text-[13px] text-ink-2">Elles s&apos;appliquent selon la nature des travaux.</p></Part>}
      {changes.length > 0 && <Part title="Modifications"><ul className={list}>{changes.map((m, i) => <li key={i} className="py-2">{m.label}{m.detail && <span className="text-ink-2"> · {m.detail}</span>}</li>)}</ul></Part>}
      {r.events.length > 0 && <Part title="Vie du bâtiment"><ul className={list}>{r.events.map((e) => <li key={e.id} className="py-2"><b className="font-semibold">{e.title}</b><p className="text-ink-2">{[EVENT_KINDS[e.kind as EventKind], dateFr(e.happenedOn), e.doneBy, e.nextOn && `à refaire le ${dateFr(e.nextOn)}`].filter(Boolean).join(" · ")}</p>{e.detail && <p className="whitespace-pre-wrap">{e.detail}</p>}</li>)}</ul></Part>}
      {papers.length > 0 && <Part title="Documents"><ul className={list}>{papers.map((d) => <li key={d.id} className="py-2"><a href={file(d.id)} className="text-accent hover:underline">{d.name}</a></li>)}</ul></Part>}
      {photos.length > 0 && <Part title="Photos"><ul className={list}>{photos.map((d) => <li key={d.id} className="py-2"><a href={file(d.id)} className="text-accent hover:underline">{d.name}</a></li>)}</ul></Part>}
      <p className="text-[13px] text-ink-2">Lien personnel, valable jusqu&apos;au {dateFr(r.building.expiresAt)}. Ce passeport ne remplace pas le carnet d&apos;information du logement, que le propriétaire établit. {r.contact && `Contact : ${r.contact}`}</p>
    </main>
  );
}
