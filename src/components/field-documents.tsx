"use client";
import { useCallback, useEffect, useState } from "react";
import { bytesFr } from "@/lib/format";
import { fileGet, fileRemove, filePut, filesAll } from "@/lib/offline/store";
import type { Snapshot } from "@/lib/offline/sync";

const card = "rounded-[var(--radius-card)] border border-line bg-paper p-4";
const KIND: Record<string, string> = { plan: "Plan", file: "Document", contract: "Contrat", report: "Rapport" };

/**
 * Plans et documents des chantiers en cours, gardés sur le téléphone à la demande.
 * Rien n'est téléchargé sans action de l'utilisateur ; les fichiers sont effacés à la déconnexion
 * et quand ils ne font plus partie de ses chantiers.
 */
export function FieldDocuments({ snap, online }: { snap: Snapshot; online: boolean }) {
  const [saved, setSaved] = useState<Map<string, number>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const docs = snap.documents ?? [];

  const docKey = docs.map((d) => d.id).join(",");
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const allowed = new Set(docKey ? docKey.split(",") : []);
      // Ménage : autre compte, ou document qui n'est plus accessible (vérifiable seulement en ligne).
      for (const f of await filesAll()) if (f.owner !== snap.owner || (online && !allowed.has(f.id))) await fileRemove(f.id);
      const kept = (await filesAll()).filter((f) => f.owner === snap.owner);
      if (alive) setSaved(new Map(kept.map((f) => [f.id, f.size])));
    })();
    return () => {
      alive = false;
    };
  }, [docKey, snap.owner, online, version]);

  async function keep(id: string, name: string, mimeType: string) {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${id}?download=1`, { credentials: "same-origin" });
      if (!res.ok) throw new Error(res.status === 401 ? "Session expirée : reconnectez-vous." : "Téléchargement impossible.");
      const blob = await res.blob();
      await navigator.storage?.persist?.().catch(() => false);
      await filePut({ id, owner: snap.owner, name, mimeType, blob, savedAt: new Date().toISOString() });
      refresh();
    } catch (e) {
      setError(e instanceof DOMException && e.name === "QuotaExceededError" ? "Plus de place sur le téléphone pour ce fichier." : e instanceof Error ? e.message : "Erreur");
    } finally {
      setBusy(null);
    }
  }

  async function openFile(id: string) {
    const f = await fileGet(id);
    if (!f) return;
    const url = URL.createObjectURL(new Blob([f.blob], { type: f.mimeType }));
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    if (!/^(application\/pdf|image\/)/.test(f.mimeType)) a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  if (!docs.length) return null;
  const bySite = snap.sites.map((s) => ({ site: s, items: docs.filter((d) => d.siteId === s.id) })).filter((g) => g.items.length);

  return (
    <section className={card} aria-labelledby="docs-title">
      <h2 id="docs-title" className="text-sm font-semibold">Plans et documents</h2>
      <p className="mb-3 mt-1 text-xs text-muted">Gardez sur le téléphone ceux dont vous aurez besoin sans réseau.</p>
      {error && <p role="alert" className="mb-2 text-sm text-danger">{error}</p>}
      <div className="space-y-4">
        {bySite.map(({ site, items }) => (
          <div key={site.id}>
            <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted">{site.name}</h3>
            <ul className="divide-y divide-line">
              {items.map((d) => {
                const isSaved = saved.has(d.id);
                return (
                  <li key={d.id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{d.name}</div>
                      <div className="text-xs text-muted">
                        {KIND[d.kind] ?? "Document"} · {bytesFr(d.sizeBytes)}
                        {isSaved && " · sur le téléphone"}
                      </div>
                    </div>
                    {isSaved ? (
                      <>
                        <button type="button" onClick={() => void openFile(d.id)} className="press rounded-lg bg-ink px-3 py-2 text-sm font-medium text-white">Ouvrir</button>
                        <button type="button" onClick={() => void fileRemove(d.id).then(refresh)} aria-label={`Retirer ${d.name} du téléphone`} className="press rounded-lg border border-line px-3 py-2 text-sm">Retirer</button>
                      </>
                    ) : (
                      <button type="button" disabled={!online || busy !== null} onClick={() => void keep(d.id, d.name, d.mimeType)} className="press rounded-lg border border-line px-3 py-2 text-sm disabled:opacity-50">
                        {busy === d.id ? "…" : "Garder hors ligne"}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
