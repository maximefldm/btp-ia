import "server-only";
import { z } from "zod";
import { and, desc, eq, getTableColumns, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { companies, renderJobs, siteDrawings } from "../db/schema";
import { RENDERS, type RenderKind } from "@/lib/renders";
import { requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { notify } from "../events/processor";
import { AppError, notFound } from "../lib/errors";
import { randomToken, sha256 } from "../lib/crypto";
import { envLimit } from "../lib/limits";
import { rateLimit } from "../lib/rate-limit";
import { getDrawing } from "./drawings";
import { mutate, parse, read, zId, zText } from "./_base";

/**
 * Images, visites 360° et films calculés par le serveur d'images (render/, loué à la seconde).
 * Sans RENDER_URL et RENDER_SECRET, rien ne part et les boutons n'apparaissent pas.
 * Seuls les volumes de la maison sont envoyés : ni nom, ni adresse, ni donnée du chantier.
 */
export const renderServer = () => (process.env.RENDER_URL && (process.env.RENDER_SECRET?.length ?? 0) >= 24 ? process.env.RENDER_URL.replace(/\/$/, "") : null);
/** Coût réservé dès la demande, en dollars : prudent, remplacé par le coût réel à la fin. */
const GUESS: Record<RenderKind, number> = { photo: 0.25, visit: 1, film: 8 };
const KEEP_DAYS = 365;
type Job = typeof renderJobs.$inferSelect;

const input = z.object({
  drawingId: zId,
  kind: z.enum(Object.keys(RENDERS) as [RenderKind, ...RenderKind[]]),
  stops: z.array(z.object({ name: zText(80), yaw: z.number().min(-10).max(10) })).max(60).default([]),
});

const ask = (path: string, init: RequestInit = {}, ms = 25_000) =>
  fetch(`${renderServer()}${path}`, { ...init, headers: { ...init.headers, Authorization: `Bearer ${process.env.RENDER_SECRET}` }, signal: AbortSignal.timeout(ms), cache: "no-store" });

/** Colonnes montrées à l'écran : ni coût, ni empreinte du lien. */
const view = (j: Job) => ({ id: j.id, kind: j.kind, status: j.status, stops: j.stops, files: j.files, createdAt: j.createdAt });

export async function startRender(ctx: Ctx, raw: z.input<typeof input>, scene: Uint8Array) {
  requirePerm(ctx, "documents.write");
  const d = parse(input, raw);
  if (!renderServer()) throw new AppError("Les images réalistes sont en attente d'activation : le serveur d'images n'est pas encore relié", "invalid");
  // Un fichier compressé par l'application commence toujours ainsi.
  if (scene.length < 100 || scene[0] !== 0x1f || scene[1] !== 0x8b) throw new AppError("Vue 3D illisible : rouvrez la page et réessayez", "invalid");
  await getDrawing(ctx, d.drawingId);
  const [{ month }] = await withSystem((tx) => tx.select({ month: sql<string>`coalesce(sum(${renderJobs.costMicros}), 0)` }).from(renderJobs).where(sql`${renderJobs.createdAt} >= date_trunc('month', now())`));
  if (Number(month) / 1e6 + GUESS[d.kind] > envLimit("RENDER_BUDGET_MONTHLY_USD", 30)) {
    console.error(`[rendus] plafond du mois atteint : ${(Number(month) / 1e6).toFixed(2)} $`);
    throw new AppError("Les images réalistes sont en pause : le plafond de dépense du mois est atteint", "limit");
  }
  if (!(await rateLimit(`daily:rendu:${ctx.companyId}`, envLimit("RENDER_DAILY_LIMIT", 20), 86_400_000))) throw new AppError("Nombre d'images du jour atteint : réessayez demain", "limit");
  const job = await mutate(ctx, async (tx) => {
    const [j] = await tx.insert(renderJobs).values({ companyId: ctx.companyId, drawingId: d.drawingId, kind: d.kind, stops: d.stops, costMicros: Math.round(GUESS[d.kind] * 1e6), createdBy: ctx.userId }).returning();
    await record(tx, ctx, { type: "render.requested", entityType: "drawing", entityId: d.drawingId, payload: { kind: d.kind } });
    return j;
  });
  const res = await ask(`/jobs/${job.id}?kind=${d.kind}`, { method: "POST", body: Buffer.from(scene) }, 50_000).catch(() => null);
  if (!res?.ok) {
    console.error("[rendus]", res?.status ?? "injoignable");
    // Sans réponse, le calcul a pu partir : la réserve reste comptée. Refusé, il ne coûte rien.
    await read(ctx, (tx) => tx.update(renderJobs).set({ status: "failed", ...(res ? { costMicros: 0 } : {}) }).where(eq(renderJobs.id, job.id)));
    throw new AppError("Le serveur d'images ne répond pas : réessayez dans quelques minutes", "invalid");
  }
  return view(job);
}

/** Demande au serveur où en est un calcul. Prévient la personne quand il se termine. */
async function refresh(tx: Tx, j: Job): Promise<Job> {
  if (j.status === "done" || j.status === "failed") return j;
  const res = await ask(`/jobs/${j.id}`, {}, 10_000).catch(() => null);
  const s = res?.ok ? ((await res.json()) as { status: string; seconds?: number; files?: string[] }) : null;
  const late = Date.now() - j.createdAt.getTime() > 3 * 3_600_000;
  const status = late && s?.status !== "done" ? "failed" : s?.status ?? j.status;
  if (status === j.status || !["running", "done", "failed"].includes(status)) return j;
  const seconds = Math.ceil(s?.seconds ?? 0);
  const [row] = await tx
    .update(renderJobs)
    .set({ status, updatedAt: new Date(), ...(status === "done" ? { files: (s?.files ?? []).filter((f) => FILE.test(f)), seconds, costMicros: Math.round(seconds * envLimit("RENDER_USD_PER_SECOND", 0.00064) * 1e6) } : {}) })
    .where(and(eq(renderJobs.id, j.id), eq(renderJobs.status, j.status)))
    .returning();
  if (row && status !== "running" && j.createdBy) {
    const { label } = RENDERS[j.kind];
    await notify(tx, j.companyId, [j.createdBy], { type: `render.${status}`, title: status === "done" ? `${label} : c'est prêt` : `${label} : le calcul a échoué`, link: `/sites/drawings/${j.drawingId}?vue=3d` });
  }
  return row ?? j;
}

export async function listRenders(ctx: Ctx, drawingId: string) {
  await getDrawing(ctx, drawingId);
  return read(ctx, async (tx) => {
    const rows = await tx.select().from(renderJobs).where(and(eq(renderJobs.companyId, ctx.companyId), eq(renderJobs.drawingId, parse(zId, drawingId)), ne(renderJobs.status, "deleted"), or(ne(renderJobs.status, "failed"), sql`${renderJobs.createdAt} > now() - interval '1 day'`))).orderBy(desc(renderJobs.createdAt)).limit(30);
    const out: ReturnType<typeof view>[] = [];
    for (const j of rows) out.push(view(renderServer() ? await refresh(tx, j) : j));
    return out;
  });
}

async function mine(ctx: Ctx, id: string) {
  const [j] = await read(ctx, (tx) => tx.select().from(renderJobs).where(and(eq(renderJobs.id, parse(zId, id)), eq(renderJobs.companyId, ctx.companyId))));
  if (!j) throw notFound("Image");
  await getDrawing(ctx, j.drawingId); // mêmes droits que le plan
  return j;
}

/** Lien à envoyer au client, sans compte. Un nouveau lien remplace l'ancien. */
export async function shareRender(ctx: Ctx, id: string) {
  requirePerm(ctx, "documents.write");
  const j = await mine(ctx, id), token = randomToken();
  if (j.status !== "done") throw new AppError("Le calcul n'est pas terminé", "invalid");
  await mutate(ctx, async (tx) => {
    await tx.update(renderJobs).set({ tokenHash: sha256(token), updatedAt: new Date() }).where(eq(renderJobs.id, j.id));
    await record(tx, ctx, { type: "render.shared", entityType: "drawing", entityId: j.drawingId, payload: { kind: j.kind } });
  });
  return `${(process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "")}/visite/${token}`;
}

const forget = async (id: string) => {
  const res = await ask(`/jobs/${id}`, { method: "DELETE" }).catch(() => null);
  return !!res && (res.ok || res.status === 404);
};

export async function deleteRender(ctx: Ctx, id: string) {
  requirePerm(ctx, "documents.write");
  const j = await mine(ctx, id);
  if (["queued", "running"].includes(j.status)) throw new AppError("Attendez la fin du calcul", "invalid");
  if (!renderServer() || !(await forget(j.id))) throw new AppError("Le serveur d'images ne répond pas : réessayez plus tard", "invalid");
  // La ligne reste, vidée : la dépense du mois doit rester juste.
  await mutate(ctx, async (tx) => {
    await tx.update(renderJobs).set({ status: "deleted", files: [], stops: [], tokenHash: null, updatedAt: new Date() }).where(eq(renderJobs.id, j.id));
    await record(tx, ctx, { type: "render.deleted", entityType: "drawing", entityId: j.drawingId, payload: { kind: j.kind } });
  });
}

/** Page ouverte par le client. null : lien inconnu, remplacé, ou plan supprimé. */
export async function openSharedRender(token: string) {
  if (!/^[\w-]{40,50}$/.test(token)) return null;
  const [r] = await withSystem((tx) =>
    tx
      .select({ job: getTableColumns(renderJobs), company: companies.name })
      .from(renderJobs)
      .innerJoin(companies, eq(companies.id, renderJobs.companyId))
      .innerJoin(siteDrawings, eq(siteDrawings.id, renderJobs.drawingId))
      .where(and(eq(renderJobs.tokenHash, sha256(token)), eq(renderJobs.status, "done"), isNull(siteDrawings.deletedAt))),
  );
  return r ? { ...view(r.job), company: r.company } : null;
}

const FILE = /^[a-z0-9-]{1,40}\.(jpg|mp4)$/;
/** Fichier lu sur le serveur d'images et transmis au fil de l'eau. Safari lit les films par morceaux (Range). */
async function pass(job: { id: string; files: string[] }, name: string, range: string | null) {
  if (!FILE.test(name) || !job.files.includes(name) || !renderServer()) return null;
  const res = await ask(`/jobs/${job.id}/${name}`, range && /^bytes=\d+-\d*$/.test(range) ? { headers: { Range: range } } : {}, 55_000).catch(() => null);
  return res?.ok && res.body ? res : null;
}
export const renderFile = async (ctx: Ctx, id: string, name: string, range: string | null) => pass(await mine(ctx, id), name, range);
export async function sharedRenderFile(token: string, name: string, range: string | null) {
  const job = await openSharedRender(token);
  return job ? pass(job, name, range) : null;
}

/** Travail d'arrière-plan : calculs terminés pendant que la page était fermée, fichiers d'un an ou d'un plan supprimé. */
export async function tidyRenders() {
  if (!renderServer()) return;
  await withSystem(async (tx) => {
    for (const j of await tx.select().from(renderJobs).where(inArray(renderJobs.status, ["queued", "running"])).limit(50)) await refresh(tx, j);
  });
  const old = await withSystem((tx) =>
    tx
      .select({ id: renderJobs.id })
      .from(renderJobs)
      .innerJoin(siteDrawings, eq(siteDrawings.id, renderJobs.drawingId))
      .where(and(inArray(renderJobs.status, ["done", "failed"]), or(isNotNull(siteDrawings.deletedAt), lt(renderJobs.createdAt, new Date(Date.now() - KEEP_DAYS * 86_400_000)))))
      .limit(20),
  );
  for (const { id } of old) if (await forget(id)) await withSystem((tx) => tx.update(renderJobs).set({ status: "deleted", files: [], stops: [], tokenHash: null }).where(eq(renderJobs.id, id)));
}
