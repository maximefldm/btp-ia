import Link from "@/components/link";
import { publisher } from "@/lib/publisher";
import { contactEmail } from "@/server/services/contact-email";

/** Page publique de texte (confidentialité, assistance, suppression) : lisible sans compte. */
export function PublicPage({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-10 pt-[calc(2.5rem+var(--safe-top))] print:[&_*]:text-black!">
      <Link href="/" className="text-sm text-muted hover:text-ink">← BTP IA</Link>
      <h1 className="mt-4 text-2xl font-semibold">{title}</h1>
      {intro && <p className="mt-2 text-ink-2">{intro}</p>}
      <div className="mt-6 space-y-6 text-sm leading-relaxed [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_li]:mt-1 [&_ul]:list-disc [&_ul]:pl-5">{children}</div>
      <nav aria-label="Informations" className="mt-10 flex flex-wrap gap-4 print:hidden border-t border-line pt-4 text-sm">
        <Link href="/confidentialite" className="text-accent">Confidentialité</Link>
        <Link href="/conditions" className="text-accent">Conditions</Link>
        <Link href="/mentions-legales" className="text-accent">Mentions légales</Link>
        <Link href="/assistance" className="text-accent">Assistance</Link>
        <Link href="/supprimer-compte" className="text-accent">Supprimer mon compte</Link>
      </nav>
    </main>
  );
}

export async function PublisherContact() {
  const p = publisher(), email = await contactEmail();
  return (
    <>
      {p.name && <p>{[p.name, p.address, p.siret && `SIRET ${p.siret}`].filter(Boolean).join(", ")}</p>}
      {email && <p>Écrivez à <a href={`mailto:${email}`} className="text-accent underline">{email}</a>.</p>}
    </>
  );
}
