import Link from "next/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { AD_CHANNELS, adsCap, adsCommitted, isManual, listAds } from "@/server/services/ads";
import { BrandIcon, type Brand } from "@/components/brand-icons";
import { Badge, Card, Empty, LinkButton, PageHeader, Stat, Table, Td } from "@/components/ui";
import { AD_CHANNEL, AD_STATUS, dateFr, euros } from "@/lib/format";

export const metadata = { title: "Publicités" };

const WHEN: Record<string, string> = {
  meta: "Pour donner envie : salle de bains, façade, terrasse. Photo avant/après.",
  google: "Pour les besoins immédiats : fuite, panne, « plombier près de chez moi ».",
  leboncoin: "Texte préparé, dépôt à la main. Les réponses arrivent dans vos prospects.",
  facebook_group: "Message prêt à coller dans les groupes de votre ville, avec votre lien de demande.",
};

export default async function AdsPage() {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!can(ctx, "prospects.read")) return <PageHeader title="Publicités" subtitle="Vous n'avez pas accès à la prospection." />;
  const [rows, committed] = await Promise.all([listAds(ctx), adsCommitted(ctx)]);
  const spend = rows.reduce((a, r) => a + (r.stats.spendCents ?? 0), 0);
  // Coût par demande : seulement les canaux dont la dépense est connue.
  const paid = rows.filter((r) => !isManual(r.channel)).reduce((a, r) => a + r.leads, 0);
  return (
    <>
      <PageHeader title="Publicités" subtitle={<><Link href="/prospects" className="underline">Prospects</Link> · chaque demande reçue devient un prospect, rattaché à sa publicité.</>} actions={<LinkButton href="/prospects/channels">Canaux</LinkButton>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Demandes reçues" value={rows.reduce((a, r) => a + r.leads, 0)} hint={`${rows.reduce((a, r) => a + r.won, 0)} devenue(s) client`} />
        <Stat label="Dépensé" value={euros(spend)} />
        <Stat label="Coût par demande" value={paid ? euros(Math.round(spend / paid)) : "—"} />
        <Stat label="Engagé ce mois-ci" value={euros(committed)} hint={`plafond ${euros(adsCap(ctx))}`} />
      </div>
      {can(ctx, "prospects.write") && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {AD_CHANNELS.map((c) => (
            <Link key={c} href={`/prospects/ads/new?channel=${c}`} className="press rounded-[var(--radius-card)] border border-line bg-paper p-4 hover:bg-soft">
              <span className="flex items-center gap-2 text-sm font-medium"><BrandIcon brand={c as Brand} size={24} /> {AD_CHANNEL[c]}</span>
              <span className="mt-2 block text-xs text-muted">{WHEN[c]}</span>
              <span className="mt-2 block text-xs font-medium text-accent">Créer</span>
            </Link>
          ))}
        </div>
      )}
      <Card title="Toutes les publicités">
        {rows.length === 0 ? (
          <Empty>Aucune publicité. Choisissez un canal ci-dessus, ou demandez à l&apos;assistant d&apos;en préparer une.</Empty>
        ) : (
          <Table head={["Publicité", "Statut", "Demandes", "Dépensé", "Clics", "Fin"]}>
            {rows.map((a) => (
              <tr key={a.id}>
                <Td>
                  <Link href={`/prospects/ads/${a.id}`} className="font-medium hover:underline">{a.name}</Link>
                  <div className="text-xs text-muted">{AD_CHANNEL[a.channel]}{a.city ? ` · ${a.city}` : ""}</div>
                </Td>
                <Td><Badge tone={AD_STATUS[a.status]?.tone}>{AD_STATUS[a.status]?.label}</Badge>{a.lastError && <div className="mt-1 max-w-56 text-xs text-danger">{a.lastError}</div>}</Td>
                <Td className="tabular-nums">{a.leads}</Td>
                <Td className="tabular-nums">{isManual(a.channel) ? "—" : `${euros(a.stats.spendCents ?? 0)} / ${euros(a.budgetCents)}`}</Td>
                <Td className="tabular-nums">{a.stats.clicks ?? "—"}</Td>
                <Td>{a.endsAt ? dateFr(a.endsAt) : "—"}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
