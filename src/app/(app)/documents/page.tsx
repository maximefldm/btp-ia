import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { clientChoices } from "@/server/services/clients";
import { listDocuments } from "@/server/services/documents";
import { listSites } from "@/server/services/sites";
import { Card, PageHeader } from "@/components/ui";
import { UploadForm } from "@/components/upload-form";
import { DocumentList } from "@/components/documents";

export const metadata = { title: "Documents" };

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string; client?: string; chantier?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!can(ctx, "documents.read")) return <PageHeader title="Documents" subtitle="Vous n'avez pas accès aux documents." />;
  const sp = await searchParams;
  const q = sp.q?.slice(0, 100);
  const kind = sp.kind === "photo" || sp.kind === "video" || sp.kind === "plan" || sp.kind === "render" || sp.kind === "model" || sp.kind === "survey" || sp.kind === "contract" || sp.kind === "report" || sp.kind === "quote_pdf" || sp.kind === "invoice_pdf" ? sp.kind : undefined;
  const id = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);
  const [clientId, siteId] = [id(sp.client), id(sp.chantier)];
  const [clients, sites] = await Promise.all([can(ctx, "clients.read") ? clientChoices(ctx) : [], can(ctx, "sites.read") ? listSites(ctx, {}) : []]);
  const docs = await listDocuments(ctx, { q, kind, clientId: clients.some((c) => c.id === clientId) ? clientId : undefined, siteId: sites.some((s) => s.id === siteId) ? siteId : undefined });
  const all = ctx.grants.get("documents.write")?.scope === "all";
  const href = (k: string) => `/documents?${new URLSearchParams(Object.entries({ kind: k, q, client: clientId, chantier: siteId }).filter((e): e is [string, string] => !!e[1]))}`;
  const tabs = [
    { k: "", label: "Tout" },
    { k: "photo", label: "Photos" },
    { k: "render", label: "Projections IA" },
    { k: "model", label: "Maquettes BIM" },
    { k: "survey", label: "Relevés de drone" },
    { k: "video", label: "Vidéos" },
    { k: "plan", label: "Plans" },
    { k: "contract", label: "Contrats" },
    { k: "report", label: "Rapports" },
    { k: "quote_pdf", label: "Devis PDF" },
    { k: "invoice_pdf", label: "Factures PDF" },
  ];
  return (
    <>
      <PageHeader title="Documents" subtitle="Plans, photos, contrats et PDF de tous vos chantiers." />
      <form className="mb-4 flex flex-wrap items-center gap-2" role="search">
        {kind && <input type="hidden" name="kind" value={kind} />}
        <input name="q" defaultValue={q} placeholder="Rechercher un document" aria-label="Rechercher un document" className="w-64 rounded-lg border border-line bg-paper px-3 py-2 text-sm" />
        {clients.length > 0 && (
          <select name="client" defaultValue={clientId ?? ""} aria-label="Client" className="max-w-52 rounded-lg border border-line bg-paper px-3 py-2 text-sm">
            <option value="">Tous les clients</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {sites.length > 0 && (
          <select name="chantier" defaultValue={siteId ?? ""} aria-label="Chantier" className="max-w-52 rounded-lg border border-line bg-paper px-3 py-2 text-sm">
            <option value="">Tous les chantiers</option>
            {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <button className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium hover:bg-soft">Chercher</button>
        <div className="flex w-full flex-wrap gap-1">
          {tabs.map((t) => (
            <a key={t.k} href={href(t.k)} className={`rounded-lg px-3 py-1.5 text-sm ${(kind ?? "") === t.k ? "bg-brand text-white" : "border border-line hover:bg-soft"}`}>
              {t.label}
            </a>
          ))}
        </div>
      </form>
      {can(ctx, "documents.write") && (all || sites.length > 0) && (
        <details className="mb-4 rounded-card border border-line bg-paper p-4">
          <summary className="cursor-pointer text-sm font-semibold text-accent">Ajouter des documents</summary>
          <div className="mt-3 max-w-2xl"><UploadForm canShare={ctx.role !== "subcontractor"} sites={[...(all ? [{ id: "", name: "Aucun chantier" }] : []), ...sites]} clients={clients} /></div>
        </details>
      )}
      <Card>
        <DocumentList docs={docs} showSite />
      </Card>
    </>
  );
}
