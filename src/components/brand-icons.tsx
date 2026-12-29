import { FileCheck2, Mail, Phone } from "lucide-react";

/**
 * Pastilles de marque (couleurs officielles, formes simplifiées) pour reconnaître d'un coup d'œil
 * les services branchés. Purement décoratives : le nom du service est toujours écrit à côté.
 */
export type Brand = "whatsapp" | "gmail" | "outlook" | "imap" | "twilio" | "einvoice" | "linkedin" | "stripe" | "email" | "sms" | "call" | "meta" | "google" | "leboncoin" | "facebook_group" | "facebook" | "instagram";

const BG: Record<Brand, string> = {
  whatsapp: "#1DA851",
  gmail: "#C5221F",
  outlook: "#0F6CBD",
  imap: "#6B7280",
  email: "#6B7280",
  twilio: "#a8443c",
  call: "#a8443c",
  sms: "#5f5a8a",
  einvoice: "#3e6f78",
  linkedin: "#0A66C2",
  stripe: "#5851DB",
  meta: "#0866FF",
  facebook_group: "#0866FF",
  facebook: "#0866FF",
  instagram: "#C13584",
  google: "#1A73E8",
  leboncoin: "#C2410C",
};

function Glyph({ brand, size }: { brand: Brand; size: number }) {
  const s = Math.round(size * 0.58);
  switch (brand) {
    case "whatsapp":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M4 20l1.3-3.9A8 8 0 1 1 8 19.1L4 20z" stroke="white" strokeWidth="2" strokeLinejoin="round" />
          <path d="M9.2 8.6c.2-.4.5-.4.8-.4h.5c.2 0 .4.1.5.4l.6 1.4c.1.2 0 .5-.1.6l-.5.6c.5 1 1.4 1.9 2.4 2.4l.6-.5c.2-.2.4-.2.6-.1l1.4.6c.3.1.4.3.4.5v.5c0 .3 0 .6-.4.8-.6.4-1.5.6-2.6.1a9 9 0 0 1-4.2-4.2c-.5-1.1-.3-2 .1-2.6z" fill="white" />
        </svg>
      );
    case "gmail":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" aria-hidden>
          <path d="M3 7l9 6 9-6M3 7v10h18V7" stroke="white" strokeWidth="2.2" strokeLinejoin="round" />
        </svg>
      );
    case "outlook":
      return <span style={{ fontSize: size * 0.5, fontWeight: 700, color: "white", lineHeight: 1 }}>O</span>;
    case "linkedin":
      return <span style={{ fontSize: size * 0.46, fontWeight: 700, color: "white", lineHeight: 1 }}>in</span>;
    case "meta":
    case "facebook_group":
    case "facebook":
      return <span style={{ fontSize: size * 0.6, fontWeight: 700, color: "white", lineHeight: 1 }}>f</span>;
    case "instagram":
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" aria-hidden>
          <rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17" cy="7" r="0.6" fill="white" />
        </svg>
      );
    case "google":
      return <span style={{ fontSize: size * 0.52, fontWeight: 700, color: "white", lineHeight: 1 }}>G</span>;
    case "leboncoin":
      return <span style={{ fontSize: size * 0.4, fontWeight: 700, color: "white", lineHeight: 1 }}>lbc</span>;
    case "stripe":
      return <span style={{ fontSize: size * 0.52, fontWeight: 700, color: "white", lineHeight: 1 }}>S</span>;
    case "twilio":
    case "call":
      return <Phone size={s} color="white" strokeWidth={2.2} aria-hidden />;
    case "sms":
      return <span style={{ fontSize: size * 0.32, fontWeight: 700, color: "white", lineHeight: 1 }}>SMS</span>;
    case "einvoice":
      return <FileCheck2 size={s} color="white" strokeWidth={2.2} aria-hidden />;
    default:
      return <Mail size={s} color="white" strokeWidth={2.2} aria-hidden />;
  }
}

export function BrandIcon({ brand, size = 32, className }: { brand: Brand; size?: number; className?: string }) {
  return (
    <span className={className} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: size, height: size, borderRadius: size * 0.28, background: BG[brand], flexShrink: 0 }}>
      <Glyph brand={brand} size={size} />
    </span>
  );
}

export const CHANNEL_BRAND: Record<string, Brand> = { email: "email", whatsapp: "whatsapp", sms: "sms", call: "call", gmail: "gmail", outlook: "outlook", imap: "imap" };
