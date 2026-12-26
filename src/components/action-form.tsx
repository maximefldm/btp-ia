"use client";
import { startTransition, useActionState, useEffect, useRef } from "react";
import type { ActionState } from "@/lib/forms";
import clsx from "clsx";

/**
 * Formulaire relié à une Server Action, avec affichage du résultat.
 * React vide les champs après chaque envoi : ici la saisie est gardée si l'envoi échoue, et vidée seulement en cas de succès.
 */
export function ActionForm({
  action,
  children,
  className,
  submit = "Enregistrer",
  variant = "primary",
  hideSubmit,
}: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children?: React.ReactNode;
  className?: string;
  submit?: string;
  variant?: "primary" | "secondary" | "danger";
  hideSubmit?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && !state.error) form.current?.reset();
  }, [state]);
  return (
    <form
      ref={form}
      action={formAction}
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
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
        {state?.error && (
          <p role="alert" className="text-sm text-danger">
            {state.error}
          </p>
        )}
        <p role="status" className="min-w-0 text-sm text-ok [overflow-wrap:anywhere]">{state?.ok && !state.error ? state.ok : null}</p>
      </div>
    </form>
  );
}
