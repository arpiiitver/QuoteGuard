import { describe, expect, it } from 'vitest';
import { AnthropicProvider } from '../src/llm/anthropic.js';
import { LlmError, type ProviderRequest } from '../src/llm/types.js';

const request = (jsonSchema: Record<string, unknown>): ProviderRequest => ({
  model: 'claude-sonnet-5-6', system: 's', prompt: 'p', temperature: 0.4, seed: 1, jsonSchema, signal: new AbortController().signal,
});
const object = { type: 'object', properties: { a: { type: 'number' } }, required: ['a'], additionalProperties: false };

function provider(status: number, body: object, headers: Record<string, string> = {}) {
  const sent: Record<string, any>[] = [];
  const instance = new AnthropicProvider('test-key', async (_url, init) => {
    sent.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  });
  return { instance, sent };
}
const message = (text: string, stop_reason = 'end_turn') => ({
  id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-6', content: [{ type: 'text', text }], stop_reason, stop_sequence: null,
  usage: { input_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 2, output_tokens: 7 },
});

describe('AnthropicProvider', () => {
  it('asks for structured output, leaves out temperature, and adds up cached tokens', async () => {
    const { instance, sent } = provider(200, message('{"a":1}'));
    const reply = await instance.generate(request(object));
    expect(reply).toEqual({ text: '{"a":1}', usage: { inputTokens: 17, cachedInputTokens: 5, outputTokens: 7 } });
    expect(sent[0]!.output_config.format).toMatchObject({ type: 'json_schema', schema: { type: 'object' } });
    expect(sent[0]).not.toHaveProperty('temperature');
  });

  it('wraps a union in an object and unwraps the answer', async () => {
    const { instance, sent } = provider(200, message('{"answer":{"a":1}}'));
    expect((await instance.generate(request({ anyOf: [object] }))).text).toBe('{"a":1}');
    expect(sent[0]!.output_config.format.schema.required).toEqual(['answer']);
  });

  it('maps errors and unfinished replies', async () => {
    const kind = async (status: number, body: object, headers = {}) => {
      const error = await provider(status, body, headers).instance.generate(request(object)).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(LlmError);
      return error as LlmError;
    };
    const failure = { type: 'error', error: { type: 'x', message: 'x' } };
    expect(await kind(429, failure, { 'retry-after': '7' })).toMatchObject({ kind: 'rate_limit', details: { retryAfterMs: 7000 } });
    expect((await kind(400, failure)).kind).toBe('fatal');
    expect((await kind(529, failure)).kind).toBe('transient');
    expect(await kind(200, message('', 'refusal'))).toMatchObject({ kind: 'fatal', details: { usage: { outputTokens: 7 } } });
    expect((await kind(200, message('{', 'max_tokens'))).kind).toBe('invalid_output');
  });
});
