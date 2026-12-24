import { randomUUID } from 'node:crypto';
import { SpanStatusCode, trace } from '@opentelemetry/api';
import { z } from 'zod';
import { listPriceUsd } from './pricing.js';
import type { Profiles } from './profiles.js';
import {
  LlmError,
  type CallRecord,
  type CallRecorder,
  type Job,
  type LlmProvider,
  type Mode,
  type ProviderId,
  type ProviderResponse,
  type Target,
  type TokenUsage,
} from './types.js';

export interface GenerateOptions<T> {
  mode: Mode;
  job: Job;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  runId?: string;
  temperature?: number;
  seed?: number;
  /** Set false in evals, so one run never mixes models. */
  allowFallback?: boolean;
}

export interface GenerateResult<T> {
  data: T;
  record: CallRecord;
}

export interface GatewayOptions {
  providers: readonly LlmProvider[];
  profiles: Profiles;
  record: CallRecorder;
  /** Called when a record can't be saved. The model's answer is still returned. */
  onRecordError?: (error: unknown) => void;
  /** Asked before each paid call. False switches that call to the free models. */
  paidBudgetLeft?: () => Promise<boolean>;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

const MAX_ATTEMPTS = 3;
/** A longer wait than this usually means the daily quota is gone, so move on. */
const MAX_WAIT_MS = 20_000;
const NO_USAGE: TokenUsage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };

export class LlmGateway {
  private readonly providers: ReadonlyMap<ProviderId, LlmProvider>;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;

  constructor(private readonly options: GatewayOptions) {
    this.providers = new Map(options.providers.map((provider) => [provider.id, provider]));
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.timeoutMs = options.timeoutMs ?? 120_000;
  }

  /** The models that would be tried for a job, in order. */
  targets(mode: Mode, job: Job): Target[] {
    return this.options.profiles[mode][job].filter((target) => this.providers.has(target.provider));
  }

  async generate<T>(requested: GenerateOptions<T>): Promise<GenerateResult<T>> {
    const overBudget = requested.mode === 'paid' && this.options.paidBudgetLeft && !(await this.options.paidBudgetLeft());
    const options: GenerateOptions<T> = overBudget ? { ...requested, mode: 'free' } : requested;
    const available = this.targets(options.mode, options.job);
    const targets = options.allowFallback === false ? available.slice(0, 1) : available;
    const callId = randomUUID();
    const { $schema: _, ...jsonSchema } = z.toJSONSchema(options.schema);

    let attempt = 0;
    let lastError = new LlmError('fatal', `No provider is configured for "${options.job}"`);
    for (const target of targets) {
      for (let tryNumber = 1; tryNumber <= MAX_ATTEMPTS; tryNumber++) {
        attempt++;
        try {
          return await this.attempt(options, target, jsonSchema, callId, attempt, tryNumber);
        } catch (error) {
          if (!(error instanceof LlmError)) throw error;
          lastError = error;
          if (error.kind === 'fatal' || tryNumber === MAX_ATTEMPTS) break;
          if (error.kind === 'invalid_output') continue;
          const waitMs = error.details.retryAfterMs ?? 1000 * 2 ** (tryNumber - 1);
          if (waitMs > MAX_WAIT_MS) break;
          await this.sleep(waitMs);
        }
      }
    }
    throw lastError;
  }

  private async attempt<T>(
    options: GenerateOptions<T>,
    target: Target,
    jsonSchema: Record<string, unknown>,
    callId: string,
    attempt: number,
    tryNumber: number,
  ): Promise<GenerateResult<T>> {
    const provider = this.providers.get(target.provider)!;
    const span = trace.getTracer('quoteguard').startSpan(`${options.job} ${target.model}`, {
      attributes: { 'gen_ai.operation.name': 'chat', 'gen_ai.provider.name': target.provider, 'gen_ai.request.model': target.model },
    });
    const startedAt = performance.now();
    let latencyMs: number | undefined;

    const save = async (usage: TokenUsage, error?: LlmError): Promise<CallRecord> => {
      const listPrice = listPriceUsd(target.model, usage);
      const record: CallRecord = {
        callId,
        runId: options.runId ?? null,
        attempt,
        mode: options.mode,
        job: options.job,
        provider: target.provider,
        model: target.model,
        status: error?.kind ?? 'ok',
        error: error ? error.message.slice(0, 1000) : null,
        ...usage,
        latencyMs: latencyMs ?? Math.round(performance.now() - startedAt),
        // Gemini runs on its free tier and Ollama is local, so only Claude is billed.
        billedUsd: target.provider === 'anthropic' ? (listPrice ?? 0) : 0,
        listPriceUsd: listPrice,
      };
      span.setAttributes({
        'gen_ai.usage.input_tokens': usage.inputTokens,
        'gen_ai.usage.output_tokens': usage.outputTokens,
        'quoteguard.job': options.job,
        'quoteguard.mode': options.mode,
        'quoteguard.attempt': attempt,
        'quoteguard.billed_usd': record.billedUsd,
      });
      if (error) span.setStatus({ code: SpanStatusCode.ERROR, message: record.error ?? undefined });
      span.end();
      try {
        await this.options.record(record);
      } catch (recordError) {
        this.options.onRecordError?.(recordError);
      }
      return record;
    };

    let usage = NO_USAGE;
    try {
      const response: ProviderResponse = await provider.generate({
        model: target.model,
        system: options.system,
        prompt: options.prompt,
        jsonSchema,
        // A retry at the same temperature would tend to repeat the same bad output.
        temperature: (options.temperature ?? 0) + 0.3 * (tryNumber - 1),
        seed: options.seed,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      usage = response.usage;
      latencyMs = response.latencyMs;
      const data = parseOutput(response.text, options.schema);
      return { data, record: await save(usage) };
    } catch (error) {
      const llmError =
        error instanceof LlmError ? error : new LlmError('fatal', String(error));
      await save(llmError.details.usage ?? usage, llmError);
      throw llmError;
    }
  }
}

function parseOutput<T>(text: string, schema: z.ZodType<T>): T {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new LlmError('invalid_output', 'Model output was not valid JSON');
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    throw new LlmError('invalid_output', `Schema mismatch: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}
