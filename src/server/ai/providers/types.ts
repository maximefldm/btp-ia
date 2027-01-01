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
/** Jetons d'un appel. Le cache est compté à part (autre tarif). */
export interface LLMUsage {
  input: number;
  output: number;
  cacheRead?: number;
  cacheWrite?: number;
}
export interface LLMTurn {
  text: string;
  toolCalls: LLMToolCall[];
  stop: "end" | "tool_use" | "refusal" | "max_tokens" | "other";
  usage: LLMUsage;
}
/** Pièce jointe renvoyée par un outil (photo ou plan à analyser). */
export interface LLMAttachment {
  mediaType: "image/jpeg" | "image/png" | "image/gif" | "image/webp" | "application/pdf";
  base64: string;
  name: string;
}
export interface LLMToolResult {
  id: string;
  content: string;
  isError?: boolean;
  attachments?: LLMAttachment[];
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
  send(userText: string, attachments?: LLMAttachment[]): Promise<LLMTurn>;
  sendToolResults(results: LLMToolResult[]): Promise<LLMTurn>;
}

export interface LLMProvider {
  name: string;
  model: string;
  /** onText : morceaux de texte au fil de l'écriture, quand la réponse est affichée en direct. */
  start(opts: { system: string; tools: LLMToolSpec[]; history: LLMHistoryItem[]; onText?: (delta: string) => void }): LLMSession;
}
