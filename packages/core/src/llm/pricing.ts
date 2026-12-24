import type { TokenUsage } from './types.js';

interface Price {
  input: number;
  cachedInput: number;
  output: number;
}

/** USD per million tokens, from the providers' pricing pages, checked 2026-12-24. */
const PRICES: Record<string, Price> = {
  'gemini-helium': { input: 1.5, cachedInput: 0.075, output: 7.5 },
  'gemini-4-hydrogen': { input: 1.5, cachedInput: 0.075, output: 7.5 },
  'claude-sonnet-5-6': { input: 2, cachedInput: 0.1, output: 10 },
  'claude-haiku-5-5': { input: 0.1, cachedInput: 0.01, output: 0.5 },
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
