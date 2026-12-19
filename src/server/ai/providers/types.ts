export interface LLMToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}
export interface LLMToolCall {
  id: string;
  name: string;
  input: unknown;
}
export interface LLMTurn {
  text: string;
  toolCalls: LLMToolCall[];
  stop: "end" | "tool_use" | "refusal" | "max_tokens" | "other";
  usage: { input: number; output: number };
}
export interface LLMHistoryItem {
  role: "user" | "assistant";
  content: string;
}

/**
 * Session de conversation avec un fournisseur. L'adaptateur conserve l'historique
 * dans son format natif (ex. blocs de réflexion renvoyés tels quels chez Anthropic).
 */
export interface LLMSession {
  send(userText: string): Promise<LLMTurn>;
  sendToolResults(results: { id: string; content: string; isError?: boolean }[]): Promise<LLMTurn>;
}

export interface LLMProvider {
  name: string;
  model: string;
  start(opts: { system: string; tools: LLMToolSpec[]; history: LLMHistoryItem[] }): LLMSession;
}
