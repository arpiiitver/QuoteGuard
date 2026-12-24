import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeminiProvider } from '../src/llm/gemini.js';
import { LlmError, type ProviderRequest } from '../src/llm/types.js';

const schema = { oneOf: [{ type: 'object', properties: { a: { type: 'number' } }, required: ['a'] }] };
const request: ProviderRequest = {
  model: 'gemini-helium', system: 'rules', prompt: 'p', temperature: 0.4, seed: 1, jsonSchema: schema, signal: new AbortController().signal,
};

function reply(status: number, body: object) {
  const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
afterEach(() => vi.unstubAllGlobals());

describe('GeminiProvider', () => {
  it('sends the schema and counts thinking as output', async () => {
    const fetch = reply(200, {
      candidates: [{ content: { role: 'model', parts: [{ text: '{"a":1}' }] } }],
      usageMetadata: { promptTokenCount: 10, cachedContentTokenCount: 4, candidatesTokenCount: 3, thoughtsTokenCount: 5 },
    });
    expect(await new GeminiProvider('test-key').generate(request)).toEqual({ text: '{"a":1}', usage: { inputTokens: 10, cachedInputTokens: 4, outputTokens: 8 } });
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toContain('gemini-helium:generateContent');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema },
      systemInstruction: { parts: [{ text: 'rules' }] },
    });
  });

  it('tells rate limits, outages and bad requests apart', async () => {
    const failure = async (code: number, details: object[] = []) => {
      reply(code, { error: { code, message: 'no', status: 'X', details } });
      return new GeminiProvider('test-key').generate(request).catch((error: unknown) => error as LlmError);
    };
    expect(await failure(429, [{ retryDelay: '7s' }])).toMatchObject({ kind: 'rate_limit', details: { retryAfterMs: 7000 } });
    expect(await failure(400)).toMatchObject({ kind: 'fatal' });
    expect(await failure(503)).toMatchObject({ kind: 'transient' });
  });
});
