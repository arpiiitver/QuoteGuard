import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import { LlmError, type LlmProvider, type ProviderRequest, type ProviderResponse } from './types.js';

export class AnthropicProvider implements LlmProvider {
  readonly id = 'anthropic';
  private readonly client: Anthropic;

  constructor(apiKey: string, fetch?: typeof globalThis.fetch) {
    // The gateway owns retries, so that every attempt is logged and counted against the budget.
    this.client = new Anthropic({ apiKey, maxRetries: 0, fetch });
  }

  async generate(request: ProviderRequest): Promise<ProviderResponse> {
    // The API wants an object at the top, but a decision is a union, so unions travel inside one.
    const wrapped = request.jsonSchema.type !== 'object';
    const schema = wrapped
      ? { type: 'object', properties: { answer: request.jsonSchema }, required: ['answer'], additionalProperties: false }
      : request.jsonSchema;
    let response: Anthropic.Message;
    try {
      // These models reject temperature, so request.temperature and request.seed are not sent.
      response = await this.client.messages.create(
        {
          model: request.model,
          max_tokens: 8000,
          system: request.system,
          messages: [{ role: 'user', content: request.prompt }],
          output_config: {
            effort: 'low',
            format: jsonSchemaOutputFormat(schema as Parameters<typeof jsonSchemaOutputFormat>[0]),
          },
        },
        { signal: request.signal },
      );
    } catch (error) {
      throw anthropicError(error);
    }
    const { usage } = response;
    const cached = usage.cache_read_input_tokens ?? 0;
    const counted = {
      inputTokens: usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + cached,
      cachedInputTokens: cached,
      outputTokens: usage.output_tokens,
    };
    // A refusal won't change on retry. Anything else unfinished is worth another try. Both are billed.
    if (response.stop_reason !== 'end_turn') {
      const kind = response.stop_reason === 'refusal' ? 'fatal' : 'invalid_output';
      throw new LlmError(kind, `Claude stopped early: ${response.stop_reason}`, { usage: counted });
    }
    const text = response.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
    return { text: wrapped ? unwrap(text) : text, usage: counted };
  }
}

function unwrap(text: string): string {
  try {
    return JSON.stringify((JSON.parse(text) as { answer: unknown }).answer);
  } catch {
    return text; // The gateway reports it as invalid output.
  }
}

export function anthropicError(error: unknown): LlmError {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof Anthropic.RateLimitError) {
    const seconds = Number(error.headers?.get('retry-after'));
    return new LlmError('rate_limit', message, { retryAfterMs: seconds > 0 ? seconds * 1000 : undefined });
  }
  if (error instanceof Anthropic.APIConnectionError || error instanceof Anthropic.APIUserAbortError) return new LlmError('transient', message);
  if (error instanceof Anthropic.APIError && error.status !== undefined && error.status < 500 && error.status !== 408) return new LlmError('fatal', message);
  return new LlmError('transient', message);
}
