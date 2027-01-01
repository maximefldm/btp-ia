import { ActionForm } from "@/components/action-form";
import { FileInput } from "@/components/file-input";
import { Badge, Field } from "@/components/ui";
import { SUBCONTRACTOR_DOCS } from "@/lib/auto-send";
import { dateFr, type Tone } from "@/lib/format";
import { deleteCertificationAction, saveCertificationAction } from "@/app/_actions/team";

export const CERT_STATE: Record<"expired" | "soon" | "valid", { label: string; tone: Tone }> = {
  expired: { label: "Expirée", tone: "red" },
  soon: { label: "À renouveler", tone: "amber" },
  valid: { label: "Valide", tone: "green" },
};
/** Titres les plus courants, proposés à la saisie. */
const COMMON = ["Carte BTP", "CACES R482 (engins de chantier)", "CACES R486 (nacelles)", "CACES R489 (chariots)", "CACES R490 (grue auxiliaire)", "Habilitation électrique B1V", "Habilitation électrique BR", "Habilitation électrique BC", "AIPR opérateur", "AIPR encadrant", "Travail en hauteur, port du harnais", "Montage d'échafaudage", "SST, sauveteur secouriste du travail", "Amiante sous-section 4", "Visite médicale", "Permis B", "Permis C", "Permis CE"];

type Cert = { id: string; workerId: string; name: string; number: string | null; issuer: string | null; obtainedOn: string | null; expiresOn: string | null; hasFile: boolean; state: "expired" | "soon" | "valid" };

export function CertificationFields({ workerId, c, sub }: { workerId: string; c?: Cert; sub?: boolean }) {
  return (
    <>
      <input type="hidden" name="workerId" value={workerId} />
      {c && <input type="hidden" name="id" value={c.id} />}
      <Field label={sub ? "Document" : "Habilitation, CACES, formation"} name="name" required maxLength={160} list="titres" defaultValue={c?.name} />
      <datalist id="titres">{(sub ? SUBCONTRACTOR_DOCS.map((d) => d.name) : COMMON).map((n) => <option key={n} value={n} />)}</datalist>
      {sub && <p className="text-xs text-muted">Sans date de fin, aucune alerte. L&apos;attestation de vigilance se redemande tous les six mois.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Field label={sub ? "Délivré le" : "Obtenue le"} name="obtainedOn" type="date" defaultValue={c?.obtainedOn ?? ""} />
        <Field label={sub ? "Valable jusqu'au" : "Expire le"} name="expiresOn" type="date" defaultValue={c?.expiresOn ?? ""} />
        <Field label="Numéro" name="number" maxLength={80} defaultValue={c?.number ?? ""} />
        <Field label="Organisme" name="issuer" maxLength={160} defaultValue={c?.issuer ?? ""} />
      </div>
      <FileInput name="file" label={c?.hasFile ? "Remplacer le justificatif" : "Justificatif (photo ou PDF)"} />
    </>
  );
}

export function CertificationList({ certs, canEdit, canOpen, sub }: { sub?: boolean; certs: Cert[]; canEdit: boolean; canOpen: boolean }) {
  if (!certs.length) return <p className="text-sm text-ink-2">{sub ? "Aucun document enregistré." : "Aucune habilitation enregistrée."}</p>;
  return (
    <ul className="divide-y divide-line">
      {certs.map((c) => (
        <li key={c.id} className="py-2.5 first:pt-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="min-w-0 flex-1 basis-44 font-semibold">{c.name}</span>
            <span className="text-[13px] text-ink-2">{c.expiresOn ? `${c.state === "expired" ? "expirée le" : "jusqu'au"} ${dateFr(c.expiresOn)}` : "sans échéance"}</span>
            <Badge tone={CERT_STATE[c.state].tone}>{CERT_STATE[c.state].label}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 text-[13px] text-ink-2">
            {[c.issuer, c.number && `n° ${c.number}`].filter(Boolean).join(" · ")}
            {c.hasFile && canOpen && <a href={`/api/certifications/${c.id}`} target="_blank" rel="noopener" className="text-accent hover:underline">Voir le justificatif</a>}
          </div>
          {canEdit && (
            <details className="mt-1">
              <summary className="cursor-pointer text-[13px] text-accent">Modifier</summary>
              <ActionForm action={saveCertificationAction} className="mt-2 space-y-2"><CertificationFields sub={sub} workerId={c.workerId} c={c} /></ActionForm>
              <ActionForm action={deleteCertificationAction} submit="Retirer" variant="danger"><input type="hidden" name="id" value={c.id} /></ActionForm>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
