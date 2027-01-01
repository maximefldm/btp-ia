import { redirect } from "next/navigation";
import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { PAGE_SIZE } from "@/server/services/_base";
import { can } from "@/server/permissions";
import { listSites } from "@/server/services/sites";
import { agencyChoices } from "@/server/services/agencies";
import { siteForecasts } from "@/server/services/forecast";
import { Badge, Card, Empty, LinkButton, PageHeader, Pager, Table, Td } from "@/components/ui";
import { SITE_STATUS, datesFr, euros, euros0 } from "@/lib/format";
import { PhotoCard, PhotoGrid, PhotoIntro, PhotoTag } from "@/components/photo-card";
import { siteCovers } from "@/server/services/documents";
import { photoFor } from "@/lib/modules";
import { PALETTE, Progress, Timeline, siteColor } from "@/components/charts";

export const metadata = { title: "Chantiers" };

export default async function SitesPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; page?: string; vue?: string; agence?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  const { q, status, vue, agence, page: pageParam } = await searchParams;
  const page = Math.max(1, Math.trunc(Number(pageParam)) || 1);
  const [found, forecasts, agencies] = await Promise.all([listSites(ctx, { q, status, agencyId: agence || undefined, page }), siteForecasts(ctx), ctx.role === "subcontractor" ? [] : agencyChoices(ctx)]);
  const rows = found.slice(0, PAGE_SIZE);
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const open = rows.filter((s) => s.status !== "completed" && (s.startDate || s.endDate));
  const calendar = vue === "calendrier" && open.length > 0, photos = !calendar && vue !== "liste";
  const covers = photos ? await siteCovers(ctx, rows.map((s) => s.id)) : new Map<string, string>();
  const undated = rows.length - open.length;
  const view = (v?: string) => `/sites?${new URLSearchParams(Object.entries({ q, status, agence, vue: v }).filter((e): e is [string, string] => !!e[1]))}`;
  const isLate = (s: (typeof rows)[number]) => s.status === "delayed" || ["late", "both"].includes(forecasts.find((f) => f.siteId === s.id)?.risk ?? "");
  return (
    <>
      <PageHeader title="Chantiers" actions={<><LinkButton href="/sites/map">Carte</LinkButton>{ctx.role !== "subcontractor" && can(ctx, "documents.read") && <LinkButton href="/sites/drawings">Plans et 3D</LinkButton>}{can(ctx, "quotes.read") && <LinkButton href="/sites/land">Études de terrain</LinkButton>}{can(ctx, "sites.write") && ctx.grants.get("sites.write")?.scope === "all" && <LinkButton href="/sites/new" variant="primary">Nouveau chantier</LinkButton>}</>} />
      <div>
        <form className="mb-4 flex flex-wrap gap-2">
          <input name="q" type="search" aria-label="Rechercher un chantier" defaultValue={q} placeholder="Rechercher (nom, client, ville, référence)" className="min-w-60 flex-1 rounded-lg border border-line px-3 py-2 text-sm" />
          <select name="status" defaultValue={status ?? ""} className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Statut">
            <option value="">Tous les statuts actifs</option>
            {Object.entries(SITE_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          {agencies.length > 0 && (
            <select name="agence" defaultValue={agence ?? ""} className="rounded-lg border border-line px-3 py-2 text-sm" aria-label="Établissement">
              <option value="">Tous les établissements</option>
              {agencies.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
          {vue && <input type="hidden" name="vue" value={vue} />}
          <button className="press rounded-lg border border-line px-3 py-2 text-sm">Filtrer</button>
        </form>
        {rows.length > 0 && (
          <nav aria-label="Affichage" className="mb-4 inline-flex rounded-lg bg-soft p-1 text-sm">
            {([["Photos", undefined, photos], ["Calendrier", "calendrier", calendar], ["Liste", "liste", !calendar && !photos]] as const).map(([label, v, on]) => <Link key={label} href={view(v)} aria-current={on || undefined} className={`rounded-md px-3 py-1.5 ${on ? "bg-paper font-semibold shadow-sm" : "text-ink-2"}`}>{label}</Link>)}
          </nav>
        )}
        {calendar ? (
          <>
            <Timeline fit today={today} rows={open.map((s) => ({ id: s.id, name: s.name, detail: [s.clientName, s.city].filter(Boolean).join(" · "), href: `/sites/${s.id}`, start: s.startDate, end: s.endDate, progress: s.progress, late: isLate(s), note: isLate(s) ? `${s.progress} %, en retard` : undefined }))} />
            {undated > 0 && <p className="mt-3 text-sm text-ink-2">{undated} chantier{undated > 1 ? "s" : ""} terminé{undated > 1 ? "s" : ""} ou sans dates : <Link href={view("liste")} className="font-medium text-accent hover:underline">voir la liste</Link></p>}
          </>
        ) : photos && rows.length ? (
          <PhotoGrid>
            {rows.map((s) => {
              const late = isLate(s), st = SITE_STATUS[s.status];
              return (
                <li key={s.id}>
                  <PhotoCard href={`/sites/${s.id}`} photo={covers.get(s.id) ?? photoFor(s.name)} title={s.name} subtitle={[s.clientName, s.city].filter(Boolean).join(" · ")} tall tag={<PhotoTag tone={late ? "red" : s.status === "in_progress" ? "green" : "plain"}>{late ? "En retard" : (st?.label ?? s.status)}</PhotoTag>}>
                    <span className="flex items-center gap-3 tabular-nums"><Progress value={s.progress} color={late ? PALETTE.danger : undefined} className="h-2! flex-1" /><b className="font-semibold">{s.progress} %</b></span>
                    <span className="mt-2.5 flex justify-between gap-3 text-sm text-ink-2"><span>{datesFr(s.startDate, s.endDate)}</span>{s.budgetCents != null && <span className="font-medium text-ink">{euros0(s.budgetCents)}</span>}</span>
                  </PhotoCard>
                </li>
              );
            })}
          </PhotoGrid>
        ) : rows.length ? (
          <Table head={["Chantier", "Client", "Ville", "Dates", "Avancement", "Budget", "Statut"]}>
            {rows.map((s) => (
              <tr key={s.id} className="hover:bg-soft">
                <Td>
                  <Link href={`/sites/${s.id}`} className="font-medium hover:underline">
                    {s.name}
                  </Link>
                  <div className="text-xs text-muted">{s.reference}</div>
                </Td>
                <Td>{s.clientName ?? "—"}</Td>
                <Td>{s.city ?? "—"}</Td>
                <Td className="whitespace-nowrap text-xs">
                  {datesFr(s.startDate, s.endDate)}
                </Td>
                <Td><span className="flex items-center gap-1.5 whitespace-nowrap text-xs tabular-nums"><Progress value={s.progress} color={siteColor(s)} className="w-16" />{s.progress} %</span></Td>
                <Td>{euros(s.budgetCents)}</Td>
                <Td>
                  <Badge tone={SITE_STATUS[s.status]?.tone}>{SITE_STATUS[s.status]?.label ?? s.status}</Badge>
                </Td>
              </tr>
            ))}
          </Table>
        ) : (
          q || status || agence ? <Empty>Aucun chantier ne correspond.</Empty> : <PhotoIntro photo="/site-artisan/charpente.webp" title="Votre premier chantier" text="Un nom, une adresse, et c'est parti. Les photos, les documents, l'équipe et l'argent se rangent ensuite tout seuls au bon endroit.">{can(ctx, "sites.write") && ctx.grants.get("sites.write")?.scope === "all" && <LinkButton href="/sites/new" variant="primary">Créer un chantier</LinkButton>}</PhotoIntro>
        )}
        <Pager path="/sites" params={{ q, status, vue, agence }} page={page} more={found.length > PAGE_SIZE} />
      </div>
    </>
  );
}
