import { LlmError, type LlmProvider, type ProviderRequest, type ProviderResponse } from './types.js';

interface OllamaChatResponse {
  message: { content: string };
  prompt_eval_count?: number;
  eval_count?: number;
}

export class OllamaProvider implements LlmProvider {
  readonly id = 'ollama';

  constructor(private readonly baseUrl: string) {}

  async generate(request: ProviderRequest): Promise<ProviderResponse> {
    let response: Response;
    try {
      response = await fetch(new URL('/api/chat', this.baseUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: request.signal,
        body: JSON.stringify({
          model: request.model,
          stream: false,
          think: false,
          format: request.jsonSchema,
          // The output cap stops a small model from looping until the timeout.
          options: { temperature: request.temperature, seed: request.seed, num_ctx: 8192, num_predict: 1500 },
          messages: [
            {
              role: 'system',
              // Ollama enforces the schema but doesn't show it to the model. Without this,
              // the model can't see field names or descriptions and answers null.
              content: `${request.system}\n\nAnswer with JSON matching this schema:\n${JSON.stringify(request.jsonSchema)}`,
            },
            { role: 'user', content: request.prompt },
          ],
        }),
      });
    } catch (error) {
      throw new LlmError('transient', `Ollama request failed: ${String(error)}`);
    }
    if (!response.ok) {
      const kind = response.status >= 500 ? 'transient' : 'fatal';
      throw new LlmError(kind, `Ollama ${response.status}: ${await response.text()}`);
    }
    const body = (await response.json()) as OllamaChatResponse;
    return {
      text: body.message.content,
      usage: {
        inputTokens: body.prompt_eval_count ?? 0,
        cachedInputTokens: 0,
        outputTokens: body.eval_count ?? 0,
      },
    };
  }
}
