import { Settings2, UsersRound } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Check, PickList } from "@/components/check";
import { Avatar, Field } from "@/components/ui";
import { addMembersAction, archiveChannelAction, removeMemberAction, updateChannelAction } from "@/app/_actions/messaging";

const ROLES = { site_manager: "Chefs de chantier", worker: "Employés", office: "Secrétariat", subcontractor: "Sous-traitants" };

/** Qui peut lire la conversation. Le patron et l'administrateur voient toujours tout. */
export function AudiencePicker({ selected, withSubs = true }: { selected: string[]; withSubs?: boolean }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1 text-xs font-medium text-ink-2">Qui y a accès, avec la direction</legend>
      {Object.entries(ROLES).filter(([k]) => withSubs || k !== "subcontractor").map(([k, label]) => <Check key={k} name="audience" value={k} label={label} defaultChecked={selected.includes(k)} />)}
    </fieldset>
  );
}

type Person = { membershipId: string; name: string };

export function ChannelSettings({ channel: c, people, others, manage, me }: { channel: { id: string; kind: string; name: string | null; audience: string[]; readOnly: boolean; siteId: string | null }; people: Person[]; others: Person[]; manage: boolean; me: string }) {
  const group = c.kind === "group";
  const topic = c.kind === "topic";
  const id = <input type="hidden" name="channelId" value={c.id} />;
  return (
    <details className="shrink-0">
      <summary aria-label={group ? `${people.length} membre${people.length > 1 ? "s" : ""}` : "Accès à la conversation"} title={group ? "Membres" : "Accès"} className="press flex h-10 min-w-10 cursor-pointer list-none items-center justify-center gap-1.5 rounded-full bg-soft px-2.5 text-sm font-medium tabular-nums [&::-webkit-details-marker]:hidden">{group ? <><UsersRound size={18} aria-hidden /> {people.length}</> : <Settings2 size={18} aria-hidden />}</summary>
      <div className="absolute right-2 top-full z-10 mt-1 max-h-[65vh] w-[min(22rem,calc(100vw-3rem))] space-y-4 overflow-auto rounded-xl border border-line bg-paper p-4 shadow-lg">
        {group && (
          <ul className="space-y-1.5">
            {people.map((p) => (
              <li key={p.membershipId} className="flex items-center gap-2 text-sm [&_form>div:last-child]:mt-0">
                <Avatar name={p.name} size={26} />
                <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                {(manage || p.membershipId === me) && (
                  <ActionForm action={removeMemberAction} hideSubmit>{id}<input type="hidden" name="membershipId" value={p.membershipId} /><button className="text-xs text-muted hover:text-danger">{p.membershipId === me ? "Quitter" : "Retirer"}</button></ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
        {manage && others.length > 0 && (
          <ActionForm action={addMembersAction} submit="Ajouter" variant="secondary">{id}<PickList label="Ajouter des personnes" name="membershipIds" options={others.map((o) => ({ value: o.membershipId, label: o.name }))} /></ActionForm>
        )}
        {manage && (
          <ActionForm action={updateChannelAction} className="space-y-3">
            {id}
            <input type="hidden" name="rules" value="1" />
            {(group || topic) && <Field label="Nom" name="name" maxLength={120} defaultValue={c.name ?? ""} />}
            {!group && !topic && (
              <fieldset className="space-y-1.5 text-sm">
                <legend className="mb-1 text-xs font-medium text-ink-2">Accès</legend>
                <label className="flex items-start gap-2"><input type="radio" name="restricted" value="no" defaultChecked={!c.audience.length} className="mt-1" /> Règle normale : {c.siteId ? "toute l'équipe du chantier" : "toute l'entreprise"}</label>
                <label className="flex items-start gap-2"><input type="radio" name="restricted" value="yes" defaultChecked={!!c.audience.length} className="mt-1" /> Seulement les rôles cochés ci-dessous</label>
              </fieldset>
            )}
            {!group && <AudiencePicker selected={c.audience.length ? c.audience : ["office", "site_manager", "worker"]} withSubs={topic} />}
            {c.kind === "subcontractors" && <p className="text-xs text-muted">Les sous-traitants du chantier y gardent toujours accès.</p>}
            {c.kind === "client" && <p className="text-xs text-muted">Le client y garde toujours accès.</p>}
            <Check name="readOnly" label="Annonces : seuls les responsables écrivent" defaultChecked={c.readOnly} />
          </ActionForm>
        )}
        {manage && (group || topic) && <ActionForm action={archiveChannelAction} submit="Fermer la conversation" variant="danger">{id}</ActionForm>}
      </div>
    </details>
  );
}
