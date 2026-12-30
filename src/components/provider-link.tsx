import { nativeApp } from "@/server/lib/native";
import { providerReady, type Provider } from "@/server/integrations/connections";
import { BrandIcon, type Brand } from "@/components/brand-icons";

export async function Pending({ p }: { p: Provider }) {
  if (await nativeApp()) return null;
  const r = providerReady(p);
  if (r.ok) return null;
  return <p className="mt-2 rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">Branchement prêt, en attente d&apos;activation par BTP IA (identifiants de l&apos;application chez le fournisseur).</p>;
}

/** WhatsApp : la page d'inscription s'ouvre à côté, elle ne ramène pas ici toute seule. */
export const WhatsappLink = ({ label }: { label: string }) => <ConnectLink p="whatsapp" brand="whatsapp" label={label} href="/api/integrations/whatsapp/start" />;

export async function ConnectLink({ p, brand, label, href }: { p: Provider; brand: Brand; label: string; href?: string }) {
  const ready = providerReady(p).ok;
  // Google et Microsoft refusent leur page de connexion dans une application qui affiche le web.
  if (await nativeApp()) return p === "outlook" ? null : <p className="text-sm">À relier une fois depuis un ordinateur, dans Paramètres puis Connexions. Ensuite, tout arrive aussi ici.</p>;
  const cls = "press inline-flex items-center gap-2 rounded-lg border border-line bg-paper px-3 py-2 text-sm font-medium hover:bg-soft";
  return ready ? (
    <a href={href ?? `/api/integrations/oauth/${p}/start`} target={href ? "_blank" : undefined} rel={href ? "noopener" : undefined} className={cls}>
      <BrandIcon brand={brand} size={20} /> {label}
    </a>
  ) : (
    <span className={`${cls} cursor-not-allowed opacity-50`} aria-disabled>
      <BrandIcon brand={brand} size={20} /> {label}
    </span>
  );
}
