import clsx from "clsx";

const LOOK = { ok: "border-transparent bg-ok-fill text-white", brand: "border-transparent bg-brand text-brand-ink", plain: "border-line-2 bg-paper text-ink hover:bg-soft" };
export type ChoiceTone = keyof typeof LOOK;
/** Aspect commun des décisions : assez grand pour le doigt, une couleur par sens. */
export const choiceClass = (tone: ChoiceTone = "plain") => clsx("press inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 text-[15px] font-semibold", LOOK[tone]);
