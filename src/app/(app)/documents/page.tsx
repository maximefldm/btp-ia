import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listDocuments } from "@/server/services/documents";
import { Card, PageHeader } from "@/components/ui";
import { DocumentList } from "@/components/documents";

export const metadata = { title: "Documents" };

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ q?: string; kind?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!can(ctx, "documents.read")) return <PageHeader title="Documents" subtitle="Vous n'avez pas accès aux documents." />;
  const sp = await searchParams;
  const q = sp.q?.slice(0, 100);
  const kind = sp.kind === "photo" || sp.kind === "plan" || sp.kind === "render" || sp.kind === "model" || sp.kind === "survey" || sp.kind === "quote_pdf" || sp.kind === "invoice_pdf" ? sp.kind : undefined;
  const docs = await listDocuments(ctx, { q, kind });
  const tabs = [
    { k: "", label: "Tout" },
    { k: "photo", label: "Photos" },
    { k: "render", label: "Projections IA" },
    { k: "model", label: "Maquettes BIM" },
    { k: "survey", label: "Relevés de drone" },
    { k: "plan", label: "Plans" },
    { k: "quote_pdf", label: "Devis PDF" },
    { k: "invoice_pdf", label: "Factures PDF" },
  ];
  return (
    <>
      <PageHeader title="Documents" subtitle="Plans, photos, contrats et PDF de tous vos chantiers. Ajoutez des fichiers depuis la fiche d'un chantier." />
      <form className="mb-4 flex flex-wrap items-center gap-2" role="search">
        {kind && <input type="hidden" name="kind" value={kind} />}
        <input name="q" defaultValue={q} placeholder="Rechercher un document" aria-label="Rechercher un document" className="w-64 rounded-lg border border-line bg-paper px-3 py-2 text-sm" />
        <div className="flex flex-wrap gap-1">
          {tabs.map((t) => (
            <a key={t.k} href={`/documents${t.k ? `?kind=${t.k}` : ""}`} className={`rounded-lg px-3 py-1.5 text-sm ${(kind ?? "") === t.k ? "bg-brand text-white" : "border border-line hover:bg-soft"}`}>
              {t.label}
            </a>
          ))}
        </div>
      </form>
      <Card>
        <DocumentList docs={docs} showSite />
      </Card>
    </>
  );
}
