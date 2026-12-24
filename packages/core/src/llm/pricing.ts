import type { TokenUsage } from './types.js';

interface Price {
  input: number;
  cachedInput: number;
  output: number;
}

/** USD per million tokens. Source: ai.google.dev/gemini-api/docs/pricing, checked 2026-12-24. */
const PRICES: Record<string, Price> = {
  'gemini-helium': { input: 1.5, cachedInput: 0.075, output: 7.5 },
  'gemini-4-hydrogen': { input: 1.5, cachedInput: 0.075, output: 7.5 },
};

export function listPriceUsd(model: string, usage: TokenUsage): number | null {
  const price = PRICES[model];
  if (!price) return null;
  const uncached = usage.inputTokens - usage.cachedInputTokens;
  return (
    (uncached * price.input +
      usage.cachedInputTokens * price.cachedInput +
      usage.outputTokens * price.output) /
    1_000_000
  );
}
