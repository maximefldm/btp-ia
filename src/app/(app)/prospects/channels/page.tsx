import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { nativeApp } from "@/server/lib/native";
import { getConnection, getEmailConnection, providerReady } from "@/server/integrations/connections";
import type { GoogleAdsConfig } from "@/server/integrations/google-ads";
import type { MetaAdsConfig } from "@/server/integrations/meta-ads";
import { adsCap, adsCommitted } from "@/server/services/ads";
import { leadPageUrl } from "@/server/services/leads";
import { ActionForm } from "@/components/action-form";
import { BrandIcon, type Brand } from "@/components/brand-icons";
import { CopyButton } from "@/components/copy-button";
import { Badge, Card, Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { disconnectAction } from "@/app/_actions/connections";
import { adsCapAction, connectLeadEmailsAction, selectAdAccountAction } from "@/app/_actions/ads";
import { euros } from "@/lib/format";

export const metadata = { title: "Canaux de prospection" };

type Conn = Awaited<ReturnType<typeof getConnection>>;
const on = (c: Conn) => c?.status === "connected";

function Status({ c }: { c: Conn }) {
  if (!c || c.status === "disconnected") return <Badge>Non relié</Badge>;
  return c.status === "error" ? <Badge tone="red">À reconnecter</Badge> : <Badge tone="green">Relié</Badge>;
}
const Title = ({ brand, children }: { brand: Brand; children: React.ReactNode }) => <span className="flex items-center gap-2"><BrandIcon brand={brand} size={22} /> {children}</span>;

function Disconnect({ p }: { p: string }) {
  return (
    <ActionForm action={disconnectAction} submit="Déconnecter" variant="danger">
      <input type="hidden" name="provider" value={p} />
    </ActionForm>
  );
}

async function AdAccount({ c, p, admin, label }: { c: Conn; p: "meta_ads" | "google_ads"; admin: boolean; label: string }) {
  if (c && on(c)) {
    const cfg = c.config as unknown as (MetaAdsConfig | GoogleAdsConfig) & { pages?: MetaAdsConfig["pages"]; pageId?: string };
    const several = cfg.accounts.length > 1 || (cfg.pages?.length ?? 0) > 1;
    return (
      <div className="mt-3 space-y-3">
        <p className="text-sm">
          <span className="font-medium">{c.label}</span> <span className="text-muted">· compte publicitaire {cfg.accounts.find((a) => a.id === cfg.accountId)?.name}</span>
        </p>
        {admin && several && (
          <ActionForm action={selectAdAccountAction} submit="Utiliser" variant="secondary" className="space-y-3">
            <input type="hidden" name="provider" value={p} />
            {cfg.pages && <Select label="Page Facebook" name="pageId" defaultValue={cfg.pageId} options={cfg.pages.map((x) => ({ value: x.id, label: x.name }))} />}
            <Select label="Compte publicitaire" name="accountId" defaultValue={cfg.accountId} options={cfg.accounts.map((x) => ({ value: x.id, label: `${x.name} (${x.currency})` }))} />
          </ActionForm>
        )}
        {admin && <Disconnect p={p} />}
        {admin && <p className="text-xs text-muted">Déconnecter met d&apos;abord en pause les publicités en ligne.</p>}
      </div>
    );
  }
  if (admin && (await nativeApp())) return <p className="mt-3 text-sm">À relier une fois depuis un ordinateur, dans Prospects puis Canaux.</p>;
  if (!admin) return <p className="mt-3 text-sm text-muted">Demandez au patron de relier le compte.</p>;
  if (!providerReady(p).ok) return <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">Branchement prêt, en attente d&apos;activation par BTP IA (validation de l&apos;application chez {p === "meta_ads" ? "Meta" : "Google"}). Vous pouvez déjà préparer vos publicités.</p>;
  return (
    <>
      {c?.lastError && c.status === "error" && <p className="mt-3 text-sm text-danger">{c.lastError}</p>}
      <a href={`/api/integrations/oauth/${p}/start`} className="press mt-3 inline-block rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">{label}</a>
    </>
  );
}

export default async function ChannelsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!can(ctx, "prospects.read")) return <PageHeader title="Canaux" subtitle="Vous n'avez pas accès à la prospection." />;
  const sp = await searchParams;
  const admin = can(ctx, "admin.settings");
  const [meta, google, lbc, platforms, mail, committed] = await Promise.all([
    getConnection(ctx.companyId, "meta_ads"),
    getConnection(ctx.companyId, "google_ads"),
    getConnection(ctx.companyId, "leboncoin"),
    getConnection(ctx.companyId, "lead_emails"),
    getEmailConnection(ctx.companyId),
    adsCommitted(ctx),
  ]);
  const needMail = !mail && (
    <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">Reliez d&apos;abord la boîte mail qui reçoit ces messages : {can(ctx, "admin.settings") ? <Link href="/settings/connections" className="underline">Connexions</Link> : "à demander à la direction"}.</p>
  );
  const page = leadPageUrl(ctx.companyId);
  return (
    <>
      <PageHeader title="Canaux de prospection" subtitle={<><Link href="/prospects" className="underline">Prospects</Link> · reliez vos comptes : les publicités partent de là, les demandes reviennent ici.</>} actions={<LinkButton href="/prospects/ads" variant="primary">Publicités</LinkButton>} />
      {sp.ok && <p role="status" className="mb-4 rounded-lg border border-ok-line bg-ok-soft px-3 py-2 text-sm text-ok">Compte relié.</p>}
      {sp.error && <p role="alert" className="mb-4 rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger">{sp.error}</p>}
      <div className="grid gap-4 *:min-w-0 lg:grid-cols-2">
        <Card title={<Title brand="meta">Facebook et Instagram</Title>} actions={<Status c={meta} />}>
          <p className="text-sm text-muted">Publicité avec vos photos de chantier et formulaire de demande intégré. Vous payez Meta directement.</p>
          <AdAccount c={meta} p="meta_ads" admin={admin} label="Relier Facebook et Instagram" />
        </Card>
        <Card title={<Title brand="google">Google Ads</Title>} actions={<Status c={google} />}>
          <p className="text-sm text-muted">Votre annonce apparaît quand quelqu&apos;un cherche votre métier dans votre ville. Vous payez Google directement.</p>
          <AdAccount c={google} p="google_ads" admin={admin} label="Relier Google Ads" />
        </Card>
        <Card title={<Title brand="leboncoin">Leboncoin</Title>} actions={<Status c={lbc} />}>
          <p className="text-sm text-muted">Leboncoin ne permet pas aux logiciels de déposer une annonce de services. BTP IA prépare le texte, vous le déposez, et les réponses reçues par email deviennent des prospects. Vos alertes email Leboncoin alimentent aussi les <Link href="/prospects/requests" className="underline">annonces de travaux</Link>.</p>
          {on(lbc) ? admin && <Disconnect p="leboncoin" /> : admin && (
            <ActionForm action={connectLeadEmailsAction} submit="Suivre les réponses Leboncoin" className="mt-1">
              <input type="hidden" name="provider" value="leboncoin" />
            </ActionForm>
          )}
          {needMail}
        </Card>
        <Card title={<Title brand="email">Plateformes de mise en relation</Title>} actions={<Status c={platforms} />}>
          <p className="text-sm text-muted">Vous achetez des contacts ailleurs ? Indiquez l&apos;adresse d&apos;envoi de la plateforme : ses emails contenant des coordonnées deviennent des prospects, les autres des <Link href="/prospects/requests" className="underline">annonces de travaux</Link>.</p>
          {on(platforms) && <p className="mt-3 text-sm font-medium">{platforms!.label}</p>}
          {admin && (
            <ActionForm action={connectLeadEmailsAction} submit={on(platforms) ? "Mettre à jour" : "Suivre ces emails"} variant="secondary" className="mt-3">
              <input type="hidden" name="provider" value="lead_emails" />
              <Field label="Domaines, séparés par des virgules" name="domains" required placeholder="plateforme.fr, autre-site.com" defaultValue={(platforms?.config as { domains?: string[] })?.domains?.join(", ") ?? ""} />
            </ActionForm>
          )}
          {on(platforms) && admin && <Disconnect p="lead_emails" />}
          {needMail}
        </Card>
        <Card title="Votre page de demande de devis">
          <p className="text-sm text-muted">Un lien à mettre sur votre site, votre fiche Google, vos groupes Facebook ou votre signature. Chaque demande arrive dans vos prospects.</p>
          <div className="mt-3 flex items-center gap-2">
            <a href={page} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate rounded-lg bg-soft px-3 py-2 text-sm underline">{page}</a>
            <CopyButton text={page} />
          </div>
        </Card>
        <Card title="Plafond publicitaire du mois">
          <p className="text-sm text-muted">{euros(committed)} engagés ce mois-ci sur {euros(adsCap(ctx))}. Au-delà, aucune publicité ne peut être lancée, ni par vous ni par l&apos;assistant.</p>
          {admin && (
            <ActionForm action={adsCapAction} className="mt-3">
              <Field label="Plafond (€ par mois)" name="cap" inputMode="decimal" required defaultValue={String(adsCap(ctx) / 100)} />
            </ActionForm>
          )}
        </Card>
      </div>
    </>
  );
}
