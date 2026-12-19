import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { LLMProvider, LLMSession, LLMToolSpec, LLMTurn, LLMHistoryItem } from "./types";

/** Adaptateur Claude (SDK officiel). Modèle par défaut : claude-opus-5-5, réflexion adaptative, repli serveur en cas de refus. */
export function anthropicProvider(): LLMProvider {
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY || undefined });
  const model = process.env.AI_MODEL || "claude-opus-5-5";
  return {
    name: "anthropic",
    model,
    start({ system, tools, history }) {
      const toolDefs = tools.map((t: LLMToolSpec) => ({ name: t.name, description: t.description, input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema }));
      const messages: Anthropic.Beta.BetaMessageParam[] = history.map((h: LLMHistoryItem) => ({ role: h.role, content: h.content }));

      async function call(): Promise<LLMTurn> {
        const res = await client.beta.messages.create({
          model,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          thinking: { type: "adaptive" },
          output_config: { effort: "medium" },
          cache_control: { type: "ephemeral" },
          system,
          tools: toolDefs,
          messages,
        } as Anthropic.Beta.MessageCreateParamsNonStreaming);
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
        return { text, toolCalls, stop, usage: { input: res.usage.input_tokens, output: res.usage.output_tokens } };
      }

      const session: LLMSession = {
        async send(userText) {
          messages.push({ role: "user", content: userText });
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
                    ...r.attachments.map((a) =>
                      a.mediaType === "application/pdf"
                        ? { type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: a.base64 }, title: a.name }
                        : { type: "image" as const, source: { type: "base64" as const, media_type: a.mediaType, data: a.base64 } },
                    ),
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
