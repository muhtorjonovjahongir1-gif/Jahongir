import type { AppData, ChatMessage, Conversation } from "@/lib/types";

export const STORAGE_KEY = "smart-ai-router-3";

export function makeWelcomeMessage(): ChatMessage {
  return {
    id: "welcome",
    role: "assistant",
    content: "Assalomu alaykum! Savolingizni yozing — men uni mos modelga yo‘naltiraman. Murakkab vazifalarda Claude uchun tayyor prompt beraman, lekin siz tasdiqlamaguningizcha hech narsa yuborilmaydi.",
    createdAt: new Date().toISOString()
  };
}

export function makeConversation(): Conversation {
  const now = new Date().toISOString();
  return { id: crypto.randomUUID(), title: "Yangi suhbat", updatedAt: now, messages: [makeWelcomeMessage()] };
}

export function makeInitialData(): AppData {
  const conversation = makeConversation();
  return { version: 1, conversations: [conversation], activeConversationId: conversation.id, mode: "auto", usage: [] };
}

export function readAppData(): AppData {
  if (typeof window === "undefined") return makeInitialData();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return makeInitialData();
    const parsed = JSON.parse(raw) as Partial<AppData>;
    if (parsed.version !== 1 || !Array.isArray(parsed.conversations) || !parsed.conversations.length) {
      return makeInitialData();
    }
    const conversations = parsed.conversations as Conversation[];
    const activeConversationId =
      conversations.some((item) => item.id === parsed.activeConversationId)
        ? String(parsed.activeConversationId)
        : conversations[0].id;
    return {
      version: 1,
      conversations,
      activeConversationId,
      mode: parsed.mode === "economy" || parsed.mode === "claude" ? parsed.mode : "auto",
      usage: Array.isArray(parsed.usage) ? parsed.usage : []
    };
  } catch {
    return makeInitialData();
  }
}

export function writeAppData(data: AppData) {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Keep the chat usable if browser storage is full or disabled.
    }
  }
}
