"use client";
import { useState, useSyncExternalStore } from "react";
import { Share2 } from "lucide-react";
import { canShareFiles, isNative, sharePost } from "@/lib/native";
import { CopyButton } from "./copy-button";
import { Button } from "./ui";

/** Publier soi-même : la feuille de partage du téléphone, ou texte à copier et photos à télécharger. */
export function SocialShare({ text, photos, site, name }: { text: string; photos: string[]; site: string; name: string }) {
  const can = useSyncExternalStore(() => () => {}, canShareFiles, () => false);
  const native = useSyncExternalStore(() => () => {}, isNative, () => false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    setNote(null);
    // Certaines applications ignorent le texte partagé : il attend dans le presse-papiers.
    await sharePost(photos, text).then((ok) => ok && setNote("Le texte est aussi copié : collez-le s'il n'apparaît pas."), (e: Error) => setNote(e.message));
    setBusy(false);
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {can && <Button type="button" variant="primary" onClick={send} disabled={busy}><Share2 size={16} aria-hidden /> {busy ? "Préparation…" : `Partager vers ${name}`}</Button>}
        <CopyButton text={text} label="Copier le texte" />
        {!native && photos.map((p, i) => <a key={i} href={p} download={`photo-${i + 1}.jpg`} className="press rounded-lg border border-line bg-paper px-3 py-1.5 text-sm hover:bg-soft">{photos.length > 1 ? `Photo ${i + 1}` : "Télécharger la photo"}</a>)}
        {!can && <a href={site} target="_blank" rel="noreferrer" className="px-1 py-1.5 text-sm underline">Ouvrir {name}</a>}
      </div>
      <p role="status" className="text-sm text-ink-2">{note}</p>
    </div>
  );
}
