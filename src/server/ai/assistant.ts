import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, isNull, or } from "drizzle-orm";
import { aiConversations, aiMemories, aiMessages, aiUsage } from "../db/schema";
import type { Ctx } from "../permissions";
import { ROLE_LABELS } from "../permissions/catalog";
import { AppError, notFound } from "../lib/errors";
import { mutate, read } from "../services/_base";
import { executeTool, type ExecResult } from "./executor";
import { toolsFor, TOOL_MAP } from "./tools";
import { getProvider } from "./providers";
import type { LLMHistoryItem, LLMToolSpec } from "./providers/types";

const MAX_STEPS = 14;

function toolSpecs(ctx: Ctx): LLMToolSpec[] {
  return toolsFor(ctx).map((t) => {
    const schema = z.toJSONSchema(t.input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
    delete schema.$schema;
    const tag = t.kind === "sensitive" ? " [Confirmation obligatoire de l'utilisateur]" : "";
    return { name: t.name, description: t.description + tag, inputSchema: schema };
  });
}

/** Règles d'écriture inspirées du skill humanizer : texte naturel, sans tics de style « IA ». */
const WRITING_RULES = `Style : français simple et direct, phrases courtes, ton d'un collègue compétent. Pas d'emphase creuse, pas de formules du type « n'hésitez pas », « je serais ravi », pas de listes à rallonge, pas d'emojis. Montants en euros avec deux décimales, dates au format JJ/MM/AAAA.`;

async function buildSystem(ctx: Ctx, page?: { path?: string; siteId?: string }) {
  const memories = await read(ctx, (tx) =>
    tx
      .select({ scope: aiMemories.scope, key: aiMemories.key, content: aiMemories.content, siteId: aiMemories.siteId })
      .from(aiMemories)
      .where(and(eq(aiMemories.active, true), or(isNull(aiMemories.userId), eq(aiMemories.userId, ctx.userId))))
      .orderBy(desc(aiMemories.confidence))
      .limit(60),
  );
  const today = new Date();
  const dateFr = today.toLocaleDateString("fr-FR", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "Europe/Paris" });
  return `Tu es l'assistant de BTP Pro, le logiciel de gestion de l'entreprise « ${ctx.companyName} ». Tu travailles pour ${ctx.userName} (rôle : ${ROLE_LABELS[ctx.role]}).
Nous sommes le ${dateFr} (ISO ${today.toISOString().slice(0, 10)}). Fuseau Europe/Paris.

Tu pilotes réellement l'application grâce aux outils fournis. Méthode :
1. Comprendre la demande et identifier les éléments concernés (chercher les clients, chantiers, salariés existants avant toute création pour éviter les doublons).
2. Demander uniquement les précisions indispensables, en une seule question groupée.
3. Exécuter les actions avec les outils, dans le bon ordre (ex. client → chantier → affectations → tâches).
4. Confirmer UNIQUEMENT ce que les outils ont réellement fait, d'après leurs résultats. Si un outil renvoie une erreur ou une action « en attente de validation », dis-le clairement. Ne prétends jamais avoir effectué une opération qui n'a pas été exécutée.

Règles :
- Montants en centimes dans les outils (12,50 € = 1250).
- Devis : utilise search_prices ; un prix issu de la base = confirmed ; un prix que tu estimes = estimate ; inconnu = missing. Signale toujours les lignes estimées ou manquantes.
- Finances : ne jamais inventer de chiffres. Distinguer facturé, encaissé, dépenses, coûts réels, marge prévisionnelle et marge calculable ; citer les données manquantes et les hypothèses.
- Simulations : utilise les outils de simulation, qui ne modifient rien, et présente les hypothèses avant toute modification réelle.
- Réorganisation (absence, retard) : analyser disponibilités et conflits, proposer un plan clair, l'appliquer après accord.
- Mémoire : propose d'enregistrer une règle ou préférence seulement si elle paraît durable ; ne transforme jamais une décision ponctuelle en règle sans accord explicite.
- Tu n'as accès qu'aux données autorisées pour cet utilisateur : n'essaie pas de contourner un refus de permission.
- Intégrations non branchées (email, WhatsApp, téléphone) : dis-le honnêtement.
${WRITING_RULES}

${page?.path ? `Page ouverte par l'utilisateur : ${page.path}${page.siteId ? ` (chantier ${page.siteId})` : ""}.` : ""}
${memories.length ? `Mémoire de l'entreprise :\n${memories.map((m) => `- [${m.scope}] ${m.key} : ${m.content}`).join("\n")}` : ""}`;
}

export interface ChatResult {
  conversationId: string;
  reply: string;
  actions: ExecResult[];
}

/** Boucle conversationnelle : le modèle appelle les outils métier, les résultats réels lui sont renvoyés. */
export async function chat(ctx: Ctx, input: { conversationId?: string | null; message: string; page?: { path?: string; siteId?: string } }): Promise<ChatResult> {
  const message = input.message.trim().slice(0, 8000);
  if (!message) throw new AppError("Message vide");
  const provider = getProvider();
  if (!provider) throw new AppError("Aucun fournisseur IA configuré (ANTHROPIC_API_KEY ou passerelle compatible). L'assistant est indisponible.", "invalid");

  let conversationId = input.conversationId ?? null;
  let history: LLMHistoryItem[] = [];
  if (conversationId) {
    const conv = await read(ctx, (tx) => tx.select().from(aiConversations).where(and(eq(aiConversations.id, conversationId!), eq(aiConversations.userId, ctx.userId))));
    if (!conv.length) throw notFound("Conversation");
    const past = await read(ctx, (tx) => tx.select().from(aiMessages).where(eq(aiMessages.conversationId, conversationId!)).orderBy(asc(aiMessages.createdAt)));
    // Historique rejoué en texte (résumé des actions inclus), limité aux 30 derniers échanges.
    history = past
      .filter((m) => m.role !== "tool")
      .slice(-30)
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content: m.role === "assistant" && m.toolCalls?.length ? `${m.content}\n\n[Actions réalisées : ${m.toolCalls.map((t) => `${t.name} → ${t.status}`).join(", ")}]` : m.content || "(vide)",
      }));
    // L'API exige une alternance commençant par l'utilisateur.
    while (history.length && history[0].role !== "user") history.shift();
  } else {
    const [conv] = await mutate(ctx, (tx) => tx.insert(aiConversations).values({ companyId: ctx.companyId, userId: ctx.userId, title: message.slice(0, 80), siteId: input.page?.siteId ?? null }).returning());
    conversationId = conv.id;
  }
  await mutate(ctx, (tx) => tx.insert(aiMessages).values({ companyId: ctx.companyId, conversationId: conversationId!, role: "user", content: message }));

  const session = provider.start({ system: await buildSystem(ctx, input.page), tools: toolSpecs(ctx), history });
  const actions: ExecResult[] = [];
  const toolLog: { id: string; name: string; input: unknown; result?: unknown; status: string }[] = [];
  let usageIn = 0;
  let usageOut = 0;
  let reply = "";

  let turn = await session.send(message);
  for (let step = 0; ; step++) {
    usageIn += turn.usage.input;
    usageOut += turn.usage.output;
    if (turn.text) reply = turn.text;
    if (turn.stop === "refusal") {
      reply = reply || "Je ne peux pas traiter cette demande.";
      break;
    }
    if (turn.stop !== "tool_use" || !turn.toolCalls.length) break;
    if (step >= MAX_STEPS) {
      reply = (reply ? reply + "\n\n" : "") + "J'ai atteint la limite d'actions pour une seule demande. Dites-moi si je dois continuer.";
      break;
    }
    const results = [];
    for (const call of turn.toolCalls) {
      const res = await executeTool(ctx, call.name, call.input, { mode: "chat", conversationId: conversationId! });
      actions.push(res);
      toolLog.push({ id: call.id, name: call.name, input: call.input, status: res.status, result: res.status === "executed" && TOOL_MAP.get(call.name)?.kind !== "read" ? res.result : undefined });
      results.push({ id: call.id, content: serializeResult(res), isError: res.status === "error" });
    }
    turn = await session.sendToolResults(results);
  }

  await mutate(ctx, async (tx) => {
    await tx.insert(aiMessages).values({ companyId: ctx.companyId, conversationId: conversationId!, role: "assistant", content: reply, toolCalls: toolLog, tokensIn: usageIn, tokensOut: usageOut });
    await tx.update(aiConversations).set({ updatedAt: new Date() }).where(eq(aiConversations.id, conversationId!));
    await tx.insert(aiUsage).values({ companyId: ctx.companyId, userId: ctx.userId, provider: provider.name, model: provider.model, tokensIn: usageIn, tokensOut: usageOut });
  });
  return { conversationId: conversationId!, reply, actions };
}

/** Résultat compact renvoyé au modèle (évite de saturer le contexte). */
function serializeResult(res: ExecResult): string {
  const payload =
    res.status === "executed"
      ? { status: "executed", result: res.result }
      : res.status === "pending_approval"
        ? { status: "pending_approval", message: `Action préparée, en attente de validation par l'utilisateur dans l'interface : ${res.summary}` }
        : res.status === "proposed"
          ? { status: "proposed", message: `Autonomie niveau 1 : action non exécutée, à proposer à l'utilisateur : ${res.summary}` }
          : { status: "error", error: res.error };
  const s = JSON.stringify(payload, (_k, v) => (v instanceof Date ? v.toISOString() : v));
  return s.length > 30000 ? s.slice(0, 30000) + "…(tronqué)" : s;
}

export async function listConversations(ctx: Ctx) {
  return read(ctx, (tx) => tx.select().from(aiConversations).where(eq(aiConversations.userId, ctx.userId)).orderBy(desc(aiConversations.updatedAt)).limit(50));
}

export async function getConversation(ctx: Ctx, id: string) {
  return read(ctx, async (tx) => {
    const [conv] = await tx.select().from(aiConversations).where(and(eq(aiConversations.id, id), eq(aiConversations.userId, ctx.userId)));
    if (!conv) throw notFound("Conversation");
    const msgs = await tx.select().from(aiMessages).where(eq(aiMessages.conversationId, id)).orderBy(asc(aiMessages.createdAt));
    return { conversation: conv, messages: msgs };
  });
}
