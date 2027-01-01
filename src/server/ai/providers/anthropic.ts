import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { LLMAttachment, LLMProvider, LLMSession, LLMToolSpec, LLMTurn, LLMHistoryItem } from "./types";

const fileBlock = (a: LLMAttachment): Anthropic.Beta.BetaContentBlockParam =>
  a.mediaType === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: a.base64 }, title: a.name }
    : { type: "image", source: { type: "base64", media_type: a.mediaType, data: a.base64 } };

/**
 * Adaptateur Claude (SDK officiel) : réflexion adaptative, effort selon le niveau,
 * repli serveur en cas de refus (non proposé sur Haiku : le refus y est traité comme une fin de tour).
 */
export function anthropicProvider(o: { model: string; effort: "low" | "medium" | "high" }): LLMProvider {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY || undefined, timeout: 110_000, maxRetries: 1 });
  const { model, effort } = o;
  const fallback = model.startsWith("claude-haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };
  return {
    name: "anthropic",
    model,
    start({ system, tools, history, onText }) {
      const toolDefs = tools.map((t: LLMToolSpec) => ({ name: t.name, description: t.description, input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema }));
      const messages: Anthropic.Beta.BetaMessageParam[] = history.map((h: LLMHistoryItem) => ({ role: h.role, content: h.content }));

      async function call(): Promise<LLMTurn> {
        const params = {
          model,
          max_tokens: 16000,
          ...fallback,
          thinking: { type: "adaptive" },
          output_config: { effort },
          cache_control: { type: "ephemeral" },
          system,
          tools: toolDefs,
          messages,
        } as Anthropic.Beta.MessageCreateParamsNonStreaming;
        const res = onText ? await client.beta.messages.stream(params).on("text", (d) => onText(d)).finalMessage() : await client.beta.messages.create(params);
        // Contenu ajouté tel quel (blocs de réflexion et de repli compris).
        messages.push({ role: "assistant", content: res.content as Anthropic.Beta.BetaContentBlockParam[] });
        const text = res.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        const toolCalls = res.content
          .filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use")
          .map((b) => ({ id: b.id, name: b.name, input: b.input }));
        const stop =
          res.stop_reason === "refusal" ? "refusal" : res.stop_reason === "tool_use" ? "tool_use" : res.stop_reason === "max_tokens" ? "max_tokens" : res.stop_reason === "end_turn" ? "end" : "other";
        return { text, toolCalls, stop, usage: { input: res.usage.input_tokens, output: res.usage.output_tokens, cacheRead: res.usage.cache_read_input_tokens ?? 0, cacheWrite: res.usage.cache_creation_input_tokens ?? 0 } };
      }

      const session: LLMSession = {
        async send(userText, attachments) {
          messages.push({ role: "user", content: attachments?.length ? [...attachments.map(fileBlock), { type: "text" as const, text: userText }] : userText });
          return call();
        },
        async sendToolResults(results) {
          // Tous les résultats dans un seul message utilisateur.
          messages.push({
            role: "user",
            content: results.map((r) => ({
              type: "tool_result" as const,
              tool_use_id: r.id,
              is_error: r.isError,
              content: r.attachments?.length
                ? [
                    { type: "text" as const, text: r.content },
                    ...r.attachments.map(fileBlock),
                  ]
                : r.content,
            })) as Anthropic.Beta.BetaContentBlockParam[],
          });
          return call();
        },
      };
      return session;
    },
  };
}
