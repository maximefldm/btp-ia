"use client";
import { useActionState } from "react";
import type { ActionState } from "@/lib/forms";
import clsx from "clsx";

/** Formulaire relié à une Server Action, avec affichage du résultat. */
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
  return (
    <form action={formAction} className={className}>
      {children}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {!hideSubmit && (
          <button
            type="submit"
            disabled={pending}
            aria-busy={pending}
            className={clsx(
              "press rounded-lg px-3.5 py-2 text-sm font-medium disabled:opacity-50",
              variant === "primary" && "bg-ink text-white hover:bg-ink-2",
              variant === "secondary" && "border border-line bg-paper hover:bg-soft",
              variant === "danger" && "border border-[#f6d2d2] bg-paper text-danger hover:bg-[#fdeeee]",
            )}
          >
            {pending ? "…" : submit}
          </button>
        )}
        {state?.error && (
          <p role="alert" className="text-sm text-danger">
            {state.error}
          </p>
        )}
        <p role="status" className="text-sm text-ok">{state?.ok && !state.error ? state.ok : null}</p>
      </div>
    </form>
  );
}
