import type { UsageComponent } from "@/lib/types";

export const MODEL_PRICES: Record<string, { input: number; cachedInput: number; output: number }> = {
  "gpt-5.4-mini": { input: 0.75, cachedInput: 0.075, output: 4.5 },
  "gpt-5.5": { input: 5, cachedInput: 0.5, output: 30 },
  "gpt-5.4-nano": { input: 0.2, cachedInput: 0.02, output: 1.25 }
};

export function calculateCost(model: string, inputTokens: number, outputTokens: number, cachedInputTokens = 0) {
  const price = MODEL_PRICES[model];
  if (!price) return 0;
  const cached = Math.min(inputTokens, Math.max(0, cachedInputTokens));
  const uncached = Math.max(0, inputTokens - cached);
  return (uncached * price.input + cached * price.cachedInput + outputTokens * price.output) / 1_000_000;
}

export function summarizeComponents(components: UsageComponent[]) {
  return components.reduce((total, item) => ({
    inputTokens: total.inputTokens + item.inputTokens,
    outputTokens: total.outputTokens + item.outputTokens,
    cachedInputTokens: total.cachedInputTokens + item.cachedInputTokens,
    costUSD: total.costUSD + item.costUSD
  }), { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, costUSD: 0 });
}
