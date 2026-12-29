import { Images } from "lucide-react";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { listSocialPosts, socialCounts, socialSetup, type SocialItem } from "@/server/services/social";
import { PAGE_SIZE } from "@/server/services/_base";
import { ActionForm } from "@/components/action-form";
import { BrandIcon, type Brand } from "@/components/brand-icons";
import { EmojiText } from "@/components/emoji";
import { ConnectLink, Pending } from "@/components/provider-link";
import { TargetBadge } from "@/components/social-targets";
import { Badge, Card, Empty, LinkButton, PageHeader, Pager, Select } from "@/components/ui";
import { disconnectAction } from "@/app/_actions/connections";
import { socialPageAction } from "@/app/_actions/social";
import { dateFr, dateTimeFr } from "@/lib/format";
import { NEEDS_PERSON, SOCIAL_VIEWS, type SocialView } from "@/lib/social";

export const metadata = { title: "Réseaux sociaux" };

const VIEW: Record<SocialView, string> = { upcoming: "À venir", draft: "Brouillons", done: "Terminées" };
const EMPTY: Record<SocialView, string> = { upcoming: "Rien de programmé pour l'instant.", draft: "Aucun brouillon.", done: "Aucune publication terminée." };
const LINKED: Record<string, string> = { meta_social: "Facebook et Instagram reliés.", linkedin: "LinkedIn relié." };

function PostRow({ item: { post, siteName, targets } }: { item: SocialItem }) {
  const mine = targets.some((t) => NEEDS_PERSON.includes(t.status));
  return (
    <li>
      <Link href={`/publications/${post.id}`} className="card press flex gap-3.5 p-3.5 hover:bg-soft">
        {post.photoIds.length ? (
          <span className="relative h-20 w-20 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element -- fichier privé servi avec contrôle d'accès */}
            <img src={`/api/documents/${post.photoIds[0]}?size=thumb`} alt="" loading="lazy" className="h-20 w-20 rounded-lg border border-line object-cover" />
            {post.photoIds.length > 1 && <span className="absolute right-1 bottom-1 inline-flex items-center gap-1 rounded-full bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white"><Images size={11} aria-hidden /> {post.photoIds.length}</span>}
          </span>
        ) : null}
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
            {post.status === "draft" ? "Brouillon" : post.scheduledAt ? dateTimeFr(post.scheduledAt) : ""}
            {mine && <span className="text-xs font-semibold text-warn">Un geste à faire</span>}
          </span>
          <span className="mt-0.5 line-clamp-2 text-sm [overflow-wrap:anywhere]"><EmojiText>{post.body || "Photos sans texte"}</EmojiText></span>
          <span className="mt-2 flex flex-wrap items-center gap-1.5">{targets.map((t) => <TargetBadge key={t.id} t={t} draft={post.status === "draft"} />)}{siteName && <span className="text-xs text-muted">{siteName}</span>}</span>
        </span>
      </Link>
    </li>
  );
}

type Setup = Awaited<ReturnType<typeof socialSetup>>;

function Account({ p, brand, title, account, admin, children }: { p: "meta_social" | "linkedin"; brand: Brand; title: string; account: Setup["meta"]; admin: boolean; children: React.ReactNode }) {
  const bad = account && account.status !== "connected";
  const soon = account?.until && new Date(account.until).getTime() - new Date().getTime() < 21 * 86_400_000;
  return (
    <Card title={<span className="flex items-center gap-2"><BrandIcon brand={brand} size={22} /> {title}</span>} actions={<Badge tone={bad ? "red" : account ? "green" : "gray"}>{bad ? "À relier à nouveau" : account ? "Relié" : "Pas encore relié"}</Badge>}>
      <div className="space-y-3 text-sm">
        {children}
        {account?.lastError && <p className="text-danger">{account.lastError}</p>}
        {account && !bad && account.until && <p className={soon ? "text-warn" : "text-xs text-muted"}>À relier à nouveau avant le {dateFr(new Date(account.until))}.</p>}
        {admin && account && account.pages.length > 1 && (
          <ActionForm action={socialPageAction} submit="Choisir cette page" className="space-y-2">
            <input type="hidden" name="provider" value={p} />
            <Select label="Page de l'entreprise" name="pageId" defaultValue={account.pageId ?? ""} options={account.pages.map((x) => ({ value: x.id, label: x.name }))} />
          </ActionForm>
        )}
        {admin && (!account || bad || soon) && <><ConnectLink p={p} brand={brand} label={account ? "Relier à nouveau" : `Relier ${title}`} />{!account && <Pending p={p} />}</>}
        {admin && account && <ActionForm action={disconnectAction} submit="Déconnecter" variant="danger"><input type="hidden" name="provider" value={p} /></ActionForm>}
        {!admin && !account && <p className="text-muted">La direction peut relier ce compte.</p>}
      </div>
    </Card>
  );
}

export default async function SocialPage({ searchParams }: { searchParams: Promise<{ view?: string; page?: string; ok?: string; error?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "prospects.read");
  const sp = await searchParams;
  const view = SOCIAL_VIEWS.find((v) => v === sp.view) ?? "upcoming";
  const page = Math.max(1, Number(sp.page) || 1);
  const [setup, found, n] = await Promise.all([socialSetup(ctx), listSocialPosts(ctx, view, page), socialCounts(ctx)]);
  const admin = can(ctx, "admin.settings"), write = can(ctx, "prospects.write");
  const { facebook, instagram, linkedin } = setup.accounts;
  return (
    <>
      <PageHeader title="Réseaux sociaux" subtitle="Écrivez vos publications à l'avance, avec les photos de vos chantiers. Rien ne part sans vous." actions={write && <LinkButton href="/publications/nouvelle" variant="primary">Nouvelle publication</LinkButton>} />
      {sp.ok && <p role="status" className="mb-4 rounded-lg border border-ok-line bg-ok-soft px-3 py-2 text-sm text-ok">{LINKED[sp.ok] ?? sp.ok.slice(0, 200)}</p>}
      {sp.error && <p role="alert" className="mb-4 rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger">{sp.error}</p>}
      <div className="grid gap-4 *:min-w-0 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <nav aria-label="Publications" className="flex flex-wrap gap-2">
            {SOCIAL_VIEWS.map((v) => <Link key={v} href={v === "upcoming" ? "/publications" : `/publications?view=${v}`} aria-current={v === view ? "page" : undefined} className={`rounded-lg px-3 py-1.5 text-sm ${v === view ? "bg-brand text-white" : "border border-line bg-paper hover:bg-soft"}`}>{VIEW[v]} ({n[v]})</Link>)}
          </nav>
          {found.length ? <ul className="space-y-3">{found.slice(0, PAGE_SIZE).map((x) => <PostRow key={x.post.id} item={x} />)}</ul> : <Card><Empty>{EMPTY[view]}</Empty></Card>}
          <Pager path="/publications" params={{ view: view === "upcoming" ? undefined : view }} page={page} more={found.length > PAGE_SIZE} />
        </div>
        <div className="space-y-4">
          <Account p="meta_social" brand="facebook" title="Facebook et Instagram" account={setup.meta} admin={admin}>
            {setup.meta ? (
              <>
                {facebook && <p>Page Facebook : <b className="font-semibold">{facebook.name}</b></p>}
                {instagram ? <p>Instagram : <b className="font-semibold">{instagram.name}</b></p> : setup.meta.status === "connected" && <p className="text-ink-2">Aucun compte Instagram professionnel n&apos;est lié à cette page. Liez-le depuis les réglages de votre page Facebook, puis reliez à nouveau ici.</p>}
              </>
            ) : <p className="text-ink-2">Il faut une page Facebook d&apos;entreprise. Pour Instagram, un compte professionnel lié à cette page.</p>}
          </Account>
          <Account p="linkedin" brand="linkedin" title="LinkedIn" account={setup.linkedin} admin={admin}>
            {setup.linkedin ? linkedin && <p>Page : <b className="font-semibold">{linkedin.name}</b></p> : <p className="text-ink-2">Il faut une page LinkedIn d&apos;entreprise, dont vous êtes administrateur.</p>}
          </Account>
          <Card title="Sans compte relié">
            <p className="text-sm">BTP IA vous prévient à l&apos;heure choisie. Le texte et les photos sont prêts : vous les partagez vers l&apos;application du réseau en quelques gestes.</p>
            <p className="mt-2 text-sm text-ink-2">Après avoir relié un compte, ouvrez les publications déjà programmées et enregistrez-les pour qu&apos;elles partent toutes seules.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
