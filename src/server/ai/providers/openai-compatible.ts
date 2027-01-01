import "server-only";
import OpenAI from "openai";
import type { LLMProvider, LLMSession, LLMTurn } from "./types";

/**
 * Adaptateur optionnel pour toute passerelle compatible OpenAI (OmniRoute auto-hébergé, Mistral, etc.).
 * Choisi par AI_PROVIDER=openai-compatible. Aucune rotation de quotas ni contournement de limites ici.
 */
export function openAICompatibleProvider(): LLMProvider {
  const baseURL = process.env.OPENAI_COMPAT_BASE_URL;
  const model = process.env.OPENAI_COMPAT_MODEL ?? "";
  if (!baseURL || !model) throw new Error("OPENAI_COMPAT_BASE_URL et OPENAI_COMPAT_MODEL sont requis");
  const client = new OpenAI({ baseURL, apiKey: process.env.OPENAI_COMPAT_API_KEY || "none", timeout: 110_000, maxRetries: 1 });
  return {
    name: "openai-compatible",
    model,
    start({ system, tools, history, onText }) {
      const messages: OpenAI.Chat.ChatCompletionMessageParam[] = [{ role: "system", content: system }, ...history.map((h) => ({ role: h.role, content: h.content }))];
      const toolDefs: OpenAI.Chat.ChatCompletionTool[] = tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
      async function call(): Promise<LLMTurn> {
        const params = { model, messages, tools: toolDefs, max_tokens: 8000 };
        const res = onText ? await client.chat.completions.stream({ ...params, stream_options: { include_usage: true } }).on("content", (d) => onText(d)).finalChatCompletion() : await client.chat.completions.create(params);
        const choice = res.choices[0];
        const msg = choice.message;
        messages.push(msg as OpenAI.Chat.ChatCompletionMessageParam);
        const toolCalls = (msg.tool_calls ?? [])
          .filter((c) => c.type === "function")
          .map((c) => {
            let input: unknown = {};
            try {
              input = JSON.parse(c.function.arguments || "{}");
            } catch {
              input = { __invalid_json: c.function.arguments };
            }
            return { id: c.id, name: c.function.name, input };
          });
        return {
          text: (msg.content ?? "").trim(),
          toolCalls,
          stop: toolCalls.length ? "tool_use" : choice.finish_reason === "length" ? "max_tokens" : choice.finish_reason === "content_filter" ? "refusal" : "end",
          usage: { input: res.usage?.prompt_tokens ?? 0, output: res.usage?.completion_tokens ?? 0 },
        };
      }
      const session: LLMSession = {
        async send(text, attachments) {
          const images = (attachments ?? []).filter((a) => a.mediaType !== "application/pdf");
          messages.push({ role: "user", content: images.length ? [{ type: "text", text }, ...images.map((a) => ({ type: "image_url" as const, image_url: { url: `data:${a.mediaType};base64,${a.base64}` } }))] : text });
          return call();
        },
        async sendToolResults(results) {
          for (const r of results) messages.push({ role: "tool", tool_call_id: r.id, content: r.content });
          // Les messages « tool » n'acceptent que du texte : les images suivent dans un message utilisateur. PDF non pris en charge ici.
          const images = results.flatMap((r) => r.attachments ?? []).filter((a) => a.mediaType !== "application/pdf");
          if (images.length)
            messages.push({ role: "user", content: [{ type: "text", text: "Pièces jointes demandées :" }, ...images.map((a) => ({ type: "image_url" as const, image_url: { url: `data:${a.mediaType};base64,${a.base64}` } }))] });
          return call();
        },
      };
      return session;
    },
  };
}
