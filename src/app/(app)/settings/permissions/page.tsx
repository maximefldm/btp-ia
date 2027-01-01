import Link from "@/components/link";
import { notFound, redirect } from "next/navigation";
import { and, eq, ne } from "drizzle-orm";
import { requireCtx } from "@/server/auth/session";
import { can } from "@/server/permissions";
import { MODULES, ROLE_LABELS, type Role } from "@/server/permissions/catalog";
import { db } from "@/server/db";
import { memberships, users } from "@/server/db/schema";
import { EDITABLE_ROLES, memberMatrix, roleMatrix, type PermValue } from "@/server/services/permissions-admin";
import { AppError } from "@/server/lib/errors";
import { ActionForm } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";
import { saveMemberOverridesAction, saveRoleMatrixAction } from "@/app/_actions/permissions";

export const metadata = { title: "Permissions" };

const LABEL: Record<string, string> = { none: "Non", all: "Toute l'entreprise", assigned: "Ses chantiers", own: "Ses données" };

function Matrix({ rows, inheritLabel }: { rows: { perm: string; label: string; module: string; def: string; value: PermValue }[]; inheritLabel: string }) {
  return (
    <div className="space-y-5">
      {MODULES.map((m) => {
        const list = rows.filter((r) => r.module === m.key);
        if (!list.length) return null;
        return (
          <fieldset key={m.key}>
            <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{m.label}</legend>
            <div className="divide-y divide-line rounded-lg border border-line">
              {list.map((r) => (
                <label key={r.perm} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                  <span className="min-w-48 flex-1">{r.label}</span>
                  <select name={`p:${r.perm}`} defaultValue={r.value} className="rounded-md border border-line bg-paper px-2 py-1 text-sm">
                    <option value="default">{inheritLabel} ({LABEL[r.def]})</option>
                    <option value="none">Non</option>
                    <option value="all">Oui, toute l&apos;entreprise</option>
                    <option value="assigned">Oui, ses chantiers</option>
                    <option value="own">Oui, ses données</option>
                  </select>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

export default async function PermissionsPage({ searchParams }: { searchParams: Promise<{ role?: string; member?: string }> }) {
  const ctx = await requireCtx();
  if (ctx.role === "client") redirect("/portal");
  if (!can(ctx, "admin.permissions")) return <PageHeader title="Permissions" subtitle="Seuls le patron et les personnes autorisées gèrent les permissions." />;
  const sp = await searchParams;
  const members = await db
    .select({ id: memberships.id, role: memberships.role, name: users.name })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.companyId, ctx.companyId), eq(memberships.status, "active"), ne(memberships.role, "owner")));
  const member = sp.member
    ? await memberMatrix(ctx, sp.member).catch((e) => {
        if (e instanceof AppError) notFound();
        throw e;
      })
    : null;
  const role = (EDITABLE_ROLES as readonly string[]).includes(sp.role ?? "") ? (sp.role as Role) : "site_manager";
  const rows = member ? null : await roleMatrix(ctx, role);
  const tab = "rounded-full border border-line px-3 py-1 text-sm aria-[current=page]:border-brand aria-[current=page]:bg-brand aria-[current=page]:text-white";
  return (
    <>
      <PageHeader title="Permissions" subtitle="Adaptez chaque rôle à votre entreprise, puis ajoutez des exceptions pour une personne. Tout est vérifié côté serveur et journalisé." />
      <div className="mb-4 flex flex-wrap gap-2" role="navigation" aria-label="Rôles">
        {EDITABLE_ROLES.map((r) => (
          <Link key={r} href={`/settings/permissions?role=${r}`} aria-current={!member && r === role ? "page" : undefined} className={tab}>
            {ROLE_LABELS[r]}
          </Link>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <Card title={member ? `Exceptions pour ${member.member.name} (${ROLE_LABELS[member.member.role as Role]})` : `Rôle : ${ROLE_LABELS[role]}`}>
          {member ? (
            <ActionForm key={`m-${member.member.id}`} action={saveMemberOverridesAction}>
              <input type="hidden" name="membershipId" value={member.member.id} />
              <Matrix rows={member.rows} inheritLabel="Comme son rôle" />
            </ActionForm>
          ) : (
            <ActionForm key={`r-${role}`} action={saveRoleMatrixAction}>
              <input type="hidden" name="role" value={role} />
              <Matrix rows={rows!} inheritLabel="Par défaut" />
            </ActionForm>
          )}
        </Card>
        <Card title="Exceptions individuelles">
          {members.length === 0 ? (
            <p className="text-sm text-muted">Aucun membre en dehors du patron.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {members.map((m) => (
                <li key={m.id}>
                  <Link href={`/settings/permissions?member=${m.id}`} aria-current={member?.member.id === m.id ? "page" : undefined} className="hover:underline aria-[current=page]:font-semibold">
                    {m.name}
                  </Link>{" "}
                  <span className="text-xs text-muted">{ROLE_LABELS[m.role as Role]}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted">Le patron garde toujours tous les droits. Personne ne peut modifier ses propres droits.</p>
        </Card>
      </div>
    </>
  );
}
