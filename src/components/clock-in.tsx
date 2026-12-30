"use client";
import { useActionState, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { currentOwner } from "@/lib/offline/owner";
import { submitClock } from "@/lib/offline/sync";
import type { ActionState } from "@/lib/forms";

/** Démarrage du pointage, avec position GPS facultative demandée au clic (jamais en arrière-plan). */
export function ClockInForm({ action, sites }: { action: (p: ActionState, fd: FormData) => Promise<ActionState>; sites: { id: string; name: string }[] }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(async (prev: ActionState, fd: FormData): Promise<ActionState> => {
    const owner = currentOwner();
    if (!owner) return action(prev, fd);
    const r = await submitClock(owner, "clock_in", fd);
    if (r.state === "refused") return { error: r.message };
    if (r.state === "sent") router.refresh();
    return { ok: r.state === "sent" ? r.message : "Arrivée notée sur cet appareil. Sans réseau, terminez votre pointage depuis Terrain." };
  }, null);
  const [locating, setLocating] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const lat = useRef<HTMLInputElement>(null);
  const lng = useRef<HTMLInputElement>(null);

  function start(e: React.FormEvent<HTMLFormElement>) {
    const withGps = (e.currentTarget.elements.namedItem("gps") as HTMLInputElement | null)?.checked;
    if (!withGps || !navigator.geolocation || lat.current?.value) return; // envoi normal
    e.preventDefault();
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        lat.current!.value = String(p.coords.latitude);
        lng.current!.value = String(p.coords.longitude);
        setLocating(false);
        form.current?.requestSubmit();
      },
      () => {
        setLocating(false);
        lat.current!.value = "";
        (form.current?.elements.namedItem("gps") as HTMLInputElement).checked = false;
        form.current?.requestSubmit();
      },
      { timeout: 8000, maximumAge: 60000 },
    );
  }

  if (!sites.length) return <p className="text-sm text-muted">Aucun chantier ne vous est affecté pour pointer.</p>;
  return (
    <form ref={form} action={formAction} onSubmit={start} className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-xs font-medium text-ink-2">Chantier</span>
        <select name="siteId" required className="w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm">
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <input ref={lat} type="hidden" name="latitude" />
      <input ref={lng} type="hidden" name="longitude" />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="gps" defaultChecked={false} /> Joindre ma position (preuve de présence sur le chantier)
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending || locating} className="press rounded-lg bg-brand px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">
          {locating ? "Localisation…" : pending ? "…" : "Commencer"}
        </button>
        {state?.error && (
          <p role="alert" className="text-sm text-danger">
            {state.error}
          </p>
        )}
        {state?.ok && <p className="text-sm text-ok">{state.ok}</p>}
      </div>
    </form>
  );
}
