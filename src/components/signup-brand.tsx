import { ArrowLeft } from "lucide-react";

export function SignupBrand({ onBack }: { onBack?: () => void }) {
  return (
    <div className="flex h-11 items-center gap-2.5">
      {onBack && (
        <button type="button" onClick={onBack} aria-label="Question précédente" className="press -ml-2.5 flex size-11 items-center justify-center rounded-full text-ink-2 hover:bg-soft">
          <ArrowLeft size={22} />
        </button>
      )}
      <span className="flex size-9 items-center justify-center rounded-[10px] text-xs font-bold brand-fill" aria-hidden>BTP</span>
      <span className="font-semibold">BTP IA</span>
    </div>
  );
}
/** Mêmes champs et mêmes boutons de l'inscription à la connexion. */
export const field = "min-h-14! w-full rounded-[14px] border border-line-2 bg-paper px-4 text-lg placeholder:text-muted focus:border-accent focus:ring-2 focus:ring-accent-soft";
export const main = "press flex min-h-14! w-full items-center justify-center gap-2 rounded-[14px] px-5 text-lg font-semibold brand-fill disabled:opacity-50 sm:w-auto sm:min-w-52";
export const choice = "press min-h-14! rounded-[14px] border px-4 text-left text-base font-medium";
