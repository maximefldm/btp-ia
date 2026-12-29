import { redirect } from "next/navigation";
import { ArrowRight, FileText, HardHat, House, Upload, UsersRound } from "lucide-react";
import Link from "@/components/link";
import { SignupBrand, SignupDone } from "@/components/signup-guide";
import { requireCtx, requireUser } from "@/server/auth/session";
import { can } from "@/server/permissions";

export const metadata = { title: "C'est prêt" };

export default async function ReadyPage() {
  const ctx = await requireCtx();
  if (!can(ctx, "admin.settings")) redirect("/");
  const { u } = await requireUser();
  const alone = ctx.settings.onboarding?.answers?.teamSize === "Juste moi";
  const choices = [
    { href: "/quotes/new", icon: FileText, label: "Faire un devis" },
    { href: "/sites/new", icon: HardHat, label: "Ajouter un chantier" },
    ...(alone ? [] : [{ href: "/team", icon: UsersRound, label: "Ajouter mon équipe" }]),
    { href: "/setup#import", icon: Upload, label: "Reprendre ma liste de clients" },
    { href: "/", icon: House, label: "Regarder l'application" },
  ];
  return (
    <>
      <SignupDone />
      <SignupBrand />
      <div className="mt-8 w-full max-w-xl sm:mt-16">
        <h1 className="text-[1.75rem] font-semibold leading-tight [overflow-wrap:anywhere] sm:text-4xl">C&apos;est prêt, {u.name.split(" ")[0]}.</h1>
        <p className="mt-2 text-lg text-ink-2">Votre compte est créé. Par quoi voulez-vous commencer ?</p>
        <ul className="mt-6 space-y-2.5">
          {choices.map(({ href, icon: Icon, label }) => (
            <li key={href}>
              <Link href={href} className="press card flex min-h-15 items-center gap-3 px-4 text-base font-medium hover:border-accent">
                <span className="tile flex size-9 shrink-0 items-center justify-center rounded-lg"><Icon size={18} aria-hidden /></span>
                <span className="min-w-0 flex-1">{label}</span>
                <ArrowRight size={18} className="shrink-0 text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
