import house from "@/assets/chantier-3d.webp";
import { SignupBrand } from "@/components/signup-brand";

/** Connexion et invitation : l'assistant accueille, à côté d'un chantier en 3D. Sur téléphone, le chantier passe au-dessus. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh items-stretch! max-lg:content-start lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div aria-hidden className="door relative h-[calc(clamp(10rem,31dvh,18rem)+var(--safe-top))] overflow-hidden rounded-b-[28px] bg-night lg:order-2 lg:m-4 lg:h-auto lg:rounded-[28px]">
        {/* eslint-disable-next-line @next/next/no-img-element -- image fournie avec l'application, déjà à la bonne taille. */}
        <img src={house.src} alt="" fetchPriority="high" className="door-photo absolute inset-0 h-full w-full object-cover object-[45%_60%] lg:object-[42%_50%]" />
      </div>
      <div className="relative flex flex-col px-5 pb-[max(1.5rem,var(--safe-bottom))] lg:px-12 lg:pt-6">
        <div className="hidden lg:block"><SignupBrand /></div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col lg:justify-center lg:pb-16">
          <span aria-hidden className="voice-orb door-orb" />
          {children}
        </div>
      </div>
    </main>
  );
}
