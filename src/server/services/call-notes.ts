import "server-only";
import { z } from "zod";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { withSystem, type Tx } from "../db";
import { aiPendingActions, callNotes, calls, companies, inboxMessages, memberships, users } from "../db/schema";
import { can, requirePerm, type Ctx } from "../permissions";
import { record } from "../events/record";
import { aiConfigured } from "../ai/providers";
import { speechConfigured, SpeechSilent, transcribe } from "../ai/speech";
import { AppError, forbidden, notFound } from "../lib/errors";
import { NOTE_ACTIONS, NOTE_OVER, type LiveNotes, type NoteAction, type NoteLine, type NotePoint, type NoteStatus } from "@/lib/call-notes";
import { mutate, parse, read, zId } from "./_base";
import { loadCall } from "./calls";

/**
 * Appels écrits. Chaque téléphone transcrit le micro de SA personne, jamais celui de l'autre, et seulement quand les deux ont dit oui.
 * L'accord vaut pour un seul appel, se retire à tout moment, et refuser n'a pas à être justifié. Le son est transcrit puis oublié.
 * Seules les deux personnes lisent le texte et le brief ; la direction n'y a pas accès.
 */
type Note = typeof callNotes.$inferSelect;
type Call = typeof calls.$inferSelect;

/** Une phrase dite juste avant de raccrocher arrive encore. */
const LATE_MS = 40_000;
const MAX_LINES = 4000;

/** L'entreprise peut-elle écrire ses appels ? Le patron peut couper la fonction, par exemple avant l'avis de son CSE. */
export const notesOpen = (ctx: Ctx) => speechConfigured() && ctx.settings.callNotes !== false && !ctx.disabledModules.has("ai");
export const canAskNotes = (ctx: Ctx) => notesOpen(ctx) && can(ctx, "ai.use");

/** Annoncé avant l'accord : qui reçoit la voix, qui reçoit le texte. */
export const noteRecipients = () => [process.env.MISTRAL_API_KEY ? "Mistral AI, en Europe, pour la voix" : "ElevenLabs, aux États-Unis, pour la voix", aiConfigured() && "Claude (Anthropic), aux États-Unis, pour le résumé"].filter(Boolean).join(", et ");

const noteOf = async (tx: Tx, callId: string): Promise<Note | undefined> => (await tx.select().from(callNotes).where(eq(callNotes.callId, callId)))[0];
const deviceOf = (c: Call, caller: boolean) => (caller ? c.callerDevice : c.calleeDevice);

const moveInput = z.object({ device: zId, move: z.enum(NOTE_ACTIONS) });
/** Proposer, accepter, refuser ou arrêter. */
export async function moveNotes(ctx: Ctx, callId: string, input: unknown) {
  const d = parse(moveInput, input);
  return read(ctx, async (tx) => {
    const { c, caller } = await loadCall(tx, ctx, callId);
    if (c.status !== "active" || deviceOf(c, caller) !== d.device) throw new AppError("L'appel est terminé", "conflict");
    const n = await noteOf(tx, c.id);
    const set = (v: Partial<typeof callNotes.$inferInsert>) => tx.update(callNotes).set(v).where(eq(callNotes.id, n!.id));
    if (d.move === "stop") {
      if (n?.status === "on" || (n?.status === "asked" && n.askedBy === ctx.membershipId)) await set({ status: "stopped" });
      return;
    }
    if (d.move === "refuse") {
      if (n?.status === "asked" && n.askedBy !== ctx.membershipId) await set({ status: "refused", refusedBy: ctx.membershipId });
      return;
    }
    if (!notesOpen(ctx)) throw new AppError("L'écriture des appels n'est pas activée", "invalid");
    if (ctx.aiConsent === "no") throw new AppError("Vous avez refusé l'IA dans Paramètres > Sécurité du compte : votre voix ne peut pas être transcrite", "forbidden");
    if (d.move === "ask") {
      requirePerm(ctx, "ai.use");
      if (n?.status === "on") return;
      // Un refus tient jusqu'à la fin de l'appel : seule la personne qui a dit non peut revenir dessus.
      if (n?.status === "refused" && n.refusedBy !== ctx.membershipId) throw new AppError("Votre collègue préfère que l'appel ne soit pas écrit", "conflict");
      if (n?.status === "asked" && n.askedBy !== ctx.membershipId) return void (await set({ status: "on", agreedAt: new Date() })); // les deux ont proposé en même temps
      if (n) await set({ status: "asked", askedBy: ctx.membershipId, refusedBy: null });
      else await tx.insert(callNotes).values({ companyId: ctx.companyId, callId: c.id, askedBy: ctx.membershipId });
      return;
    }
    if (n?.status !== "asked" || n.askedBy === ctx.membershipId) throw new AppError("Il n'y a plus de demande en cours", "conflict");
    // Pas de trace au journal : la direction y lirait qui a appelé qui. La date de l'accord est gardée avec l'appel.
    await set({ status: "on", agreedAt: new Date() });
  });
}

/** Ce que voit un des deux appareils : où en est l'accord, et les phrases écrites depuis la dernière lecture. */
export async function liveNotes(ctx: Ctx, callId: string, from: number): Promise<LiveNotes | null> {
  return read(ctx, async (tx) => {
    const { c } = await loadCall(tx, ctx, callId);
    const n = await noteOf(tx, c.id);
    if (!n) return null;
    return { status: n.status, mine: n.askedBy === ctx.membershipId, refusedByMe: n.refusedBy === ctx.membershipId, total: n.lines.length, lines: n.lines.slice(Math.max(0, from)).map((l) => ({ mine: l.by === ctx.membershipId, at: l.at, text: l.text })) };
  });
}

async function listening(tx: Tx, ctx: Ctx, callId: string, device: string) {
  const { c, caller } = await loadCall(tx, ctx, callId);
  const n = await noteOf(tx, c.id);
  const alive = c.status === "active" || (c.status === "ended" && !!c.endedAt && Date.now() - c.endedAt.getTime() < LATE_MS);
  return n?.status === "on" && alive && deviceOf(c, caller) === device && n.lines.length < MAX_LINES ? n : null;
}

/** Une phrase dite par la personne connectée. Si l'accord est retiré pendant la transcription, elle est jetée. */
export async function hearPhrase(ctx: Ctx, callId: string, device: string, audio: File, ago: number) {
  const at = Date.now() - Math.min(Math.max(0, ago || 0), 180_000);
  if (!notesOpen(ctx) || !(await read(ctx, (tx) => listening(tx, ctx, callId, device)))) throw new AppError("L'appel n'est plus écrit", "conflict");
  let text: string;
  try {
    text = await transcribe(ctx, audio);
  } catch (e) {
    if (e instanceof SpeechSilent) return;
    throw e;
  }
  await read(ctx, async (tx) => {
    const n = await listening(tx, ctx, callId, device);
    if (!n) return;
    const line: NoteLine = { by: ctx.membershipId, at, text };
    await tx.update(callNotes).set({ lines: sql`${callNotes.lines} || ${JSON.stringify([line])}::jsonb` }).where(eq(callNotes.id, n.id));
  });
}

// ---------- Après l'appel ----------

export interface NotePerson { userId: string; membershipId: string; name: string }
async function peopleOf(tx: Tx, companyId: string, ids: string[]): Promise<NotePerson[]> {
  return tx.select({ userId: users.id, membershipId: memberships.id, name: users.name }).from(memberships).innerJoin(users, eq(users.id, memberships.userId)).where(and(eq(memberships.companyId, companyId), inArray(memberships.id, ids)));
}

/** État réel des actions : décidées depuis l'accueil ou l'assistant, elles changent aussi ici. */
async function currentActions(tx: Tx, ctx: Ctx, actions: NoteAction[]) {
  const own = actions.filter((a) => a.userId === ctx.userId);
  const ids = own.flatMap((a) => a.pendingActionId ?? []);
  const now = new Map((ids.length ? await tx.select({ id: aiPendingActions.id, status: aiPendingActions.status, result: aiPendingActions.result }).from(aiPendingActions).where(inArray(aiPendingActions.id, ids)) : []).map((a) => [a.id, a]));
  return own.map((a) => {
    const p = a.pendingActionId ? now.get(a.pendingActionId) : null;
    if (!p || p.status === "pending") return a;
    return { ...a, pendingActionId: undefined, status: p.status === "failed" ? "error" : p.status === "approved" ? "executed" : p.status, ...(p.status === "failed" ? { error: String((p.result as { error?: string } | null)?.error ?? "") } : {}) };
  });
}

export async function getCallNote(ctx: Ctx, callId: string) {
  return read(ctx, async (tx) => {
    const { c } = await loadCall(tx, ctx, callId);
    const n = await noteOf(tx, c.id);
    if (!n || !NOTE_OVER.includes(n.status)) throw notFound("Brief");
    const people = await peopleOf(tx, ctx.companyId, [c.callerMembershipId, c.calleeMembershipId]);
    const name = (id: string) => people.find((p) => p.membershipId === id)?.name ?? "Ancien collègue";
    const other = c.callerMembershipId === ctx.membershipId ? c.calleeMembershipId : c.callerMembershipId;
    return {
      ...view(n), id: n.id, callId: c.id, at: c.answeredAt ?? c.createdAt, video: c.video, otherId: other, other: name(other),
      seconds: c.answeredAt && c.endedAt ? Math.max(0, Math.round((c.endedAt.getTime() - c.answeredAt.getTime()) / 1000)) : null,
      lines: [...n.lines].sort((a, b) => a.at - b.at).map((l) => ({ who: name(l.by), mine: l.by === ctx.membershipId, at: Math.max(0, Math.round((l.at - (c.answeredAt ?? c.createdAt).getTime()) / 1000)), text: l.text })),
      actions: await currentActions(tx, ctx, n.actions),
    };
  });
}
export type CallNoteView = Awaited<ReturnType<typeof getCallNote>>;
const view = (n: Note) => ({ status: n.status, summary: n.summary, points: n.points, unsure: n.unsure, error: n.error });

/** Briefs des appels pris par l'agent vocal, pour la boîte de réception (droit vérifié par l'appelant). */
export async function inboxNotes(ctx: Ctx, messageIds: string[]) {
  requirePerm(ctx, "inbox.read");
  if (!messageIds.length) return new Map<string, ReturnType<typeof view> & { actions: NoteAction[] }>();
  return read(ctx, async (tx) => {
    const rows = await tx.select().from(callNotes).where(inArray(callNotes.inboxMessageId, messageIds));
    return new Map(await Promise.all(rows.map(async (n) => [n.inboxMessageId!, { ...view(n), actions: await currentActions(tx, ctx, n.actions) }] as const)));
  });
}

const drop = (tx: Tx, actions: NoteAction[]) => {
  const ids = actions.flatMap((a) => a.pendingActionId ?? []);
  return ids.length ? tx.update(aiPendingActions).set({ status: "rejected", decidedAt: new Date() }).where(and(inArray(aiPendingActions.id, ids), eq(aiPendingActions.status, "pending"))) : null;
};

/** L'une des deux personnes efface le texte et le brief, pour les deux. L'appel reste dans l'historique. */
export async function deleteCallNote(ctx: Ctx, callId: string) {
  return read(ctx, async (tx) => {
    const { c } = await loadCall(tx, ctx, callId);
    const [n] = await tx.delete(callNotes).where(and(eq(callNotes.callId, c.id), inArray(callNotes.status, NOTE_OVER))).returning();
    if (!n) throw notFound("Brief");
    await drop(tx, n.actions);
  });
}

/** Brief demandé à la main : l'IA n'était pas activée, ou elle a échoué. */
export async function retryCallNote(ctx: Ctx, callId: string) {
  if (!aiConfigured()) throw new AppError("L'IA n'est pas encore activée : le texte de l'appel est gardé", "invalid");
  requirePerm(ctx, "ai.use");
  const id = await read(ctx, async (tx) => {
    const { c } = await loadCall(tx, ctx, callId);
    const [n] = await tx.update(callNotes).set({ status: "stopped", tries: 0, error: null }).where(and(eq(callNotes.callId, c.id), inArray(callNotes.status, ["kept", "failed"]))).returning({ id: callNotes.id });
    if (!n) throw new AppError("Le brief est déjà prêt ou en cours", "conflict");
    return n.id;
  });
  await finishNote(id);
}

export async function saveCallNotesSetting(ctx: Ctx, on: boolean) {
  if (!can(ctx, "admin.settings")) throw forbidden("Réglage réservé au patron et aux administrateurs");
  await mutate(ctx, async (tx) => {
    await tx.update(companies).set({ settings: sql`${companies.settings} || ${JSON.stringify({ callNotes: on })}::jsonb` }).where(eq(companies.id, ctx.companyId));
    await record(tx, ctx, { type: "company.call_notes_updated", entityType: "company", entityId: ctx.companyId, payload: { on } });
  });
}

/** Appel pris par l'agent vocal : l'appelant a été prévenu dès l'accueil que ses paroles sont transcrites et résumées. */
export async function openInboxNote(tx: Tx, m: Pick<typeof inboxMessages.$inferSelect, "id" | "companyId" | "body">) {
  if (!aiConfigured() || m.body.length < 40) return null;
  const [n] = await tx.insert(callNotes).values({ companyId: m.companyId, inboxMessageId: m.id, status: "stopped" }).onConflictDoNothing().returning({ id: callNotes.id });
  return n?.id ?? null;
}

const OPEN: NoteStatus[] = ["asked", "refused", "on", "stopped"];
const STUCK_MS = 10 * 60_000;
const MAX_TRIES = 2;

/** L'appel est fini : texte vide effacé, sinon brief. Un seul passage à la fois, même si la fin de l'appel et la tâche de fond se croisent. */
export async function finishNote(id: string) {
  const n = await withSystem(async (tx) => {
    const [n] = await tx.select().from(callNotes).where(eq(callNotes.id, id)).for("update");
    if (!n || !(OPEN.includes(n.status) || (n.status === "briefing" && n.startedAt! < new Date(Date.now() - STUCK_MS)))) return null;
    if (n.callId && !n.lines.length) return void (await tx.delete(callNotes).where(eq(callNotes.id, n.id)));
    const next: NoteStatus = !aiConfigured() ? "kept" : n.tries >= MAX_TRIES ? "failed" : "briefing";
    const [row] = await tx.update(callNotes).set({ status: next, startedAt: new Date(), tries: n.tries + 1, ...(next === "failed" ? { error: "Le brief n'a pas abouti. Le texte est gardé." } : {}) }).where(eq(callNotes.id, n.id)).returning();
    return row;
  });
  if (n?.status !== "briefing") return;
  await (await import("../ai/call-brief")).briefCall(n);
}

/** À lancer juste après le raccroché, le temps que les dernières phrases arrivent. */
export async function finishCall(callId: string) {
  const [n] = await withSystem((tx) => tx.select({ id: callNotes.id }).from(callNotes).innerJoin(calls, eq(calls.id, callNotes.callId)).where(and(eq(callNotes.callId, callId), eq(calls.status, "ended"), inArray(callNotes.status, OPEN))));
  if (n) await finishNote(n.id);
}

/** Tâche de fond : appels coupés sans raccrocher, briefs interrompus. */
export async function finishNotes() {
  const rows = await withSystem((tx) =>
    tx.select({ id: callNotes.id }).from(callNotes).leftJoin(calls, eq(calls.id, callNotes.callId))
      .where(or(and(inArray(callNotes.status, OPEN), or(isNull(callNotes.callId), and(eq(calls.status, "ended"), lt(calls.endedAt, new Date(Date.now() - LATE_MS))))), and(eq(callNotes.status, "briefing"), lt(callNotes.startedAt, new Date(Date.now() - STUCK_MS)))))
      .limit(4),
  );
  await Promise.all(rows.map((r) => finishNote(r.id).catch((e) => console.error("[appel écrit]", r.id, e))));
}

/** Rien n'est rendu si le texte a été effacé pendant l'analyse : les actions préparées sont retirées. */
export async function saveBrief(n: Note, r: { summary: string; points: NotePoint[]; actions: NoteAction[]; unsure: string | null } | { error: string }) {
  return withSystem(async (tx) => {
    const ok = !("error" in r);
    const [row] = await tx.update(callNotes).set(ok ? { ...r, status: "done", error: null } : { status: "failed", error: r.error }).where(and(eq(callNotes.id, n.id), eq(callNotes.status, "briefing"))).returning({ id: callNotes.id });
    if (!row && ok) await drop(tx, r.actions);
    return !!row;
  });
}

/** Les personnes de l'appel. Pour l'agent vocal : le patron, qui reçoit les actions à valider. */
export async function notePeople(n: Note): Promise<NotePerson[]> {
  return withSystem(async (tx) => {
    if (n.callId) {
      const [c] = await tx.select().from(calls).where(eq(calls.id, n.callId));
      const all = c ? await peopleOf(tx, n.companyId, [c.callerMembershipId, c.calleeMembershipId]) : [];
      return all.sort((a, b) => Number(b.membershipId === n.askedBy) - Number(a.membershipId === n.askedBy));
    }
    const owners = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.companyId, n.companyId), eq(memberships.role, "owner"), eq(memberships.status, "active"))).orderBy(memberships.createdAt).limit(1);
    return owners.length ? peopleOf(tx, n.companyId, [owners[0].id]) : [];
  });
}
