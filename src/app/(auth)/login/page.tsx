import Link from "@/components/link";
import { nativeApp } from "@/server/lib/native";
import { quickName } from "@/server/services/passkeys";
import { OfflineReset } from "@/components/offline-boot";
import { Login } from "@/components/login";
import { safeNext } from "@/lib/forms";

export const metadata = { title: "Connexion" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; email?: string }> }) {
  const q = await searchParams;
  const next = safeNext(typeof q.next === "string" ? q.next : null);
  const [native, quick] = await Promise.all([nativeApp(), quickName()]);
  // Un lien précis ouvert sans être connecté : dire pourquoi cette page s'affiche.
  const toward = next.startsWith("/invite/") ? "Connectez-vous, et je vous ouvre votre invitation." : next !== "/" ? "Connectez-vous, et je vous ouvre la page demandée." : null;
  const link = "text-accent";
  return (
    <>
      <OfflineReset />
      <Login next={next} email={typeof q.email === "string" ? q.email.slice(0, 200) : ""} quick={quick} toward={toward} />
      <p className="mt-6 border-t border-line pt-4 text-base text-ink-2">Pas encore de compte ? <Link href="/signup?nouveau=1" className="font-medium text-accent">Créer mon compte</Link></p>
      {native && <p className="mt-3 text-sm text-muted"><Link href="/assistance" className={link}>Assistance</Link> · <Link href="/mentions-legales" className={link}>Mentions légales</Link> · <Link href="/confidentialite" className={link}>Confidentialité</Link></p>}
    </>
  );
}
