import Link from "@/components/link";
import { notFound } from "next/navigation";
import { companyDetail, listPlans } from "@/server/services/platform";
import { AppError } from "@/server/lib/errors";
import { ROLE_LABELS, type Role } from "@/server/permissions/catalog";
import { ActionForm } from "@/components/action-form";
import { Badge, Card, Empty, Field, PageHeader, Select, Stat } from "@/components/ui";
import { requestAccessAction, sendSubscriptionLinkAction, setTrialEndAction, setCompanyStatusAction, setSubscriptionAction } from "@/app/_actions/platform";
import { bytesFr, dateFr, dateTimeFr, grantState, intFr, SUB_STATUS, TICKET_STATUS } from "@/lib/format";

export const metadata = { title: "Entreprise" };

export default async function AdminCompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await companyDetail(id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const plans = await listPlans();
  const { company: c, usage } = d;
  const active = d.grants.find((g) => grantState(g.g).active);
  return (
    <>
      <PageHeader
        title={c.name}
        subtitle={<>Créée le {dateFr(c.createdAt)}{c.siret ? ` · SIRET ${c.siret}` : ""} · {c.status === "active" ? <Badge tone="green">Active</Badge> : <Badge tone="red">Suspendue</Badge>}</>}
        actions={active && <Link href={`/admin/companies/${c.id}/support`} className="press rounded-lg bg-brand px-3.5 py-2 text-sm font-medium text-white">Ouvrir la vue support</Link>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Chantiers" value={usage.sites} />
        <Stat label="Documents" value={usage.documents} hint={bytesFr(usage.storageBytes)} />
        <Stat label="Jetons IA (30 j)" value={intFr(usage.aiTokens30d)} />
        <Stat label="Missions d'agents (30 j)" value={usage.agentRuns30d} />
        <Stat label="Membres actifs" value={d.roles.reduce((s, r) => s + r.n, 0)} hint={d.roles.map((r) => `${r.n} ${ROLE_LABELS[r.role as Role].toLowerCase()}`).join(", ")} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Abonnement">
          <p className="mb-3 text-sm">
            {d.plan ? d.plan.name : "Aucune formule (accès complet, sans plafond)"}
            {d.subscription && <> · <Badge tone={SUB_STATUS[d.subscription.status]?.tone}>{SUB_STATUS[d.subscription.status]?.label}</Badge>{d.subscription.currentPeriodEnd && <span className="text-xs text-muted"> jusqu&apos;au {dateFr(d.subscription.currentPeriodEnd)}</span>}</>}
          </p>
          <ActionForm action={setSubscriptionAction} className="grid gap-3 sm:grid-cols-3">
            <input type="hidden" name="companyId" value={c.id} />
            <Select label="Formule" name="planId" defaultValue={c.planId ?? ""} options={[{ value: "", label: "Aucune" }, ...plans.map((p) => ({ value: p.id, label: p.name + (p.active ? "" : " (archivée)") }))]} />
            <Select label="Statut" name="status" defaultValue={d.subscription?.status ?? "trialing"} options={Object.entries(SUB_STATUS).map(([value, s]) => ({ value, label: s.label }))} />
            <Field label="Fin de période" name="currentPeriodEnd" type="date" defaultValue={d.subscription?.currentPeriodEnd?.toISOString().slice(0, 10)} />
          </ActionForm>
          <ActionForm action={setTrialEndAction} submit="Modifier l'essai" variant="secondary" className="mt-4 border-t border-line pt-4">
            <input type="hidden" name="companyId" value={c.id} />
            <Field label="Fin de l'essai gratuit" name="date" type="date" defaultValue={c.trialEndsAt?.toISOString().slice(0, 10)} hint="Ensuite, l'accès s'arrête jusqu'à l'abonnement, dès que la vente est ouverte. Vide : jamais bloqué." />
          </ActionForm>
          <div className="mt-4 border-t border-line pt-4">
            <p className="text-sm">Le patron s&apos;abonne sur le site. Le lien lui est envoyé par email, avec son nom d&apos;entreprise.</p>
            <ActionForm action={sendSubscriptionLinkAction} submit="Envoyer le lien d'abonnement" variant="secondary"><input type="hidden" name="companyId" value={c.id} /></ActionForm>
          </div>
        </Card>
        <Card title="Contacts patron">
          {d.owners.length === 0 ? (
            <Empty>Aucun patron actif.</Empty>
          ) : (
            <ul className="space-y-1 text-sm">
              {d.owners.map((o) => (
                <li key={o.email}>
                  {o.name} · <a href={`mailto:${o.email}`} className="underline">{o.email}</a> {o.totp ? <Badge tone="green">2FA</Badge> : <Badge tone="amber">Sans 2FA</Badge>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={c.status === "active" ? "Suspendre le compte" : "Compte suspendu"}>
          {c.status === "active" ? (
            <ActionForm action={setCompanyStatusAction} submit="Suspendre" variant="danger">
              <input type="hidden" name="companyId" value={c.id} />
              <input type="hidden" name="status" value="suspended" />
              <p className="mb-2 text-sm text-muted">Les membres ne peuvent plus se connecter à cette entreprise et les agents s&apos;arrêtent. Les données sont conservées.</p>
              <Field label="Motif (journalisé)" name="reason" required maxLength={500} />
            </ActionForm>
          ) : (
            <ActionForm action={setCompanyStatusAction} submit="Réactiver">
              <input type="hidden" name="companyId" value={c.id} />
              <input type="hidden" name="status" value="active" />
              <p className="text-sm">Suspendu le {dateTimeFr(c.suspendedAt)}{c.suspendedReason ? ` : ${c.suspendedReason}` : ""}</p>
            </ActionForm>
          )}
        </Card>
        <Card title="Accès support">
          <p className="mb-3 text-sm text-muted">Pour consulter les données de l&apos;entreprise, demandez un accès. Le patron l&apos;accepte ou le refuse, il peut le révoquer, et il voit chaque consultation.</p>
          <ActionForm action={requestAccessAction} submit="Demander l'accès" className="grid gap-3 sm:grid-cols-[1fr_140px]">
            <input type="hidden" name="companyId" value={c.id} />
            <Field label="Motif" name="reason" required maxLength={500} placeholder="Ex. diagnostic d'une automatisation en erreur" />
            <Select label="Durée" name="durationHours" defaultValue="24" options={[{ value: "1", label: "1 heure" }, { value: "24", label: "24 heures" }, { value: "72", label: "72 heures" }]} />
          </ActionForm>
          {d.grants.length > 0 && (
            <ul className="mt-4 divide-y divide-line text-sm">
              {d.grants.map(({ g, adminName }) => {
                const st = grantState(g);
                return (
                  <li key={g.id} className="py-2">
                    <Badge tone={st.tone}>{st.label}</Badge> <span className="text-muted">{adminName} · {dateTimeFr(g.createdAt)} · {g.durationHours} h{st.active && g.expiresAt ? ` · jusqu'au ${dateTimeFr(g.expiresAt)}` : ""}</span>
                    <div className="text-xs text-muted">{g.reason}</div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card title="Tickets">
          {d.tickets.length === 0 ? (
            <Empty>Aucun ticket.</Empty>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {d.tickets.map((t) => (
                <li key={t.id} className="flex items-center gap-2 py-2">
                  <Badge tone={TICKET_STATUS[t.status]?.tone}>{TICKET_STATUS[t.status]?.label ?? t.status}</Badge>
                  <Link href={`/admin/tickets/${t.id}`} className="hover:underline">{t.subject}</Link>
                  <span className="ml-auto text-xs text-muted">{dateFr(t.updatedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Actions de l'équipe BTP IA">
          {d.trail.length === 0 ? (
            <Empty>Aucune action enregistrée.</Empty>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {d.trail.map(({ l, adminName }) => (
                <li key={l.id} className="py-1.5">
                  <span className="font-mono text-xs">{l.action}</span> <span className="text-xs text-muted">· {adminName ?? "?"} · {dateTimeFr(l.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
