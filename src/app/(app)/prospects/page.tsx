import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listProspects, PROSPECT_STATUSES, prospectStats } from "@/server/services/prospects";
import { FileUp } from "lucide-react";
import { AddPanel } from "@/components/add-panel";
import { PhotoIntro } from "@/components/photo-card";
import { Asks } from "@/components/asks";
import { dayChoices } from "@/lib/ask-quick";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, LinkButton, PageHeader, Select, Table, Td, TextArea } from "@/components/ui";
import { createProspectAction, importProspectsAction } from "@/app/_actions/prospects";
import { Bars, PALETTE } from "@/components/charts";
import { dateFr, PROSPECT_SOURCE, PROSPECT_STATUS } from "@/lib/format";

export const metadata = { title: "Prospection" };

export default async function ProspectsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!can(ctx, "prospects.read")) return <PageHeader title="Prospection" subtitle="Vous n'avez pas accès à la prospection." />;
  const sp = await searchParams;
  const [rows, st] = await Promise.all([listProspects(ctx, { q: sp.q?.slice(0, 100), status: sp.status }), prospectStats(ctx)]);
  const write = can(ctx, "prospects.write");
  return (
    <>
      <PageHeader
        title="Prospection"
        subtitle="Annonces de travaux, demandes reçues, prospects et campagnes email. Aucune campagne ne part sans validation."
        actions={
          <>
            {write && <AddPanel label="Ajouter un prospect"><ActionForm action={createProspectAction} hideSubmit>
                <Asks submit="Ajouter" asks={[
                  { q: "Un professionnel ou un particulier ?", bare: true, quick: [{ name: "kind", options: [{ value: "company", label: "Un professionnel" }, { value: "individual", label: "Un particulier" }], only: true, go: true }], fields: <Select label="Type" name="kind" options={[{ value: "company", label: "Professionnel" }, { value: "individual", label: "Particulier" }]} /> },
                  { q: "Comment s'appelle-t-il ?", bare: true, fields: <Field label="Nom (entreprise ou personne)" name="name" required maxLength={200} /> },
                  { q: "Comment le joindre ?", fields: <><Field label="Contact" name="contactName" /><Field label="Téléphone" name="phone" type="tel" /><Field label="Email" name="email" type="email" /><Field label="Ville" name="city" /></> },
                  { q: "Comment l'avez-vous connu ?", why: "La loi demande de le savoir avant d'écrire ou d'appeler.", bare: true, quick: [{ name: "legalBasis", options: [{ value: "request", label: "Il m'a contacté" }, { value: "consent", label: "Il a donné son accord" }, { value: "legitimate_interest", label: "C'est un professionnel que je vise" }], only: true, go: true }], fields: <Select label="Base légale" name="legalBasis" defaultValue="legitimate_interest" options={[{ value: "legitimate_interest", label: "Intérêt légitime (professionnel)" }, { value: "consent", label: "Consentement recueilli" }, { value: "request", label: "Demande reçue (réponse seulement)" }]} /> },
                  { q: "Quand et comment a-t-il donné son accord ?", when: { name: "legalBasis", is: ["consent"] }, fields: <><Field label="Accord donné le" name="consentAt" type="date" /><Field label="Comment l'accord a été donné" name="consentSource" maxLength={300} placeholder="Formulaire du site, salon…" /></> },
                  { q: "Quand le recontacter ?", why: "Rien n'est obligatoire.", quick: [{ name: "nextActionAt", options: dayChoices() }], fields: <><Field label="Prochaine action le" name="nextActionAt" type="date" /><Field label="Segment" name="segment" placeholder="Syndic, architecte…" /><TextArea label="Notes" name="notes" rows={2} maxLength={4000} className="sm:col-span-2" /></> },
                ]} />
              </ActionForm></AddPanel>}
            {write && <AddPanel label="Importer un fichier" variant="secondary" icon={<FileUp size={17} aria-hidden />}><ActionForm action={importProspectsAction} submit="Importer" variant="secondary">
                <div className="space-y-3">
                  <input type="file" name="file" accept=".csv,text/csv" required aria-label="Fichier CSV" className="block w-full text-sm" />
                  <Field label="Segment par défaut" name="segment" />
                  <Select label="Base légale" name="legalBasis" options={[{ value: "legitimate_interest", label: "Intérêt légitime (professionnels)" }, { value: "consent", label: "Consentement recueilli" }]} />
                  <Field label="Accord donné le" name="consentAt" type="date" />
                  <Field label="Comment l'accord a été donné" name="consentSource" maxLength={300} hint="Obligatoires si « Consentement recueilli ». Sans accord enregistré, aucun email de campagne ne part." />
                  <p className="text-xs text-muted">Colonnes reconnues : nom, contact, email, téléphone, ville, type, segment. Les particuliers sans consentement sont refusés. Les adresses opposées ne sont jamais réimportées.</p>
                </div>
              </ActionForm></AddPanel>}
            <LinkButton href="/prospects/channels">Canaux</LinkButton>
            <LinkButton href="/prospects/campaigns">Campagnes email</LinkButton>
            <LinkButton href="/prospects/ads">Publicités</LinkButton>
            <LinkButton href="/prospects/requests">Annonces de travaux</LinkButton>
          </>
        }
      />
      {st.total === 0 && !sp.q && !sp.status ? <PhotoIntro photo="/site-artisan/toit.webp" title="Trouver vos prochains chantiers" text="Répondez aux annonces de travaux près de chez vous, et gardez une trace de chaque contact jusqu'à la signature."><LinkButton href="/prospects/requests" variant="primary">Voir les annonces de travaux</LinkButton></PhotoIntro> : <>
      {st.total > 0 && (
        <Card title="Du premier contact au client" icon={null} className="mb-4" actions={<span className="text-sm text-ink-2">{st.refused} refus{st.reasons[0] && st.reasons[0].reason !== "Non précisée" ? ` (surtout : ${st.reasons[0].reason})` : ""} · {st.unsubscribed} opposition{st.unsubscribed > 1 ? "s" : ""}</span>}>
          <Bars rows={([["Prospects", st.total, PALETTE.neutral], ["Contactés", st.contacted, PALETTE.revenue], ["Ont répondu", st.replied, PALETTE.revenue], ["Rendez-vous", st.meetings, PALETTE.revenue], ["Clients", st.converted, PALETTE.ok]] as const).map(([label, n, color], i, all) => ({ id: label, label, parts: [{ label, value: n, color }], text: String(n), detail: i > 1 && all[i - 1][1] ? `${Math.round((n / all[i - 1][1]) * 100)} % de l'étape d'avant` : undefined }))} />
        </Card>
      )}
        <Card
          title="Prospects"
          actions={
            <form className="flex flex-wrap gap-2" role="search">
              <input name="q" defaultValue={sp.q} placeholder="Nom, contact, ville" aria-label="Rechercher" className="rounded-lg border border-line bg-paper px-2.5 py-1.5 text-sm" />
              <select name="status" defaultValue={sp.status ?? ""} aria-label="Statut" className="rounded-lg border border-line bg-paper px-2 py-1.5 text-sm">
                <option value="">Tous</option>
                {PROSPECT_STATUSES.map((s) => <option key={s} value={s}>{PROSPECT_STATUS[s].label}</option>)}
              </select>
              <button className="press rounded-lg border border-line px-3 text-sm">Filtrer</button>
            </form>
          }
        >
          {rows.length === 0 ? (
            <Empty>{sp.q || sp.status ? "Aucun prospect ne correspond." : "Aucun prospect. Ajoutez-en un, importez un fichier, ou demandez à l'assistant de préparer une campagne."}</Empty>
          ) : (
            <Table head={["Prospect", "Origine", "Dernier contact", "Prochaine action", "Statut"]}>
              {rows.map((p) => (
                <tr key={p.id} className="border-t border-line">
                  <Td>
                    <Link href={`/prospects/${p.id}`} className="font-medium hover:underline">{p.name}</Link>
                    <div className="text-xs text-muted">{[p.contactName, p.city].filter(Boolean).join(" · ")}</div>
                  </Td>
                  <Td>{PROSPECT_SOURCE[p.source] ?? p.source}{p.segment && <div className="text-xs text-muted">{p.segment}</div>}</Td>
                  <Td>{p.lastContactAt ? dateFr(p.lastContactAt) : "—"}</Td>
                  <Td className={p.nextActionAt && p.nextActionAt < new Date() ? "text-danger" : undefined}>{p.nextActionAt ? dateFr(p.nextActionAt) : "—"}</Td>
                  <Td><Badge tone={PROSPECT_STATUS[p.status]?.tone}>{PROSPECT_STATUS[p.status]?.label ?? p.status}</Badge></Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </>}
    </>
  );
}
