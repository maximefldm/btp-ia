import Link from "@/components/link";
import { redirect } from "next/navigation";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { listAudit } from "@/server/services/permissions-admin";
import { AppError } from "@/server/lib/errors";
import { Badge, Card, Empty, PageHeader, Table, Td } from "@/components/ui";
import { dateTimeFr } from "@/lib/format";

export const metadata = { title: "Journal d'activité" };

const ACTOR: Record<string, { label: string; tone: "gray" | "blue" | "amber" | "red" }> = {
  user: { label: "Personne", tone: "gray" },
  ai: { label: "IA", tone: "blue" },
  system: { label: "Système", tone: "amber" },
  platform_admin: { label: "Support BTP IA", tone: "red" },
};

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ actor?: string; action?: string; from?: string; to?: string; page?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!can(ctx, "audit.read")) return <PageHeader title="Journal d'activité" subtitle="Vous n'avez pas accès au journal." />;
  const sp = await searchParams;
  const filter = { actor: (sp.actor || null) as "user" | null, action: sp.action || null, from: sp.from || null, to: sp.to || null, page: Math.max(1, Number(sp.page) || 1) };
  const res = await listAudit(ctx, filter).catch((e) => (e instanceof AppError ? { error: e.message } : Promise.reject(e)));
  const qs = (page: number) => `/settings/audit?${new URLSearchParams({ ...Object.fromEntries(Object.entries(sp).filter(([k, v]) => k !== "page" && v)), page: String(page) })}`;
  const input = "rounded-lg border border-line bg-paper px-2.5 py-1.5 text-sm";
  return (
    <>
      <PageHeader title="Journal d'activité" subtitle="Qui a fait quoi, quand : personnes, IA, automatismes et support. Le journal ne peut être ni modifié ni effacé." />
      <form className="mb-4 flex flex-wrap items-end gap-2" role="search">
        <select name="actor" defaultValue={sp.actor ?? ""} aria-label="Auteur" className={input}>
          <option value="">Tous les auteurs</option>
          {Object.entries(ACTOR).map(([k, a]) => <option key={k} value={k}>{a.label}</option>)}
        </select>
        <input name="action" defaultValue={sp.action} placeholder="Action (ex. invoice.)" aria-label="Action" className={input} />
        <input name="from" type="date" defaultValue={sp.from} aria-label="Du" className={input} />
        <input name="to" type="date" defaultValue={sp.to} aria-label="Au" className={input} />
        <button className="press rounded-lg border border-line px-3 py-1.5 text-sm">Filtrer</button>
      </form>
      <Card>
        {"error" in res ? (
          <p role="alert" className="text-sm text-danger">{res.error}</p>
        ) : res.rows.length === 0 ? (
          <Empty>Aucune entrée.</Empty>
        ) : (
          <>
            <Table head={["Date", "Auteur", "Action", "Objet"]}>
              {res.rows.map(({ l, userName }) => (
                <tr key={l.id} className="border-t border-line">
                  <Td className="whitespace-nowrap text-xs">{dateTimeFr(l.createdAt)}</Td>
                  <Td>
                    <Badge tone={ACTOR[l.actor]?.tone}>{ACTOR[l.actor]?.label ?? l.actor}</Badge> <span className="text-sm">{l.actor === "ai" && l.agent ? `agent ${l.agent}` : userName ?? ""}</span>
                  </Td>
                  <Td className="font-mono text-xs">{l.action}</Td>
                  <Td className="text-xs text-muted">{l.entityType ?? ""}</Td>
                </tr>
              ))}
            </Table>
            <div className="mt-3 flex gap-3 text-sm">
              {res.page > 1 && <Link href={qs(res.page - 1)} className="underline">Plus récents</Link>}
              {res.hasMore && <Link href={qs(res.page + 1)} className="underline">Plus anciens</Link>}
            </div>
          </>
        )}
      </Card>
    </>
  );
}
