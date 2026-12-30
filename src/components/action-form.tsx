"use client";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ActionState } from "@/lib/forms";
import { currentOwner } from "@/lib/offline/owner";
import { QUEUE_EVENT, queueAll } from "@/lib/offline/store";
import { submitForm } from "@/lib/offline/sync";
import clsx from "clsx";
import { useGo } from "@/components/use-go";
import { fresh, KEPT_TEXT, useKept } from "@/lib/fresh";

/** Formulaire utilisable sans réseau : nom dans `offline-ops.ts`, et de quoi le reconnaître dans la liste des envois. */
export interface OfflineForm {
  form: string;
  label: string;
  /** Analyse faite par le serveur (IA, contrôle) : lancée tout de suite avec du réseau, sinon à son retour. */
  later?: boolean;
}

const KEPT = "Gardé sur cet appareil. Envoi au retour du réseau.";

/**
 * Formulaire relié à une Server Action, avec affichage du résultat.
 * React vide les champs après chaque envoi : ici la saisie est gardée si l'envoi échoue, et vidée seulement en cas de succès.
 * Avec `offline`, la saisie passe par la file de l'appareil : elle survit à une coupure et n'est enregistrée qu'une fois.
 */
export function ActionForm({
  action,
  children,
  className,
  submit = "Enregistrer",
  variant = "primary",
  hideSubmit,
  offline,
}: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children?: React.ReactNode;
  className?: string;
  submit?: string;
  variant?: "primary" | "secondary" | "danger";
  hideSubmit?: boolean;
  offline?: OfflineForm;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [state, formAction, sending] = useActionState(fresh(action), null);
  const kept = useKept(form);
  const [local, setLocal] = useState<ActionState>(null);
  const [saving, setSaving] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const router = useRouter();
  const leaving = useGo(state);
  const pending = sending || saving || leaving;
  const shown = local ?? state;
  useEffect(() => {
    if (state?.ok && !state.error) form.current?.reset();
  }, [state]);

  // Page rouverte sans réseau : la décision déjà prise sur cette fiche est rappelée.
  const name = offline?.form;
  useEffect(() => {
    if (!name) return;
    let alive = true;
    const look = async () => {
      const el = form.current && new FormData(form.current);
      const key = el && (el.get("id") ?? el.get("siteId"));
      const all = key ? await queueAll().catch(() => []) : [];
      if (alive) setWaiting(all.some((o) => o.kind === "form" && o.owner === currentOwner() && o.payload.form === name && (o.payload.fields.id ?? (o.later && o.payload.fields.siteId)) === key));
    };
    void look();
    window.addEventListener(QUEUE_EVENT, look);
    return () => {
      alive = false;
      window.removeEventListener(QUEUE_EVENT, look);
    };
  }, [name]);

  async function keep(o: OfflineForm, owner: string, fd: FormData, button: string | null) {
    setSaving(true);
    setLocal(null);
    try {
      const fields = Object.fromEntries([...fd].filter((x): x is [string, string] => typeof x[1] === "string"));
      const r = await submitForm({ owner, form: o.form, fields, label: button ? `${button} : ${o.label}` : o.label, later: o.later });
      if (r.state === "refused") return setLocal({ error: r.message });
      form.current?.reset();
      setLocal({ ok: r.state !== "kept" ? r.message : r.auth ? "Gardé sur cet appareil. Reconnectez-vous pour l'envoyer." : KEPT });
      if (r.state === "sent") router.refresh();
    } catch {
      // Stockage de l'appareil indisponible (navigation privée) : envoi direct.
      if (navigator.onLine) startTransition(() => formAction(fd));
      else setLocal({ error: "Cet appareil ne peut pas garder la saisie. Réessayez avec du réseau." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      ref={form}
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const button = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const fd = new FormData(e.currentTarget, button);
        const owner = currentOwner();
        if (offline && owner && (!offline.later || !navigator.onLine)) return void keep(offline, owner, fd, button?.name ? button.textContent : null);
        if (!navigator.onLine) return setLocal({ error: "Pas de réseau. Votre saisie reste à l'écran, réessayez au retour." });
        setLocal(null);
        startTransition(() => formAction(fd));
      }}
      className={className}
    >
      {children}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {!hideSubmit && (
          <button
            type="submit"
            disabled={pending}
            aria-busy={pending}
            className={clsx(
              "press rounded-lg px-3.5 py-2 text-sm font-medium disabled:opacity-50",
              variant === "primary" && "bg-brand text-white hover:opacity-90",
              variant === "secondary" && "border border-line-2 bg-paper text-ink hover:bg-soft",
              variant === "danger" && "border border-danger-line bg-paper text-danger hover:bg-danger-soft",
            )}
          >
            {pending ? "Un instant…" : submit}
          </button>
        )}
        {shown?.error && (
          <p role="alert" className="text-sm text-danger">
            {shown.error}
          </p>
        )}
        <p role="status" className="min-w-0 text-sm text-ok [overflow-wrap:anywhere]">{shown?.error ? null : (shown?.ok ?? (waiting ? "Déjà noté, en attente d'envoi." : kept ? KEPT_TEXT : null))}</p>
      </div>
    </form>
  );
}
