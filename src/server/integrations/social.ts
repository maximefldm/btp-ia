import "server-only";
import { AppError } from "../lib/errors";
import { socialPhoto, socialPhotoUrl, instagramRatio } from "../lib/social-photo";
import { getConnection, httpJson, readSecrets, type Connection, type Provider } from "./connections";
import { accessToken, redirectUri } from "./mail";
import { metaCode, metaSharedIds } from "./meta-ads";
import { NETWORK_LABEL, type Network } from "@/lib/social";

/**
 * Publication sur les réseaux de l'entreprise, par les API officielles : Page Facebook et compte Instagram professionnel
 * (Graph API de Meta), Page LinkedIn (Community Management API). Jamais de profil personnel : aucune API ne le permet
 * pour Facebook, et l'entreprise parle au nom de sa page.
 */

export const NETWORK_PROVIDER: Record<Network, Provider> = { facebook: "meta_social", instagram: "meta_social", linkedin: "linkedin" };

export interface SocialPage { id: string; name: string; instagram: { id: string; name: string } | null }
/** Même forme pour Meta et LinkedIn : une liste de pages, une choisie. */
export interface SocialConfig { pages: SocialPage[]; pageId: string; until?: string | null }
export const socialConfig = (c: Pick<Connection, "config">) => c.config as unknown as SocialConfig;

export interface SocialAccount { id: string; name: string }
/** Compte visé sur ce réseau, d'après la page choisie. */
export function accountOn(c: Connection | null, n: Network): SocialAccount | null {
  if (!c || c.status !== "connected") return null;
  const page = socialConfig(c).pages?.find((p) => p.id === socialConfig(c).pageId);
  return !page ? null : n === "instagram" ? page.instagram : { id: page.id, name: page.name };
}
export async function socialAccounts(companyId: string): Promise<Record<Network, SocialAccount | null>> {
  const [meta, linkedin] = await Promise.all([getConnection(companyId, "meta_social"), getConnection(companyId, "linkedin")]);
  return { facebook: accountOn(meta, "facebook"), instagram: accountOn(meta, "instagram"), linkedin: accountOn(linkedin, "linkedin") };
}

// ---------- Appels ----------

/**
 * refused : le réseau a dit non, rien n'est publié. retry : panne passagère avant la dernière étape, on peut recommencer.
 * auth : accès retiré. unsure : la dernière étape est partie sans réponse claire, republier risquerait un doublon.
 */
export class SocialError extends AppError {
  constructor(public kind: "refused" | "retry" | "auth" | "unsure", message: string) {
    super(message, "invalid");
  }
}

interface MetaError { message?: string; error_user_msg?: string; code?: number; is_transient?: boolean }
const BUSY = [4, 9, 17, 32, 613, 9007]; // trop d'appels, ou photo pas encore prête
async function call<T>(n: Network, url: string, init: RequestInit, last = false): Promise<{ json: T; headers: Headers }> {
  const name = NETWORK_LABEL[n], broken = last ? "unsure" : "retry";
  let res: Response, text: string;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
    text = await res.text();
  } catch {
    throw new SocialError(broken, `${name} n'a pas répondu`);
  }
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  if (res.ok) return { json: json as T, headers: res.headers };
  const e = (json as { error?: MetaError; message?: string } | null) ?? {};
  const code = e.error?.code;
  if (res.status === 401 || code === 190) throw new SocialError("auth", `${name} ne nous laisse plus publier : reliez le compte à nouveau`);
  if (res.status === 429 || (code && BUSY.includes(code))) throw new SocialError("retry", `${name} est saturé ou limite le nombre de publications`);
  if (res.status >= 500 || e.error?.is_transient) throw new SocialError(broken, `${name} est en panne`);
  const why = e.error?.error_user_msg ?? e.error?.message ?? e.message ?? `erreur ${res.status}`;
  throw new SocialError("refused", `${name} a refusé : ${String(why).slice(0, 250)}`);
}

export interface Outgoing {
  companyId: string;
  text: string;
  photoIds: string[];
  /** Appelé juste avant l'appel qui publie. */
  committing: () => Promise<void>;
}
export interface Published { id: string; url: string | null }

async function photosOf(o: Outgoing) {
  const out: Buffer[] = [];
  for (const id of o.photoIds) {
    const b = await socialPhoto(o.companyId, id);
    if (!b) throw new SocialError("refused", "Une photo a été supprimée ou ne peut pas être lue : remplacez-la");
    out.push(b);
  }
  return out;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const https = (u?: string) => (u?.startsWith("https://") ? u : null);

// ---------- Meta ----------

const V = () => process.env.META_GRAPH_VERSION || "v26.0";
const G = (path: string) => `https://graph.facebook.com/${V()}/${path}`;
interface MetaSocialSecrets { pageTokens: Record<string, string> }

export function metaSocialAuthorizeUrl(state: string) {
  const q = new URLSearchParams({ client_id: process.env.META_APP_ID ?? "", config_id: process.env.META_SOCIAL_CONFIG_ID ?? "", redirect_uri: redirectUri("meta_social"), response_type: "code", override_default_response_type: "true", state });
  return `https://www.facebook.com/${V()}/dialog/oauth?${q}`;
}

/** Pages que l'entreprise a partagées, avec le compte Instagram professionnel relié à chacune. */
export async function metaSocialOnboard(code: string) {
  const token = await metaCode("meta_social", code);
  type Page = { id: string; name: string; access_token?: string; instagram_business_account?: { id: string; username?: string } };
  const fields = "id,name,access_token,instagram_business_account{id,username}";
  const auth = { headers: { Authorization: `Bearer ${token}` } };
  let pages = (await httpJson<{ data: Page[] }>(G(`me/accounts?fields=${fields}&limit=50`), auth)).data;
  if (!pages.length) pages = await Promise.all((await metaSharedIds(token, "pages_show_list")).map((id) => httpJson<Page>(G(`${id}?fields=${fields}`), auth)));
  pages = pages.filter((p) => p.access_token);
  if (!pages.length) throw new AppError("Aucune page Facebook partagée : créez la page de votre entreprise, ou cochez-la pendant la connexion", "invalid");
  const config: SocialConfig = { pages: pages.map((p) => ({ id: p.id, name: p.name, instagram: p.instagram_business_account ? { id: p.instagram_business_account.id, name: p.instagram_business_account.username ? `@${p.instagram_business_account.username}` : p.name } : null })), pageId: pages[0].id };
  const secrets: MetaSocialSecrets = { pageTokens: Object.fromEntries(pages.map((p) => [p.id, p.access_token!])) };
  return { config, secrets };
}

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const metaPost = <T = { id: string }>(n: Network, token: string, path: string, body: Record<string, unknown>, last = false) =>
  call<T>(n, G(path), { method: "POST", headers: { ...bearer(token), "Content-Type": "application/json" }, body: JSON.stringify(body) }, last).then((r) => r.json);
const metaGet = <T>(n: Network, token: string, path: string) => call<T>(n, G(path), { headers: bearer(token) }).then((r) => r.json);

async function toFacebook(token: string, page: string, o: Outgoing): Promise<Published> {
  const media: { media_fbid: string }[] = [];
  for (const [i, b] of (await photosOf(o)).entries()) {
    const f = new FormData();
    f.set("published", "false");
    f.set("source", new Blob([new Uint8Array(b)], { type: "image/jpeg" }), `photo-${i + 1}.jpg`);
    media.push({ media_fbid: (await call<{ id: string }>("facebook", G(`${page}/photos`), { method: "POST", headers: bearer(token), body: f })).json.id });
  }
  const link = !media.length && o.text.match(/https:\/\/[^\s)]+/)?.[0];
  await o.committing();
  const { id } = await metaPost("facebook", token, `${page}/feed`, { message: o.text, ...(media.length ? { attached_media: media } : link ? { link } : {}) }, true);
  const p = await metaGet<{ permalink_url?: string }>("facebook", token, `${id}?fields=permalink_url`).catch(() => null);
  return { id, url: https(p?.permalink_url) ?? `https://www.facebook.com/${id}` };
}

/** Instagram télécharge et contrôle les photos avant de pouvoir publier. */
async function instagramReady(token: string, container: string) {
  for (let i = 0; i < 12; i++) {
    const { status_code: s } = await metaGet<{ status_code?: string }>("instagram", token, `${container}?fields=status_code`);
    if (s === "FINISHED") return;
    if (s === "ERROR" || s === "EXPIRED") throw new SocialError("refused", "Instagram n'a pas pu lire les photos");
    await wait(2_500);
  }
  throw new SocialError("retry", "Instagram prépare encore les photos");
}
async function toInstagram(token: string, account: string, o: Outgoing): Promise<Published> {
  const ratio = o.photoIds.length ? await instagramRatio(o.companyId, o.photoIds[0]) : null;
  if (!ratio) throw new SocialError("refused", "La première photo a été supprimée ou ne peut pas être lue : remplacez-la");
  const urls = o.photoIds.map((id) => socialPhotoUrl(o.companyId, id, ratio));
  const create = (body: Record<string, unknown>) => metaPost("instagram", token, `${account}/media`, body).then((r) => r.id);
  let container: string;
  if (urls.length === 1) container = await create({ image_url: urls[0], caption: o.text });
  else {
    const children: string[] = [];
    for (const image_url of urls) children.push(await create({ image_url, is_carousel_item: true }));
    for (const c of children) await instagramReady(token, c);
    container = await create({ media_type: "CAROUSEL", children: children.join(","), caption: o.text });
  }
  await instagramReady(token, container);
  await o.committing();
  const { id } = await metaPost("instagram", token, `${account}/media_publish`, { creation_id: container }, true);
  const p = await metaGet<{ permalink?: string }>("instagram", token, `${id}?fields=permalink`).catch(() => null);
  return { id, url: https(p?.permalink) };
}

// ---------- LinkedIn ----------

const L = "https://api.linkedin.com/rest";
const liHeaders = (token: string) => ({ ...bearer(token), "Content-Type": "application/json", "Linkedin-Version": process.env.LINKEDIN_VERSION || "202611", "X-Restli-Protocol-Version": "2.0.0" });
const POSTERS = ["ADMINISTRATOR", "CONTENT_ADMINISTRATOR", "CONTENT_ADMIN"];

/** Pages LinkedIn où cette personne a le droit de publier. */
export async function linkedinPages(token: string): Promise<SocialPage[]> {
  const r = await httpJson<{ elements?: { role: string; organization?: string; organizationTarget?: string }[] }>(`${L}/organizationAcls?q=roleAssignee&state=APPROVED&count=100&start=0`, { headers: liHeaders(token) });
  const ids = [...new Set((r.elements ?? []).filter((e) => POSTERS.includes(e.role)).map((e) => (e.organization ?? e.organizationTarget ?? "").match(/^urn:li:organization:(\d+)$/)?.[1]).filter((x): x is string => !!x))].slice(0, 20);
  if (!ids.length) throw new AppError("Ce compte LinkedIn n'administre aucune page d'entreprise. Créez la page, ou demandez à en être administrateur, puis recommencez.", "invalid");
  return Promise.all(ids.map(async (id) => ({ id, name: (await httpJson<{ localizedName?: string }>(`${L}/organizations/${id}`, { headers: liHeaders(token) }).catch(() => null))?.localizedName ?? `Page ${id}`, instagram: null })));
}

/** Format « little text » : tout caractère réservé est protégé, sinon LinkedIn coupe le texte. Les mots-dièse restent cliquables. */
export function linkedinText(text: string) {
  const esc = (s: string) => s.replace(/[|{}@[\]()<>#\\*_~]/g, "\\$&");
  let out = "", at = 0;
  for (const m of text.matchAll(/(?<![\p{L}\p{N}_&/])#([\p{L}\p{N}_]+)/gu)) {
    out += `${esc(text.slice(at, m.index))}{hashtag|\\#|${esc(m[1])}}`;
    at = m.index + m[0].length;
  }
  return out + esc(text.slice(at));
}

async function toLinkedin(token: string, page: string, o: Outgoing): Promise<Published> {
  const owner = `urn:li:organization:${page}`, headers = liHeaders(token);
  const images: { id: string; altText: string }[] = [];
  for (const b of await photosOf(o)) {
    const { json } = await call<{ value: { uploadUrl: string; image: string } }>("linkedin", `${L}/images?action=initializeUpload`, { method: "POST", headers, body: JSON.stringify({ initializeUploadRequest: { owner } }) });
    if (!/^https:\/\/([\w-]+\.)*linkedin\.com\//.test(json.value.uploadUrl)) throw new SocialError("refused", "LinkedIn a donné une adresse d'envoi inattendue");
    await call("linkedin", json.value.uploadUrl, { method: "PUT", headers: { ...bearer(token), "Content-Type": "image/jpeg" }, body: new Uint8Array(b) });
    images.push({ id: json.value.image, altText: "Photo de chantier" });
  }
  for (const i of images) {
    for (let n = 0; n < 8; n++) {
      const s = await call<{ status?: string }>("linkedin", `${L}/images/${encodeURIComponent(i.id)}`, { headers }).then((r) => r.json.status);
      if (s === "AVAILABLE") break;
      if (s === "PROCESSING_FAILED") throw new SocialError("refused", "LinkedIn n'a pas pu lire une photo");
      if (n === 7) throw new SocialError("retry", "LinkedIn prépare encore les photos");
      await wait(2_000);
    }
  }
  const content = images.length > 1 ? { multiImage: { images } } : images.length ? { media: images[0] } : undefined;
  await o.committing();
  const r = await call("linkedin", `${L}/posts`, { method: "POST", headers, body: JSON.stringify({ author: owner, commentary: linkedinText(o.text), visibility: "PUBLIC", distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] }, ...(content ? { content } : {}), lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false }) }, true);
  const id = r.headers.get("x-restli-id") ?? "";
  return { id, url: /^urn:li:(share|ugcPost):\d+$/.test(id) ? `https://www.linkedin.com/feed/update/${id}/` : null };
}

export async function publishOn(n: Network, c: Connection, account: string, o: Outgoing): Promise<Published> {
  if (n === "linkedin") return toLinkedin(await accessToken(c).catch(() => Promise.reject(new SocialError("auth", "LinkedIn ne nous laisse plus publier : reliez le compte à nouveau"))), account, o);
  const token = readSecrets<MetaSocialSecrets>(c).pageTokens?.[socialConfig(c).pageId];
  if (!token) throw new SocialError("auth", "Facebook ne nous laisse plus publier : reliez le compte à nouveau");
  return n === "facebook" ? toFacebook(token, account, o) : toInstagram(token, account, o);
}
