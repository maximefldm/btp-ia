import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { clientChoices } from "@/server/services/clients";
import { listDocuments } from "@/server/services/documents";
import { listSites } from "@/server/services/sites";
import { Box, ClipboardList, Files, FileSignature, FileText, Image as ImageIcon, Map as MapIcon, Play, Receipt, Ruler, Sparkles, type LucideIcon } from "lucide-react";
import Link from "@/components/link";
import { AddPanel } from "@/components/add-panel";
import { PhotoIntro } from "@/components/photo-card";
import { PageHeader } from "@/components/ui";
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
  const tabs: { k: string; label: string; icon: LucideIcon; color: string }[] = [
    { k: "", label: "Tout", icon: Files, color: "var(--color-ink)" },
    { k: "photo", label: "Photos", icon: ImageIcon, color: "#ffb347" },
    { k: "video", label: "Vidéos", icon: Play, color: "#ff8a80" },
    { k: "plan", label: "Plans", icon: Ruler, color: "#8ea2ff" },
    { k: "render", label: "Projections IA", icon: Sparkles, color: "#c9a2ff" },
    { k: "model", label: "Maquettes BIM", icon: Box, color: "#5fd4c4" },
    { k: "survey", label: "Relevés de drone", icon: MapIcon, color: "#7fd48f" },
    { k: "contract", label: "Contrats", icon: FileSignature, color: "#f2a5c8" },
    { k: "report", label: "Rapports", icon: ClipboardList, color: "#ffd27a" },
    { k: "quote_pdf", label: "Devis PDF", icon: FileText, color: "#8ea2ff" },
    { k: "invoice_pdf", label: "Factures PDF", icon: Receipt, color: "#7fd48f" },
  ];
  const add = can(ctx, "documents.write") && (all || sites.length > 0) && (
    <AddPanel label="Ajouter des documents" keepOpen><UploadForm canShare={ctx.role !== "subcontractor"} sites={[...(all ? [{ id: "", name: "Aucun chantier" }] : []), ...sites]} clients={clients} /></AddPanel>
  );
  return (
    <>
      <PageHeader title="Documents" subtitle="Plans, photos, contrats et PDF de tous vos chantiers." actions={add} />
      <nav aria-label="Type de document" className="-mx-1 mb-5 flex gap-2.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
        {tabs.map(({ k, label, icon: Icon, color }) => {
          const on = (kind ?? "") === k;
          return (
            <Link key={k} href={href(k)} aria-current={on ? "page" : undefined} className={`press flex min-w-28 shrink-0 flex-col gap-3 rounded-2xl border p-3.5 text-[15px] font-semibold ${on ? "border-ink bg-soft" : "card hover:border-line-2"}`}>
              <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: `color-mix(in srgb, ${color} 20%, transparent)`, color: `color-mix(in srgb, ${color} 72%, var(--color-ink))` }}><Icon size={20} /></span>{label}
            </Link>
          );
        })}
      </nav>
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
      </form>
      {docs.length || kind || q || clientId || siteId ? <DocumentList docs={docs} showSite large /> : <PhotoIntro photo="/site-artisan/peintre.webp" title="Tous les papiers au même endroit" text="Une photo prise sur le chantier, un plan reçu par email, un contrat signé : BTP IA les range tout seul au bon chantier." />}
    </>
  );
}
