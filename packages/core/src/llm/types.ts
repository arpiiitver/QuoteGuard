export type Mode = 'free' | 'paid';
export type ProviderId = 'gemini' | 'ollama' | 'anthropic';

/** Callers ask for a job, never for a model. Profiles decide which model does it. */
export type Job = 'negotiate' | 'extract' | 'simulate';

export interface Target {
  provider: ProviderId;
  model: string;
}

export interface ProviderRequest {
  model: string;
  system: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
  temperature: number;
  /** Makes repeated eval runs differ from each other but stay reproducible. */
  seed?: number;
  signal: AbortSignal;
}

export interface TokenUsage {
  inputTokens: number;
  /** Subset of inputTokens that was served from the provider's cache. */
  cachedInputTokens: number;
  /** Includes thinking tokens, because providers bill them as output. */
  outputTokens: number;
}

export interface ProviderResponse {
  text: string;
  usage: TokenUsage;
  /** Set by the eval cache, so replayed calls keep their original latency. */
  latencyMs?: number;
}

export interface LlmProvider {
  readonly id: ProviderId;
  generate(request: ProviderRequest): Promise<ProviderResponse>;
}

export type LlmErrorKind = 'rate_limit' | 'transient' | 'invalid_output' | 'fatal';

export class LlmError extends Error {
  constructor(
    readonly kind: LlmErrorKind,
    message: string,
    readonly details: { retryAfterMs?: number; usage?: TokenUsage } = {},
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

/** One row per attempt, including failures: retries use quota too. */
export interface CallRecord {
  callId: string;
  runId: string | null;
  attempt: number;
  mode: Mode;
  job: Job;
  provider: ProviderId;
  model: string;
  status: 'ok' | LlmErrorKind;
  error: string | null;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  latencyMs: number;
  /** What this call was actually charged. */
  billedUsd: number;
  /** What it would cost at list price. Null when no price is known. */
  listPriceUsd: number | null;
}

export type CallRecorder = (record: CallRecord) => Promise<void>;
