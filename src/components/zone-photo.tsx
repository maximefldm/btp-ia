"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { shrink } from "./file-input";
import { currentOwner } from "@/lib/offline/owner";
import { QUEUE_EVENT, queueAdd, queueAll } from "@/lib/offline/store";
import { flush } from "@/lib/offline/sync";

/** Photo prise pour un endroit suivi. Gardée d'abord sur l'appareil : elle part tout de suite, ou au retour du réseau. */
export function ZonePhoto({ siteId, zoneId, zoneName }: { siteId: string; zoneId: string; zoneName: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ ok?: string; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    const look = () => void queueAll().then((all) => setWaiting(all.filter((o) => o.kind === "photo" && o.owner === currentOwner() && o.payload.zoneId === zoneId).length), () => {});
    look();
    window.addEventListener(QUEUE_EVENT, look);
    return () => window.removeEventListener(QUEUE_EVENT, look);
  }, [zoneId]);

  async function add(files: File[]) {
    const owner = currentOwner();
    if (!owner) return setState({ error: "Reconnectez-vous pour ajouter une photo." });
    setBusy(true);
    setState(null);
    try {
      for (const f of files.slice(0, 10)) {
        // L'heure de prise de vue disparaît quand l'image est réduite : une photo légère part telle quelle.
        const file = f.size > 4_000_000 ? await shrink(f) : f;
        await queueAdd({ id: crypto.randomUUID(), owner, kind: "photo", at: new Date().toISOString(), payload: { siteId, zoneId, description: zoneName, file, name: f.name || "photo.jpg" }, label: `Photo : ${zoneName}` });
      }
      const r = navigator.onLine ? await flush(owner) : null;
      if (r?.ok) router.refresh();
      setState({ ok: r?.ok ? "Photo envoyée" : "Gardée sur cet appareil. Envoi au retour du réseau." });
    } catch {
      setState({ error: "Cet appareil ne peut pas garder la photo." });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <label className="press cursor-pointer rounded-lg border border-line-2 bg-paper px-3.5 py-2 text-sm font-medium focus-within:ring-2 focus-within:ring-accent-soft hover:bg-soft">
        {busy ? "Un instant…" : "Ajouter une photo"}
        <input ref={input} type="file" accept="image/*" multiple disabled={busy} className="sr-only" onChange={(e) => void add([...(e.target.files ?? [])])} />
      </label>
      {state?.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      <p role="status" className="text-sm text-ok">{state?.error ? null : (state?.ok ?? (waiting ? `${waiting} photo${waiting > 1 ? "s" : ""} en attente d'envoi` : null))}</p>
    </div>
  );
}
