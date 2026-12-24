import { ApiError } from '@google/genai';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { LlmGateway } from '../src/llm/gateway.js';
import { toLlmError } from '../src/llm/gemini.js';
import { listPriceUsd } from '../src/llm/pricing.js';
import { createProfiles } from '../src/llm/profiles.js';
import { LlmError, type CallRecord, type LlmProvider, type ProviderId } from '../src/llm/types.js';

const usage = { inputTokens: 1000, cachedInputTokens: 0, outputTokens: 100 };
const schema = z.object({ price: z.number() });
const request = { mode: 'free', job: 'extract', system: 's', prompt: 'p', schema } as const;

/** Plays back a script: strings are model output, errors are thrown. */
function scripted(id: ProviderId, script: (string | LlmError)[]): LlmProvider {
  return {
    id,
    async generate() {
      const step = script.shift();
      if (step === undefined) throw new Error('script exhausted');
      if (step instanceof LlmError) throw step;
      return { text: step, usage };
    },
  };
}

function setup(providers: LlmProvider[], failRecording = false, paidBudgetLeft?: () => Promise<boolean>) {
  const records: CallRecord[] = [];
  const sleeps: number[] = [];
  const recordErrors: unknown[] = [];
  const gateway = new LlmGateway({
    providers,
    profiles: createProfiles({ ollamaModel: 'local' }),
    record: async (record) => {
      if (failRecording) throw new Error('db down');
      records.push(record);
    },
    paidBudgetLeft,
    onRecordError: (error) => recordErrors.push(error),
    sleep: async (ms) => void sleeps.push(ms),
  });
  return { gateway, records, sleeps, recordErrors };
}

describe('LlmGateway', () => {
  it('returns validated data and records usage, with nothing billed in free mode', async () => {
    const { gateway, records } = setup([scripted('gemini', ['{"price":4}'])]);
    const result = await gateway.generate(request);
    expect(result.data).toEqual({ price: 4 });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ status: 'ok', provider: 'gemini', billedUsd: 0, ...usage });
    expect(records[0]!.listPriceUsd).toBeCloseTo(0.00225);
  });

  it('retries malformed and wrongly shaped output, recording each attempt', async () => {
    const { gateway, records } = setup([
      scripted('gemini', ['not json', '{"price":"4"}', '{"price":4}']),
    ]);
    await gateway.generate(request);
    expect(records.map((r) => r.status)).toEqual(['invalid_output', 'invalid_output', 'ok']);
    expect(records.map((r) => r.attempt)).toEqual([1, 2, 3]);
    expect(new Set(records.map((r) => r.callId)).size).toBe(1);
    expect(records[0]!.inputTokens).toBe(1000);
  });

  it('honours the retry delay the provider asks for', async () => {
    const limited = new LlmError('rate_limit', 'slow down', { retryAfterMs: 5000 });
    const { gateway, sleeps } = setup([scripted('gemini', [limited, '{"price":4}'])]);
    await gateway.generate(request);
    expect(sleeps).toEqual([5000]);
  });

  it('falls back to the local model at once when the wait is long', async () => {
    const exhausted = new LlmError('rate_limit', 'daily quota', { retryAfterMs: 3_600_000 });
    const { gateway, records, sleeps } = setup([
      scripted('gemini', [exhausted]),
      scripted('ollama', ['{"price":4}']),
    ]);
    const result = await gateway.generate(request);
    expect(result.record.provider).toBe('ollama');
    expect(sleeps).toEqual([]);
    expect(records.map((r) => r.provider)).toEqual(['gemini', 'ollama']);
  });

  it('never switches model when fallback is off', async () => {
    const { gateway, records } = setup([
      scripted('gemini', [new LlmError('fatal', 'bad key')]),
      scripted('ollama', ['{"price":4}']),
    ]);
    await expect(gateway.generate({ ...request, allowFallback: false })).rejects.toThrow('bad key');
    expect(records).toHaveLength(1);
  });

  it('skips providers that are not configured', async () => {
    const { gateway } = setup([scripted('ollama', ['{"price":4}'])]);
    expect((await gateway.generate(request)).record.provider).toBe('ollama');
  });

  it('still returns the answer when recording fails', async () => {
    const { gateway, recordErrors } = setup([scripted('gemini', ['{"price":4}'])], true);
    expect((await gateway.generate(request)).data).toEqual({ price: 4 });
    expect(recordErrors).toHaveLength(1);
  });

  it('bills paid calls, and counts tokens even when the reply is unusable', async () => {
    const cut = new LlmError('invalid_output', 'cut off', { usage });
    const { gateway, records } = setup([scripted('anthropic', [cut, '{"price":4}'])]);
    await gateway.generate({ ...request, mode: 'paid' });
    expect(records.map((r) => r.billedUsd)).toEqual([0.00015, 0.00015]);
  });

  it('uses the free models once the paid budget is gone', async () => {
    const { gateway, records } = setup([scripted('anthropic', []), scripted('gemini', ['{"price":4}'])], false, async () => false);
    await gateway.generate({ ...request, mode: 'paid' });
    expect(records).toMatchObject([{ provider: 'gemini', mode: 'free', billedUsd: 0 }]);
  });
});

describe('Gemini errors', () => {
  const kind = (status: number, message = '') => toLlmError(new ApiError({ status, message }));

  it('classifies by status', () => {
    expect(kind(503).kind).toBe('transient');
    expect(kind(400).kind).toBe('fatal');
    expect(toLlmError(new Error('socket closed')).kind).toBe('transient');
  });

  it('reads the retry delay', () => {
    const error = kind(429, '{"details":[{"retryDelay":"36.5s"}]}');
    expect(error.kind).toBe('rate_limit');
    expect(error.details.retryAfterMs).toBe(36_500);
  });
});

describe('listPriceUsd', () => {
  it('discounts cached input and returns null for unknown models', () => {
    const cached = { inputTokens: 1_000_000, cachedInputTokens: 1_000_000, outputTokens: 0 };
    expect(listPriceUsd('gemini-helium', cached)).toBeCloseTo(0.075);
    expect(listPriceUsd('qwen3:4b', usage)).toBeNull();
  });
});
