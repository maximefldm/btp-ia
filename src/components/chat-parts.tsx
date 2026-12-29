import { Building2, Camera, FileText, HardHat, Handshake, Megaphone, Mic, UserRound, UsersRound, MessagesSquare } from "lucide-react";
import { colorOf, type SummaryIcon } from "@/lib/messages";

const KIND = { site: HardHat, subcontractors: Handshake, client: UserRound, internal: Building2, topic: MessagesSquare, group: UsersRound };

/** Pastille d'une conversation : initiales d'une personne, sinon l'icône du type. Un chantier garde sa couleur partout. */
export function ChatAvatar({ kind, name, seed, readOnly, size = 48 }: { kind: string; name: string; seed: string | null; readOnly?: boolean; size?: number }) {
  const Icon = readOnly ? Megaphone : KIND[kind as keyof typeof KIND];
  const c = colorOf(seed);
  const letters = name.split(/\s+/).slice(0, 2).map((w) => w.match(/^\p{L}/u)?.[0].toUpperCase() ?? "").join("");
  const Shape = Icon ?? (letters ? null : UserRound);
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold" style={{ width: size, height: size, fontSize: size * 0.36, color: `color-mix(in srgb, ${c} 55%, var(--color-ink))`, background: `color-mix(in srgb, ${c} 26%, var(--color-card-low))` }}>
      {Shape ? <Shape size={size * 0.46} strokeWidth={1.9} /> : letters}
    </span>
  );
}

const ICON = { photo: Camera, voice: Mic, file: FileText };
export function SummaryMark({ icon }: { icon: SummaryIcon }) {
  if (!icon) return null;
  const Icon = ICON[icon];
  return <Icon size={14} aria-hidden className="mr-1 inline-block shrink-0 align-[-2px]" />;
}
