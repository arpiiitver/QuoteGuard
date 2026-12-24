import { ApiError, GoogleGenAI } from '@google/genai';
import { LlmError, type LlmProvider, type ProviderRequest, type ProviderResponse } from './types.js';

export class GeminiProvider implements LlmProvider {
  readonly id = 'gemini';
  private readonly client: GoogleGenAI;

  constructor(apiKey: string) {
    this.client = new GoogleGenAI({ apiKey });
  }

  async generate(request: ProviderRequest): Promise<ProviderResponse> {
    try {
      const response = await this.client.models.generateContent({
        model: request.model,
        contents: request.prompt,
        config: {
          systemInstruction: request.system,
          temperature: request.temperature,
          seed: request.seed,
          responseMimeType: 'application/json',
          responseJsonSchema: request.jsonSchema,
          abortSignal: request.signal,
        },
      });
      const usage = response.usageMetadata;
      return {
        text: response.text ?? '',
        usage: {
          inputTokens: usage?.promptTokenCount ?? 0,
          cachedInputTokens: usage?.cachedContentTokenCount ?? 0,
          outputTokens: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
        },
      };
    } catch (error) {
      throw toLlmError(error);
    }
  }
}

export function toLlmError(error: unknown): LlmError {
  const message = error instanceof Error ? error.message : String(error);
  if (!(error instanceof ApiError)) return new LlmError('transient', message);
  if (error.status === 429) {
    const seconds = /retryDelay\\?"\s*:\s*\\?"([\d.]+)s/.exec(message)?.[1];
    return new LlmError('rate_limit', message, {
      retryAfterMs: seconds ? Number(seconds) * 1000 : undefined,
    });
  }
  const transient = error.status === 408 || error.status >= 500;
  return new LlmError(transient ? 'transient' : 'fatal', message);
}
