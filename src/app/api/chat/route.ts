import OpenAI from "openai";
import { randomUUID } from "node:crypto";
import {
  buildHandoffPrompt,
  classifyByRules,
  compressHistory,
  estimateTokens,
  routeForMode
} from "@/lib/router";
import { calculateCost } from "@/lib/pricing";
import type { ChatMessage, Complexity, RouterMode, UsageComponent } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 45;

const allowedRoles = new Set(["user", "assistant"]);

function isComplexity(value: unknown): value is Complexity {
  return value === "simple" || value === "medium" || value === "hard";
}

function safeMessages(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(-20)
    .filter((item): item is ChatMessage =>
      Boolean(item) &&
      typeof item === "object" &&
      allowedRoles.has((item as ChatMessage).role) &&
      typeof (item as ChatMessage).content === "string"
    )
    .map((item) => ({
      id: typeof item.id === "string" ? item.id : randomUUID(),
      role: item.role,
      content: item.content.slice(0, 10000),
      createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString()
    }));
}

function makeComponent(
  model: string,
  kind: UsageComponent["kind"],
  usage: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number } | null;
  } | undefined
): UsageComponent {
  const inputTokens = usage?.prompt_tokens ?? 0;
  const outputTokens = usage?.completion_tokens ?? 0;
  const cachedInputTokens = usage?.prompt_tokens_details?.cached_tokens ?? 0;
  return {
    model,
    kind,
    inputTokens,
    outputTokens,
    cachedInputTokens,
    costUSD: calculateCost(model, inputTokens, outputTokens, cachedInputTokens)
  };
}

async function classifyWithNano(client: OpenAI, prompt: string) {
  try {
    const result = await client.chat.completions.create({
      model: "gpt-5.4-nano",
      max_completion_tokens: 80,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "Savol murakkabligini tasnifla. Faqat JSON qaytar: {\"complexity\":\"simple|medium|hard\",\"reason\":\"qisqa izoh\"}. Simple: tarjima, salomlashish, qisqa fakt. Medium: oddiy kod, tushuntirish, xulosa, kontent va odatiy tahlil. Hard: murakkab arxitektura, ko‘p bosqichli mantiq, murakkab debugging, matematik isbot."
        },
        { role: "user", content: prompt.slice(0, 5000) }
      ]
    });
    const raw = result.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw) as { complexity?: unknown; reason?: unknown };
    return {
      complexity: isComplexity(parsed.complexity) ? parsed.complexity : ("medium" as const),
      reason: typeof parsed.reason === "string" ? parsed.reason.slice(0, 180) : "Arzon tasniflagich bahosi.",
      component: makeComponent("gpt-5.4-nano", "classifier", result.usage)
    };
  } catch {
    return {
      complexity: "medium" as const,
      reason: "Tasniflagich ishlamadi; GPT-5.5 xavfsiz standart sifatida tanlandi.",
      component: null
    };
  }
}

function apiMessages(messages: ChatMessage[], summary: string) {
  const output: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    {
      role: "system",
      content:
        "Sen Smart AI Router ichidagi o‘zbekcha yordamchisan. Foydalanuvchining tilida javob ber. Aniq, foydali va ixcham bo‘l. Bilmagan narsangni uydirma."
    }
  ];
  if (summary) {
    output.push({
      role: "system",
      content: "Oldingi suhbatning qisqartirilgan mazmuni:\n" + summary
    });
  }
  output.push(...messages.map((message) => ({ role: message.role, content: message.content })));
  return output;
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const requestOrigin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (requestOrigin && host) {
    try {
      if (new URL(requestOrigin).host !== host) {
        return Response.json({ error: "Bu manbadan so‘rov qabul qilinmaydi." }, { status: 403 });
      }
    } catch {
      return Response.json({ error: "So‘rov manzili noto‘g‘ri." }, { status: 403 });
    }
  }

  let payload: { messages?: unknown; mode?: unknown };
  try {
    payload = (await request.json()) as { messages?: unknown; mode?: unknown };
  } catch {
    return Response.json({ error: "So‘rov JSON formatida bo‘lishi kerak." }, { status: 400 });
  }

  const messages = safeMessages(payload.messages);
  const latest = [...messages].reverse().find((message) => message.role === "user");
  if (!latest?.content.trim()) {
    return Response.json({ error: "Savol matni topilmadi." }, { status: 400 });
  }
  if (latest.content.length > 6000) {
    return Response.json({ error: "Savol 6 000 belgidan qisqa bo‘lishi kerak." }, { status: 413 });
  }

  const mode: RouterMode =
    payload.mode === "economy" || payload.mode === "claude" ? payload.mode : "auto";
  const components: UsageComponent[] = [];
  const rules = classifyByRules(latest.content);
  let complexity = rules.complexity;
  let reason = rules.reason;

  let client: OpenAI | undefined;
  const getClient = () => {
    if (client) return client;
    try {
      const apiKey = process.env.OPENAI_API_KEY;
      const baseURL = process.env.OPENAI_BASE_URL;
      // Require the Netlify Gateway endpoint so a misconfigured deploy cannot
      // silently send requests directly to the OpenAI API.
      if (!apiKey || !baseURL) return undefined;
      client = new OpenAI({ apiKey, baseURL });
      return client;
    } catch {
      return undefined;
    }
  };

  // Claude mode never needs an API key: prepare the safe handoff locally.
  if (mode !== "claude" && (!complexity || rules.confidence < 0.74)) {
    const classifierClient = getClient();
    if (classifierClient) {
      const classified = await classifyWithNano(classifierClient, latest.content);
      complexity = classified.complexity;
      reason = classified.reason;
      if (classified.component) components.push(classified.component);
    } else {
      complexity = complexity ?? "medium";
      reason = "AI Gateway kaliti topilmadi; o‘rta murakkablik xavfsiz standart sifatida tanlandi.";
    }
  }
  complexity = complexity ?? "medium";

  const route = routeForMode(complexity, mode);
  if (route.handoff) {
    const prompt = buildHandoffPrompt(messages, latest.content);
    return Response.json({
      kind: "handoff",
      complexity,
      model: route.model,
      reason: route.reason,
      prompt,
      handoffId: randomUUID(),
      estimatedInputTokens: estimateTokens(prompt),
      durationMs: Date.now() - startedAt,
      components
    });
  }

  const answerClient = getClient();
  if (!answerClient) {
    return Response.json(
      { error: "Netlify AI Gateway sozlamasi topilmadi. Netlify’da Gateway yoqilganini tekshiring." },
      { status: 503 }
    );
  }

  const compact = compressHistory(messages, 12);
  const requestMessages = apiMessages(compact.recent, compact.summary);
  const primaryModel = route.model;
  const fallbackModel = primaryModel === "gpt-5.5" ? "gpt-5.4-mini" : "gpt-5.5";
  let completion: Awaited<ReturnType<OpenAI["chat"]["completions"]["create"]>>;
  let usedModel = primaryModel;
  let fallback = false;

  try {
    completion = await answerClient.chat.completions.create({
      model: primaryModel,
      messages: requestMessages,
      max_completion_tokens: 1200
    });
  } catch {
    try {
      completion = await answerClient.chat.completions.create({
        model: fallbackModel,
        messages: requestMessages,
        max_completion_tokens: 1200
      });
      usedModel = fallbackModel;
      fallback = true;
    } catch {
      return Response.json(
        { error: "AI Gateway javob bermadi. Birozdan keyin qayta urinib ko‘ring." },
        { status: 502 }
      );
    }
  }

  components.push(makeComponent(usedModel, "answer", completion.usage));
  const response =
    completion.choices[0]?.message?.content?.trim() ||
    "Model bo‘sh javob qaytardi. Savolni biroz boshqacha yozib ko‘ring.";
  return Response.json({
    kind: "answer",
    complexity,
    model: usedModel,
    reason: fallback ? "Asosiy model ishlamadi; zaxira model javob berdi." : route.reason,
    response,
    fallback,
    durationMs: Date.now() - startedAt,
    components
  });
}
