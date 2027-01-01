import "server-only";
import { AppError } from "../lib/errors";
import { httpJson } from "./connections";

/**
 * Fiche Google de l'entreprise (Google Business Profile), par les API officielles : fiches gérées, avis, réponses.
 * Avis : version 4.9, la seule stable. La nouvelle API des avis (v1alpha, décembre 2026) est déconseillée en production par Google.
 */

const ACCOUNTS = "https://mybusinessaccountmanagement.googleapis.com/v1";
const INFO = "https://mybusinessbusinessinformation.googleapis.com/v1";
const REVIEWS = "https://mybusiness.googleapis.com/v4";
const MAX_LOCATIONS = 100;

export interface GoogleLocation { name: string; title: string; address: string | null; mapsUrl: string | null; reviewUrl: string | null; verified: boolean }
/** `off` : tout est relu. `good` : 4 et 5 étoiles publiées seules. `all` : toutes, sauf les avis délicats. */
export const REVIEW_AUTO = ["off", "good", "all"] as const;
export type ReviewAuto = (typeof REVIEW_AUTO)[number];
export interface GoogleBusinessConfig {
  locations: GoogleLocation[];
  selected: string[];
  /** Avis publiés avant cette date : lus, mais jamais annoncés ni traités seuls. */
  since: string;
  auto: ReviewAuto;
  /** Accord préalable, précis et exprès exigé par Google : qui, quand, pour quoi. */
  consent?: { at: string; by: string; mode: ReviewAuto; locations: string[] } | null;
  signature?: string | null;
  guidance?: string | null;
  /** Note et nombre d'avis, tels que donnés par Google. */
  stats?: Record<string, { average: number | null; total: number }>;
}
export type ReplyState = "pending" | "approved" | "rejected";
export interface GoogleReview {
  reviewId: string;
  author: string | null;
  rating: number;
  comment: string | null;
  url: string | null;
  postedAt: Date;
  reply: { text: string; at: Date | null; state: ReplyState; refusal: string | null } | null;
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });
const https = (u?: string) => (u?.startsWith("https://") ? u : null);

interface RawLocation { name: string; title?: string; storefrontAddress?: { addressLines?: string[]; postalCode?: string; locality?: string }; metadata?: { mapsUri?: string; newReviewUri?: string; hasVoiceOfMerchant?: boolean } }

/** Toutes les fiches que ce compte Google gère. */
export async function googleBusinessLocations(token: string): Promise<GoogleLocation[]> {
  const accounts: string[] = [];
  let page = "";
  do {
    const r = await httpJson<{ accounts?: { name: string }[]; nextPageToken?: string }>(`${ACCOUNTS}/accounts?pageSize=20${page && `&pageToken=${encodeURIComponent(page)}`}`, { headers: auth(token) });
    accounts.push(...(r.accounts ?? []).map((a) => a.name));
    page = r.nextPageToken ?? "";
  } while (page && accounts.length < 100);
  const out = new Map<string, GoogleLocation>();
  for (const account of accounts) {
    page = "";
    do {
      const q = new URLSearchParams({ readMask: "name,title,storefrontAddress,metadata", pageSize: "100", ...(page ? { pageToken: page } : {}) });
      const r = await httpJson<{ locations?: RawLocation[]; nextPageToken?: string }>(`${INFO}/${account}/locations?${q}`, { headers: auth(token) });
      for (const l of r.locations ?? []) {
        const a = l.storefrontAddress;
        // Une même fiche peut apparaître dans le compte personnel et dans un groupe.
        if (!out.has(l.name)) out.set(l.name, { name: `${account}/${l.name}`, title: l.title || "Fiche sans nom", address: [...(a?.addressLines ?? []), [a?.postalCode, a?.locality].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null, mapsUrl: https(l.metadata?.mapsUri), reviewUrl: https(l.metadata?.newReviewUri), verified: !!l.metadata?.hasVoiceOfMerchant });
      }
      page = r.nextPageToken ?? "";
    } while (page && out.size < MAX_LOCATIONS);
    if (out.size >= MAX_LOCATIONS) break;
  }
  if (!out.size) throw new AppError("Ce compte Google ne gère aucune fiche d'entreprise. Choisissez le compte propriétaire de la fiche, puis recommencez.", "invalid");
  return [...out.values()];
}

const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
interface RawReply { comment?: string; updateTime?: string; reviewReplyState?: string; policyViolation?: string }
interface RawReview { reviewId: string; reviewer?: { displayName?: string; isAnonymous?: boolean }; starRating?: string; comment?: string; createTime: string; reviewReply?: RawReply; reviewReplyUrl?: string }

/** Google ajoute sa traduction au texte : on garde les mots de la personne. */
function original(text: string | undefined) {
  if (!text) return null;
  const [, after] = text.split(/\(Original\)\s*/);
  return (after ?? text.split(/\s*\(Translated by Google\)/)[0]).trim() || null;
}
const toReview = (r: RawReview): GoogleReview => ({
  reviewId: r.reviewId,
  author: r.reviewer?.isAnonymous ? null : r.reviewer?.displayName?.slice(0, 200) || null,
  rating: STARS[r.starRating ?? ""] ?? 0,
  comment: original(r.comment),
  url: https(r.reviewReplyUrl),
  postedAt: new Date(r.createTime),
  reply: r.reviewReply?.comment
    ? { text: r.reviewReply.comment, at: r.reviewReply.updateTime ? new Date(r.reviewReply.updateTime) : null, state: r.reviewReply.reviewReplyState === "REJECTED" ? "rejected" : r.reviewReply.reviewReplyState === "PENDING" ? "pending" : "approved", refusal: r.reviewReply.policyViolation ?? null }
    : null,
});

/** Une page d'avis, les derniers modifiés d'abord, avec la note et le total donnés par Google. */
export async function googleReviewsPage(token: string, location: string, pageToken?: string) {
  const q = new URLSearchParams({ pageSize: "50", orderBy: "updateTime desc", ...(pageToken ? { pageToken } : {}) });
  const r = await httpJson<{ reviews?: RawReview[]; averageRating?: number; totalReviewCount?: number; nextPageToken?: string }>(`${REVIEWS}/${location}/reviews?${q}`, { headers: auth(token) });
  return { reviews: (r.reviews ?? []).map(toReview).filter((x) => x.rating), average: r.averageRating ?? null, total: r.totalReviewCount ?? 0, next: r.nextPageToken };
}

const reviewUrl = (location: string, reviewId: string) => `${REVIEWS}/${location}/reviews/${encodeURIComponent(reviewId)}`;

/** L'avis tel qu'il est maintenant, ou null s'il a été supprimé. (Google n'y joint pas l'état de validation de la réponse.) */
export async function googleReviewNow(token: string, location: string, reviewId: string): Promise<GoogleReview | null> {
  const res = await fetch(reviewUrl(location, reviewId), { headers: auth(token), signal: AbortSignal.timeout(15_000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new AppError(`Google n'a pas pu relire cet avis (erreur ${res.status}), réessayez`, "invalid");
  return toReview((await res.json()) as RawReview);
}

export async function putGoogleReply(token: string, location: string, reviewId: string, text: string) {
  await httpJson(`${reviewUrl(location, reviewId)}/reply`, { method: "PUT", headers: auth(token), body: JSON.stringify({ comment: text }) });
}
export async function deleteGoogleReply(token: string, location: string, reviewId: string) {
  await httpJson(`${reviewUrl(location, reviewId)}/reply`, { method: "DELETE", headers: auth(token) });
}
