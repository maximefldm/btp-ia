import { Camera, CheckCircle2, ClipboardList, Clock, FileSignature, FileText, Hammer, History, Mail, MessageSquare, PenLine, Receipt, Send, TriangleAlert, Truck, Wallet, Wrench, type LucideIcon } from "lucide-react";
import { EVIDENCE_KINDS, type EvidenceKind } from "@/lib/evidence";

/** Une icône et une couleur par type de preuve : on distingue d'un coup d'œil une photo, un message et une facture. */
const LOOK: Record<EvidenceKind, [LucideIcon, string]> = {
  quote: [FileSignature, "#5b8def"], invoice: [Receipt, "#d6a419"], payment: [Wallet, "#2fa974"], reminder: [Send, "#e08a3c"], contract: [FileSignature, "#8a6fe8"], document: [FileText, "#7f8fa9"], photo: [Camera, "#c25bb0"], report: [ClipboardList, "#2aa7b8"],
  message: [MessageSquare, "#3fa7d6"], mail: [Mail, "#3fa7d6"], delivery: [Truck, "#b5724a"], time: [Clock, "#7a9b2e"], task: [Hammer, "#7a9b2e"], event: [TriangleAlert, "#e0605e"], defect: [Wrench, "#e0605e"], validation: [CheckCircle2, "#2fa974"], change: [History, "#7f8fa9"], comment: [PenLine, "#8a6fe8"],
};

export function EvidenceTag({ kind }: { kind: EvidenceKind }) {
  const [Icon, color] = LOOK[kind];
  return (
    <span style={{ "--c": color } as React.CSSProperties} className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[color-mix(in_srgb,var(--c)_20%,var(--color-paper))] px-2 py-0.5 text-[13px] font-medium">
      <Icon size={14} aria-hidden className="text-[var(--c)]" />{EVIDENCE_KINDS[kind]}
    </span>
  );
}
