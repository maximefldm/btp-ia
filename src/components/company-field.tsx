"use client";
import { useEffect, useRef, useState } from "react";
import { Building2 } from "lucide-react";
import { findCompanyAction } from "@/app/_actions/auth";
import { setBox } from "@/lib/fresh";
import type { FoundCompany } from "@/lib/signup";
import { Field } from "./ui";

/** Nom d'un client. Pour un professionnel, l'annuaire public de l'État propose l'entreprise et remplit SIRET et adresse. Le nom d'un particulier n'est jamais cherché. */
export function CompanyField({ label, name }: { label: string; name: string }) {
  const box = useRef<HTMLDivElement>(null), timer = useRef<ReturnType<typeof setTimeout>>(undefined), asked = useRef("");
  const [found, setFound] = useState<FoundCompany[]>([]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const kind = () => (box.current?.closest("form")?.elements.namedItem("kind") as HTMLSelectElement | null)?.value;
  const look = (q: string) => {
    clearTimeout(timer.current);
    asked.current = q;
    if (kind() !== "company" || q.trim().length < 3) return setFound([]);
    timer.current = setTimeout(async () => { const r = await findCompanyAction(q).catch(() => []); if (asked.current === q) setFound(r); }, 350);
  };
  const take = (c: FoundCompany) => {
    const form = box.current?.closest("form"), m = c.address.match(/^(.*?)\s*(\d{5})\s+(.+)$/);
    const values: Record<string, string> = { [name]: c.name, siret: c.siret, address: m?.[1] || c.address, postalCode: m?.[2] ?? "", city: c.city || m?.[3] || "" };
    for (const [k, v] of Object.entries(values)) { const el = form?.elements.namedItem(k); if (el instanceof HTMLInputElement && v) setBox(el, v); }
    clearTimeout(timer.current);
    asked.current = "";
    setFound([]);
  };
  return (
    <div ref={box} className="sm:col-span-2">
      <Field label={label} name={name} required autoComplete="off" onChange={(e) => look(e.target.value)} />
      {found.length > 0 && <ul aria-label="Entreprises trouvées" className="mt-2 divide-y divide-line rounded-[14px] border border-line-2 bg-paper">{found.map((c) => <li key={c.siret}><button type="button" onClick={() => take(c)} className="press flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-soft"><Building2 size={19} aria-hidden className="mt-0.5 shrink-0 text-accent" /><span><span className="block font-semibold">{c.name}</span><span className="block text-sm text-ink-2">{c.address}</span></span></button></li>)}</ul>}
    </div>
  );
}
