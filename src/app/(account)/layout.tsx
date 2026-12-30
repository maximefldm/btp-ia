/** Pages de compte accessibles avant la configuration de la 2FA (hors coque applicative). Chaque page porte sa propre sortie : « Retour » ou « Se déconnecter ». */
export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-5xl px-4 pb-8 pt-[calc(2rem+var(--safe-top))]">
      {children}
    </main>
  );
}
