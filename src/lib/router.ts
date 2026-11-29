import type { ChatMessage, Complexity, RouterMode } from "@/lib/types";

export interface RuleClassification {
  complexity: Complexity | null;
  confidence: number;
  reason: string;
}

const hardTerms = [
  "arxitektura", "murakkab debugging", "murakkab debug", "ko'p bosqich", "ko‘p bosqich",
  "isbotla", "matematik isbot", "root cause", "race condition", "security review",
  "deep analysis", "multi-step", "architecture", "prove that", "proof", "debug this",
  "debugging", "рефактор", "архитектур", "докажи", "доказательств", "сложная отладка",
  "пошаговый анализ"
];
const simpleTerms = [
  "salom", "assalomu alaykum", "rahmat", "hello", "hi there", "good morning",
  "translate this", "tarjima qil", "tarjima qilib ber", "qisqa javob", "what does",
  "define ", "переведи", "привет", "спасибо"
];
const mediumTerms = [
  "tushuntir", "izohlab ber", "xulosa", "tahlil qil", "kod yoz", "dastur",
  "funksiya yoz", "summarize", "explain", "write code", "analyze", "compare",
  "how do i", "how to", "поясни", "объясни", "напиши код", "сделай краткое содержание"
];

function countTerms(text: string, terms: string[]) {
  return terms.reduce((count, term) => count + (text.includes(term) ? 1 : 0), 0);
}

export function classifyByRules(prompt: string): RuleClassification {
  const text = prompt.trim().toLocaleLowerCase();
  if (!text) return { complexity: null, confidence: 0, reason: "Savol bo‘sh." };
  const hardCount = countTerms(text, hardTerms);
  const simpleCount = countTerms(text, simpleTerms);
  const mediumCount = countTerms(text, mediumTerms);
  const fenceCount = text.split(String.fromCharCode(96).repeat(3)).length - 1;
  const codeBlocks = Math.floor(fenceCount / 2);
  const hasTrace = /traceback|stack trace|exception|segmentation fault|ошибка|stack overflow/.test(text);
  const words = text.split(/\s+/).filter(Boolean).length;

  if (hardCount > 0) {
    return {
      complexity: "hard",
      confidence: Math.min(0.98, 0.86 + hardCount * 0.04),
      reason: "Murakkab tahlil yoki arxitektura belgisi aniqlandi."
    };
  }
  if (hasTrace && (codeBlocks > 0 || words > 90)) {
    return { complexity: "hard", confidence: 0.88, reason: "Xato izi va debugging konteksti aniqlandi." };
  }
  if (simpleCount > 0 && words <= 35 && mediumCount === 0) {
    return { complexity: "simple", confidence: 0.92, reason: "Qisqa tarjima yoki oddiy savol." };
  }
  if (mediumCount > 0 || codeBlocks > 0) {
    return {
      complexity: "medium",
      confidence: Math.min(0.92, 0.78 + mediumCount * 0.03 + codeBlocks * 0.02),
      reason: "Tushuntirish, kontent yoki odatiy dasturlash vazifasi."
    };
  }
  if (words < 12 && text.length < 90) {
    return {
      complexity: "simple",
      confidence: 0.7,
      reason: "Qisqa savol; aniqlik uchun arzon tasniflagich ishlatiladi."
    };
  }
  if (text.length > 2600 || words > 420) {
    return { complexity: null, confidence: 0.45, reason: "Uzun savol: murakkablikni aniqlashtirish kerak." };
  }
  return { complexity: null, confidence: 0.5, reason: "Qoidalar bilan aniq ajratib bo‘lmadi." };
}

export function routeForMode(complexity: Complexity, mode: RouterMode) {
  if (mode === "claude") {
    return {
      model: "Claude Pro handoff",
      handoff: true,
      reason: "Claude Pro rejimi yoqilgan; prompt rasmiy Claude interfeysiga qo‘lda uzatiladi."
    };
  }
  if (complexity === "hard" && mode === "auto") {
    return {
      model: "Claude Pro handoff",
      handoff: true,
      reason: "Murakkab savol Claude Pro uchun tayyorlandi. Yuborishdan oldin matnni ko‘rib chiqing."
    };
  }
  if (complexity === "simple") {
    return { model: "gpt-5.4-mini", handoff: false, reason: "Oddiy savollar mini modelga yuboriladi." };
  }
  if (complexity === "hard" && mode === "economy") {
    return {
      model: "gpt-5.5",
      handoff: false,
      reason: "Tejamkor rejimda Claude handoff o‘rniga GPT-5.5 tanlandi."
    };
  }
  return { model: "gpt-5.5", handoff: false, reason: "Tushuntirish va tahlil uchun GPT-5.5 tanlandi." };
}

export function compressHistory(messages: ChatMessage[], keepRecent = 10) {
  const recent = messages.slice(-keepRecent);
  const older = messages.slice(0, Math.max(0, messages.length - keepRecent));
  if (!older.length) return { summary: "", recent };
  const summary = older
    .map((message) => {
      const excerpt = message.content.replace(/\s+/g, " ").trim().slice(0, 220);
      return (message.role === "user" ? "Foydalanuvchi: " : "Yordamchi: ") + excerpt;
    })
    .join("\n")
    .slice(0, 1800);
  return { summary, recent };
}

export function buildHandoffPrompt(messages: ChatMessage[], latestPrompt: string) {
  const { summary, recent } = compressHistory(messages, 8);
  const context = recent
    .filter((message) => message.content.trim())
    .map((message) => (message.role === "user" ? "Foydalanuvchi: " : "Yordamchi: ") + message.content.trim().slice(0, 2400))
    .join("\n\n");
  const previous = summary ? "Oldingi suhbatdan qisqartirilgan kontekst:\n" + summary + "\n\n" : "";
  return [
    "Agar Claude Pro interfeysida Opus 5.5 mavjud bo‘lsa, foydalanuvchi shu modelni tanlab javob olishi mumkin. Quyidagi savolga aniq, asosli va kerak bo‘lsa bosqichma-bosqich javob ber.",
    "Javobni foydalanuvchi ishlatayotgan tilda yoz. Ma’lumot yetishmasa, taxminni ochiq ayt.",
    "",
    previous + "Suhbatning so‘nggi qismi:\n" + context,
    "",
    "Hozirgi savol:\n" + latestPrompt.trim(),
    "",
    "Maxfiy ma’lumotlarni keraksiz takrorlama. Javobni avval xulosa bilan boshla."
  ].filter(Boolean).join("\n");
}

export function estimateTokens(text: string) {
  return Math.max(1, Math.ceil(text.length / 4));
}
