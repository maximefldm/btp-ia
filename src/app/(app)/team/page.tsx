import Link from "@/components/link";
import { requireCtx } from "@/server/auth/session";
import { requirePage } from "@/server/lib/page";
import { can } from "@/server/permissions";
import { BadgeCheck } from "lucide-react";
import { today } from "@/server/services/_base";
import { agencyChoices } from "@/server/services/agencies";
import { listCertifications } from "@/server/services/certifications";
import { availability, listWorkers } from "@/server/services/workers";
import { CERT_STATE } from "@/components/certifications";
import { AddPanel } from "@/components/add-panel";
import { Asks } from "@/components/asks";
import { ActionForm } from "@/components/action-form";
import { Avatar, Badge, Card, Empty, Field, LinkButton, PageHeader, Select } from "@/components/ui";
import { CONTRACT, dateFr, euros } from "@/lib/format";
import { InviteTeam } from "@/components/invite-team";
import { createWorkerAction } from "@/app/_actions/core";

export const metadata = { title: "Équipes" };

const STATUS = { available: { label: "Disponible", tone: "green" }, assigned: { label: "Sur chantier", tone: "blue" }, absent: { label: "Absent", tone: "amber" } } as const;
const DOT = { available: "var(--color-serie-3)", assigned: "var(--color-serie-1)", absent: "var(--color-warn)" };
const day = (s: string | undefined, or: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : or);

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ q?: string; agence?: string; du?: string; au?: string; etat?: string }> }) {
  const ctx = await requireCtx();
  requirePage(ctx, "team.read");
  const sp = await searchParams;
  const from = day(sp.du, today());
  const to = [from, day(sp.au, from)].sort()[1];
  const [all, agencies, certs, free] = await Promise.all([listWorkers(ctx, { q: sp.q, agencyId: sp.agence || undefined }), agencyChoices(ctx), listCertifications(ctx), availability(ctx, from, to)]);
  const state = new Map(free.map((f) => [f.workerId, f]));
  const workers = sp.etat ? all.filter((w) => state.get(w.id)?.status === sp.etat) : all;
  const toRenew = certs.filter((c) => c.state !== "valid");
  const alert = new Set(toRenew.filter((c) => c.state === "expired").map((c) => c.workerId));
  const active = workers.filter((w) => w.active).length;
  const filtered = !!(sp.q || sp.agence || sp.etat || sp.du);
  return (
    <>
      <PageHeader title="Équipes et sous-traitants" subtitle={`${active} personne${active > 1 ? "s" : ""} en activité`} actions={<>{can(ctx, "admin.users") && can(ctx, "team.write") && <InviteTeam />}{can(ctx, "team.write") && <AddPanel label="Ajouter une personne" variant="secondary" intro="Salarié, intérimaire ou sous-traitant. Seul le prénom est obligatoire."><ActionForm action={createWorkerAction} hideSubmit>
                <Asks submit="Ajouter" asks={[
                  { q: "Salarié ou sous-traitant ?", bare: true, quick: [{ name: "kind", options: [{ value: "employee", label: "Salarié" }, { value: "subcontractor", label: "Sous-traitant" }], only: true, go: true }], fields: <Select label="Type" name="kind" options={[{ value: "employee", label: "Salarié" }, { value: "subcontractor", label: "Sous-traitant" }]} /> },
                  { q: "Comment s'appelle cette personne ?", fields: <><Field label="Prénom" name="firstName" required /><Field label="Nom" name="lastName" /></> },
                  { q: "Quelle est sa société ?", when: { name: "kind", is: ["subcontractor"] }, bare: true, fields: <Field label="Société (sous-traitant)" name="companyName" /> },
                  { q: "Quel contrat ?", when: { name: "kind", is: ["employee"] }, bare: true, quick: [{ name: "contract", options: Object.entries(CONTRACT).map(([value, label]) => ({ value, label })), only: true, go: true }], fields: <Select label="Contrat (salarié)" name="contract" options={[{ value: "", label: "Non précisé" }, ...Object.entries(CONTRACT).map(([value, label]) => ({ value, label }))]} /> },
                  { q: "Quel est son métier ?", quick: [{ name: "jobTitle", options: ["Maçon", "Plombier", "Électricien", "Peintre", "Menuisier", "Couvreur", "Carreleur", "Chef de chantier"].map((x) => ({ value: x, label: x })) }], fields: <><Field label="Poste / métier" name="jobTitle" /><Field label="Compétences" name="skills" placeholder="Soudure, placo…" /></> },
                  { q: "Comment joindre cette personne ?", fields: <><Field label="Téléphone" name="phone" type="tel" /><Field label="Email" name="email" type="email" /></> },
                  ...(can(ctx, "field.worker.cost") || agencies.length > 0 ? [{ q: "Combien coûte une heure ?", why: "Charges comprises. Ce chiffre donne la marge de vos chantiers et les salaires de votre trésorerie.", fields: <>{can(ctx, "field.worker.cost") && <Field label="Coût horaire chargé (€)" name="hourlyCost" inputMode="decimal" />}{agencies.length > 0 && <Select label="Établissement" name="agencyId" options={[{ value: "", label: "Aucun" }, ...agencies.map((a) => ({ value: a.id, label: a.name }))]} />}</> }] : []),
                ]} />
              </ActionForm></AddPanel>}<LinkButton href="/team/agencies">Établissements</LinkButton>{can(ctx, "absences.read") && <LinkButton href="/team/absences">Absences</LinkButton>}</>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <form role="search" className="mb-4 grid grid-cols-2 items-end gap-2 sm:grid-cols-4">
            <Field label="Nom, métier ou compétence" name="q" type="search" defaultValue={sp.q} className="col-span-2" />
            {agencies.length > 0 && <Select label="Établissement" name="agence" defaultValue={sp.agence ?? ""} options={[{ value: "", label: "Tous" }, ...agencies.map((a) => ({ value: a.id, label: a.name }))]} />}
            <Select label="Situation" name="etat" defaultValue={sp.etat ?? ""} options={[{ value: "", label: "Toutes" }, ...Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }))]} />
            <button className="press rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium hover:bg-soft">Chercher</button>
            {filtered && <Link href="/team" className="py-2 text-sm text-accent hover:underline">Tout afficher</Link>}
            <details className="col-span-full" open={!!sp.du}><summary className="cursor-pointer text-sm font-medium text-accent">Qui est libre à d&apos;autres dates ?</summary>
              <div className="mt-2 grid max-w-md grid-cols-2 gap-2"><Field label="Du" name="du" type="date" defaultValue={sp.du} /><Field label="Au" name="au" type="date" defaultValue={sp.au} /></div>
            </details>
          </form>
          {workers.length ? (
            <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {workers.map((w) => {
                const st = w.active ? state.get(w.id) : undefined, look = st && STATUS[st.status as keyof typeof STATUS], name = `${w.firstName} ${w.lastName}`.trim();
                return (
                  <li key={w.id}>
                    <Link href={`/team/${w.id}`} className="press card flex h-full flex-col p-4 hover:border-line-2 sm:p-5">
                      <span className="flex items-center gap-3.5">
                        <span className="relative shrink-0"><Avatar name={name} size={56} />{look && <span aria-hidden className="absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full border-[3px] border-paper" style={{ background: DOT[st.status as keyof typeof STATUS] }} />}</span>
                        <span className="min-w-0"><span className="block truncate text-lg font-semibold leading-tight">{name}</span><span className="block truncate text-[15px] text-ink-2">{w.jobTitle ?? w.trade ?? (w.kind === "subcontractor" ? "Sous-traitant" : "Métier à préciser")}</span></span>
                      </span>
                      <span className="mt-4 flex flex-wrap gap-1.5">
                        {look ? <Badge tone={look.tone}>{look.label}</Badge> : <Badge>Inactif</Badge>}
                        {alert.has(w.id) && <Badge tone="red">Habilitation expirée</Badge>}
                        {w.kind === "subcontractor" && <Badge>{w.companyName ?? "Sous-traitant"}</Badge>}
                        {w.contract && w.contract !== "cdi" && <Badge>{CONTRACT[w.contract]}</Badge>}
                      </span>
                      <span className="mt-auto flex items-baseline justify-between gap-3 pt-4 text-sm text-ink-2"><span className="truncate">{st?.status === "assigned" ? [...new Set(st.sites)].join(", ") : w.skills.length ? w.skills.join(", ") : (w.phone ?? w.email ?? "")}</span>{w.hourlyCostCents != null && <span className="shrink-0 tabular-nums">{euros(w.hourlyCostCents)} / h</span>}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty>{filtered ? "Personne ne correspond à cette recherche." : "Aucun intervenant."}</Empty>
          )}
        </div>
        <div className="space-y-4">
          <Card title="Habilitations à renouveler" count={toRenew.length} icon={<BadgeCheck size={17} />}>
            {toRenew.length ? (
              <ul className="space-y-2 text-sm">
                {toRenew.slice(0, 12).map((c) => (
                  <li key={c.id} className="flex items-start gap-2">
                    <span className="min-w-0 flex-1"><Link href={`/team/${c.workerId}`} className="font-semibold hover:underline">{c.workerName}</Link><span className="block text-[13px] text-ink-2">{c.name}, {c.state === "expired" ? "expirée le" : "jusqu'au"} {dateFr(c.expiresOn)}</span></span>
                    <Badge tone={CERT_STATE[c.state].tone}>{CERT_STATE[c.state].label}</Badge>
                  </li>
                ))}
                {toRenew.length > 12 && <li className="text-muted">et {toRenew.length - 12} autres</li>}
              </ul>
            ) : (
              <p className="text-sm text-ink-2">{certs.length ? "Tout est à jour." : "Ajoutez les CACES, habilitations et visites médicales sur la fiche de chaque personne : BTP IA prévient 60 jours avant l'échéance."}</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
