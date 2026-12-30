"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Camera, TriangleAlert } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { Field, Select } from "@/components/ui";
import { readReceiptAction, saveReceiptAction, type ReceiptState } from "@/app/_actions/finance";

type Item = { id: string; name: string };
const CATEGORIES = [["material", "Matériaux"], ["subcontracting", "Sous-traitance"], ["equipment", "Matériel / location"], ["fuel", "Carburant"], ["other", "Autre"]].map(([value, label]) => ({ value, label }));
const money = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ","));

/** Photo réduite sur l'appareil : l'envoi passe même avec un réseau de chantier faible. */
async function shrink(file: File) {
  if (!file.type.startsWith("image/")) return file;
  try {
    const img = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, 2200 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * k);
    canvas.height = Math.round(img.height * k);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    return blob ? new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "ticket"}.jpg`, { type: "image/jpeg" }) : file;
  } catch {
    return file; // format que le navigateur ne sait pas dessiner : envoyé tel quel
  }
}

export function ReceiptForm({ sites, suppliers, siteId, siteRequired }: { sites: Item[]; suppliers: Item[]; siteId: string | null; siteRequired: boolean }) {
  const [site, setSite] = useState(siteId ?? "");
  const [state, setState] = useState<ReceiptState>(null);
  const [preview, setPreview] = useState<{ url: string; pdf: boolean } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  // Sans réseau : la photo attend avec la dépense, remplie à la main.
  const [photo, setPhoto] = useState<File | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  const d = state?.draft;
  const options = [{ value: "", label: siteRequired ? "— Choisir —" : "— Frais généraux —" }, ...sites.map((s) => ({ value: s.id, label: s.name }))];

  const pick = (file: File | undefined) => {
    if (!file) return;
    setSaved(null);
    setState(null);
    start(async () => {
      const light = await shrink(file);
      setPreview({ url: URL.createObjectURL(light), pdf: light.type === "application/pdf" });
      const byHand = () => {
        setPhoto(light);
        setState({ draft: { documentId: "", documentName: light.name, read: false, label: "", supplierName: null, supplierId: null, siteId: site || null, category: "material", spentOn: new Date().toLocaleDateString("sv-SE"), amountHtCents: null, vatCents: null, checks: ["Pas de réseau pour lire le ticket : indiquez le montant, la photo partira avec"], duplicate: null } });
      };
      if (!navigator.onLine) return start(byHand);
      const fd = new FormData();
      fd.set("file", light);
      if (site) fd.set("siteId", site);
      try {
        const r = await readReceiptAction(fd);
        start(() => setState(r));
      } catch {
        start(byHand);
      }
    });
    if (input.current) input.current.value = "";
  };
  const done = () => {
    setState(null);
    setPreview(null);
    setPhoto(null);
    setSaved(navigator.onLine ? "Dépense enregistrée, justificatif rangé. Vous pouvez passer au suivant." : "Dépense gardée sur cet appareil avec sa photo. Elle partira au retour du réseau.");
  };

  if (!d)
    return (
      <div className="mx-auto max-w-md space-y-4 py-2">
        {saved && <p role="status" className="rounded-lg border border-line bg-soft px-3 py-2 text-sm text-ok">{saved}</p>}
        <Select label="Chantier" name="site" value={site} onChange={(e) => setSite(e.target.value)} options={options} />
        <label className={`press flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-line px-4 py-10 text-center text-sm hover:bg-soft focus-within:border-accent ${pending || (siteRequired && !site) ? "pointer-events-none opacity-60" : ""}`}>
          <Camera size={30} aria-hidden />
          <span className="text-base font-medium">{pending ? "Lecture du ticket…" : "Prendre le ticket en photo"}</span>
          <span className="text-xs text-muted">{siteRequired && !site ? "Choisissez d'abord le chantier" : "ou choisir une photo ou un PDF"}</span>
          <input ref={input} type="file" accept="image/*,application/pdf" className="sr-only" disabled={pending || (siteRequired && !site)} onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        {state?.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      </div>
    );
  const supplierNote = d.supplierName && !d.supplierId ? `Lu : ${d.supplierName}, absent de vos fournisseurs` : undefined;
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <div>
        {preview && (preview.pdf ? <iframe src={preview.url} title="Justificatif" className="h-[60vh] w-full rounded-lg border border-line" /> : (
          // eslint-disable-next-line @next/next/no-img-element -- aperçu local, pas encore servi par l'application
          <img src={preview.url} alt="Justificatif photographié" className="max-h-[60vh] w-full rounded-lg border border-line bg-soft object-contain max-md:max-h-56" />
        ))}
      </div>
      <ActionForm key={d.documentId} action={saveReceiptAction} onSaved={done} submit="Enregistrer la dépense" className="space-y-3">
        <input type="hidden" name="documentId" value={d.documentId} />
        {photo && <input type="file" name="file" hidden ref={(el) => { if (!el || el.files?.length) return; const t = new DataTransfer(); t.items.add(photo); el.files = t.files; }} />}
        {(d.checks.length > 0 || d.duplicate) && (
          <ul className="space-y-1.5 rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm">
            {d.checks.map((c) => <li key={c} className="flex gap-2"><TriangleAlert size={15} className="mt-0.5 shrink-0 text-warn" aria-hidden />{c}.</li>)}
            {d.duplicate && <li className="flex gap-2"><TriangleAlert size={15} className="mt-0.5 shrink-0 text-warn" aria-hidden />Déjà enregistré ? Même date et même montant que « {d.duplicate} ».</li>}
          </ul>
        )}
        <Field label="Libellé" name="label" required maxLength={300} defaultValue={d.label} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Montant HT (€)" name="amount" inputMode="decimal" required defaultValue={money(d.amountHtCents)} />
          <Field label="TVA (€)" name="vat" inputMode="decimal" defaultValue={money(d.vatCents)} />
        </div>
        <Field label="Date" name="spentOn" type="date" required defaultValue={d.spentOn} />
        <Select label="Chantier" name="siteId" defaultValue={d.siteId ?? ""} required={siteRequired} options={options} />
        <Select label="Catégorie" name="category" defaultValue={d.category} options={CATEGORIES} />
        {suppliers.length > 0 && <div><Select label="Fournisseur" name="supplierId" defaultValue={d.supplierId ?? ""} options={[{ value: "", label: "— Aucun —" }, ...suppliers.map((s) => ({ value: s.id, label: s.name }))]} />{supplierNote && <p className="mt-1 text-xs text-muted">{supplierNote}</p>}</div>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="confirmDuplicate" /> Ce n&apos;est pas un doublon</label>
      </ActionForm>
    </div>
  );
}
