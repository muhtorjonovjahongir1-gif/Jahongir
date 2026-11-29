export type Complexity = "simple" | "medium" | "hard";
export type RouterMode = "auto" | "economy" | "claude";
export type MessageRole = "user" | "assistant";

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: string;
  route?: {
    complexity: Complexity;
    model: string;
    reason: string;
    fallback?: boolean;
    durationMs?: number;
  };
  handoff?: {
    prompt: string;
    id: string;
    status: "ready" | "opened" | "completed";
    estimatedInputTokens: number;
  };
}

export interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface UsageComponent {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  costUSD: number;
  kind: "classifier" | "answer";
}

export interface UsageEntry {
  id: string;
  createdAt: string;
  provider: "openai" | "claude-pro";
  model: string;
  complexity: Complexity;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  costUSD: number;
  components?: UsageComponent[];
  estimated?: boolean;
}

export interface AppData {
  version: 1;
  conversations: Conversation[];
  activeConversationId: string;
  mode: RouterMode;
  usage: UsageEntry[];
}

export interface RouterResponse {
  kind: "answer" | "handoff";
  complexity: Complexity;
  model: string;
  reason: string;
  response?: string;
  prompt?: string;
  handoffId?: string;
  estimatedInputTokens?: number;
  fallback?: boolean;
  durationMs: number;
  components: UsageComponent[];
}
