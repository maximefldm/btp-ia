"use client";
import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { Field } from "@/components/ui";
import { confirmTotpAction, startTotpAction } from "@/app/_actions/auth";

export function TotpSetup() {
  const [data, setData] = useState<{ secret: string; qr: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!data)
    return (
      <div>
        <button
          onClick={async () => {
            const r = await startTotpAction();
            if ("error" in r) setError(r.error);
            else setData(r);
          }}
          className="press rounded-lg bg-ink px-3.5 py-2 text-sm font-medium text-white"
        >
          Activer la double authentification
        </button>
        {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      </div>
    );
  return (
    <div className="space-y-3">
      <p className="text-sm">Scannez ce QR code avec une application d&apos;authentification (Google Authenticator, Microsoft Authenticator, 1Password…).</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={data.qr} alt="QR code de configuration 2FA" width={220} height={220} className="rounded-lg border border-line" />
      <p className="text-xs text-muted">Ou saisissez la clé : <code className="select-all">{data.secret}</code></p>
      <ActionForm action={confirmTotpAction} submit="Confirmer">
        <Field label="Code à 6 chiffres" name="code" inputMode="numeric" autoComplete="one-time-code" required />
      </ActionForm>
    </div>
  );
}
