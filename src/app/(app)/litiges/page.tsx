import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can, grantOf } from "@/server/permissions";
import { orNotFound } from "@/server/lib/page";
import { canDispute, listDisputes } from "@/server/services/disputes";
import { listSites } from "@/server/services/sites";
import { listClients } from "@/server/services/clients";
import { AddPanel } from "@/components/add-panel";
import { PhotoIntro } from "@/components/photo-card";
import { photoFor } from "@/lib/modules";
import { Asks } from "@/components/asks";
import { firstOf } from "@/lib/ask-quick";
import { ActionForm } from "@/components/action-form";
import { Field, PageHeader, Select, TextArea } from "@/components/ui";
import { createDisputeAction } from "@/app/_actions/followup";
import { EVIDENCE_LIMIT } from "@/lib/evidence";
import { dateFr } from "@/lib/format";

export const metadata = { title: "Litiges" };

export default async function DisputesPage({ searchParams }: { searchParams: Promise<{ site?: string }> }) {
  const ctx = await requireCtx();
  if (!canDispute(ctx)) notFound();
  const { site } = await searchParams;
  const allSites = grantOf(ctx, "sites.write")?.scope === "all";
  const [rows, sites, clients] = await Promise.all([orNotFound(listDisputes(ctx, site || undefined)), listSites(ctx, {}), allSites && can(ctx, "clients.read") ? listClients(ctx, {}) : []]);
  const create = (
    <AddPanel label="Ouvrir un dossier" intro="Quelques mots suffisent. Les preuves déjà dans BTP IA sont cherchées toutes seules.">
      <ActionForm action={createDisputeAction} hideSubmit>
        <Asks submit="Ouvrir le dossier" asks={[
          { q: "Que s'est-il passé ?", bare: true, quick: [{ name: "title", options: ["Facture non payée", "Retard contesté", "Malfaçon reprochée", "Travaux en plus refusés", "Dégât sur le chantier"].map((x) => ({ value: x, label: x })), go: true }], fields: <Field label="Titre" name="title" required maxLength={200} placeholder="Retard contesté, malfaçon…" /> },
          { q: "Sur quel chantier ?", any: { in: "[name=siteId], [name=clientId]", say: clients.length > 0 ? "Choisissez un chantier ou un client." : "Choisissez un chantier." }, why: clients.length > 0 ? "Sans chantier, choisissez le client." : undefined, quick: site ? undefined : [{ name: "siteId", options: firstOf(sites.map((s) => ({ value: s.id, label: s.name }))), go: true }], fields: <><Select label="Chantier" name="siteId" defaultValue={site ?? ""} options={[...(allSites ? [{ value: "", label: "Aucun" }] : []), ...sites.map((s) => ({ value: s.id, label: s.name }))]} />{clients.length > 0 && <Select label="Ou client" name="clientId" options={[{ value: "", label: "Aucun" }, ...clients.map((c) => ({ value: c.id, label: c.name }))]} />}</> },
          { q: "Racontez avec vos mots", why: "Ce que l'autre conteste, et ce que vous répondez.", bare: true, fields: <TextArea label="Ce qui est contesté" name="subject" rows={5} maxLength={4000} /> },
          { q: "Entre quelles dates ?", why: "Je chercherai les photos, messages et documents de cette période. Sans date, je prends tout le chantier.", fields: <><Field label="Du" name="fromDate" type="date" /><Field label="Au" name="toDate" type="date" /></> },
        ]} />
      </ActionForm>
    </AddPanel>
  );
  return (
    <>
      <PageHeader title="Litiges" subtitle={site ? sites.find((s) => s.id === site)?.name : "Un désaccord ? Vos preuves, datées et rangées, prêtes à être montrées."} actions={create} />
      {rows.length ? (
        <ul className="grid gap-4 lg:grid-cols-2">
          {rows.map((d) => (
            <li key={d.id}>
              <Link href={`/litiges/${d.id}`} className="press card flex h-full items-stretch overflow-hidden hover:border-line-2">
                <span className="photo relative w-32 shrink-0 sm:w-44">
                  {/* eslint-disable-next-line @next/next/no-img-element -- photo fournie avec l'application. */}
                  <img src={photoFor(d.siteName, d.title)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col p-4 sm:p-5">
                  <span className={`text-sm font-semibold ${d.status === "open" ? "text-warn" : "text-ink-2"}`}>{d.status === "open" ? "En cours" : "Clos"}</span>
                  <span className="mt-0.5 text-lg font-semibold leading-snug">{d.title}</span>
                  <span className="mt-1 truncate text-sm text-ink-2">{d.siteName ?? d.clientName ?? d.number}</span>
                  <span className="mt-auto flex items-end justify-between gap-3 pt-4 text-sm text-ink-2"><span><b className="text-2xl font-semibold tabular-nums text-ink">{d.items}</b> preuve{d.items > 1 ? "s" : ""}</span><span>{dateFr(d.createdAt)}</span></span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <PhotoIntro photo="/site-artisan/facade.webp" title="Aucun litige. Tant mieux." text="Le jour où un client conteste, ouvrez un dossier : BTP IA retrouve seul ce qui vous défend." steps={["Dites ce qui est contesté", "Photos, messages, devis et factures sont rassemblés", "Il vous dit ce qui manque et prépare le dossier"]} />
      )}
      <p className="mt-5 max-w-3xl text-[13px] text-ink-2">{EVIDENCE_LIMIT}</p>
    </>
  );
}
